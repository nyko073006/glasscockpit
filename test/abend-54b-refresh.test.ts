import { appendFile, mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TRANSCRIPT_SETTLE_MS, TRANSCRIPT_SETTLE_STEP_MS } from "../src/core/constants";
import { DEFAULT_SETTINGS, type CockpitSettings } from "../src/core/settings";
import type { TerminalDeps } from "../src/host/terminal-view";
import { TranscriptReader } from "../src/host/transcript-reader";

// Abend 54b: TerminalView.refreshTranscript für die automatische Übergabe. Harness wie test/abend-28-terminal-view.test.ts:
// Obsidian, DOM und xterm ersetzt, die View läuft echt, teils mit echtem Leser auf einer Temp-Datei.
vi.mock("obsidian", () => ({
  ItemView: class {
    leaf: unknown;
    app = { workspace: { getActiveViewOfType: () => null } };
    contentEl = { isShown: () => false, doc: { hasFocus: () => false }, win: {} };
    constructor(leaf: unknown) {
      this.leaf = leaf;
    }
  },
  Notice: class {},
  Modal: class {},
}));
vi.mock("../src/host/attention-alert", () => ({ playSound: vi.fn(), showBanner: vi.fn() }));
vi.mock("../src/host/code-block-bar", () => ({ CodeBlockBar: class {}, copyCodeBlock: vi.fn() }));
vi.mock("../src/host/terminal-pane", () => ({ TerminalPane: class {} }));
vi.mock("../src/host/file-links", () => ({ FileLinkProvider: class {} }));
vi.mock("../src/host/file-viewer-fs", () => ({ isDirSync: () => false, isFileSync: () => false }));
vi.mock("../src/host/rename-modal", () => ({ RenameModal: class {} }));

const { TerminalView } = await import("../src/host/terminal-view");

const COCKPIT_ID = "cockpit-1";
const ID = "11111111-2222-3333-4444-555555555555";
const BLOCK = "Handoff: handoffs/x.md weiter";

interface FakeResult { changed: boolean; blocks: never[]; handoff: string | null; startedAtMs: number | null }
interface Intern {
  sessionId: string | null;
  reader: unknown;
  readerId: string | null;
  pollRun: Promise<void> | null;
  settleSleep: (ms: number) => Promise<void>;
  pollTranscript(): Promise<void>;
  refreshTranscript(doneAtMs: number): Promise<void>;
}

const antwort = (mid: string, text: string): string =>
  JSON.stringify({ type: "assistant", message: { id: mid, role: "assistant", content: [{ type: "text", text }] } });
const mitBlock = antwort("m2", "Ok.\n\n```\n" + BLOCK + "\n```\n");
const leer: FakeResult = { changed: false, blocks: [], handoff: null, startedAtMs: null };

let root: string;
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), "cockpit-abend54b-")); });
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

function aufbau(overrides: Partial<CockpitSettings> = {}) {
  const settings: CockpitSettings = { ...DEFAULT_SETTINGS, ...overrides };
  const deps = {
    settings: () => settings,
    home: "/home/beispiel",
    record: () => ({ id: COCKPIT_ID, name: "S", kind: "claude", cwd: "/tmp", createdAt: "2026-10-12T10:00:00Z", claudeSessionId: ID }),
    telegram: vi.fn(),
    activity: { record: vi.fn(), markSeen: vi.fn(), lastSignal: vi.fn(() => undefined) },
    alertGate: vi.fn(() => true),
    handoffs: { keep: vi.fn(), keepCurrent: vi.fn(), get: vi.fn(() => null) },
  };
  const leaf = { updateHeader: vi.fn(), tabHeaderEl: { toggleClass: vi.fn(), setAttr: vi.fn() } };
  const view = new TerminalView(leaf as never, deps as unknown as TerminalDeps);
  const intern = view as unknown as Intern;
  intern.sessionId = COCKPIT_ID;
  // Kein echtes Warten: jeder Schlaf rückt nur die (ggf. falsche) Uhr vor.
  const sleeps: number[] = [];
  intern.settleSleep = async (ms) => { sleeps.push(ms); if (vi.isFakeTimers()) vi.setSystemTime(Date.now() + ms); };
  return { deps, intern, sleeps };
}
const gesehen = (deps: ReturnType<typeof aufbau>["deps"]): (string | null)[] => deps.handoffs.keepCurrent.mock.calls.map((c) => c[2] as string | null);

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

/** Attrappe eines Lesers: modifiedAt liefert der Reihe nach die Werte aus `mtimes` (der letzte bleibt stehen). */
function fakeReader(mtimes: (number | null)[], read: (force: boolean) => Promise<FakeResult> = async () => ({ ...leer, changed: true, handoff: BLOCK })) {
  let i = 0;
  return {
    read: vi.fn((force: boolean) => read(force)),
    modifiedAt: vi.fn(async () => mtimes[Math.min(i++, mtimes.length - 1)]),
    openTasks: () => 0,
  };
}

describe("TranscriptReader.modifiedAt (Abend 54b)", () => {
  it("liefert die mtime der Transkriptdatei, null ohne Datei, und sucht ohne Drosselung", async () => {
    const reader = new TranscriptReader(ID, root, homedir(), "darwin");
    await mkdir(join(root, "proj"), { recursive: true });
    expect(await reader.modifiedAt()).toBeNull();
    // Datei entsteht direkt nach der ergebnislosen Suche: ohne Drosselung sofort gefunden.
    const file = join(root, "proj", `${ID}.jsonl`);
    await writeFile(file, antwort("m1", "erste") + "\n");
    expect(await reader.modifiedAt()).toBe((await stat(file)).mtimeMs);
  });
});

describe("TerminalView.refreshTranscript (Abend 54b)", () => {
  it("Kernfall: Block nach dem letzten Poll angehängt, refresh liest ihn", async () => {
    const { deps, intern } = aufbau();
    intern.reader = new TranscriptReader(ID, root, homedir(), "darwin");
    intern.readerId = ID;
    await mkdir(join(root, "proj"), { recursive: true });
    await writeFile(join(root, "proj", `${ID}.jsonl`), antwort("m1", "erste") + "\n");
    await intern.pollTranscript();
    const doneAt = Date.now() - 1_000;
    await appendFile(join(root, "proj", `${ID}.jsonl`), mitBlock + "\n");
    await intern.refreshTranscript(doneAt);
    expect(gesehen(deps).at(-1)).toBe(BLOCK);
  });

  it("neue Sitzung: Datei entsteht nach der letzten (gedrosselten) Ordnersuche, refresh sieht den Block trotzdem", async () => {
    const { deps, intern } = aufbau();
    intern.reader = new TranscriptReader(ID, root, homedir(), "darwin");
    intern.readerId = ID;
    await mkdir(join(root, "proj"), { recursive: true });
    await intern.pollTranscript();
    const doneAt = Date.now() - 1_000;
    await writeFile(join(root, "proj", `${ID}.jsonl`), mitBlock + "\n");
    await intern.refreshTranscript(doneAt);
    expect(gesehen(deps).at(-1)).toBe(BLOCK);
  });

  it("schon gelesener Stand (Stille-Prüfung beim Fertig): refresh setzt den Block trotzdem (read(true), applyResult ohne changed)", async () => {
    const { deps, intern } = aufbau();
    const reader = fakeReader([Date.now()], async (force) => ({ ...leer, changed: false, handoff: force ? BLOCK : null }));
    intern.reader = reader;
    intern.readerId = ID;
    await intern.refreshTranscript(Date.now() - 1);
    expect(reader.read).toHaveBeenCalledTimes(1);
    expect(reader.read.mock.calls[0][0]).toBe(true);
    expect(gesehen(deps)).toEqual([BLOCK]);
  });

  it("wartet, bis die mtime nicht vor dem Fertig liegt, und liest erst dann", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { deps, intern, sleeps } = aufbau();
    const doneAt = Date.now();
    const reader = fakeReader([doneAt - 500, doneAt - 500, doneAt + 100]);
    intern.reader = reader;
    intern.readerId = ID;
    await intern.refreshTranscript(doneAt);
    expect(reader.modifiedAt).toHaveBeenCalledTimes(3);
    expect(sleeps).toEqual([TRANSCRIPT_SETTLE_STEP_MS, TRANSCRIPT_SETTLE_STEP_MS]);
    expect(reader.read).toHaveBeenCalledTimes(1);
    expect(gesehen(deps)).toEqual([BLOCK]);
  });

  it("Obergrenze: bleibt die mtime alt, liest refresh nach TRANSCRIPT_SETTLE_MS trotzdem einmal", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { intern, sleeps } = aufbau();
    const doneAt = Date.now();
    const reader = fakeReader([doneAt - 500]);
    intern.reader = reader;
    intern.readerId = ID;
    await intern.refreshTranscript(doneAt);
    expect(sleeps.length).toBe(Math.ceil(TRANSCRIPT_SETTLE_MS / TRANSCRIPT_SETTLE_STEP_MS));
    expect(reader.read).toHaveBeenCalledTimes(1);
    expect(reader.read.mock.calls[0][0]).toBe(true);
  });

  it("laufender Poll: refresh wartet ihn ab und liest danach ein zweites Mal", async () => {
    const { deps, intern } = aufbau();
    const d1 = deferred<FakeResult>();
    let calls = 0;
    const reader = fakeReader([Date.now()], async () => (++calls === 1 ? d1.promise : { ...leer, changed: true, handoff: BLOCK }));
    intern.reader = reader;
    intern.readerId = ID;
    const poll = intern.pollTranscript();
    let fertig = false;
    const r = intern.refreshTranscript(Date.now() - 1).then(() => { fertig = true; });
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(reader.read).toHaveBeenCalledTimes(1);
    expect(fertig).toBe(false);
    d1.resolve(leer);
    await poll;
    await r;
    expect(reader.read).toHaveBeenCalledTimes(2);
    expect(gesehen(deps)).toEqual([BLOCK]);
    expect(intern.pollRun).toBeNull();
  });

  it("während des Refresh startet kein zweiter Poll", async () => {
    const { intern } = aufbau();
    const d1 = deferred<FakeResult>();
    const reader = fakeReader([Date.now()], () => d1.promise);
    intern.reader = reader;
    intern.readerId = ID;
    const r = intern.refreshTranscript(Date.now() - 1);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(reader.read).toHaveBeenCalledTimes(1);
    await intern.pollTranscript();
    expect(reader.read).toHaveBeenCalledTimes(1);
    d1.resolve(leer);
    await r;
    expect(intern.pollRun).toBeNull();
  });

  it("Leserwechsel (/clear) während des laufenden Polls: refresh liest mit dem neuen Leser", async () => {
    const { intern } = aufbau();
    const d1 = deferred<FakeResult>();
    const alt = fakeReader([Date.now()], () => d1.promise);
    const neu = fakeReader([Date.now()], async () => leer);
    intern.reader = alt;
    intern.readerId = ID;
    void intern.pollTranscript();
    const r = intern.refreshTranscript(Date.now() - 1);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    intern.reader = neu;
    intern.readerId = "neu";
    d1.resolve(leer);
    await r;
    expect(neu.read).toHaveBeenCalledTimes(1);
  });

  it("Leser wirft: refresh wirft nicht, pollRun wieder frei", async () => {
    const { intern } = aufbau();
    vi.spyOn(console, "error").mockImplementation(() => {});
    intern.reader = fakeReader([Date.now()], async () => { throw new Error("EIO"); });
    intern.readerId = ID;
    await expect(intern.refreshTranscript(Date.now() - 1)).resolves.toBeUndefined();
    expect(intern.pollRun).toBeNull();
  });

  it("modifiedAt wirft: zählt als unbekannt, refresh liest nach der Obergrenze", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { intern } = aufbau();
    const reader = fakeReader([null]);
    reader.modifiedAt.mockRejectedValue(new Error("EIO"));
    intern.reader = reader;
    intern.readerId = ID;
    await expect(intern.refreshTranscript(Date.now())).resolves.toBeUndefined();
    expect(reader.read).toHaveBeenCalledTimes(1);
  });

  it("ohne Leser sofort fertig", async () => {
    const { intern, sleeps } = aufbau();
    intern.reader = null;
    await expect(intern.refreshTranscript(Date.now())).resolves.toBeUndefined();
    expect(sleeps).toEqual([]);
  });
});
