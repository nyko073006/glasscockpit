import { Window } from "happy-dom";
import { vi } from "vitest";
import { emptyStatus, type ProviderStatus } from "../../src/core/provider-status";
import type { SessionRecord } from "../../src/core/session-model";
import { DEFAULT_SETTINGS } from "../../src/core/settings";
import { TerminalView, type TerminalDeps } from "../../src/host/terminal-view";

const document = new Window().document as unknown as Document;
const platform = vi.hoisted(() => ({ value: "darwin" }));
export { platform };
vi.mock("../../src/host/host-platform", () => ({ hostPlatform: () => platform.value }));
vi.mock("obsidian", () => ({
  ItemView: class {
    leaf: { app: unknown; content: HTMLElement };
    app: unknown;
    contentEl: HTMLElement;
    constructor(leaf: { app: unknown; content: HTMLElement }) {
      this.leaf = leaf;
      this.app = leaf.app;
      this.contentEl = leaf.content;
    }
    registerEvent() {}
    registerDomEvent() {}
    async setState() {}
  },
  Notice: class {}, Modal: class {},
}));
vi.mock("../../src/host/code-block-bar", () => ({ CodeBlockBar: class { set() {} clear() {} remove() {} } }));
vi.mock("../../src/host/transcript-reader", () => ({
  TranscriptReader: class {
    async read() { return { changed: false }; }
    openTasks() { return 0; }
  },
}));
vi.mock("../../src/host/attention-alert", () => ({}));
vi.mock("../../src/host/file-viewer-modal", () => ({ ChoiceModal: class {} }));
vi.mock("../../src/host/terminal-pane", () => ({
  TerminalPane: class {
    registerLinkProvider() {}
    setOscLinkHandler() {}
    attachSmoothWheel() {}
    onInput() { return () => {}; }
    onOsc() { return () => {}; }
    setInsetTarget = vi.fn();
    fit = vi.fn();
    focus() {}
    fittedSize() { return null; }
    applyOptions() {}
    updateInset() {}
    write = vi.fn();
    dispose() {}
  },
}));

export function fakeWindow() {
  const timers = new Map<number, () => void>();
  let seq = 0;
  return {
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
    setInterval: vi.fn((cb: () => void, _ms: number) => { timers.set(++seq, cb); return seq; }),
    clearInterval: vi.fn((id: number) => timers.delete(id)),
    tick: () => { for (const cb of timers.values()) cb(); },
    timers,
  };
}

export const uuidA = "12345678-1111-2222-3333-0123456789ab";
export const uuidB = "12345678-1111-2222-3333-0123456789ac";

export async function viewRig(kind: SessionRecord["kind"] = "codex", enabled = true) {
  const win = fakeWindow();
  let migrate!: () => void;
  let settingsChanged!: () => void;
  let recordChanged!: (id: string) => void;
  const content = Object.assign(document.createElement("div"), {
    win, empty() {}, addClass() {},
    createDiv: ({ cls }: { cls: string }) => {
      const el = document.createElement("div");
      el.className = cls;
      content.append(el);
      return el;
    },
    onWindowMigrated: (cb: () => void) => { migrate = cb; return vi.fn(); },
  });
  const settings = { ...DEFAULT_SETTINGS, providerFooter: enabled };
  const record: SessionRecord = { kind, id: "tab", ...(kind === "codex" ? { codexSessionId: uuidA } : { claudeSessionId: uuidA }), name: "Tab", cwd: "/test", createdAt: "" };
  const handle = { write: vi.fn(), isCurrent: () => true, attach: () => vi.fn(), onExit: () => vi.fn() };
  const read = vi.fn(async (r: SessionRecord): Promise<ProviderStatus> => emptyStatus(r.codexSessionId ?? null));
  const spawn = vi.fn(() => ({ ok: true, created: true }));
  const deps = {
    settings: () => settings, statuslineWarningOn: vi.fn(() => settings.statuslineWarning), home: ".", record: () => record,
    onSettingsChange: (cb: () => void) => { settingsChanged = cb; return vi.fn(); },
    onRecordChange: (cb: (id: string) => void) => { recordChanged = cb; return vi.fn(); },
    manager: { has: () => spawn.mock.calls.length > 0, spawn, handle: () => handle, meta: () => ({ kind }) },
    tracker: { open: vi.fn(), close: vi.fn() }, ptyFactory: { prepare: async () => ({ ok: true }) },
    plan: async () => ({ ok: true, meta: { kind }, spawn: {}, release: vi.fn() }),
    handoffs: { get: () => null },
    activity: { markSeen: vi.fn(), lastSignal: () => "question" },
    showHelp: vi.fn(), handoffAvailable: vi.fn(() => false), codexSignalsAvailable: vi.fn(() => false),
    providerStatus: { read, retain: vi.fn(() => vi.fn()) },
  };
  const leaf = { app: { workspace: { on: vi.fn() } }, content, tabHeaderEl: { setAttr() {} } };
  const view = new TerminalView(leaf as never, deps as unknown as TerminalDeps);
  await view.onOpen();
  const connect = () => view.setState({ sessionId: record.id }, {} as never);
  const pane = (view as unknown as { pane: { setInsetTarget: ReturnType<typeof vi.fn>; fit: ReturnType<typeof vi.fn> } }).pane;
  return { view, handle, pane, content, settings, deps, read, spawn, win, connect, record,
    change: () => recordChanged(record.id), refresh: () => settingsChanged(), migrate: () => migrate() };
}
