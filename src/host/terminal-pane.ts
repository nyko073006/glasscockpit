import { release } from "node:os";
import { FitAddon } from "@xterm/addon-fit";
import { type ILinkProvider, Terminal } from "@xterm/xterm";
import {
  CSS_PREFIX,
  TERMINAL_LINE_HEIGHT,
  TERMINAL_MAC_OPTION_IS_META,
  terminalFontFamily,
} from "../core/constants";
import { type FoundLine, firstNonEmptyLine } from "../core/diagnose";
import { bufferRowOf, type CellRow, linkModifierDown } from "../core/file-links";
import { PressGuard } from "../core/link-guard";
import type { Platform } from "../core/platform-path";
import { OBSIDIAN_STATUS_BAR, bottomOverlap } from "../core/status-bar";
import { ModeTracker } from "../core/terminal-modes";
import { type TerminalOptions, changedXtermOptions, windowsPtyOption, xtermOptions } from "../core/terminal-options";
import { type Dimensions, usableDimensions } from "../core/terminal-size";
import { type ReadVar, buildTheme } from "../core/xterm-theme";
import { createCssColorReader } from "./css-vars";
import { hostPlatform } from "./host-platform";
import { guardLinkProvider, trackPresses } from "./link-guard";
import type { PopoutWindow } from "./popout-window";
import { type SmoothWheelSource, WheelTakeover } from "./smooth-wheel";
import { TerminalInput, type TerminalInputOptions } from "./terminal-input";

export type ResizeCallback = (cols: number, rows: number) => void;
export type InputCallback = (data: string) => void;


/**
 * xterm-Pane in einem Container. Nur FitAddon, kein WebGL: Es rendert der DOM-Renderer.
 * Listener kommen vom Fenster des Containers, nie vom globalen window (Pop-out-Fenster).
 */
export class TerminalPane {
  private readonly onResize: ResizeCallback;
  private readonly host: HTMLElement;
  private readonly container: HTMLElement;
  private insetTarget: HTMLElement | null = null;
  private inset = 0;
  private readonly term: Terminal;
  private readonly fitAddon = new FitAddon();
  private observer: ResizeObserver | null = null;
  private observedWindow: Window | null = null;
  private observedBar: Element | null = null;
  private readonly readColor: ReadVar;
  private lastReported: string | null = null;
  private disposed = false;
  private renders = 0;

  /** Ziel für Paste, Tasten-Sequenzen und Drop; gesetzt, sobald eine Sitzung hängt. */
  private sink: InputCallback | null = null;
  private readonly input: TerminalInput;
  /** Läuft gerade ein Druck, der im Terminal begann? Gate für activate jedes Links (Abend 37). */
  private readonly presses = new PressGuard();
  private readonly untrackPresses: () => void;
  /** Eigener Stand der Terminal-Modi (1006 für die Wheel-Übernahme), gefüttert in write vor term.write. */
  private readonly modes = new ModeTracker();
  /** Aktive Übernahme von Trackpad und Mausrad (Nachtrag 43f); xterm hält nur einen Wheel-Handler. */
  private wheelTakeover: WheelTakeover | null = null;
  /** Plattform dieses Rechners (hostPlatform()): bestimmt die Taste, die Datei-Links unterstreicht. */
  private readonly platform: Platform;

  constructor(
    container: HTMLElement,
    onResize: ResizeCallback,
    vaultBase: () => string | null,
    options: TerminalOptions,
    /** Was der Drop vom Host braucht: Namen auflösen und Meldungen zeigen (Abend 29). */
    drop: Pick<TerminalInputOptions, "resolveName" | "notify" | "texts">,
  ) {
    this.onResize = onResize;
    this.container = container;
    // Der Container muss bemaßt sein (position absolute, inset 0), sonst misst xterm 0 px.
    this.host = container.createDiv({ cls: `${CSS_PREFIX}terminal-host` });
    this.readColor = createCssColorReader(container);

    // Abend 41: Schrift und ConPTY-Angabe je Plattform. Plattform über hostPlatform(), os.release() nur hier im Host.
    const platform = hostPlatform();
    this.platform = platform;
    this.term = new Terminal({
      ...xtermOptions(options),
      cursorBlink: true,
      // Die PTY liefert später selbst CRLF.
      convertEol: false,
      lineHeight: TERMINAL_LINE_HEIGHT,
      fontFamily: terminalFontFamily(platform),
      macOptionIsMeta: TERMINAL_MAC_OPTION_IS_META,
      ...(platform === "win32" ? { windowsPty: windowsPtyOption(release()) } : {}),
      theme: buildTheme(this.readColor),
    });
    this.term.loadAddon(this.fitAddon);
    this.term.open(this.host);
    // Drücke zählen nur auf .xterm-screen: Dort setzt xterm _mouseDownLink. Der Host ist größer (FitAddon lässt unten und rechts
    // einen Streifen frei), ein Druck in diesem Streifen schaltete den Wächter scharf, ohne _mouseDownLink zu erneuern. Das
    // Element entsteht in term.open; fehlt es (xterm ändert die Klasse), gilt der Host.
    this.untrackPresses = trackPresses(this.host.querySelector<HTMLElement>(".xterm-screen") ?? this.host, this.presses);
    this.input = new TerminalInput({
      term: this.term,
      container,
      write: (data) => this.sink?.(data),
      platform,
      vaultBase,
      ...drop,
    });
    // Diagnose „leere Pane“: Zeichnet xterm überhaupt?
    this.term.onRender(() => this.renders++);

    this.updateInset();
    this.fit();
  }

  /** Nach einem Fensterwechsel gehören auch Beobachter und Statusleiste ins neue Dokument. */
  private observeSize(bar: Element | null): void {
    const win = this.container.win as PopoutWindow;
    if (this.observer && this.observedWindow === win && this.observedBar === bar) return;
    this.observer?.disconnect();
    this.observedWindow = win;
    this.observedBar = bar;
    this.observer = new win.ResizeObserver(() => {
      this.updateInset();
      this.fit();
    });
    this.observer.observe(this.host);
    if (bar) this.observer.observe(bar);
  }

  /** Mit Fußleiste zählt der gesamte Inhalt, sonst wie bisher nur die Terminalfläche.
   * Der gemessene untere Rand bleibt vom gesetzten Abstand unabhängig. */
  updateInset(): void {
    if (this.disposed) return;
    const bar = this.container.ownerDocument.querySelector(OBSIDIAN_STATUS_BAR);
    this.observeSize(bar);
    const area = this.insetTarget?.parentElement ?? this.container;
    const px = bar ? Math.ceil(bottomOverlap(area.getBoundingClientRect(), bar.getBoundingClientRect())) : 0;
    if (px === this.inset) return;
    this.inset = px;
    this.host.style.bottom = this.insetTarget ? "0px" : `${px}px`;
    if (this.insetTarget) this.insetTarget.style.marginBottom = `${px}px`;
    this.fit();
  }

  setInsetTarget(target: HTMLElement | null): void {
    if (this.disposed || this.insetTarget === target) return;
    this.insetTarget?.style.removeProperty("margin-bottom");
    this.insetTarget = target;
    this.inset = -1; // Auch bei gleicher Pixelzahl wechselt der Empfänger.
    this.updateInset();
  }

  /** fit() nur mit tauglichen Maßen: Versteckte Tabs messen 0 px. */
  fit(): void {
    if (this.disposed) return;
    const dims = usableDimensions(this.fitAddon.proposeDimensions(), {
      width: this.host.clientWidth,
      height: this.host.clientHeight,
    });
    if (!dims) return;

    this.fitAddon.fit();
    const key = `${this.term.cols}x${this.term.rows}`;
    if (key !== this.lastReported) {
      this.lastReported = key;
      this.onResize(this.term.cols, this.term.rows);
    }
  }

  /** Schriftgröße, Scrollback und Mindestkontrast live setzen, danach neu einpassen (die Zeichenzelle ändert sich). */
  applyOptions(options: TerminalOptions): void {
    if (this.disposed) return;
    Object.assign(this.term.options, changedXtermOptions(this.term.options, options));
    this.fit();
  }

  /** Theme neu aus den Obsidian-Variablen lesen (Workspace-Event css-change). */
  refreshAppearance(): void {
    if (this.disposed) return;
    this.term.options.theme = buildTheme(this.readColor);
  }

  /** onParsed kommt, sobald xterm diese Portion (und damit alles davor) geparst hat; xterm parst asynchron. */
  write(data: string, onParsed?: () => void): void {
    if (this.disposed) return;
    this.modes.feed(data);
    this.term.write(data, onParsed);
  }

  /**
   * Weich scrollen im Vollbild (Nachtrag 43f): Trackpad und Mausrad zählt das Cockpit und schickt je Bild SGR-Meldungen an die PTY.
   * Ein zweiter Aufruf löst den ersten ab (xterm hält nur einen Handler). Die Abmeldung wirkt nur auf die eigene Übernahme,
   * nie auf eine spätere. Zeitgeber kommen je Aufruf vom Fenster des Containers (Pop-out).
   */
  attachSmoothWheel(source: SmoothWheelSource): () => void {
    this.wheelTakeover?.dispose();
    const takeover = new WheelTakeover({
      term: this.term,
      screen: () => this.host.querySelector<HTMLElement>(".xterm-screen"),
      sgr: () => this.modes.isOn(1006),
      source,
      write: (data) => this.sink?.(data),
      schedule: (cb) => this.container.win.requestAnimationFrame(cb),
      cancel: (handle) => this.container.win.cancelAnimationFrame(handle),
    });
    this.wheelTakeover = takeover;
    return () => {
      takeover.dispose();
      if (this.wheelTakeover === takeover) this.wheelTakeover = null;
    };
  }

  /**
   * Tastatureingaben aus xterm und alles, was die Pane selbst eingibt (Paste, Sequenzen, Drop),
   * gehen an denselben Rückruf. Gibt eine Abmeldung zurück.
   */
  onInput(callback: InputCallback): () => void {
    const sub = this.term.onData(callback);
    this.sink = callback;
    return () => {
      sub.dispose();
      if (this.sink === callback) this.sink = null;
    };
  }

  /**
   * OSC-Handler für `ident`. data kommt ohne „ident;“. Rückgabe false lässt xterm die Sequenz
   * weiter verarbeiten (fremde Sequenzen). Gibt die Abmeldung zurück.
   */
  onOsc(ident: number, handler: (data: string) => boolean): () => void {
    const sub = this.term.parser.registerOscHandler(ident, handler);
    return () => sub.dispose();
  }

  /**
   * Link-Provider anmelden (Datei-Viewer, Abend 27). setModifier hört Cmd (Windows: Ctrl) an der Pane (keydown/keyup in der Capture-Phase,
   * vor xterm), damit ein Link unter der Maus beim Drücken unterstrichen wird. Jeder Provider läuft durch die Hülle
   * `guardLinkProvider` (Abend 37): nur Links der abgefragten Zeile, `activate` nur bei einem Druck, der im Terminal begann;
   * `setModifier` geht weiter an den Original-Provider. Gibt die Abmeldung zurück.
   */
  registerLinkProvider(provider: ILinkProvider & { setModifier?: (meta: boolean) => void }): () => void {
    const sub = this.term.registerLinkProvider(guardLinkProvider(provider, () => this.presses.active()));
    const onKey = (event: KeyboardEvent): void => provider.setModifier?.(linkModifierDown(event, this.platform));
    this.container.addEventListener("keydown", onKey, true);
    this.container.addEventListener("keyup", onKey, true);
    return () => {
      sub.dispose();
      this.container.removeEventListener("keydown", onKey, true);
      this.container.removeEventListener("keyup", onKey, true);
    };
  }

  /**
   * Nachtrag 44f: Klick auf einen OSC-8-Hyperlink (Claude Code schickt Markdown-Links so). Ohne linkHandler fragt xterm per confirm
   * und ruft window.open() ohne Adresse; das liefert in Obsidian null, es öffnet sich nichts (gemessen 24.11.2026). activate nur
   * bei einem Druck, der im Terminal begann (wie die Provider, Abend 37). Nicht-http-Schemata filtert xterm vorher selbst
   * (allowNonHttpProtocols bleibt aus).
   */
  setOscLinkHandler(activate: (event: MouseEvent, uri: string) => void): void {
    this.term.options.linkHandler = {
      activate: (event, uri) => {
        if (this.presses.active()) activate(event, uri);
      },
    };
  }

  /** Pufferzeile y (ab 1, wie xterms IBufferRange) als Zellen; null außerhalb des Puffers. */
  bufferRow(y: number): CellRow | null {
    if (this.disposed) return null;
    const line = this.term.buffer.active.getLine(y - 1);
    return line ? bufferRowOf(line, this.term.cols) : null;
  }

  /** Ist im Terminal gerade Text markiert? (Klick auf /clear, Abend 35: nach dem Ziehen im Wort fügt xterms Linkklick nichts ein.) */
  hasSelection(): boolean {
    return !this.disposed && this.term.hasSelection();
  }

  /** Maße nach dem letzten tauglichen fit(), sonst null. */
  fittedSize(): Dimensions | null {
    if (this.disposed || this.lastReported === null) return null;
    return { cols: this.term.cols, rows: this.term.rows };
  }

  /** Messwerte für die Diagnose: Puffer, gezeichnete DOM-Zeilen, Maße. */
  probe(): {
    bufferLine: FoundLine | null;
    domLine: FoundLine | null;
    cols: number;
    rows: number;
    widthPx: number;
    heightPx: number;
    renders: number;
  } | null {
    if (this.disposed) return null;
    const buffer = this.term.buffer.active;
    const lines: string[] = [];
    for (let i = 0; i < buffer.length; i++) lines.push(buffer.getLine(i)?.translateToString(true) ?? "");
    const rows = this.host.querySelector(".xterm-rows");
    const domLines = rows ? Array.from(rows.children, (row) => row.textContent ?? "") : [];
    return {
      bufferLine: firstNonEmptyLine(lines),
      domLine: firstNonEmptyLine(domLines),
      cols: this.term.cols,
      rows: this.term.rows,
      widthPx: this.host.clientWidth,
      heightPx: this.host.clientHeight,
      renders: this.renders,
    };
  }

  focus(): void {
    if (!this.disposed) this.term.focus();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.observer?.disconnect();
    this.insetTarget?.style.removeProperty("margin-bottom");
    this.input.dispose();
    this.sink = null;
    this.untrackPresses();
    this.wheelTakeover?.dispose();
    this.wheelTakeover = null;
    this.term.dispose();
    this.host.remove();
  }
}
