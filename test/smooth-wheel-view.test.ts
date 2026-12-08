import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type CockpitSettings as Settings } from "../src/core/settings";
import type { SessionMeta } from "../src/core/session-manager";
import type { TerminalDeps } from "../src/host/terminal-view";

// Weich scrollen (Nachtrag 43f): Verhalten der Entscheidung `enabled` und des Tempos, die die echte TerminalView der Pane gibt.
// Die Pane ist eine Attrappe (Aufbau wie in terminal-drop.test.ts) und merkt sich das source von attachSmoothWheel.

const { sources, oscHandlers } = vi.hoisted(() => ({
  sources: [] as Array<{ enabled(): boolean; tuning(): { speed: number; maxPerFrame: number } }>,
  // Nachtrag 44f: was die View der Pane für OSC-8-Links gibt.
  oscHandlers: [] as Array<(event: MouseEvent, uri: string) => void>,
}));

vi.mock("obsidian", () => ({
  ItemView: class {
    leaf: { app: unknown };
    app: unknown;
    contentEl = {
      empty() {},
      addClass() {},
      createDiv: () => ({}),
      onWindowMigrated: () => () => {},
      win: { addEventListener() {}, removeEventListener() {} },
    };
    constructor(leaf: { app: unknown }) {
      this.leaf = leaf;
      this.app = leaf.app;
    }
    registerEvent() {}
    registerDomEvent() {}
  },
  Notice: class {},
  Modal: class {},
}));
vi.mock("../src/host/attention-alert", () => ({ playSound: vi.fn(), showBanner: vi.fn() }));
vi.mock("../src/host/code-block-bar", () => ({ CodeBlockBar: class {}, copyCodeBlock: vi.fn() }));
vi.mock("../src/host/terminal-pane", () => ({
  TerminalPane: class {
    registerLinkProvider() {
      return () => {};
    }
    attachSmoothWheel(source: (typeof sources)[number]) {
      sources.push(source);
      return () => {};
    }
    setOscLinkHandler(handler: (typeof oscHandlers)[number]) {
      oscHandlers.push(handler);
    }
  },
}));
vi.mock("../src/host/file-links", () => ({ FileLinkProvider: class {}, UrlLinkProvider: class {} }));
vi.mock("../src/host/file-viewer-fs", () => ({ isDirSync: () => false, isFileSync: () => false }));
vi.mock("../src/host/rename-modal", () => ({ RenameModal: class {} }));

const { TerminalView } = await import("../src/host/terminal-view");

beforeEach(() => {
  sources.length = 0;
  oscHandlers.length = 0;
  vi.spyOn(console, "debug").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

async function aufbau(opts: { settings: Partial<Settings>; meta: SessionMeta | null; session?: boolean }) {
  let aktuell: Settings = { ...DEFAULT_SETTINGS, ...opts.settings };
  const app = { metadataCache: {}, workspace: { on: () => ({}), getActiveViewOfType: () => null } };
  const leaf = { app, updateHeader: vi.fn(), tabHeaderEl: { setAttr: vi.fn() } };
  const deps = {
    settings: () => aktuell,
    vaultBase: () => "/v",
    home: "/h",
    record: () => null,
    manager: { meta: () => opts.meta },
    onSettingsChange: () => () => {},
    onRecordChange: () => () => {},
  };
  const view = new TerminalView(leaf as never, deps as unknown as TerminalDeps);
  await view.onOpen();
  if (opts.session !== false) (view as unknown as { sessionId: string }).sessionId = "sitzung-1";
  expect(sources).toHaveLength(1);
  return { source: sources[0], setze: (patch: Partial<Settings>) => { aktuell = { ...aktuell, ...patch }; } };
}

const NEU: SessionMeta = { kind: "claude", title: "t", smoothScroll: true };

describe("TerminalView: Übernahme des Scrollens (43f)", () => {
  it("(a) an, Meta mit smoothScroll, Sitzung gesetzt: enabled true, Tempo aus den Einstellungen", async () => {
    const { source } = await aufbau({ settings: { smoothScroll: true, scrollSpeed: 2.5, scrollMaxPerFrame: 7 }, meta: NEU });
    expect(source.enabled()).toBe(true);
    expect(source.tuning()).toEqual({ speed: 2.5, maxPerFrame: 7 });
  });

  it("(b) Einstellung aus: false", async () => {
    const { source } = await aufbau({ settings: { smoothScroll: false }, meta: NEU });
    expect(source.enabled()).toBe(false);
  });

  it("(c) Sitzung ohne smoothScroll im Meta (lief vor dem Einschalten): false", async () => {
    const { source } = await aufbau({ settings: { smoothScroll: true }, meta: { kind: "claude", title: "t" } });
    expect(source.enabled()).toBe(false);
  });

  it("(d) keine Sitzung: false", async () => {
    const { source } = await aufbau({ settings: { smoothScroll: true }, meta: NEU, session: false });
    expect(source.enabled()).toBe(false);
  });

  it("(e) Einstellung zwischen zwei Aufrufen ausgeschaltet: erst true, dann false (je Ereignis frisch)", async () => {
    const { source, setze } = await aufbau({ settings: { smoothScroll: true }, meta: NEU });
    expect(source.enabled()).toBe(true);
    setze({ smoothScroll: false });
    expect(source.enabled()).toBe(false);
  });
});

// Nachtrag 44f: Claude Code schickt Markdown-Links als OSC-8-Hyperlinks. Ohne eigenen linkHandler fragte xterm per confirm und
// rief window.open() ohne Adresse, in Obsidian null (gemessen 24.11.2026): nach „OK“ passierte nichts.
describe("TerminalView: OSC-8-Links (44f)", () => {
  const url = "https://github.com/nyko073006/glasscockpit/releases/tag/0.4.1";
  const mod = process.platform === "win32" ? { ctrlKey: true } : { metaKey: true };
  const klick = (k: Partial<MouseEvent> = {}) =>
    ({ button: 0, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, preventDefault: vi.fn(), ...k }) as unknown as MouseEvent;

  async function handler(settings: Partial<Settings>) {
    const open = vi.fn();
    vi.stubGlobal("window", { open });
    const { setze } = await aufbau({ settings, meta: NEU });
    expect(oscHandlers).toHaveLength(1);
    return { activate: oscHandlers[0], open, setze };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("(a) Cmd+Klick (Windows Ctrl+Klick) auf https öffnet die Adresse im Browser, ohne Rückfrage", async () => {
    const { activate, open } = await handler({ webLinks: true });
    const event = klick(mod);
    activate(event, url);
    expect(open).toHaveBeenCalledExactlyOnceWith(url, "_blank");
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it("(b) einfacher Klick öffnet nichts (markiert weiter Text)", async () => {
    const { activate, open } = await handler({ webLinks: true });
    activate(klick(), url);
    expect(open).not.toHaveBeenCalled();
  });

  it("(c) Einstellung „Weblinks“ aus oder zwischendurch ausgeschaltet: nichts", async () => {
    const { activate, open, setze } = await handler({ webLinks: true });
    setze({ webLinks: false });
    activate(klick(mod), url);
    expect(open).not.toHaveBeenCalled();
  });

  it("(d) Gegentest: file- und javascript-Adressen öffnen auch mit Taste nichts", async () => {
    const { activate, open } = await handler({ webLinks: true });
    activate(klick(mod), "file:///etc/passwd");
    activate(klick(mod), "javascript:alert(1)");
    expect(open).not.toHaveBeenCalled();
  });
});
