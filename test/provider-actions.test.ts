import { afterEach, describe, expect, it, vi } from "vitest";
import { texts } from "../src/core/i18n";
import type { HandoffCheck } from "../src/core/handoff-check";
import { providerFor } from "../src/core/providers";
import { SessionManager } from "../src/core/session-manager";
import { SEND_ENTER_DELAY_MS } from "../src/core/constants";
import { AutoHandoffHost, type AutoHandoffDeps } from "../src/host/auto-handoff";
import { runProviderAction, type ProviderActionDeps } from "../src/host/provider-actions";
import { TerminalView, type TerminalDeps } from "../src/host/terminal-view";
import { fakeFactory, spec } from "./helpers/fakes";

const notice = vi.hoisted(() => vi.fn());
vi.mock("obsidian", () => ({ ItemView: class {}, Modal: class {}, Notice: notice }));
vi.mock("../src/host/terminal-pane", () => ({}));
const dialog = vi.hoisted(() => ({ answer: undefined as ((yes?: boolean) => void) | undefined, title: "" }));
vi.mock("../src/host/file-viewer-modal", () => ({
  ChoiceModal: class {
    constructor(_app: unknown, title: (t: ReturnType<typeof texts>) => string, _message: unknown, choices: { action(): void }[]) {
      dialog.title = title(texts("de"));
      dialog.answer = yes => {
        this.onClose();
        if (yes !== undefined) choices[yes ? 1 : 0].action();
      };
    }
    open() {}
    onClose() {}
  },
}));

const red: HandoffCheck = { tone: "red", gaps: ["Git"], lines: [], tooltip: "" };
function rig(kind: "claude" | "codex") {
  const insert = vi.fn();
  const submit = vi.fn(() => true);
  const deps: ProviderActionDeps = {
    provider: providerFor(kind)!, current: () => true, clean: () => true,
    revision: () => r.revision, questionOpen: () => false, handoffAvailable: () => true,
    checkEnabled: () => true, check: async () => ({ tone: "green", gaps: [], lines: [], tooltip: "" }),
    confirm: async () => true, insert, submit, texts: () => texts("de"),
  };
  const r = { deps, insert, submit, revision: 0 };
  return r;
}

describe("Aktionen der angeklickten Sitzung", () => {
  it.each([["claude", "/clear "], ["codex", "/new "]] as const)(
    "%s fügt ein und sendet nicht ab", async (kind, command) => {
      const r = rig(kind);
      expect(await runProviderAction("reset", r.deps)).toBe("inserted");
      expect(r.insert).toHaveBeenCalledExactlyOnceWith(command);
      expect(r.submit).not.toHaveBeenCalled();
    },
  );

  it("fordert die bestehende Übergabe im eigenen Tab an", async () => {
    const r = rig("codex");
    expect(await runProviderAction("handoff", r.deps)).toBe("sent");
    expect(r.submit).toHaveBeenCalledExactlyOnceWith(texts("de")["provider.requestHandoff"]);
    expect(r.insert).not.toHaveBeenCalled();
  });

  it("liest die Sprache beim Aufruf und erkennt gescheitertes Senden", async () => {
    const r = rig("claude");
    r.deps.texts = () => texts("en");
    r.submit.mockReturnValue(false);
    expect(await runProviderAction("handoff", r.deps)).toBe("blocked");
    expect(r.submit).toHaveBeenCalledExactlyOnceWith("Continue this task in a new chat.");
  });

  it("lässt einen während der Rückfrage begonnenen Entwurf stehen", async () => {
    const r = rig("claude");
    r.deps.check = async () => red;
    r.deps.confirm = async () => { r.revision++; return true; };
    expect(await runProviderAction("reset", r.deps)).toBe("blocked");
    expect(r.insert).not.toHaveBeenCalled();
  });

  it.each(["clean", "questionOpen", "current"] as const)("sperrt beide Aktionen bei ungültigem %s", async key => {
    const r = rig("codex");
    r.deps[key] = () => key === "questionOpen";
    r.deps.check = vi.fn(r.deps.check);
    expect(await runProviderAction("reset", r.deps)).toBe("blocked");
    expect(await runProviderAction("handoff", r.deps)).toBe("blocked");
    expect(r.deps.check).not.toHaveBeenCalled();
    expect(r.insert).not.toHaveBeenCalled();
    expect(r.submit).not.toHaveBeenCalled();
  });

  it("sperrt die Übergabe ohne Kanal oder Fähigkeit, erlaubt weiter das Einfügen", async () => {
    const r = rig("claude");
    r.deps.handoffAvailable = () => false;
    expect(await runProviderAction("handoff", r.deps)).toBe("blocked");
    r.deps.handoffAvailable = () => true;
    r.deps.provider = providerFor("agent")!;
    expect(await runProviderAction("handoff", r.deps)).toBe("blocked");
    expect(r.submit).not.toHaveBeenCalled();
    expect(await runProviderAction("reset", r.deps)).toBe("inserted");
  });

  it("fragt nach einem Bindungswechsel während der Prüfung nicht mehr", async () => {
    const r = rig("claude");
    r.deps.confirm = vi.fn(async () => true);
    r.deps.check = async () => { r.deps.current = () => false; return red; };
    expect(await runProviderAction("reset", r.deps)).toBe("blocked");
    expect(r.deps.confirm).not.toHaveBeenCalled();
    expect(r.insert).not.toHaveBeenCalled();
  });

  it("verwirft weitere Klicks bis zur Entscheidung, auch bei abgeschaltetem Check", async () => {
    const r = rig("codex");
    let cancel!: () => void;
    r.deps.check = async () => red;
    r.deps.confirm = vi.fn(() => new Promise<boolean>(resolve => { cancel = () => resolve(false); }));
    const first = runProviderAction("reset", r.deps);
    const second = runProviderAction("reset", r.deps);
    await vi.waitFor(() => expect(r.deps.confirm).toHaveBeenCalledExactlyOnceWith(["Git"]));
    r.deps.checkEnabled = () => false;
    expect(await runProviderAction("handoff", r.deps)).toBe("blocked");
    expect(await runProviderAction("reset", r.deps)).toBe("blocked");
    cancel();
    expect(await first).toBe("cancelled");
    expect(await second).toBe("blocked");
    expect(r.insert).not.toHaveBeenCalled();
    expect(r.submit).not.toHaveBeenCalled();
    expect(await runProviderAction("reset", r.deps)).toBe("inserted");
    expect(r.insert).toHaveBeenCalledExactlyOnceWith("/new ");
  });
});

function split(kind: "claude" | "codex" = "codex") {
  vi.useFakeTimers();
  const factory = fakeFactory();
  const manager = new SessionManager(factory.create);
  const id = "eigene";
  manager.spawn(spec(id));
  manager.spawn(spec("andere"));
  const host = new AutoHandoffHost({} as AutoHandoffDeps);
  const record = { id, kind, codexSessionId: "11111111-2222-4333-8444-555555555555" };
  const deps = {
    texts: () => texts("de"),
    manager, autoHandoff: host, record: () => record, activity: { lastSignal: () => undefined },
    handoffAvailable: () => true, settings: () => ({ checkBeforeClear: true }),
    handoffCheck: vi.fn(async (): Promise<HandoffCheck | null> => null),
  };
  const view = new TerminalView({} as never, deps as unknown as TerminalDeps);
  const binding = { sessionId: id, handle: manager.handle(id), pane: { focus: vi.fn() } };
  Object.assign(view, binding);
  return { view, host, id, manager, record, deps, pty: factory.created[0], others: factory.created };
}

describe("TerminalView mit echten Sitzungsgriffen und künstlichen PTYs", () => {
  afterEach(() => { dialog.answer = undefined; notice.mockClear(); vi.useRealTimers(); });

  it.each(["\x1b", "\x1b[Z", "\x03"])("fügt Clear nach %j ohne Hinweis ein", async taste => {
    const r = split("claude");
    if (taste === "\x03") r.host.userInput(r.id, "Entwurf");
    const revision = r.host.inputRevision(r.id);
    r.host.userInput(r.id, taste);
    expect(r.host.inputRevision(r.id)).toBe(revision + 1);
    expect(await r.view.providerAction("reset")).toBe("inserted");
    expect(r.pty.written).toEqual(["/clear "]);
    expect(notice).not.toHaveBeenCalled();
  });

  it.each([
    ["claude", "reset", "de", "Leere die Eingabezeile oder sende den Entwurf ab."],
    ["codex", "reset", "en", "Clear the input line or send your draft."],
    ["codex", "handoff", "de", "Leere die Eingabezeile oder sende den Entwurf ab."],
  ] as const)("erklärt die Sperre nach Pfeil hoch bei %s %s", async (kind, action, language, message) => {
    const r = split(kind);
    r.deps.texts = () => texts(language);
    r.host.userInput(r.id, "\x1b[A");
    expect(await r.view.providerAction(action)).toBe("blocked");
    expect(notice).toHaveBeenCalledExactlyOnceWith(message);
    expect(r.pty.written).toEqual([]);
  });

  it("meldet eine offene Rückfrage bei der Übergabe auf Englisch", async () => {
    const r = split();
    r.deps.texts = () => texts("en");
    Object.assign(r.deps.activity, { lastSignal: () => "question" });
    expect(await r.view.providerAction("handoff")).toBe("blocked");
    expect(notice).toHaveBeenCalledExactlyOnceWith("Answer the pending question first.");
    expect(r.pty.written).toEqual([]);
  });

  it("meldet den während der Prüfung begonnenen Entwurf und lässt ihn stehen", async () => {
    const r = split();
    const result = r.view.providerAction("reset");
    r.host.userInput(r.id, "Entwurf");
    expect(await result).toBe("blocked");
    expect(notice).toHaveBeenCalledExactlyOnceWith("Leere die Eingabezeile oder sende den Entwurf ab.");
    expect(r.pty.written).toEqual([]);
  });

  it.each(["Esc", "Abbruch", "Zustimmung", "Eingabe", "Frage", "Handle"])("Dialog in der View mit %s", async change => {
    const r = split();
    r.deps.handoffCheck.mockResolvedValue(red);
    const first = r.view.providerAction("reset");
    await vi.advanceTimersByTimeAsync(0);
    expect(dialog.answer).toBeDefined();
    expect(dialog.title).toContain("/new");
    expect(await r.view.providerAction("handoff")).toBe("blocked");
    if (change === "Eingabe") r.host.userInput(r.id, "weiter\r");
    if (change === "Frage") Object.assign(r.deps.activity, { lastSignal: () => "question" });
    if (change === "Handle") Object.assign(r.view, { handle: r.manager.handle(r.id) });
    const cancelled = change === "Esc" || change === "Abbruch";
    dialog.answer!(change === "Esc" ? undefined : !cancelled);
    expect(await first).toBe(cancelled ? "cancelled" : change === "Zustimmung" ? "inserted" : "blocked");
    if (change === "Frage") expect(notice).toHaveBeenCalledExactlyOnceWith("Beantworte zuerst die offene Rückfrage.");
    else expect(notice).not.toHaveBeenCalled();
    expect(r.pty.written).toEqual(change === "Zustimmung" ? ["/new "] : []);
    if (cancelled) {
      r.deps.handoffCheck.mockResolvedValue(null);
      expect(await r.view.providerAction("reset")).toBe("inserted");
    }
  });

  it("schreibt nur in die eigene PTY und meldet das Absenden erst nach Enter", async () => {
    const r = split();
    await r.view.providerAction("handoff");
    expect(r.pty.written).toEqual(["Setze diesen Auftrag in einem neuen Chat fort."]);
    expect(r.host.inputClean(r.id)).toBe(false);
    await r.view.providerAction("handoff");
    r.host.userInput(r.id, "\x1b[12;40R");
    vi.advanceTimersByTime(SEND_ENTER_DELAY_MS);
    expect(r.pty.written).toEqual(["Setze diesen Auftrag in einem neuen Chat fort.", "\r"]);
    expect(r.others[1].written).toEqual([]);
    expect(r.host.inputClean(r.id)).toBe(true);
    expect(r.host.inputRevision(r.id)).toBe(2);
  });

  it.each(["Entwurf", "Absenden", "Rückfrage", "Kanal", "Handle", "Gespräch", "PTY"])("kein spätes Enter nach Änderung von %s", async change => {
    const r = split();
    await r.view.providerAction("handoff");
    if (change === "Entwurf") r.host.userInput(r.id, "\x1b[200~a\nb\x1b[201~");
    if (change === "Absenden") r.host.userInput(r.id, "\r");
    if (change === "Rückfrage") Object.assign(r.deps.activity, { lastSignal: () => "question" });
    if (change === "Kanal") r.deps.handoffAvailable = () => false;
    if (change === "Handle") Object.assign(r.view, { handle: r.manager.handle(r.id) });
    if (change === "Gespräch") r.record.codexSessionId = "22222222-2222-4333-8444-555555555555";
    if (change === "PTY") { void r.manager.kill(r.id); r.manager.spawn(spec(r.id)); }
    vi.advanceTimersByTime(SEND_ENTER_DELAY_MS);
    expect(r.others.flatMap(p => p.written)).toEqual(["Setze diesen Auftrag in einem neuen Chat fort."]);
  });

  it("verwirft Neu nach PTY-Ersatz unter gleicher Sitzungs-ID während der Prüfung", async () => {
    const r = split();
    const result = r.view.providerAction("reset");
    void r.manager.kill(r.id);
    r.manager.spawn(spec(r.id));
    expect(await result).toBe("blocked");
    expect(r.deps.handoffCheck).toHaveBeenCalledExactlyOnceWith(r.id);
    expect(r.others.flatMap(p => p.written)).toEqual([]);
    expect(r.host.inputRevision(r.id)).toBe(0);
  });

  it("sperrt Übergabe und Neu für weitere Klicks desselben Splits während des Checks", async () => {
    const r = split();
    const first = r.view.providerAction("reset");
    const second = r.view.providerAction("handoff");
    expect(await first).toBe("inserted");
    expect(await second).toBe("blocked");
    expect(notice).not.toHaveBeenCalled();
    vi.advanceTimersByTime(SEND_ENTER_DELAY_MS);
    expect(r.pty.written).toEqual(["/new "]);
    expect(r.host.inputClean(r.id)).toBe(false);
  });

  it("auch ein zweiter Split derselben PTY überholt die laufende Prüfung nicht", async () => {
    const r = split();
    const other = new TerminalView({} as never, r.deps as unknown as TerminalDeps);
    Object.assign(other, { sessionId: r.id, handle: r.manager.handle(r.id), pane: { focus: vi.fn() } });
    const first = r.view.providerAction("reset");
    const second = other.providerAction("handoff");
    expect(await Promise.all([first, second])).toEqual(["inserted", "blocked"]);
    expect(r.pty.written).toEqual(["/new "]);
  });
});
