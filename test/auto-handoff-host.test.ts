import { describe, expect, it } from "vitest";
import type { AutoRequest } from "../src/core/auto-handoff";
import { texts } from "../src/core/i18n";
import type { SessionFile } from "../src/core/session-file";
import type { SessionKind, SessionRecord } from "../src/core/session-model";
import { DEFAULT_SETTINGS, type CockpitSettings } from "../src/core/settings";
import { TRANSCRIPT_REFRESH_MAX_MS } from "../src/core/constants";
import { AutoHandoffHost, type AutoHandoffDeps, SESSION_FILE_WAIT_MS, waitForContext } from "../src/host/auto-handoff";

const ID = "s1";
const CID = "c1";

/** Attrappe aller Deps mit eigener Uhr und Timern; `context` ist die Zahl, die die nächste Lesung liefert. */
function rig(opts: { kind?: SessionKind; darwin?: boolean; settings?: Partial<CockpitSettings> } = {}) {
  let now = 1_000_000;
  let nextHandle = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const log: string[] = [];
  const notices: string[] = [];
  const sent: string[] = [];
  const closed: string[] = [];
  const reads: number[] = [];
  const state = {
    context: 150_000 as number | null,
    requests: [] as AutoRequest[],
    fired: null as string | null,
    signal: "done" as "busy" | "done" | "question" | undefined,
    sendOk: true,
    block: null as string | null,
    settings: { ...DEFAULT_SETTINGS, autoHandoff: true, contextHandoff: 175_000, autoHandoffCloseMin: 15, autoHandoffText: "Weiter", ...opts.settings },
  };
  const record: SessionRecord = { id: ID, name: "claude 7", kind: opts.kind ?? "claude", cwd: "/x", createdAt: "2026-12-11T00:00:00Z", claudeSessionId: CID };
  const deps: AutoHandoffDeps = {
    settings: () => state.settings,
    darwin: opts.darwin ?? true,
    record: (id) => (id === ID ? record : null),
    claudeId: () => CID,
    readContext: async (_cid, at, tab) => { expect(tab).toBe(ID); reads.push(at); return state.context; },
    requests: () => state.requests,
    refreshTranscript: async () => {},
    handoffBlock: () => state.block,
    questionOpen: () => false,
    lastSignal: () => state.signal,
    fired: () => state.fired,
    setFired: (_id, cid) => { log.push("setFired"); state.fired = cid; },
    sendQuiet: (_id, text) => { log.push("sendQuiet"); if (!state.sendOk) return false; sent.push(text); return true; },
    closeSession: (id) => { closed.push(id); },
    notice: (text) => { notices.push(text); },
    texts: () => texts("de"),
    now: () => now,
    setTimer: (fn, ms) => { const h = nextHandle++; timers.set(h, { at: now + ms, fn }); return h; },
    clearTimer: (h) => { timers.delete(h); },
  };
  const host = new AutoHandoffHost(deps);
  const flush = async (): Promise<void> => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
  const advance = (ms: number): void => {
    now += ms;
    for (const [h, t] of [...timers]) if (t.at <= now) { timers.delete(h); t.fn(); }
  };
  /** Ein Fertig, mit Abstand über der Entdoppelung, und warten, bis die Auswertung durch ist. */
  const done = async (context: number | null): Promise<void> => {
    state.context = context;
    advance(3_000);
    host.done(ID);
    await flush();
  };
  /** Bis zum Auslösen: erstes Fertig setzt die Basis 150.000, zweites liegt 30.000 darüber und über der Schwelle. */
  const fire = async (): Promise<void> => {
    await done(150_000);
    await done(180_000);
  };
  /** Danach bestätigt der neue Chat: das nächste Fertig startet das Schließen. */
  const confirm = async (): Promise<void> => {
    state.requests = [{ requestId: "r1", status: "confirmed" }];
    await done(181_000);
  };
  return { host, deps, state, log, notices, sent, closed, reads, timers, flush, advance, done, fire, confirm };
}

describe("AutoHandoffHost (Abend 54, Task 4)", () => {
  it("eine neue PTY übernimmt keinen Entwurf ihrer Vorgängerin", () => {
    const { host } = rig();
    host.userInput(ID, "Entwurf");
    const revision = host.inputRevision(ID);
    host.startInput(ID);
    expect(host.inputClean(ID)).toBe(true);
    expect(host.inputRevision(ID)).toBeGreaterThan(revision);
  });

  it("die zwei Schreibschritte der Automatik zählen, ohne die eigene Schließfrist abzubrechen", async () => {
    const r = rig({ settings: { autoHandoffCloseMin: 0 } });
    r.deps.sendQuiet = id => {
      r.host.pluginInsert(id, true);
      r.host.pluginSend(id, true);
      return true;
    };
    await r.fire();
    expect(r.host.inputRevision(ID)).toBe(2);
    await r.confirm();
    expect(r.closed).toEqual([ID]);
  });

  it("verfolgt Eingabe und Revision je Sitzung auch ohne Automatik", () => {
    const { host } = rig({ kind: "codex", settings: { autoHandoff: false } });
    const state = () => [host.inputClean(ID), host.inputRevision(ID)];
    expect(state()).toEqual([true, 0]);
    host.userInput(ID, "\x1b[I\x1b[12;40R");
    host.pluginInsert("andere");
    expect(state()).toEqual([true, 0]);
    host.userInput(ID, "\x1b[200~a\nb\x1b[201~");
    expect(state()).toEqual([false, 1]);
    host.userInput(ID, "\r");
    expect(state()).toEqual([true, 2]);
    host.pluginInsert(ID);
    expect(state()).toEqual([false, 3]);
    host.pluginSend(ID);
    expect(state()).toEqual([true, 4]);
  });

  it("zweimal Fertig derselben Sitzung innerhalb 2 s (zwei Tabs) sendet genau einmal", async () => {
    const r = rig();
    await r.done(150_000);
    r.state.context = 180_000;
    r.advance(3_000);
    r.host.done(ID);
    await r.flush();
    // Zweiter Tab: die erste Auswertung ist schon durch, nur die Entdoppelung hält das zweite Fertig auf.
    r.advance(1_500);
    r.host.done(ID);
    await r.flush();
    expect(r.sent).toEqual(["Weiter"]);
    expect(r.reads.length).toBe(2);
    // Nach Ablauf der 2 s zählt ein Fertig wieder.
    r.advance(1_000);
    r.host.done(ID);
    await r.flush();
    expect(r.reads.length).toBe(3);
  });

  it("ein Fertig während einer laufenden Auswertung derselben Sitzung wird verworfen", async () => {
    const r = rig();
    let release!: (v: number | null) => void;
    r.deps.readContext = (_cid, at) => { r.reads.push(at); return new Promise((res) => { release = res; }); };
    r.host.done(ID);
    r.advance(3_000);
    r.host.done(ID);
    expect(r.reads.length).toBe(1);
    release(150_000);
    await r.flush();
  });

  it("Auslösen: erst setFired, dann sendQuiet mit dem Einstellungstext; Hinweis nennt den Namen", async () => {
    const r = rig();
    await r.fire();
    expect(r.log).toEqual(["setFired", "sendQuiet"]);
    expect(r.state.fired).toBe(CID);
    expect(r.sent).toEqual(["Weiter"]);
    expect(r.notices).toEqual(["Kontext voll: Übergabe gestartet – claude 7"]);
  });

  it("liest den Text bei jeder Nutzung frisch aus den Einstellungen", async () => {
    const r = rig();
    await r.done(150_000);
    r.state.settings = { ...r.state.settings, autoHandoffText: "Neu" };
    await r.done(180_000);
    expect(r.sent).toEqual(["Neu"]);
  });

  it("Fertig wird mit der Zeit des Fertig an readContext gegeben", async () => {
    const r = rig();
    r.advance(3_000);
    const at = r.deps.now();
    r.host.done(ID);
    await r.flush();
    expect(r.reads).toEqual([at]);
  });

  for (const kind of ["agent", "codex", "shell"] as const) {
    it(`Art ${kind} liest nichts und sendet nichts`, async () => {
      const r = rig({ kind });
      await r.fire();
      expect(r.reads).toEqual([]);
      expect(r.sent).toEqual([]);
      expect(r.notices).toEqual([]);
    });
  }

  it("ohne macOS liest nichts und sendet nichts", async () => {
    const r = rig({ darwin: false });
    await r.fire();
    expect(r.reads).toEqual([]);
    expect(r.sent).toEqual([]);
  });

  it("unbekannte Sitzung liest nichts", async () => {
    const r = rig();
    r.advance(3_000);
    r.host.done("fremd");
    await r.flush();
    expect(r.reads).toEqual([]);
  });

  it("ausgeschaltet liest und sendet nichts", async () => {
    const r = rig({ settings: { autoHandoff: false } });
    await r.fire();
    expect(r.reads).toEqual([]);
    expect(r.sent).toEqual([]);
    expect(r.notices).toEqual([]);
  });

  it("nach dem Auslösen ausgeschaltet: die Übergabe wird zu Ende verfolgt", async () => {
    const r = rig({ settings: { autoHandoffCloseMin: 0 } });
    await r.fire();
    r.state.settings = { ...r.state.settings, autoHandoff: false };
    await r.confirm();
    expect(r.closed).toEqual([ID]);
  });

  it("readContext liefert null: kein sendQuiet, kein Hinweis", async () => {
    const r = rig();
    await r.done(150_000);
    await r.done(null);
    await r.done(null);
    expect(r.sent).toEqual([]);
    expect(r.notices).toEqual([]);
  });

  it("schon für diese Claude-ID ausgelöst (data.json): kein zweites Senden", async () => {
    const r = rig();
    r.state.fired = CID;
    await r.fire();
    expect(r.sent).toEqual([]);
  });

  it("getippt, aber nicht abgeschickt: kein Auslösen; nach Enter löst das nächste Fertig aus", async () => {
    const r = rig();
    await r.done(150_000);
    r.host.userInput(ID, "x");
    await r.done(180_000);
    expect(r.sent).toEqual([]);
    r.host.userInput(ID, "\r");
    await r.done(185_000);
    expect(r.sent).toEqual(["Weiter"]);
  });

  it("Terminal-Antworten zählen nicht als Tippen", async () => {
    const r = rig();
    await r.done(150_000);
    r.host.userInput(ID, "\x1b[I\x1b[12;40R");
    await r.done(180_000);
    expect(r.sent).toEqual(["Weiter"]);
  });

  it("pluginInsert macht die Eingabe unsauber, pluginSend wieder sauber", async () => {
    const r = rig();
    await r.done(150_000);
    r.host.pluginInsert(ID);
    await r.done(180_000);
    expect(r.sent).toEqual([]);
    r.host.pluginSend(ID);
    await r.done(185_000);
    expect(r.sent).toEqual(["Weiter"]);
  });

  it("isAutoSource: erst nach dem Auslösen, auch während des Schließens", async () => {
    const r = rig();
    expect(r.host.isAutoSource(ID)).toBe(false);
    await r.done(150_000);
    expect(r.host.isAutoSource(ID)).toBe(false);
    await r.done(180_000);
    expect(r.host.isAutoSource(ID)).toBe(true);
    await r.confirm();
    expect(r.host.isAutoSource(ID)).toBe(true);
    expect(r.host.isAutoSource("fremd")).toBe(false);
  });

  it("autoHandoffCloseMin 1: closeSession erst nach 60.000 ms", async () => {
    const r = rig({ settings: { autoHandoffCloseMin: 1 } });
    await r.fire();
    await r.confirm();
    r.advance(59_999);
    expect(r.closed).toEqual([]);
    r.advance(1);
    expect(r.closed).toEqual([ID]);
  });

  it("autoHandoffCloseMin 0: closeSession sofort", async () => {
    const r = rig({ settings: { autoHandoffCloseMin: 0 } });
    await r.fire();
    await r.confirm();
    expect(r.closed).toEqual([ID]);
  });

  it("autoHandoffCloseMin null: nie schließen", async () => {
    const r = rig({ settings: { autoHandoffCloseMin: null } });
    await r.fire();
    await r.confirm();
    r.advance(24 * 3_600_000);
    expect(r.closed).toEqual([]);
    expect(r.timers.size).toBe(0);
    // Nie schließen heißt auch: eine spätere Übergabe ist keine automatische mehr.
    expect(r.host.isAutoSource(ID)).toBe(false);
  });

  it("Fokusmeldung während der Frist: Timer läuft weiter; echtes Tippen: Timer weg, Hinweis, nie closeSession", async () => {
    const r = rig({ settings: { autoHandoffCloseMin: 1 } });
    await r.fire();
    await r.confirm();
    r.host.userInput(ID, "\x1b[I");
    expect(r.timers.size).toBe(1);
    r.host.userInput(ID, "x");
    expect(r.timers.size).toBe(0);
    expect(r.notices.at(-1)).toBe("Schließen abgebrochen – claude 7");
    r.advance(10 * 60_000);
    await r.done(182_000);
    r.advance(10 * 60_000);
    expect(r.closed).toEqual([]);
  });

  it("Tippen in einer anderen Sitzung bricht das Schließen nicht ab", async () => {
    const r = rig({ settings: { autoHandoffCloseMin: 1 } });
    await r.fire();
    await r.confirm();
    r.host.userInput("andere", "x");
    r.advance(60_000);
    expect(r.closed).toEqual([ID]);
  });

  it("gescheitert ohne Eintrag: Hinweis mit Grund, kein closeSession", async () => {
    const r = rig();
    await r.fire();
    await r.done(182_000);
    expect(r.notices.at(-1)).toBe("Automatische Übergabe gescheitert – claude 7: kein Übergabe-Eintrag");
    r.advance(24 * 3_600_000);
    expect(r.closed).toEqual([]);
  });

  it("gescheitert unbestätigt: Hinweis mit Grund, kein closeSession", async () => {
    const r = rig();
    await r.fire();
    r.state.requests = [{ requestId: "r1", status: "awaiting-confirmation" }];
    await r.done(182_000);
    await r.done(183_000);
    expect(r.notices.at(-1)).toBe("Automatische Übergabe gescheitert – claude 7: neuer Chat hat nicht bestätigt");
    r.advance(24 * 3_600_000);
    expect(r.closed).toEqual([]);
  });

  it("dispose räumt den Schließ-Timer ab", async () => {
    const r = rig({ settings: { autoHandoffCloseMin: 1 } });
    await r.fire();
    await r.confirm();
    expect(r.timers.size).toBe(1);
    r.host.dispose();
    expect(r.timers.size).toBe(0);
    r.advance(60_000);
    expect(r.closed).toEqual([]);
  });
});

describe("AutoHandoffHost, Fix-Runde 1 (Abend 54, Task 4)", () => {
  const ABBRUCH = "Schließen abgebrochen – claude 7";

  for (const min of [1, 0] as const) {
    it(`Tippen nach dem Auto-Text, vor der Bestätigung (Frist ${min}): kein Timer, kein closeSession, Hinweis beim Fristbeginn`, async () => {
      const r = rig({ settings: { autoHandoffCloseMin: min } });
      await r.fire();
      r.host.userInput(ID, "x");
      expect(r.notices.at(-1)).not.toBe(ABBRUCH);
      await r.confirm();
      expect(r.timers.size).toBe(0);
      expect(r.notices.at(-1)).toBe(ABBRUCH);
      r.advance(24 * 3_600_000);
      expect(r.closed).toEqual([]);
    });
  }

  it("Terminal-Antworten nach dem Auto-Text halten die Frist nicht auf", async () => {
    const r = rig({ settings: { autoHandoffCloseMin: 0 } });
    await r.fire();
    r.host.userInput(ID, "\x1b[I");
    await r.confirm();
    expect(r.closed).toEqual([ID]);
  });

  it("Skill-Sendung vor der Bestätigung: kein closeSession", async () => {
    const r = rig({ settings: { autoHandoffCloseMin: 0 } });
    await r.fire();
    r.host.pluginSend(ID);
    await r.confirm();
    expect(r.closed).toEqual([]);
    expect(r.notices.at(-1)).toBe(ABBRUCH);
  });

  for (const [name, act] of [["pluginSend", (h: AutoHandoffHost) => h.pluginSend(ID)], ["pluginInsert", (h: AutoHandoffHost) => h.pluginInsert(ID)]] as const) {
    it(`${name} während der Frist bricht ab`, async () => {
      const r = rig({ settings: { autoHandoffCloseMin: 1 } });
      await r.fire();
      await r.confirm();
      expect(r.timers.size).toBe(1);
      act(r.host);
      expect(r.timers.size).toBe(0);
      expect(r.notices.at(-1)).toBe(ABBRUCH);
      r.advance(60_000);
      expect(r.closed).toEqual([]);
    });
  }

  it("nach Abbruch ist die Sitzung keine Auto-Quelle mehr", async () => {
    const r = rig({ settings: { autoHandoffCloseMin: 1 } });
    await r.fire();
    await r.confirm();
    r.host.userInput(ID, "x");
    expect(r.host.isAutoSource(ID)).toBe(false);
  });

  it("nach Abbruch vor Fristbeginn ist die Sitzung keine Auto-Quelle mehr", async () => {
    const r = rig({ settings: { autoHandoffCloseMin: 1 } });
    await r.fire();
    r.host.userInput(ID, "x");
    await r.confirm();
    expect(r.host.isAutoSource(ID)).toBe(false);
  });

  it("nach dem Schließen ist die Sitzung keine Auto-Quelle mehr", async () => {
    const r = rig({ settings: { autoHandoffCloseMin: 0 } });
    await r.fire();
    await r.confirm();
    expect(r.closed).toEqual([ID]);
    expect(r.host.isAutoSource(ID)).toBe(false);
  });

  it("nach failed ist die Sitzung keine Auto-Quelle mehr", async () => {
    const r = rig();
    await r.fire();
    await r.done(182_000);
    expect(r.host.isAutoSource(ID)).toBe(false);
  });

  for (const signal of ["busy", "question"] as const) {
    it(`Signal wechselt während des Wartens auf ${signal}: kein sendQuiet`, async () => {
      const r = rig();
      await r.done(150_000);
      r.deps.readContext = async () => { r.state.signal = signal; return 180_000; };
      await r.done(180_000);
      expect(r.sent).toEqual([]);
      expect(r.notices).toEqual([]);
    });
  }

  it("Absenden während des Wartens (Eingabe endet sauber auf Enter): kein sendQuiet", async () => {
    const r = rig();
    await r.done(150_000);
    r.deps.readContext = async () => { r.host.userInput(ID, "weiter\r"); return 180_000; };
    await r.done(180_000);
    expect(r.sent).toEqual([]);
  });

  it("nach einem gestörten Fertig löst das nächste ruhige Fertig aus", async () => {
    const r = rig();
    await r.done(150_000);
    const read = r.deps.readContext;
    r.deps.readContext = async () => { r.state.signal = "busy"; return 180_000; };
    await r.done(180_000);
    r.deps.readContext = read;
    r.state.signal = "done";
    await r.done(185_000);
    expect(r.sent).toEqual(["Weiter"]);
  });

  it("sendQuiet scheitert: Hinweis gescheitert mit eigenem Grund, kein „gestartet“, keine Auto-Quelle", async () => {
    const r = rig();
    r.state.sendOk = false;
    await r.fire();
    expect(r.notices).toEqual(["Automatische Übergabe gescheitert – claude 7: Senden nicht möglich"]);
    expect(r.host.isAutoSource(ID)).toBe(false);
    r.state.requests = [{ requestId: "r1", status: "confirmed" }];
    await r.done(186_000);
    expect(r.closed).toEqual([]);
    expect(r.notices.length).toBe(1);
  });
});

describe("waitForContext (Abend 54, Task 4)", () => {
  const file = (writtenAt: number, contextTokens: number): SessionFile => ({ sessionId: "C1", contextTokens, usedPercentage: 90, model: "m", writtenAt });

  function clock() {
    let now = 1_000_000_500;
    const sleeps: number[] = [];
    return { sleeps, c: { now: () => now, sleep: async (ms: number) => { sleeps.push(ms); now += ms; } } };
  }

  it("liefert die Zahl, sobald written_at in Sekunden nicht vor dem Fertig liegt (Schlüssel klein geschrieben)", async () => {
    const { c, sleeps } = clock();
    const doneAt = c.now();
    let calls = 0;
    const read = async (ids: string[]) => {
      calls++;
      expect(ids).toEqual(["C1"]);
      const at = calls < 3 ? Math.floor(doneAt / 1000) - 1 : Math.floor(doneAt / 1000);
      return new Map([["c1", file(at, 190_000)]]);
    };
    expect(await waitForContext(read, "C1", doneAt, c)).toBe(190_000);
    expect(calls).toBe(3);
    expect(sleeps).toEqual([1_000, 1_000]);
  });

  it("ohne frische Datei nach SESSION_FILE_WAIT_MS: null", async () => {
    const { c } = clock();
    const doneAt = c.now();
    let calls = 0;
    const read = async () => { calls++; return new Map<string, SessionFile>(); };
    expect(await waitForContext(read, "C1", doneAt, c)).toBeNull();
    expect(c.now() - doneAt).toBeGreaterThanOrEqual(SESSION_FILE_WAIT_MS);
    expect(c.now() - doneAt).toBeLessThanOrEqual(SESSION_FILE_WAIT_MS + 1_000);
    expect(calls).toBeGreaterThanOrEqual(10);
    expect(calls).toBeLessThanOrEqual(12);
  });

  it("Lesefehler zählt als nicht da", async () => {
    const { c } = clock();
    const read = async () => { throw new Error("weg"); };
    expect(await waitForContext(read, "C1", c.now(), c)).toBeNull();
  });
});

describe("AutoHandoffHost, Transkript frisch lesen (Abend 54b, Task 2)", () => {
  it("Live-Fall: Block erst nach refreshTranscript da; erstes Fertig über der Schwelle merkt ihn, zweites löst aus statt off", async () => {
    const r = rig({ settings: { contextHandoff: 30_000 } });
    // Der Poll der Views hat die erste Antwort des Folgechats (mit wiederholtem Handoff-Block) noch nicht gesehen.
    r.deps.refreshTranscript = async () => { r.state.block = "## Handoff alt"; };
    await r.done(87_842);
    expect(r.sent).toEqual([]);
    // Spätestens jetzt hat auch der Poll die Antwort gesehen.
    r.state.block = "## Handoff alt";
    await r.done(110_000);
    expect(r.sent).toEqual(["Weiter"]);
    expect(r.host.isAutoSource(ID)).toBe(true);
  });

  it("refreshTranscript läuft vor handoffBlock, requests und questionOpen, mit der Sitzungs-ID", async () => {
    const r = rig();
    const ids: string[] = [];
    r.deps.refreshTranscript = async (id) => { ids.push(id); await Promise.resolve(); r.log.push("refresh"); };
    r.deps.handoffBlock = () => { r.log.push("block"); return null; };
    r.deps.requests = () => { r.log.push("requests"); return []; };
    r.deps.questionOpen = () => { r.log.push("question"); return false; };
    await r.done(150_000);
    expect(ids).toEqual([ID]);
    expect(r.log[0]).toBe("refresh");
    expect(r.log.slice(1).sort()).toEqual(["block", "question", "requests"]);
  });

  it("wirft refreshTranscript, läuft die Auswertung mit dem alten Stand zu Ende", async () => {
    const r = rig();
    let calls = 0;
    r.deps.refreshTranscript = async () => { calls++; throw new Error("kaputt"); };
    await r.fire();
    expect(calls).toBe(2);
    expect(r.sent).toEqual(["Weiter"]);
  });

  it("neue Claude-ID während des Refresh: dieses Fertig gilt nicht", async () => {
    const r = rig();
    await r.done(150_000);
    let cid = CID;
    r.deps.claudeId = () => cid;
    r.deps.refreshTranscript = async () => { cid = "c2"; };
    await r.done(180_000);
    expect(r.sent).toEqual([]);
  });

  it("Sitzung während des Refresh geschlossen: dieses Fertig gilt nicht", async () => {
    const r = rig();
    await r.done(150_000);
    let gone = false;
    const record = r.deps.record;
    r.deps.record = (id) => (gone ? null : record(id));
    r.deps.refreshTranscript = async () => { gone = true; };
    await r.done(180_000);
    expect(r.sent).toEqual([]);
  });

  it("refreshTranscript bekommt den Fertig-Zeitpunkt, auch wenn readContext auf die Sitzungsdatei wartet", async () => {
    const r = rig();
    const at: number[] = [];
    r.deps.readContext = async (_cid, doneAt) => { r.reads.push(doneAt); r.advance(1_000); return r.state.context; };
    r.deps.refreshTranscript = async (_id, doneAt) => { at.push(doneAt); };
    await r.done(150_000);
    expect(at).toEqual(r.reads);
    expect(at[0]).toBeLessThan(r.deps.now());
  });

  it("hängt refreshTranscript, wertet die Auswertung nach TRANSCRIPT_REFRESH_MAX_MS mit dem alten Stand aus", async () => {
    const r = rig();
    await r.done(150_000);
    r.deps.refreshTranscript = () => new Promise<void>(() => {});
    await r.done(180_000);
    expect(r.sent).toEqual([]);
    r.advance(TRANSCRIPT_REFRESH_MAX_MS - 1);
    await r.flush();
    expect(r.sent).toEqual([]);
    r.advance(1);
    await r.flush();
    expect(r.sent).toEqual(["Weiter"]);
  });

  it("endet refreshTranscript rechtzeitig, bleibt kein Timer der Obergrenze stehen", async () => {
    const r = rig();
    await r.done(150_000);
    expect(r.timers.size).toBe(0);
  });

});

it("löst auch für FCC die bestehende automatische Übergabe aus", async () => {
  const r = rig({ kind: "fcc-proxy" });
  await r.fire();
  expect(r.sent).toEqual(["Weiter"]);
});
