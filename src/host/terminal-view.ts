import { texts } from "../core/i18n";
import type { Texts } from "../core/texts/en";
import { ItemView, type Menu, Notice, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import { ATTENTION_OSC, type AttentionSignal, bannerText, claudeIdChange, doneIsQuiet, markedTitle, parseSignal, react, repeatsQuestion } from "../core/attention";
import type { ActivitySignal } from "../core/session-activity";
import { CLEAR_INSERT } from "../core/clear-link";
import { CSS_PREFIX, DIAG_SNAPSHOT_MS, TRANSCRIPT_POLL_MS, TRANSCRIPT_SETTLE_MS, TRANSCRIPT_SETTLE_STEP_MS, VIEW_TYPE_TERMINAL } from "../core/constants";
import type { PaneProbe, ViewDiagnosis } from "../core/diagnose";
import { classifyLoadError } from "../core/load-error";
import type { SessionHandle, SessionManager } from "../core/session-manager";
import { type Change, type SessionRecord, claudeIdOf, isClaudeLike, hasSignals, sessionTabTitle } from "../core/session-model";
import { readSessionId } from "../core/session-state";
import { shortPath } from "../core/claude-launch";
import { effectiveSoundFile, type CockpitSettings } from "../core/settings";
import { grayLine, redTerminalText, sessionEndedLine, startSize } from "../core/shell";
import { buildTestOutput } from "../core/test-output";
import type { CodeBlock } from "../core/transcript-code";
import { type HandoffKeeper, awaitTranscriptWrite } from "../core/transcript-poll";
import type { ViewTracker } from "../core/view-tracker";
import { playSound, showBanner } from "./attention-alert";
import { CodeBlockBar, copyCodeBlock } from "./code-block-bar";
import { hostPlatform } from "./host-platform";
import type { SpawnPlan } from "./launcher";
import type { PopoutWindow } from "./popout-window";
import type { NodePtyFactory } from "./pty-factory";
import { RenameModal } from "./rename-modal";
import type { TerminalOptions } from "../core/terminal-options";
import { TerminalPane } from "./terminal-pane";
import { ClearLinkProvider } from "./clear-link";
import { type ClearGuardState, guardedClearInsert } from "./clear-guard";
import { ChoiceModal } from "./file-viewer-modal";
import { evaluateHandoffCheck, type HandoffCheck } from "../core/handoff-check";
import { FileLinkProvider, type LinkTarget, UrlLinkProvider } from "./file-links";
import { oscLinkUrl } from "../core/file-links";
import { isDirSync, isFileSync } from "./file-viewer-fs";
import { TranscriptReader, type TranscriptResult } from "./transcript-reader";

/** Was die View vom Plugin bekommt. Die Sitzungen gehören dem Plugin, nicht der View. */
export interface TerminalDeps {
  texts?: () => Texts;
  onTextChange?: (refresh: () => void) => () => void;
  manager: SessionManager;
  tracker: ViewTracker;
  ptyFactory: NodePtyFactory;
  /** Was für eine fehlende Sitzung gestartet wird: Shell oder claude. */
  plan: (sessionId: string) => Promise<SpawnPlan>;
  codexStarted?: (id: string, plan: Extract<SpawnPlan, { ok: true }>) => void;
  /** Vault-Basispfad für Notizen, die aus der Dateiliste hereingezogen werden. */
  vaultBase: () => string | null;
  /** Eintrag der Sitzung: Name und Ordner für Tab-Titel und Kopfzeile. */
  record: (id: string) => SessionRecord | null;
  rename: (id: string, name: string) => Change;
  /** Meldet Änderungen an Einträgen; null heißt „alle neu“ (prune). Gibt die Abmeldung zurück. */
  onRecordChange: (cb: (id: string | null) => void) => () => void;
  /** Alle Views der Sitzung lösen, PTY beenden, Views wieder anhängen (spawnt über plan neu). */
  restart: (id: string) => void;
  /** Alle Views der Sitzung lösen, PTY beenden. */
  stop: (id: string) => void;
  openInSplit: (id: string) => void;
  home: string;
  /** Wirksame Einstellungen, pro Signal frisch gelesen. */
  settings: () => CockpitSettings;
  /** Änderungen der Einstellungen (Schriftgröße, Scrollback wirken auf offene Panes). Gibt die Abmeldung zurück. */
  onSettingsChange: (cb: (s: CockpitSettings) => void) => () => void;
  /** Entprellung je Sitzung (über Splits hinweg): true, wenn jetzt ein Alarm fällig ist; setzt dabei den Zeitpunkt. */
  alertGate: (sessionId: string) => boolean;
  /** Telegram-Kanal (Abend 11): unabhängig von Sichtbarkeit und notifyOn*, entscheidet und sendet selbst. */
  telegram: (sessionId: string, signal: AttentionSignal) => void;
  /** Aktivität je Sitzung (Abend 18): jedes Signal mit Zeit melden, „angesehen“ setzen. */
  activity: {
    record: (sessionId: string, signal: ActivitySignal) => void;
    markSeen: (sessionId: string) => void;
    /** Letztes Signal der Sitzung, damit eine wiederholte Frage nichts meldet. */
    lastSignal: (sessionId: string) => ActivitySignal | undefined;
  };
  /** Sitzungswechsel (/clear, /resume): neue Claude-ID im Eintrag speichern. Meldet über onRecordChange. */
  adoptClaudeId: (sessionId: string, claudeId: string) => Change;
  /** Letzter Handoff-Block je Cockpit-Sitzung (Abend 19b), vom Plugin gehalten und von allen Views der Sitzung geteilt. */
  handoffs: HandoffKeeper;
  /** Datei-Viewer (Abend 27): Pfad aus einem Cmd+Klick öffnen (Vault-Tab oder Fenster); refocus holt danach den Fokus zurück. */
  openPath: (target: LinkTarget, refocus: () => void) => void;
  /** Übergabe-Check einer Sitzung (Nachtrag 43j), null bei Shell oder unbekannter Sitzung. */
  handoffCheck: (sessionId: string) => Promise<HandoffCheck | null>;
  /** Automatische Übergabe (Abend 54): Fertig, Tasteneingabe und eingefügter Text je Sitzung. Fehlt in Test-Attrappen. */
  autoHandoff?: {
    done: (sessionId: string) => void;
    userInput: (sessionId: string, data: string) => void;
    pluginInsert: (sessionId: string) => void;
  };
}

/** Was zur Laufzeit am Leaf hängt, aber nicht in obsidian.d.ts steht. */
type LeafInternals = WorkspaceLeaf & {
  updateHeader?: () => void;
  tabHeaderEl?: HTMLElement;
  tabHeaderInnerTitleEl?: HTMLElement;
};

/**
 * Terminal-Ansicht. Leaf-State ist nur sessionId, die Sitzung lebt im SessionManager.
 * Ohne sessionId bleibt die View eine Pane mit Testdaten.
 */
export class TerminalView extends ItemView {
  private readonly deps: TerminalDeps;
  private pane: TerminalPane | null = null;
  private sessionId: string | null = null;
  private handle: SessionHandle | null = null;
  private tracked: string | null = null;
  private title: string | null = null;
  private readonly unsubscribe: Array<() => void> = [];
  // Diagnose „leere Pane“.
  private viewChunks = 0;
  private replayChars = 0;
  private early: PaneProbe | null = null;
  private snapshotTimer: number | null = null;
  // Codeblock-Leiste (nur Claude-Sitzungen).
  private bar: CodeBlockBar | null = null;
  // Blöcke der letzten Antwort, wie zuletzt gezeichnet: Beim Neuzeichnen ohne neuen Stand (Einstellung, Sitzungswechsel) nötig.
  private barBlocks: CodeBlock[] = [];
  private reader: TranscriptReader | null = null;
  private readerId: string | null = null;
  private pollTimer: number | null = null;
  private pollWin: Window | null = null;
  /** Laufender Transkript-Poll; refreshTranscript wartet ihn ab, ein zweiter Poll startet währenddessen nicht. */
  private pollRun: Promise<void> | null = null;
  /** Warten zwischen zwei Blicken auf die mtime in refreshTranscript (im Test ersetzbar). */
  private settleSleep = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));
  private unbindMigrate: (() => void) | null = null;
  private unbindRecords: (() => void) | null = null;
  private unbindSettings: (() => void) | null = null;
  private unbindLinks: (() => void) | null = null;
  private unbindClearLink: (() => void) | null = null;
  /** Laufzustand der /clear-Rückfrage dieser View (Nachtrag 43j). */
  private readonly clearGuard: ClearGuardState = { busy: false };
  private unbindWebLink: (() => void) | null = null;
  private unbindWheel: (() => void) | null = null;
  // Benachrichtigung (nur Claude-Sitzungen).
  private attention: AttentionSignal | null = null;
  // Erst nach dem Parsen des Replays scharf: Der Ring-Puffer enthält alte Signale.
  private attentionArmed = false;
  // Laufende Hintergrundaufgaben (Abend 28), Rohzahl aus dem Leser; getDisplayText zeigt sie nur mit showOpenTasks.
  private openTasks = 0;
  private focusWin: Window | null = null;
  private readonly onWindowFocus = (): void => {
    if (this.app.workspace.getActiveViewOfType(TerminalView) === this) this.clearAttention();
  };

  constructor(leaf: WorkspaceLeaf, deps: TerminalDeps) {
    super(leaf);
    this.deps = deps;
  }

  private get t() { return this.deps.texts?.() ?? texts("de"); }

  getViewType(): string {
    return VIEW_TYPE_TERMINAL;
  }

  getDisplayText(): string {
    const record = this.sessionId ? this.deps.record(this.sessionId) : null;
    const open = this.deps.settings().showOpenTasks ? this.openTasks : 0;
    if (record && this.sessionId) return markedTitle(sessionTabTitle(record), this.attention, open);
    return markedTitle(this.title ?? "Glasscockpit Terminal", this.attention, open);
  }

  getIcon(): string {
    return "square-terminal";
  }

  getState(): Record<string, unknown> {
    const state = super.getState();
    if (this.sessionId) state.sessionId = this.sessionId;
    return state;
  }

  /** Obsidian ruft das nach onOpen auf, auch beim Wiederherstellen und Verschieben. */
  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    await super.setState(state, result);
    const id = readSessionId(state);
    if (id === null || id === this.sessionId) return;
    this.leave();
    this.sessionId = id;
    this.refreshTitle();
    await this.connect(id);
  }

  /** Tab-Menü (Rechtsklick, Mehr-Optionen): nur für Views mit Sitzung. */
  onPaneMenu(menu: Menu, source: string): void {
    super.onPaneMenu(menu, source);
    const id = this.sessionId;
    if (!id) return;
    menu.addItem((item) =>
      item.setSection("cockpit").setTitle(this.t["dialog.rename"]).setIcon("pencil").onClick(() => this.openRename()),
    );
    menu.addItem((item) =>
      item.setSection("cockpit").setTitle(this.t["dialog.restart"]).setIcon("rotate-ccw").onClick(() => this.deps.restart(id)),
    );
    menu.addItem((item) =>
      item.setSection("cockpit").setTitle(this.t["dialog.end"]).setIcon("square").onClick(() => this.deps.stop(id)),
    );
    menu.addItem((item) =>
      item
        .setSection("cockpit")
        .setTitle(this.t["dialog.split"])
        .setIcon("split")
        .onClick(() => this.deps.openInSplit(id)),
    );
  }

  /** Löst die View von der PTY, bleibt aber auf der Sitzung (Leaf-State behält sessionId). */
  detach(line: string): void {
    const id = this.sessionId;
    this.leave();
    this.sessionId = id;
    this.pane?.write(line);
  }

  /** Hängt die View wieder an ihre Sitzung; fehlt die PTY, spawnt connect über plan neu. */
  async reconnect(): Promise<void> {
    const id = this.sessionId;
    if (!id) return;
    this.leave();
    this.sessionId = id;
    await this.connect(id);
  }

  private openRename(): void {
    const id = this.sessionId;
    const record = id ? this.deps.record(id) : null;
    if (!id || !record) return;
    new RenameModal(this.app, record.name, (name) => this.deps.rename(id, name), this.deps).open();
  }

  async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass(`${CSS_PREFIX}terminal-content`);
    // Flex-Spalte: oben die Leiste, darunter füllt der Wrapper den Rest und bemaßt den absolut
    // positionierten xterm-Host. Unten läge Obsidians Statusleiste darüber (Abnahme Abend 6).
    // Der ResizeObserver der Pane sieht das Ein-/Ausblenden als Host-Resize.
    this.bar = new CodeBlockBar(this.contentEl, () => this.contentEl.win, this.deps);
    const body = this.contentEl.createDiv({ cls: `${CSS_PREFIX}terminal-body` });
    // Pop-out: der Poll-Timer gehört zum Fenster und zieht mit um.
    this.unbindMigrate = this.contentEl.onWindowMigrated(() => {
      if (this.pollTimer !== null) this.startPoll();
      this.bindWindowFocus();
    });
    this.bindWindowFocus();
    this.pane = new TerminalPane(
      body,
      (cols, rows) => this.handle?.resize(cols, rows),
      () => this.deps.vaultBase(),
      this.terminalOptions(),
      {
        // Name aus einer obsidian://-URL: Obsidian findet die Datei auch im Unterordner; null, wenn es sie nicht gibt.
        resolveName: (name) => this.app.metadataCache.getFirstLinkpathDest(name, "")?.path ?? null,
        texts: () => this.t,
        notify: (text) => void new Notice(text),
      },
    );
    // Pfade per Cmd+Klick, unter Windows Ctrl+Klick (Abend 27, 42): Einstellung und Startordner werden bei jeder Abfrage frisch gelesen.
    const pane = this.pane;
    this.unbindLinks = pane.registerLinkProvider(
      new FileLinkProvider({
        row: (y) => pane.bufferRow(y),
        cwd: () => (this.sessionId ? this.deps.record(this.sessionId)?.cwd ?? null : null),
        home: this.deps.home,
        platform: hostPlatform(),
        enabled: () => this.deps.settings().fileLinks,
        isFile: isFileSync,
        // Relative Pfade auch in Claudes Ordnern (Abend 27b): Schalter und Ordner des aktuellen Lesers (neue Claude-ID = neuer Leser).
        claudeDirs: () => this.deps.settings().fileLinksClaudeDirs,
        bases: () => this.reader?.linkBases() ?? [],
        // Pfade mit Leerzeichen (Abend 38): Ordnerprüfung für die Verlängerung, Schalter bei jeder Abfrage frisch.
        isDir: isDirSync,
        spaces: () => this.deps.settings().fileLinksSpaces,
        open: (target) => this.deps.openPath(target, () => this.pane?.focus()),
      }),
    );
    // Klick auf /clear (Abend 35), erst nach dem Provider der Pfade: bei Überlappung gewinnt der früher registrierte (xterm
    // _removeIntersectingLinks). Einstellung und Sitzungsart bei jeder Abfrage frisch; nur Claude und Agent, nie Shell.
    this.unbindClearLink = pane.registerLinkProvider(
      new ClearLinkProvider({
        row: (y) => pane.bufferRow(y),
        enabled: () => {
          const kind = this.sessionId ? this.deps.record(this.sessionId)?.kind : undefined;
          return this.deps.settings().clearLink && isClaudeLike(kind);
        },
        hasSelection: () => pane.hasSelection(),
        // Wie Tippen in die PTY der angeklickten Sitzung (SessionHandle dieser View), nicht über das Ziel der jüngsten Sitzung
        // (sendToActive): ein Klick in einem Split gehört dem Split, in dem geklickt wurde.
        // Nachtrag 43j: Mit Check vor dem Einfügen (Einstellung Vor /clear prüfen); Rückfrage nur bei roter Übergabe.
        insert: () => {
          const insert = (): void => {
            this.handle?.write(CLEAR_INSERT);
            if (this.sessionId !== null) this.deps.autoHandoff?.pluginInsert(this.sessionId);
            this.pane?.focus();
          };
          void guardedClearInsert({
            enabled: () => this.deps.settings().checkBeforeClear,
            check: () => (this.sessionId ? this.deps.handoffCheck(this.sessionId) : Promise.resolve(null)),
            confirm: (gaps, onYes, input) => {
              new ChoiceModal(this.app, t => t["dialog.clearTitle"], t => {
                const current = input ? evaluateHandoffCheck(input, t).gaps : gaps;
                return t["dialog.clearMessage"] + current.map(g => "– " + g).join("\n");
              }, [
                { label: t => t["dialog.cancel"], action: () => this.pane?.focus() },
                { label: t => t["dialog.clear"], warning: true, action: onYes },
              ], this.deps).open();
            },
            insert,
            log: (m) => console.warn(`[glasscockpit] ${m}`),
          }, this.clearGuard);
        },
      }),
    );
    // Weblinks per Cmd+Klick, unter Windows Ctrl+Klick (Nachtrag 43h), als letzter Provider: Pfade und /clear behalten bei
    // Überlappung Vorrang wie bisher (beide lassen URLs ohnehin aus). Öffnen wie die Links im Cockpit: window.open, Obsidian gibt
    // http(s) an den Standardbrowser.
    this.unbindWebLink = pane.registerLinkProvider(
      new UrlLinkProvider({
        row: (y) => pane.bufferRow(y),
        enabled: () => this.deps.settings().webLinks,
        platform: hostPlatform(),
        open: (url) => { window.open(url, "_blank"); },
      }),
    );
    // Nachtrag 44f: OSC-8-Hyperlinks (Claude Code schickt Markdown-Links so) nach derselben Regel und auf demselben Weg wie die
    // Weblinks; xterms eigener Weg (confirm, dann window.open() ohne Adresse) öffnete in Obsidian nichts.
    pane.setOscLinkHandler((event, uri) => {
      const url = oscLinkUrl(uri, event, hostPlatform(), this.deps.settings().webLinks);
      if (url === null) return;
      event.preventDefault();
      window.open(url, "_blank");
    });
    // Weich scrollen (Nachtrag 43f): Schalter, Sitzungsart und Tempo je Ereignis frisch. Übernommen wird nur, wenn die Sitzung mit
    // der Einstellung gestartet wurde (Meta): in einer alten Sitzung ist Claudes Beschleunigung an. Ausschalten wirkt sofort.
    this.unbindWheel = pane.attachSmoothWheel({
      enabled: () =>
        this.sessionId !== null &&
        this.deps.settings().smoothScroll &&
        this.deps.manager.meta(this.sessionId)?.smoothScroll === true,
      tuning: () => ({ speed: this.deps.settings().scrollSpeed, maxPerFrame: this.deps.settings().scrollMaxPerFrame }),
    });
    // Schriftgröße und Scrollback wirken sofort auf offene Panes; ein leeres Handoff-Präfix blendet den festen Knopf sofort aus.
    // Höchstalter und Anzeige der Hintergrundaufgaben (Abend 28) wirken sofort auf den Tab-Titel.
    this.unbindSettings = this.deps.onSettingsChange(() => {
      this.pane?.applyOptions(this.terminalOptions());
      if (this.reader) this.renderBar();
      this.updateOpenTasks();
      this.refreshTitle();
    });

    // Hell/Dunkel und Akzentfarbe: Obsidian meldet beides über css-change.
    // Name geändert (oder prune): Titel neu.
    this.unbindRecords = this.deps.onRecordChange((id) => {
      if (id === null || id === this.sessionId) {
        this.refreshTitle();
        this.syncReader();
      }
    });
    // Doppelklick auf den Tab-Titel oder die Kopfzeile benennt um. registerDomEvent meldet beim Schließen ab.
    const leaf = this.leaf as LeafInternals;
    const targets = [leaf.tabHeaderInnerTitleEl ?? leaf.tabHeaderEl, (this as { titleEl?: HTMLElement }).titleEl];
    if (!targets[0]) console.debug("Glasscockpit: Tab-Titel nicht gefunden, Doppelklick zum Umbenennen fehlt dort");
    for (const el of targets) {
      if (el) this.registerDomEvent(el, "dblclick", () => this.openRename());
    }
    this.refreshTitle();

    // Aufmerksamkeitsmarkierung weg, sobald der Tab aktiv wird.
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (active) => {
        if (active === this.leaf) this.clearAttention();
      }),
    );
    this.registerEvent(this.app.workspace.on("css-change", () => this.pane?.refreshAppearance()));
    // Die Statusleiste kann sich mit dem Layout verschieben (Seitenleisten, Pop-out, Tabs).
    this.registerEvent(this.app.workspace.on("layout-change", () => this.pane?.updateInset()));
    // Kam setState vor onOpen, fehlte die Pane: jetzt verbinden.
    if (this.sessionId && this.tracked === null) await this.connect(this.sessionId);
  }

  async onClose(): Promise<void> {
    this.leave();
    this.unbindMigrate?.();
    this.unbindMigrate = null;
    this.unbindWindowFocus();
    this.unbindRecords?.();
    this.unbindRecords = null;
    this.unbindSettings?.();
    this.unbindSettings = null;
    this.unbindLinks?.();
    this.unbindLinks = null;
    this.unbindClearLink?.();
    this.unbindClearLink = null;
    this.unbindWebLink?.();
    this.unbindWebLink = null;
    this.unbindWheel?.();
    this.unbindWheel = null;
    this.pane?.dispose();
    this.pane = null;
    this.bar?.remove();
    this.bar = null;
  }

  /** Letzter Codeblock der letzten Claude-Antwort, frisch aus dem Transkript. null: kein Block. */
  async copyLastCodeBlock(): Promise<boolean> {
    const reader = this.reader;
    if (!reader) return false;
    const result = await reader.read(true, this.deps.settings().handoffPrefix);
    // Sitzungswechsel während des Lesens: nichts setzen, nichts kopieren.
    if (this.reader !== reader) return false;
    this.applyResult(result);
    const last: CodeBlock | undefined = result.blocks[result.blocks.length - 1];
    if (!last) return false;
    await copyCodeBlock(this.contentEl.win, last, this.deps);
    return true;
  }

  /** Timer im aktuellen Fenster des Containers (nach Migration neu gesetzt). */
  private startPoll(): void {
    this.stopPoll();
    const win = this.contentEl.win as PopoutWindow;
    this.pollWin = win;
    this.pollTimer = win.setInterval(() => void this.pollTranscript(), TRANSCRIPT_POLL_MS);
    void this.pollTranscript();
  }

  private stopPoll(): void {
    if (this.pollTimer !== null) this.pollWin?.clearInterval(this.pollTimer);
    this.pollTimer = null;
    this.pollWin = null;
  }

  /**
   * Transkript frisch lesen, für die automatische Übergabe nach einem Fertig (doneAtMs). Claude Code schreibt die Antwort
   * erst ~100 ms nach dem Fertig-Signal: Erst warten, bis die mtime des Transkripts nicht vor dem Fertig liegt (alle
   * TRANSCRIPT_SETTLE_STEP_MS, höchstens TRANSCRIPT_SETTLE_MS), dann einen laufenden Poll abwarten und einmal mit
   * read(true) lesen (ohne Drosselung der Ordnersuche; der Stand kann schon von der Stille-Prüfung gelesen sein, deshalb
   * applyResult auch ohne changed). Ohne Leser sofort fertig. Wirft nicht; Lesefehler werden protokolliert.
   */
  async refreshTranscript(doneAtMs: number): Promise<void> {
    const startedAt = Date.now();
    for (;;) {
      const reader = this.reader;
      if (!reader) return;
      let mtime: number | null;
      try {
        mtime = await reader.modifiedAt();
      } catch {
        mtime = null;
      }
      if (!awaitTranscriptWrite(mtime, doneAtMs, startedAt, Date.now(), TRANSCRIPT_SETTLE_MS)) break;
      await this.settleSleep(TRANSCRIPT_SETTLE_STEP_MS);
    }
    while (this.pollRun) await this.pollRun;
    const reader = this.reader;
    if (!reader) return;
    const run = (async (): Promise<void> => {
      try {
        try {
          const result = await reader.read(true, this.deps.settings().handoffPrefix);
          if (this.reader === reader) this.applyResult(result);
        } finally {
          if (this.reader === reader) this.updateOpenTasks();
        }
      } catch (fehler) {
        console.error("Glasscockpit: Transkript nicht lesbar", fehler);
      }
    })();
    await this.track(run);
  }

  /** Laufendes Lesen als pollRun festhalten, bis es fertig ist; so startet kein zweiter Poll und refreshTranscript kann warten. */
  private async track(run: Promise<void>): Promise<void> {
    this.pollRun = run;
    try {
      await run;
    } finally {
      if (this.pollRun === run) this.pollRun = null;
    }
  }

  private async pollTranscript(): Promise<void> {
    const reader = this.reader;
    if (!reader || this.pollRun) return;
    // Das Versprechen wird gesetzt, bevor gelesen wird, damit refreshTranscript es abwarten kann. Es wirft nie.
    const run = (async (): Promise<void> => {
      try {
        try {
          // Das Präfix pro Aufruf frisch aus den Einstellungen; der Handoff-Block entsteht auf dem ohnehin gelesenen Text.
          const result = await reader.read(false, this.deps.settings().handoffPrefix);
          // Sitzung kann während des Lesens gewechselt haben.
          if (this.reader === reader && result.changed) this.applyResult(result);
        } finally {
          // Nach jedem Poll, auch ohne neuen Stand und auch nach einem Lesefehler (der Leser behält seinen letzten Stand): Ein Start
          // ohne Ende fällt nach dem Höchstalter von selbst aus der Zahl, sonst bliebe „⏳ N“ bei einem dauerhaften Fehler stehen.
          if (this.reader === reader) this.updateOpenTasks();
        }
      } catch (fehler) {
        console.error("Glasscockpit: Transkript nicht lesbar", fehler);
      }
    })();
    await this.track(run);
  }

  /** Neuer Stand aus dem Transkript: Handoff-Block der Cockpit-Sitzung übernehmen (null lässt den alten stehen), Leiste zeichnen. */
  private applyResult(result: TranscriptResult): void {
    if (this.sessionId !== null) {
      this.deps.handoffs.keep(this.sessionId, result.handoff);
      // Für die Übergabe-Lampe: Block und Sitzungsstart der Claude-ID, die dieser Leser liest.
      if (this.readerId !== null) this.deps.handoffs.keepCurrent(this.sessionId, this.readerId, result.handoff, result.startedAtMs);
    }
    this.renderBar(result.blocks);
  }

  /**
   * Leiste zeichnen: Blöcke der letzten Antwort plus der feste Handoff-Knopf. Der Wert gehört zur Cockpit-Sitzung
   * (this.sessionId, Plugin-weit gehalten), nicht zum Leser und nicht zur Claude-ID; so übersteht er /clear, bis das neue
   * Transkript einen neueren Block liefert. Ein leeres Präfix schaltet den Knopf aus.
   */
  private renderBar(blocks: CodeBlock[] = this.barBlocks): void {
    this.barBlocks = blocks;
    const id = this.sessionId;
    const on = this.deps.settings().handoffPrefix.trim() !== "";
    this.bar?.set(blocks, on && id !== null ? this.deps.handoffs.get(id) : null);
  }

  /** Laufende Hintergrundaufgaben des aktuellen Lesers neu zählen; bei Änderung den Tab-Titel auffrischen. */
  private updateOpenTasks(): void {
    const open = this.reader?.openTasks(Date.now(), this.deps.settings().quietMaxAgeMin * 60_000) ?? 0;
    if (open === this.openTasks) return;
    this.openTasks = open;
    this.refreshTitle();
  }

  /** Ohne Leser (Sitzung verlassen, neue Claude-ID) steht keine Zahl mehr im Titel. */
  private resetOpenTasks(): void {
    if (this.openTasks === 0) return;
    this.openTasks = 0;
    this.refreshTitle();
  }

  currentSessionId(): string | null {
    return this.sessionId;
  }

  /** Die Claude-ID (nicht die Cockpit-id), wenn hier Claude Code läuft, sonst null (Shell oder keine Sitzung). */
  claudeSessionId(): string | null {
    const id = this.sessionId;
    if (!id || !isClaudeLike(this.deps.manager.meta(id)?.kind)) return null;
    const record = this.deps.record(id);
    return record ? claudeIdOf(record) : id;
  }

  private terminalOptions(): TerminalOptions {
    const { fontSize, scrollback, minimumContrast } = this.deps.settings();
    return { fontSize, scrollback, minimumContrast };
  }

  writeTestOutput(): void {
    this.pane?.write(buildTestOutput(this.deps.texts?.() ?? texts("de")));
  }

  diagnose(): ViewDiagnosis {
    return {
      sessionId: this.sessionId,
      session: this.sessionId ? this.deps.manager.stats(this.sessionId) : null,
      early: this.early,
      now: this.takeProbe(),
    };
  }

  /** Spawnt nur, wenn die Sitzung fehlt, hängt dann per attach an (Replay, danach live). */
  private async connect(id: string): Promise<void> {
    const { manager, tracker, ptyFactory } = this.deps;
    if (!this.pane) return;
    // Sofort anmelden: Ein Verschieben verwirft so den Timer der alten View.
    tracker.open(id);
    this.tracked = id;

    if (!manager.has(id)) {
      const loaded = await ptyFactory.prepare();
      // Während des Ladens kann die View geschlossen oder umgestellt worden sein.
      if (!this.pane || this.sessionId !== id) return;
      if (!loaded.ok) {
        const xattr = loaded.xattr ? `\n${loaded.xattr}` : "";
        this.showError(loaded.error.message + xattr);
        return;
      }
      const plan = await this.deps.plan(id);
      let transferredSignals = false;
      let created = false;
      try {
        if (!this.pane || this.sessionId !== id) return;
        if (!plan.ok) {
          this.showError(plan.message);
          return;
        }
        // fit vor spawn: Shell oder claude startet gleich in der richtigen Größe.
        this.pane.fit();
        const { cols, rows } = startSize(this.pane.fittedSize());
        if (plan.beforeSpawn && (!await plan.beforeSpawn() || !this.pane || this.sessionId !== id)) return;
        const spawned = manager.spawn({ id, ...plan.spawn, cols, rows, meta: plan.meta });
        if (!spawned.ok) {
          if (plan.handoffPrivate) {
            this.showError((this.deps.texts?.() ?? texts("de"))["main.startFailed"]);
            return;
          }
          // node-pty nennt bei posix_spawnp keinen errno; Shell, Ordner und Zeit helfen beim Nachsehen (03.12.2026).
          console.error("Glasscockpit: Start gescheitert", {
            zeit: new Date().toISOString(),
            file: plan.spawn.file,
            ...(isClaudeLike(plan.meta.kind) ? { args: plan.spawn.args } : {}),
            cwd: plan.spawn.cwd,
            fehler: spawned.error,
          });
          this.showError(classifyLoadError(spawned.error, hostPlatform(), this.deps.texts?.() ?? texts("de")).message);
          return;
        }
        created = spawned.created;
        if (spawned.created && plan.meta.kind === "codex" && this.deps.codexStarted) {
          this.deps.codexStarted(id, plan);
          transferredSignals = true;
        }
        // Graue Zeile vor der Claude-Ausgabe (die PTY liefert ihre Daten erst später).
        if (plan.notice) this.pane.write(grayLine(plan.notice));
      } finally {
        // Der reservierte Limit-Platz ist ab jetzt durch die laufende PTY gedeckt (oder der Start ist gescheitert).
        if (plan.ok) {
          try {
            if (plan.afterSpawn) await plan.afterSpawn(created);
          } finally {
            if (!transferredSignals) plan.codexSignals?.close();
            plan.release();
          }
        }
      }
    }

    const pane = this.pane;
    const handle = manager.handle(id);
    if (!pane || !handle || this.sessionId !== id) return;
    this.handle = handle;
    this.setTitle(manager.meta(id)?.title ?? null);

    let replay = true;
    this.unsubscribe.push(
      handle.attach((chunk) => {
        if (replay) {
          this.replayChars = chunk.length;
          // attach liefert das Replay als ersten, synchronen Aufruf. xterm parst asynchron und
          // der Rückruf kommt erst nach dem Parsen; danach zählen Signale wieder.
          this.attentionArmed = false;
          pane.write(chunk, () => {
            if (this.pane === pane && this.handle === handle) this.attentionArmed = true;
          });
          return;
        }
        this.viewChunks++;
        pane.write(chunk);
      }),
      handle.onExit((exitCode) => pane.write(sessionEndedLine(exitCode, this.t))),
      pane.onInput((input) => {
        handle.write(input);
        this.deps.autoHandoff?.userInput(id, input);
      }),
    );
    replay = false;

    // Danach sofort die Maße dieser Pane: Beim Resize gewinnt der letzte Aufrufer.
    pane.fit();
    const size = pane.fittedSize();
    if (size) handle.resize(size.cols, size.rows);
    // Abend 54: Ein Tab, der im Hintergrund startet (automatische Übergabe), nimmt dem Nutzer nicht den Fokus.
    if (this.app.workspace.activeLeaf === this.leaf) pane.focus();

    const kind = manager.meta(id)?.kind;
    // OSC 777 ist Claudes Signaltransport. Codex-Signale kommen über die Signaldatei.
    if (hasSignals(kind) && isClaudeLike(kind)) {
      // Fremde OSC 777 (ohne cockpit:) gibt false zurück, xterm verarbeitet sie weiter.
      this.unsubscribe.push(
        pane.onOsc(ATTENTION_OSC, (data) => {
          const parsed = parseSignal(data);
          if (!parsed) return false;
          // Alte Signale aus dem Replay verschlucken, ohne Wirkung.
          if (this.attentionArmed) this.onSignal(parsed);
          return true;
        }),
      );
    }
    const claudeId = this.claudeSessionId();
    if (claudeId) {
      this.reader = new TranscriptReader(claudeId, undefined, undefined, hostPlatform());
      this.readerId = claudeId;
      // Ein gemerkter Handoff steht sofort da (etwa nach „Neu starten“), nicht erst mit dem ersten Poll.
      this.renderBar([]);
      this.startPoll();
    }

    this.snapshotTimer = window.setTimeout(() => {
      this.snapshotTimer = null;
      this.early = this.takeProbe();
    }, DIAG_SNAPSHOT_MS);
  }

  /** Löst die View von ihrer Sitzung. Die Sitzung selbst beendet der Tracker nach der Schonfrist. */
  private leave(): void {
    for (const stop of this.unsubscribe.splice(0)) stop();
    this.stopPoll();
    this.reader = null;
    this.readerId = null;
    this.resetOpenTasks();
    this.barBlocks = [];
    this.bar?.clear();
    this.clearAttention();
    this.attentionArmed = false;
    if (this.snapshotTimer !== null) window.clearTimeout(this.snapshotTimer);
    this.snapshotTimer = null;
    if (this.tracked) this.deps.tracker.close(this.tracked);
    this.tracked = null;
    this.handle = null;
    this.title = null;
    this.viewChunks = 0;
    this.replayChars = 0;
    this.early = null;
  }

  /** Von außen ausgelöste Aufmerksamkeit (Diff-Ansicht, Abend 17): wirkt wie das Hook-Signal derselben Art, mit allen Einstellungen. */
  signalAttention(signal: AttentionSignal): void {
    if (this.sessionId && isClaudeLike(this.deps.record(this.sessionId)?.kind)) this.onAttention(signal);
  }

  codexAttention(signal: AttentionSignal | "idle"): void {
    if (signal === "idle") this.clearAttention();
    else this.onAttention(signal);
  }

  /** Signal aus dem PTY-Strom: busy nur merken, done/question benachrichtigen, session wechselt die Claude-ID. */
  private onSignal(parsed: NonNullable<ReturnType<typeof parseSignal>>): void {
    if (parsed.kind === "session") {
      this.adoptClaudeId(parsed.id);
    } else if (parsed.signal === "busy") {
      if (this.sessionId !== null) this.deps.activity.record(this.sessionId, "busy");
    } else {
      this.onAttention(parsed.signal);
    }
  }

  /** Nach /clear oder /resume: neue Claude-ID speichern. Titel und Leser ziehen über onRecordChange nach (alle Views der Sitzung). */
  private adoptClaudeId(signaled: string): void {
    const id = this.sessionId;
    const record = id ? this.deps.record(id) : null;
    if (!id || !record) return;
    const next = claudeIdChange(claudeIdOf(record), signaled);
    if (next === null) return;
    const result = this.deps.adoptClaudeId(id, next);
    if (!result.ok) console.warn(`Glasscockpit: Sitzungswechsel nicht übernommen (${result.reason})`);
  }

  /**
   * Der Leser folgt der Claude-ID des Eintrags: andere ID, neuer Leser, alte Codeblöcke weg, sofort neu lesen. Der feste
   * Handoff-Knopf bleibt (er hängt an der Cockpit-id), bis das neue Transkript einen neueren Block liefert.
   */
  private syncReader(): void {
    if (!this.reader) return;
    const next = this.claudeSessionId();
    if (!next || next === this.readerId) return;
    this.reader = new TranscriptReader(next, undefined, undefined, hostPlatform());
    this.readerId = next;
    this.resetOpenTasks();
    this.renderBar([]);
    this.startPoll();
  }

  /**
   * Hook-Signal von Claude (Abend 28, Stille Zwischenstände): Ein Antwortende (done) prüft vorher, ob noch Hintergrundaufgaben
   * laufen; nur dann bleibt es still. Eine Frage und alles ohne Leser oder mit ausgeschaltetem Schalter geht direkt durch.
   */
  private onAttention(signal: AttentionSignal): void {
    if (signal === "done" && this.deps.settings().quietWhileAgents && this.reader) {
      void this.doneAfterCheck();
      return;
    }
    this.notifyAttention(signal);
  }

  /**
   * Antwortende prüfen: Transkript frisch lesen, Aufgaben zählen. Laufen noch welche, meldet es nichts (kein Telegram, kein Ton,
   * kein Banner, keine Markierung); die Lampe bleibt auf „arbeitet“. Ein Lesefehler oder ein Sitzungswechsel während des Lesens
   * melden wie bisher: im Zweifel melden statt verschlucken. Telegram gibt es nur in notifyAttention.
   */
  private async doneAfterCheck(): Promise<void> {
    const reader = this.reader;
    let quiet = false;
    try {
      if (reader) {
        const result = await reader.read(true, this.deps.settings().handoffPrefix);
        // Sitzung kann während des Lesens gewechselt haben.
        if (this.reader === reader) {
          this.applyResult(result);
          this.updateOpenTasks();
          quiet = doneIsQuiet("done", this.deps.settings().quietWhileAgents, this.openTasks);
        }
      }
    } catch (fehler) {
      console.error("Glasscockpit: Transkript nicht lesbar, das Antwortende wird gemeldet", fehler);
    }
    if (quiet) {
      if (this.sessionId !== null) this.deps.activity.record(this.sessionId, "busy");
      return;
    }
    this.notifyAttention("done");
  }

  /** Meldung an den Nutzer: Telegram, Markierung am Tab und, wenn der Tab verdeckt ist, Ton und Banner. */
  private notifyAttention(signal: AttentionSignal): void {
    // Automatische Übergabe (Abend 54): nur echtes Antwortende, also erst nach der Stille-Prüfung; entdoppelt im Host.
    if (signal === "done" && this.sessionId !== null) this.deps.autoHandoff?.done(this.sessionId);
    if (this.sessionId !== null && repeatsQuestion(this.deps.activity.lastSignal(this.sessionId), signal)) return;
    const s = this.deps.settings();
    const r = react({
      active: this.app.workspace.getActiveViewOfType(TerminalView) === this,
      shown: this.contentEl.isShown(),
      windowFocused: this.contentEl.doc.hasFocus(),
    });
    if (this.sessionId !== null) {
      this.deps.activity.record(this.sessionId, signal);
      // Wer draufschaut, hat es schon gesehen.
      if (!r.mark) this.deps.activity.markSeen(this.sessionId);
      this.deps.telegram(this.sessionId, signal);
    }
    if (signal === "done" ? !s.notifyOnDone : !s.notifyOnQuestion) return;
    if (r.mark && s.markTab) this.setAttention(signal);
    if (r.alert && this.sessionId !== null && this.deps.alertGate(this.sessionId)) {
      if (s.alertSound) playSound(effectiveSoundFile(hostPlatform(), s.soundFile, process.env.SystemRoot ?? ""), hostPlatform());
      if (s.alertBanner) {
        const id = this.sessionId;
        const name = (id ? this.deps.record(id)?.name : null) ?? this.title ?? "Claude";
        showBanner(this.contentEl.win, id, "Glasscockpit", bannerText(name, signal, this.t), () => this.bringToFront(), s.bannerSeconds);
      }
    }
  }

  private setAttention(signal: AttentionSignal): void {
    this.attention = signal;
    this.applyAttentionClass();
    this.refreshTitle();
  }

  private clearAttention(): void {
    // Wo die Markierung fällt, gilt die Sitzung als angesehen (auch wenn die Markierung aus ist).
    if (this.sessionId !== null) this.deps.activity.markSeen(this.sessionId);
    if (this.attention === null) return;
    this.attention = null;
    this.applyAttentionClass();
    this.refreshTitle();
  }

  /** Klasse am Tab-Kopf (undokumentiertes Feld, nur mit Existenzprüfung). */
  private applyAttentionClass(): void {
    const el = (this.leaf as LeafInternals).tabHeaderEl;
    if (!el) return;
    el.toggleClass(`${CSS_PREFIX}attention`, this.attention === "done");
    el.toggleClass(`${CSS_PREFIX}attention-question`, this.attention === "question");
  }

  /** Banner-Klick: Fenster nach vorn, Tab sichtbar und aktiv. Ob macOS mitzieht, zeigt die Abnahme. */
  bringToFront(): void {
    this.contentEl.win.focus();
    void this.app.workspace.revealLeaf(this.leaf);
    this.app.workspace.setActiveLeaf(this.leaf, { focus: true });
  }

  /** Fokus-Listener am aktuellen Fenster des Containers; zieht beim Pop-out um. */
  private bindWindowFocus(): void {
    const win = this.contentEl.win;
    if (win === this.focusWin) return;
    this.unbindWindowFocus();
    win.addEventListener("focus", this.onWindowFocus);
    this.focusWin = win;
  }

  private unbindWindowFocus(): void {
    this.focusWin?.removeEventListener("focus", this.onWindowFocus);
    this.focusWin = null;
  }

  private setTitle(title: string | null): void {
    this.title = title;
    this.refreshTitle();
  }

  /**
   * Setzt Tab-Titel, Kopfzeile und Tooltip am Tab neu. Die Obsidian-Interna (updateHeader, titleEl,
   * tabHeaderEl) stehen nicht in obsidian.d.ts, deshalb nur mit Existenzprüfung.
   */
  private refreshTitle(): void {
    const leaf = this.leaf as LeafInternals;
    leaf.updateHeader?.();
    const id = this.sessionId;
    const record = id ? this.deps.record(id) : null;
    const full = id && record ? `${sessionTabTitle(record)} · ${shortPath(record.cwd, this.deps.home, hostPlatform())}` : this.getDisplayText();
    (this as { titleEl?: HTMLElement }).titleEl?.setText(full);
    leaf.tabHeaderEl?.setAttr("aria-label", full);
  }

  private takeProbe(): PaneProbe | null {
    const probe = this.pane?.probe();
    return probe ? { viewChunks: this.viewChunks, replayChars: this.replayChars, ...probe } : null;
  }

  private showError(message: string): void {
    this.pane?.write(redTerminalText(message));
    new Notice(`Glasscockpit: ${message.split("\n")[0]}`, 10000);
  }
}
