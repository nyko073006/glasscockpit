import { describe, expect, it } from "vitest";
import { SessionStore } from "../src/core/session-store";
import { parseData, type CockpitData, type SessionRecord } from "../src/core/session-model";
import { DEFAULT_SETTINGS, validateSetting } from "../src/core/settings";
import { texts, type Reason } from "../src/core/i18n";
import { FakeTimers } from "./helpers/fakes";
import { TODAY_DONE_MAX } from "../src/core/constants";

const de = texts("de");
const grund = (r: Reason | null) => r?.(de) ?? null;
/** Ablehnung mit dem Grund als deutschem Text (der Store liefert eine Textfunktion). */
const ablehnung = (r: { ok: true } | { ok: false; reason: Reason }) => (r.ok ? r : { ok: false, reason: r.reason(de) });

const rec = (id: string, name = "claude"): SessionRecord => ({ id, name, kind: "claude", cwd: "/v", createdAt: "t" });
function setup(initial: SessionRecord[] = []) {
  const saves: CockpitData[] = [];
  const timers = new FakeTimers();
  const store = new SessionStore({ schemaVersion: 1, sessions: initial, settings: DEFAULT_SETTINGS, recentSkills: [], openAtUnload: [], dashboardAtUnload: null, briefingDone: null, remindersDone: null, tasksDone: null }, async (d) => { saves.push(d); }, timers, 300);
  return { store, saves, timers };
}

it("FCC speichert nur bestätigte Ordner einzeln und ohne Duplikate in Schema 1", async () => {
  const { store, saves, timers } = setup();
  expect(store.fccFolderConfirmed("/vault")).toBe(false);
  store.confirmFccFolder("/vault");
  store.confirmFccFolder("/vault");
  await store.flush();
  expect(saves[0]?.fccConfirmedFolders).toEqual(["/vault"]);
  const parsed = parseData(JSON.parse(JSON.stringify(saves[0])));
  expect(parsed.reason).toBeNull();
  const loaded = new SessionStore(parsed.data, async () => {}, timers);
  expect(loaded.fccFolderConfirmed("/vault")).toBe(true);
  expect(loaded.fccFolderConfirmed("/home")).toBe(false);
  expect(parseData({ ...saves[0], fccConfirmedFolders: [true, "", "/home", "/home"] }).data.fccConfirmedFolders).toEqual(["/home"]);
});

describe("Sprachabhängige Inhaltsvorgaben", () => {
  it("wechselt beide eingebauten Fassungen und behält eigene Werte und Speicherdaten", async () => {
    const { store, saves } = setup();
    store.updateSetting("language", "en");
    const english = store.settings();
    expect(english.focusHeading).toBe("Today's focus");
    expect(english.tasksAddHeading).toBe("Today");
    expect(english.handoffPrompt).toBe("Handoff: {datei}\nNext task: {auftrag}");
    expect(english.continuePrompt).toContain("Read the latest file in {ordner}/");
    expect(english.autoHandoffText).toBe("The context is full. Continue this in a new chat.");
    for (const key of ["focusHeading", "tasksAddHeading", "continuePrompt", "handoffPrompt", "autoHandoffText"] as const) {
      store.updateSetting(key, english[key]);
    }
    const headings: string[] = [];
    store.onSettingsChange((s) => headings.push(s.focusHeading));
    store.updateSetting("language", "de");
    expect(headings).toEqual(["Heute dran"]);
    expect(store.settings().autoHandoffText).toBe("Der Kontext ist voll. Setz das in einem neuen Chat fort.");
    expect(store.settings()).toMatchObject({ ...DEFAULT_SETTINGS, language: "de" });
    await store.flush();
    expect(saves.at(-1)?.settings.focusHeading).toBe("Today's focus");
    store.updateSettings({ tasksAddHeading: "", focusHeading: " Heute dran ", continuePrompt: "Weiter mit {ordner}", handoffPrompt: " Eigener Auftrag: {auftrag} ", autoHandoffText: "Eigener Text" });
    store.updateSetting("language", "en");
    expect(store.settings()).toMatchObject({ tasksAddHeading: "", focusHeading: " Heute dran ", continuePrompt: "Weiter mit {ordner}", handoffPrompt: " Eigener Auftrag: {auftrag} ", autoHandoffText: "Eigener Text" });
  });
});

describe("SessionStore: zuletzt benutzte Skills", () => {
  it("useSkill: nach vorn, ohne Dopplung, begrenzt, Listener, entprellt gespeichert", () => {
    const { store, saves, timers } = setup();
    const seen: string[][] = [];
    store.onRecentsChange(() => seen.push(store.recentSkills()));
    store.useSkill("a"); store.useSkill("b"); store.useSkill("a");
    expect(store.recentSkills()).toEqual(["a", "b"]);
    expect(seen).toEqual([["a"], ["b", "a"], ["a", "b"]]);
    expect(saves).toHaveLength(0);
    timers.advance(300);
    expect(saves).toHaveLength(1);
    expect(saves[0].recentSkills).toEqual(["a", "b"]);
    for (let i = 0; i < 40; i++) store.useSkill(`s${i}`);
    expect(store.recentSkills()).toHaveLength(30);
  });
  it("Anfangswert aus den Daten, recentSkills() gibt eine Kopie", () => {
    const store = new SessionStore({ schemaVersion: 1, sessions: [], settings: DEFAULT_SETTINGS, recentSkills: ["x", "y"], openAtUnload: [], dashboardAtUnload: null, briefingDone: null, remindersDone: null, tasksDone: null }, async () => {}, new FakeTimers(), 300);
    expect(store.recentSkills()).toEqual(["x", "y"]);
    store.recentSkills().push("z");
    expect(store.recentSkills()).toEqual(["x", "y"]);
  });
  it("Abmelden und andere Speicherungen tragen recentSkills mit", () => {
    const { store, saves, timers } = setup();
    let n = 0;
    const off = store.onRecentsChange(() => n++);
    store.useSkill("a"); off(); store.useSkill("b");
    expect(n).toBe(1);
    store.add(rec("a")); timers.advance(300);
    expect(saves.at(-1)?.recentSkills).toEqual(["b", "a"]);
  });
});

describe("SessionStore: ideDiff braucht ideBridge (06.10.2026)", () => {
  it("Brücke aus schaltet ideDiff mit ab, die Meldung sieht beides; Brücke wieder an lässt ideDiff aus", () => {
    const { store } = setup();
    expect(store.updateSetting("ideDiff", true).ok).toBe(true);
    const seen: boolean[] = [];
    store.onSettingsChange((s) => seen.push(s.ideDiff));
    store.updateSetting("ideBridge", false);
    expect(store.settings().ideDiff).toBe(false);
    expect(seen).toEqual([false]);
    store.updateSetting("ideBridge", true);
    expect(store.settings().ideDiff).toBe(false);
  });
  it("ideDiff einschalten bei ausgeschalteter Brücke wird abgelehnt, nichts gespeichert", () => {
    const { store, saves, timers } = setup();
    store.updateSetting("ideBridge", false);
    timers.advance(300);
    const before = saves.length;
    expect(ablehnung(store.updateSetting("ideDiff", true))).toEqual({ ok: false, reason: "braucht die IDE-Brücke" });
    expect(store.settings().ideDiff).toBe(false);
    timers.advance(300);
    expect(saves).toHaveLength(before);
  });
});

/** Alle Reihenfolgen der Schlüssel eines Patches (Abend 30): updateSettings muss in jeder dasselbe liefern. */
function reihenfolgen<T extends object>(patch: T): T[] {
  const perms = <E>(xs: E[]): E[][] =>
    xs.length <= 1 ? [xs] : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((rest) => [x, ...rest]));
  return perms(Object.entries(patch)).map((e) => Object.fromEntries(e) as T);
}

describe("reihenfolgen (Testhelfer)", () => {
  it("liefert jede Schlüsselreihenfolge genau einmal, Werte bleiben am Schlüssel", () => {
    const alle = reihenfolgen({ a: 1, b: 2, c: 3 });
    expect(alle.map((p) => Object.keys(p).join(""))).toEqual(["abc", "acb", "bac", "bca", "cab", "cba"]);
    for (const p of alle) expect(p).toEqual({ a: 1, b: 2, c: 3 });
    expect(reihenfolgen({ a: 1 })).toEqual([{ a: 1 }]);
  });
});

describe("SessionStore.updateSettings: mehrere Felder in einem Zug (Abend 29), jeder Patch in allen Reihenfolgen (Abend 30)", () => {
  it.each([
    ["Telegram", { telegramOnDone: true, telegramOnQuestion: true }, (s: typeof DEFAULT_SETTINGS) => [s.telegramOnDone, s.telegramOnQuestion]],
    ["Ton", { alertSound: false, alertBanner: false }, (s: typeof DEFAULT_SETTINGS) => [s.alertSound, s.alertBanner]],
  ])("Kippschalter %s: genau ein Event, beide Felder sind darin schon neu", (_name, patch, pick) => {
    const neu = pick({ ...DEFAULT_SETTINGS, ...patch });
    for (const p of reihenfolgen(patch)) {
      const { store } = setup();
      const seen: boolean[][] = [];
      store.onSettingsChange((s) => seen.push(pick(s)));
      expect(pick(store.settings())).not.toEqual(neu);
      expect(store.updateSettings(p)).toEqual({ ok: true });
      expect(seen).toEqual([neu]);
      expect(pick(store.settings())).toEqual(neu);
    }
  });
  it("speichert einmal, beide Felder stehen darin", () => {
    for (const p of reihenfolgen({ telegramOnDone: true, telegramOnQuestion: true })) {
      const { store, saves, timers } = setup();
      store.updateSettings(p);
      expect(saves).toHaveLength(0);
      timers.advance(300);
      expect(saves).toHaveLength(1);
      expect(saves[0].settings).toMatchObject({ telegramOnDone: true, telegramOnQuestion: true });
    }
  });
  it("ein ungültiges Feld: { ok: false, reason }, nichts übernommen, kein Event, nichts gespeichert", () => {
    const reason = grund(validateSetting("contextWarn", -1));
    expect(reason).not.toBeNull();
    for (const p of reihenfolgen({ telegramOnDone: true, contextWarn: -1 })) {
      const { store, saves, timers } = setup();
      const seen: unknown[] = [];
      store.onSettingsChange((s) => seen.push(s));
      expect(ablehnung(store.updateSettings(p))).toEqual({ ok: false, reason });
      expect(store.settings()).toEqual(DEFAULT_SETTINGS);
      expect(seen).toHaveLength(0);
      timers.advance(1000);
      expect(saves).toHaveLength(0);
    }
  });
  it("zwei ungültige Felder: der Grund des in DEFAULT_SETTINGS früheren Schlüssels, in jeder Reihenfolge (Abend 30)", () => {
    const keys = Object.keys(DEFAULT_SETTINGS);
    expect(keys.indexOf("maxSessions")).toBeLessThan(keys.indexOf("contextWarn"));
    const reason = grund(validateSetting("maxSessions", 0));
    expect(reason).not.toBeNull();
    expect(reason).not.toBe(grund(validateSetting("contextWarn", -1)));
    for (const p of reihenfolgen({ contextWarn: -1, maxSessions: 0 })) {
      expect(ablehnung(setup().store.updateSettings(p))).toEqual({ ok: false, reason });
    }
  });
  it("Abhängigkeit wird gegen den Zustand mit den übrigen Patch-Feldern geprüft: Brücke aus + Diff an wird abgelehnt, nichts übernommen", () => {
    for (const p of reihenfolgen({ ideBridge: false, ideDiff: true })) {
      const { store, saves, timers } = setup();
      const seen: unknown[] = [];
      store.onSettingsChange((s) => seen.push(s));
      expect(ablehnung(store.updateSettings(p))).toEqual({ ok: false, reason: "braucht die IDE-Brücke" });
      expect(store.settings().ideBridge).toBe(true);
      expect(store.settings().ideDiff).toBe(false);
      expect(seen).toHaveLength(0);
      timers.advance(1000);
      expect(saves).toHaveLength(0);
    }
  });
  it("Brücke an + Diff an in einem Patch geht, obwohl die Brücke vorher aus war; ein Event", () => {
    for (const p of reihenfolgen({ ideDiff: true, ideBridge: true })) {
      const { store } = setup();
      store.updateSetting("ideBridge", false);
      const seen: boolean[][] = [];
      store.onSettingsChange((s) => seen.push([s.ideBridge, s.ideDiff]));
      expect(store.updateSetting("ideDiff", true).ok).toBe(false);
      expect(store.updateSettings(p)).toEqual({ ok: true });
      expect(seen).toEqual([[true, true]]);
    }
  });
  it("Schwellenpaar zusammen verschoben geht (einzeln nicht), umgekehrt wird abgelehnt, mit demselben Grund in jeder Reihenfolge", () => {
    for (const p of reihenfolgen({ contextWarn: 180000, contextHandoff: 190000 })) {
      const { store } = setup();
      expect(store.updateSetting("contextWarn", 180000).ok).toBe(false);
      const seen: number[][] = [];
      store.onSettingsChange((s) => seen.push([s.contextWarn, s.contextHandoff]));
      expect(store.updateSettings(p)).toEqual({ ok: true });
      expect(seen).toEqual([[180000, 190000]]);
      for (const q of reihenfolgen({ contextWarn: 195000, contextHandoff: 185000 })) {
        expect(ablehnung(store.updateSettings(q))).toEqual({ ok: false, reason: "muss unter der Handoff-Schwelle liegen" });
      }
      expect(store.settings()).toMatchObject({ contextWarn: 180000, contextHandoff: 190000 });
      expect(seen).toHaveLength(1);
    }
  });
  it("Brücke aus im Patch schaltet ideDiff mit ab, das eine Event sieht schon beides", () => {
    for (const p of reihenfolgen({ ideBridge: false, telegramOnDone: true })) {
      const { store } = setup();
      store.updateSetting("ideDiff", true);
      const seen: boolean[][] = [];
      store.onSettingsChange((s) => seen.push([s.ideBridge, s.ideDiff, s.telegramOnDone]));
      expect(store.updateSettings(p)).toEqual({ ok: true });
      expect(seen).toEqual([[false, false, true]]);
    }
  });
  it("Textfelder werden je Feld normalisiert wie bei updateSetting", () => {
    for (const p of reihenfolgen({ briefingsDir: "/Briefings/", soundFile: "  ping.aiff  ", telegramOnDone: true })) {
      const { store } = setup();
      store.updateSettings(p);
      expect(store.settings()).toMatchObject({ briefingsDir: "Briefings", soundFile: "ping.aiff", telegramOnDone: true });
    }
  });
  it("leerer Patch: { ok: true }, kein Event, kein Speichern", () => {
    const { store, saves, timers } = setup();
    const seen: unknown[] = [];
    store.onSettingsChange((s) => seen.push(s));
    expect(store.updateSettings({})).toEqual({ ok: true });
    expect(seen).toHaveLength(0);
    timers.advance(1000);
    expect(saves).toHaveLength(0);
    expect(store.settings()).toEqual(DEFAULT_SETTINGS);
  });
  it("updateSetting bleibt ein Patch mit einem Feld: gleiche Rückgabe, ein Event", () => {
    const { store } = setup();
    const seen: number[] = [];
    store.onSettingsChange((s) => seen.push(s.maxSessions));
    expect(store.updateSetting("maxSessions", 7)).toEqual({ ok: true });
    expect(seen).toEqual([7]);
    expect(ablehnung(store.updateSetting("contextWarn", -1))).toEqual({ ok: false, reason: grund(validateSetting("contextWarn", -1)) });
    expect(seen).toEqual([7]);
  });
});

describe("SessionStore", () => {
  it("speichert entprellt einmal nach 300 ms", () => {
    const { store, saves, timers } = setup();
    store.add(rec("a")); timers.advance(200); store.add(rec("b")); timers.advance(299);
    expect(saves).toHaveLength(0);
    timers.advance(1);
    expect(saves).toEqual([{ schemaVersion: 1, sessions: [rec("a"), rec("b")], settings: DEFAULT_SETTINGS, recentSkills: [], openAtUnload: [], dashboardAtUnload: null, briefingDone: null, remindersDone: null, tasksDone: null }]);
  });
  it("speichert nie ohne Änderung", () => {
    const { store, saves, timers } = setup([rec("a")]);
    store.rename("a", "  "); store.prune(["a"]); timers.advance(1000);
    expect(saves).toHaveLength(0);
  });
  it("flush speichert sofort und nur einmal", async () => {
    const { store, saves, timers } = setup();
    store.add(rec("a")); await store.flush(); timers.advance(1000);
    expect(saves).toHaveLength(1);
  });
  it("onChange meldet die id, prune meldet null", () => {
    const { store } = setup([rec("a"), rec("b")]);
    const seen: Array<string | null> = [];
    store.onChange((id) => seen.push(id));
    store.rename("a", "neu"); store.prune(["a"]);
    expect(seen).toEqual(["a", null]);
    expect(store.get("a")?.name).toBe("neu");
    expect(store.get("b")).toBeNull();
  });
  it("Speicherfehler geht an onSaveError", async () => {
    const fehler: unknown[] = [];
    const store = new SessionStore({ schemaVersion: 1, sessions: [], settings: DEFAULT_SETTINGS, recentSkills: [], openAtUnload: [], dashboardAtUnload: null, briefingDone: null, remindersDone: null, tasksDone: null }, async () => { throw new Error("voll"); }, new FakeTimers(), 300, (f) => fehler.push(f));
    store.add(rec("a")); await store.flush();
    expect(String(fehler[0])).toMatch(/voll/);
  });

  it("updateSetting lehnt Ungültiges ab und speichert nichts", () => {
    const { store, saves, timers } = setup();
    expect(ablehnung(store.updateSetting("maxSessions", 0))).toEqual({ ok: false, reason: "ganze Zahl von 1 bis 50" });
    timers.advance(1000);
    expect(saves).toHaveLength(0);
    expect(store.settings().maxSessions).toBe(DEFAULT_SETTINGS.maxSessions);
  });
  it("updateSetting speichert Textwerte getrimmt", () => {
    const { store } = setup();
    expect(store.updateSetting("projectsRoot", "  ~/x  ")).toEqual({ ok: true });
    expect(store.settings().projectsRoot).toBe("~/x");
    store.updateSetting("soundFile", " /a.aiff\n");
    expect(store.settings().soundFile).toBe("/a.aiff");
  });
  it("updateSetting speichert nach 300 ms und ruft Listener", () => {
    const { store, saves, timers } = setup();
    const seen: boolean[] = [];
    store.onSettingsChange((s) => seen.push(s.alertSound));
    expect(store.updateSetting("alertSound", false)).toEqual({ ok: true });
    expect(seen).toEqual([false]);
    timers.advance(299);
    expect(saves).toHaveLength(0);
    timers.advance(1);
    expect(saves).toHaveLength(1);
    expect(saves[0].settings.alertSound).toBe(false);
  });
  it("Listener lässt sich abmelden", () => {
    const { store } = setup();
    let n = 0;
    const off = store.onSettingsChange(() => n++);
    off();
    store.updateSetting("markTab", false);
    expect(n).toBe(0);
  });
});

describe("SessionStore: Claude-ID (Abend 11)", () => {
  const ID = "0f4b7c1e-2d3a-4b5c-8d9e-0123456789ab";
  it("setClaudeSessionId speichert entprellt, meldet die Änderung und lässt die Cockpit-id", () => {
    const { store, saves, timers } = setup([rec("a")]);
    const ids: Array<string | null> = [];
    store.onChange((id) => ids.push(id));
    expect(store.setClaudeSessionId("a", ID)).toEqual({ ok: true, sessions: [{ ...rec("a"), claudeSessionId: ID }] });
    expect(store.get("a")?.claudeSessionId).toBe(ID);
    expect(store.get("a")?.id).toBe("a");
    expect(ids).toEqual(["a"]);
    timers.advance(300);
    expect(saves[0].sessions[0].claudeSessionId).toBe(ID);
  });
  it("unbekannte Sitzung: abgelehnt, nichts gespeichert", () => {
    const { store, saves, timers } = setup([rec("a")]);
    expect(store.setClaudeSessionId("x", ID).ok).toBe(false);
    timers.advance(300);
    expect(saves).toHaveLength(0);
  });
});

describe("SessionStore: Merkzettel openAtUnload (Abend 19c)", () => {
  it("Anfangswert aus den Daten, openAtUnload() gibt eine Kopie", () => {
    const store = new SessionStore({ schemaVersion: 1, sessions: [], settings: DEFAULT_SETTINGS, recentSkills: [], openAtUnload: ["a", "b"], dashboardAtUnload: null, briefingDone: null, remindersDone: null, tasksDone: null }, async () => {}, new FakeTimers(), 300);
    expect(store.openAtUnload()).toEqual(["a", "b"]);
    store.openAtUnload().push("z");
    expect(store.openAtUnload()).toEqual(["a", "b"]);
  });
  it("setOpenAtUnload und flush: geschrieben sofort, ohne auf den Takt zu warten", async () => {
    const { store, saves } = setup([rec("a"), rec("b")]);
    store.setOpenAtUnload(["b", "a"]);
    await store.flush();
    expect(saves).toHaveLength(1);
    expect(saves[0].openAtUnload).toEqual(["b", "a"]);
  });
  it("Leeren nach dem Laden wird entprellt gespeichert; gleiche Liste speichert nichts", () => {
    const saves: CockpitData[] = [];
    const timers = new FakeTimers();
    const store = new SessionStore({ schemaVersion: 1, sessions: [], settings: DEFAULT_SETTINGS, recentSkills: [], openAtUnload: ["a"], dashboardAtUnload: null, briefingDone: null, remindersDone: null, tasksDone: null }, async (d) => { saves.push(d); }, timers, 300);
    store.setOpenAtUnload(["a"]);
    timers.advance(300);
    expect(saves).toHaveLength(0);
    store.setOpenAtUnload([]);
    timers.advance(300);
    expect(saves.map((d) => d.openAtUnload)).toEqual([[]]);
  });
  it("andere Speicherungen tragen den Merkzettel mit", () => {
    const { store, saves, timers } = setup();
    store.setOpenAtUnload(["a"]);
    store.add(rec("a"));
    timers.advance(300);
    expect(saves.at(-1)?.openAtUnload).toEqual(["a"]);
  });
});

describe("SessionStore: Merkzettel dashboardAtUnload (Abend 19e)", () => {
  const withMemo = (memo: CockpitData["dashboardAtUnload"], saves: CockpitData[], timers: FakeTimers) =>
    new SessionStore({ schemaVersion: 1, sessions: [], settings: DEFAULT_SETTINGS, recentSkills: [], openAtUnload: [], dashboardAtUnload: memo, briefingDone: null, remindersDone: null, tasksDone: null }, async (d) => { saves.push(d); }, timers, 300);

  it("Anfangswert aus den Daten, dashboardAtUnload() gibt eine Kopie", () => {
    const store = withMemo({ area: "left" }, [], new FakeTimers());
    expect(store.dashboardAtUnload()).toEqual({ area: "left" });
    const copy = store.dashboardAtUnload();
    if (copy) copy.area = "right";
    expect(store.dashboardAtUnload()).toEqual({ area: "left" });
  });
  it("setDashboardAtUnload und flush: geschrieben sofort, ohne auf den Takt zu warten", async () => {
    const { store, saves } = setup();
    store.setDashboardAtUnload({ area: "right" });
    await store.flush();
    expect(saves).toHaveLength(1);
    expect(saves[0].dashboardAtUnload).toEqual({ area: "right" });
    expect(store.dashboardAtUnload()).toEqual({ area: "right" });
  });
  it("gleicher Wert speichert nichts (null wie Bereich), anderer Wert und Leeren schon", () => {
    const saves: CockpitData[] = [];
    const timers = new FakeTimers();
    const store = withMemo({ area: "main" }, saves, timers);
    store.setDashboardAtUnload({ area: "main" });
    timers.advance(300);
    expect(saves).toHaveLength(0);
    store.setDashboardAtUnload({ area: "left" });
    timers.advance(300);
    expect(saves.map((d) => d.dashboardAtUnload)).toEqual([{ area: "left" }]);
    store.setDashboardAtUnload(null);
    timers.advance(300);
    expect(saves.map((d) => d.dashboardAtUnload)).toEqual([{ area: "left" }, null]);
    store.setDashboardAtUnload(null);
    timers.advance(300);
    expect(saves).toHaveLength(2);
  });
  it("andere Speicherungen tragen den Merkzettel mit", () => {
    const { store, saves, timers } = setup();
    store.setDashboardAtUnload({ area: "right" });
    store.add(rec("a"));
    timers.advance(300);
    expect(saves.at(-1)?.dashboardAtUnload).toEqual({ area: "right" });
  });
});

describe("SessionStore: Erledigt-Stand der Karte „Heute“ (Abend 44)", () => {
  const withDone = (briefingDone: CockpitData["briefingDone"], remindersDone: CockpitData["remindersDone"], saves: CockpitData[] = [], timers = new FakeTimers(), tasksDone: CockpitData["tasksDone"] = null) =>
    new SessionStore({ schemaVersion: 1, sessions: [], settings: DEFAULT_SETTINGS, recentSkills: [], openAtUnload: [], dashboardAtUnload: null, briefingDone, remindersDone, tasksDone }, async (d) => { saves.push(d); }, timers, 300);

  it("Briefing: abhaken, Listener einmal, entprellt gespeichert; gleicher Zielzustand schreibt und meldet nichts", () => {
    const { store, saves, timers } = setup();
    let n = 0;
    store.onTodayChange(() => n++);
    store.setBriefingDone("2026-11-11", "a", true);
    expect(store.briefingDone("2026-11-11")).toEqual(["a"]);
    expect(n).toBe(1);
    expect(saves).toHaveLength(0);
    timers.advance(300);
    expect(saves).toHaveLength(1);
    expect(saves[0].briefingDone).toEqual({ date: "2026-11-11", keys: ["a"] });
    // Doppelklick-Schutz: derselbe Aufruf noch einmal ändert nichts.
    store.setBriefingDone("2026-11-11", "a", true);
    timers.advance(300);
    expect(n).toBe(1);
    expect(saves).toHaveLength(1);
    // Zurücknehmen eines nicht abgehakten Punkts ist auch kein Schreiben.
    store.setBriefingDone("2026-11-11", "z", false);
    timers.advance(300);
    expect(n).toBe(1);
    expect(saves).toHaveLength(1);
  });

  it("Briefing: zurücknehmen entfernt den Schlüssel und meldet", () => {
    const { store, saves, timers } = setup();
    let n = 0;
    store.onTodayChange(() => n++);
    store.setBriefingDone("2026-11-11", "a", true);
    store.setBriefingDone("2026-11-11", "b", true);
    store.setBriefingDone("2026-11-11", "a", false);
    expect(store.briefingDone("2026-11-11")).toEqual(["b"]);
    expect(n).toBe(3);
    timers.advance(300);
    expect(saves.at(-1)?.briefingDone).toEqual({ date: "2026-11-11", keys: ["b"] });
  });

  it("Briefing: Tageswechsel liefert leer, der nächste Haken beginnt neu mit dem neuen Tag", () => {
    const saves: CockpitData[] = [];
    const timers = new FakeTimers();
    const store = withDone({ date: "2026-11-11", keys: ["a"] }, null, saves, timers);
    expect(store.briefingDone("2026-11-11")).toEqual(["a"]);
    expect(store.briefingDone("2026-11-12")).toEqual([]);
    store.setBriefingDone("2026-11-12", "b", true);
    timers.advance(300);
    expect(saves.at(-1)?.briefingDone).toEqual({ date: "2026-11-12", keys: ["b"] });
    expect(store.briefingDone("2026-11-11")).toEqual([]);
  });

  it("Briefing: Zurücknehmen an einem neuen Tag ist kein Schreiben (der alte Stand zählt nicht)", () => {
    const saves: CockpitData[] = [];
    const timers = new FakeTimers();
    const store = withDone({ date: "2026-11-11", keys: ["a"] }, null, saves, timers);
    let n = 0;
    store.onTodayChange(() => n++);
    store.setBriefingDone("2026-11-12", "a", false);
    timers.advance(300);
    expect(n).toBe(0);
    expect(saves).toHaveLength(0);
  });

  it("Briefing: höchstens TODAY_DONE_MAX Schlüssel", () => {
    const { store } = setup();
    for (let i = 0; i < TODAY_DONE_MAX + 5; i++) store.setBriefingDone("2026-11-11", `k${i}`, true);
    expect(store.briefingDone("2026-11-11")).toHaveLength(TODAY_DONE_MAX);
  });

  it("Erinnerungen: abhaken, doppelt, zurücknehmen nach id, Tageswechsel", () => {
    const { store, saves, timers } = setup();
    let n = 0;
    store.onTodayChange(() => n++);
    store.setReminderDone("2026-11-11", { id: "r1", name: "Arbeit" }, true);
    expect(store.remindersDone("2026-11-11")).toEqual([{ id: "r1", name: "Arbeit" }]);
    expect(n).toBe(1);
    timers.advance(300);
    expect(saves).toHaveLength(1);
    expect(saves[0].remindersDone).toEqual({ date: "2026-11-11", items: [{ id: "r1", name: "Arbeit" }] });
    // Gleiche id noch einmal (auch mit anderem Namen): kein Schreiben, keine Meldung.
    store.setReminderDone("2026-11-11", { id: "r1", name: "Arbeit neu" }, true);
    timers.advance(300);
    expect(n).toBe(1);
    expect(saves).toHaveLength(1);
    store.setReminderDone("2026-11-11", { id: "r2", name: "Privat" }, true);
    // Zurücknehmen geht nach id, der Name zählt nicht.
    store.setReminderDone("2026-11-11", { id: "r1", name: "egal" }, false);
    expect(store.remindersDone("2026-11-11")).toEqual([{ id: "r2", name: "Privat" }]);
    expect(n).toBe(3);
    store.setReminderDone("2026-11-11", { id: "r1", name: "egal" }, false);
    expect(n).toBe(3);
    timers.advance(300);
    expect(saves.at(-1)?.remindersDone).toEqual({ date: "2026-11-11", items: [{ id: "r2", name: "Privat" }] });
    // Tageswechsel.
    expect(store.remindersDone("2026-11-12")).toEqual([]);
    store.setReminderDone("2026-11-12", { id: "r3", name: "Privat" }, true);
    timers.advance(300);
    expect(saves.at(-1)?.remindersDone).toEqual({ date: "2026-11-12", items: [{ id: "r3", name: "Privat" }] });
  });

  it("Anfangswert aus den Daten, Getter geben Kopien", () => {
    const store = withDone({ date: "2026-11-11", keys: ["a"] }, { date: "2026-11-11", items: [{ id: "r1", name: "Arbeit" }] });
    expect(store.briefingDone("2026-11-11")).toEqual(["a"]);
    expect(store.remindersDone("2026-11-11")).toEqual([{ id: "r1", name: "Arbeit" }]);
    store.briefingDone("2026-11-11").push("x");
    const items = store.remindersDone("2026-11-11");
    items[0]!.name = "geändert";
    items.push({ id: "r9", name: "x" });
    expect(store.briefingDone("2026-11-11")).toEqual(["a"]);
    expect(store.remindersDone("2026-11-11")).toEqual([{ id: "r1", name: "Arbeit" }]);
  });

  it("Abmelden wirkt; andere Speicherungen tragen beide Felder mit", () => {
    const { store, saves, timers } = setup();
    let n = 0;
    const off = store.onTodayChange(() => n++);
    store.setBriefingDone("2026-11-11", "a", true);
    off();
    store.setReminderDone("2026-11-11", { id: "r1", name: "Arbeit" }, true);
    expect(n).toBe(1);
    store.add(rec("s"));
    timers.advance(300);
    expect(saves.at(-1)?.briefingDone).toEqual({ date: "2026-11-11", keys: ["a"] });
    expect(saves.at(-1)?.remindersDone).toEqual({ date: "2026-11-11", items: [{ id: "r1", name: "Arbeit" }] });
  });
});

describe("SessionStore: Aufgaben-Stand der Karte „Heute“ (Nachtrag 44e)", () => {
  const withTasks = (tasksDone: CockpitData["tasksDone"], saves: CockpitData[] = [], timers = new FakeTimers()) =>
    ({ store: new SessionStore({ schemaVersion: 1, sessions: [], settings: DEFAULT_SETTINGS, recentSkills: [], openAtUnload: [], dashboardAtUnload: null, briefingDone: null, remindersDone: null, tasksDone }, async (d) => { saves.push(d); }, timers, 300), saves, timers });

  it("abhaken: Listener einmal, entprellt gespeichert, in write() mitgeschrieben", () => {
    const { store, saves, timers } = withTasks(null);
    let n = 0;
    store.onTodayChange(() => n++);
    store.setTaskDone("2026-11-11", "milch", true);
    expect(store.tasksDone("2026-11-11")).toEqual(["milch"]);
    expect(n).toBe(1);
    expect(saves).toHaveLength(0);
    timers.advance(300);
    expect(saves).toHaveLength(1);
    expect(saves[0].tasksDone).toEqual({ date: "2026-11-11", keys: ["milch"] });
  });

  it("derselbe Schlüssel zweimal: zwei Einträge (Mehrfachmenge), zwei Meldungen", () => {
    const { store } = withTasks(null);
    let n = 0;
    store.onTodayChange(() => n++);
    store.setTaskDone("2026-11-11", "milch", true);
    store.setTaskDone("2026-11-11", "milch", true);
    expect(store.tasksDone("2026-11-11")).toEqual(["milch", "milch"]);
    expect(n).toBe(2);
  });

  it("zurücknehmen entfernt genau ein Vorkommen (das erste), meldet", () => {
    const { store, saves, timers } = withTasks(null);
    store.setTaskDone("2026-11-11", "milch", true);
    store.setTaskDone("2026-11-11", "brot", true);
    store.setTaskDone("2026-11-11", "milch", true);
    let n = 0;
    store.onTodayChange(() => n++);
    store.setTaskDone("2026-11-11", "milch", false);
    expect(store.tasksDone("2026-11-11")).toEqual(["brot", "milch"]);
    expect(n).toBe(1);
    timers.advance(300);
    expect(saves.at(-1)?.tasksDone).toEqual({ date: "2026-11-11", keys: ["brot", "milch"] });
  });

  it("zurücknehmen ohne Vorkommen: nichts schreiben, nichts melden", () => {
    const { store, saves, timers } = withTasks(null);
    let n = 0;
    store.onTodayChange(() => n++);
    store.setTaskDone("2026-11-11", "z", false);
    timers.advance(300);
    expect(n).toBe(0);
    expect(saves).toHaveLength(0);
  });

  it("Tageswechsel liefert leer, der nächste Haken beginnt neu; Zurücknehmen am neuen Tag schreibt nicht", () => {
    const saves: CockpitData[] = [];
    const { store, timers } = withTasks({ date: "2026-11-11", keys: ["a"] }, saves);
    expect(store.tasksDone("2026-11-11")).toEqual(["a"]);
    expect(store.tasksDone("2026-11-12")).toEqual([]);
    let n = 0;
    store.onTodayChange(() => n++);
    store.setTaskDone("2026-11-12", "a", false);
    timers.advance(300);
    expect(n).toBe(0);
    expect(saves).toHaveLength(0);
    store.setTaskDone("2026-11-12", "b", true);
    timers.advance(300);
    expect(saves.at(-1)?.tasksDone).toEqual({ date: "2026-11-12", keys: ["b"] });
    expect(store.tasksDone("2026-11-11")).toEqual([]);
  });

  it("höchstens TODAY_DONE_MAX Einträge", () => {
    const { store } = withTasks(null);
    for (let i = 0; i < TODAY_DONE_MAX + 5; i++) store.setTaskDone("2026-11-11", `k${i % 3}`, true);
    expect(store.tasksDone("2026-11-11")).toHaveLength(TODAY_DONE_MAX);
  });

  it("Anfangswert wird kopiert, Getter gibt Kopien; andere Speicherungen tragen das Feld mit", () => {
    const initial = { date: "2026-11-11", keys: ["a"] };
    const { store, saves, timers } = withTasks(initial);
    initial.keys.push("fremd");
    expect(store.tasksDone("2026-11-11")).toEqual(["a"]);
    store.tasksDone("2026-11-11").push("x");
    expect(store.tasksDone("2026-11-11")).toEqual(["a"]);
    store.add(rec("s"));
    timers.advance(300);
    expect(saves.at(-1)?.tasksDone).toEqual({ date: "2026-11-11", keys: ["a"] });
  });
});

it("übernimmt Codex-Wechsel nur für einen Codex-Eintrag und speichert das Zurücksetzen", async () => {
  const first = "00335600-1111-2222-3333-0123456789ab";
  const next = "00335600-1111-2222-3333-0123456789ac";
  const { store, saves } = setup([
    rec("claude"), { ...rec("codex"), kind: "codex" }, { ...rec("agent"), kind: "agent" },
    { ...rec("shell"), kind: "shell" }, { ...rec("command"), kind: "command", commandName: "Demo", commandLine: "demo" },
  ]);
  expect(store.setCodexSessionId("codex", first)).toBe(true);
  for (const id of ["claude", "agent", "shell", "command", "unbekannt"]) {
    expect(store.setCodexSessionId(id, next)).toBe(false);
  }
  expect(store.setCodexSessionId("codex", "ungültig")).toBe(false);
  expect(store.setCodexSessionId("codex", next)).toBe(true);
  expect(store.get("codex")?.codexSessionId).toBe(next);
  await store.flush();
  expect(saves.at(-1)?.sessions[1]).toHaveProperty("codexSessionId", next);
  expect(store.setCodexSessionId("codex", null)).toBe(true);
  await store.flush();
  expect(saves.at(-1)?.sessions[1]).not.toHaveProperty("codexSessionId");
});

describe("SessionStore: ausgelöste automatische Übergabe (Abend 54, Task 3)", () => {
  const ID1 = "11111111-1111-4111-8111-111111111111";
  const ID2 = "22222222-2222-4222-8222-222222222222";
  const roh = (autoHandoffs: unknown) => parseData({ schemaVersion: 1, sessions: [rec("s1"), rec("s2")], settings: {}, autoHandoffs });

  it("liefert null ohne Eintrag und überlebt Speichern und Laden", async () => {
    const { store, saves } = setup([rec("s1")]);
    expect(store.autoHandoffFired("s1")).toBeNull();
    store.setAutoHandoffFired("s1", ID1, Date.UTC(2026, 11, 11, 10, 0, 0));
    expect(store.autoHandoffFired("s1")).toBe(ID1);
    await store.flush();
    const gespeichert = saves[saves.length - 1].autoHandoffs;
    expect(gespeichert?.s1.claudeId).toBe(ID1);
    expect(gespeichert?.s1.at).toBe("2026-12-11T10:00:00.000Z");
    const geladen = parseData(JSON.parse(JSON.stringify(saves[saves.length - 1])));
    expect(geladen.reason).toBeNull();
    expect(new SessionStore(geladen.data, async () => undefined, new FakeTimers(), 300).autoHandoffFired("s1")).toBe(ID1);
  });
  it("speichert ohne Eintrag kein Feld", async () => {
    const { store, saves } = setup([rec("s1")]);
    store.useSkill("x");
    await store.flush();
    expect("autoHandoffs" in saves[saves.length - 1]).toBe(false);
  });
  it("lässt Einträge zu unbekannten Sitzungen beim Laden weg", () => {
    const r = roh({ s1: { claudeId: ID1, at: "t" }, fort: { claudeId: ID2, at: "t" } });
    expect(Object.keys(r.data.autoHandoffs ?? {})).toEqual(["s1"]);
    expect(r.reason).toBeNull();
  });
  it("verwirft kaputte Werte ohne Kaputt-Hinweis", () => {
    const r = roh({ s1: "text", s2: { claudeId: 5, at: "t" } });
    expect(r.data.autoHandoffs).toBeUndefined();
    expect(r.reason).toBeNull();
    expect(roh([1]).data.autoHandoffs).toBeUndefined();
    expect(roh(7).reason).toBeNull();
  });
  it("gleicher Wert schreibt nicht erneut", async () => {
    const { store, saves } = setup([rec("s1")]);
    store.setAutoHandoffFired("s1", ID1, 0);
    await store.flush();
    const n = saves.length;
    store.setAutoHandoffFired("s1", ID1, 0);
    await store.flush();
    expect(saves.length).toBe(n);
  });
  it("ignoriert unbekannte Sitzungen und entfernt den Eintrag mit der Sitzung", async () => {
    const { store, saves } = setup([rec("s1")]);
    store.setAutoHandoffFired("fort", ID1, 0);
    expect(store.autoHandoffFired("fort")).toBeNull();
    store.setAutoHandoffFired("s1", ID1, 0);
    store.remove("s1");
    expect(store.autoHandoffFired("s1")).toBeNull();
    await store.flush();
    expect(saves[saves.length - 1].autoHandoffs).toBeUndefined();
  });
  it("prune behält Einträge der behaltenen und entfernt die der entfernten Sitzungen", async () => {
    const { store, saves } = setup([rec("s1"), rec("s2")]);
    store.setAutoHandoffFired("s1", ID1, 0);
    store.setAutoHandoffFired("s2", ID2, 0);
    expect(store.prune(["s1"])).toBe(1);
    expect(store.autoHandoffFired("s1")).toBe(ID1);
    expect(store.autoHandoffFired("s2")).toBeNull();
    await store.flush();
    expect(Object.keys(saves[saves.length - 1].autoHandoffs ?? {})).toEqual(["s1"]);
  });
});

it("bindet die FCC-Einrichtung auch nach dem Laden an Commit und Port", async () => {
  const { store, timers, saves } = setup();
  const pin = "a".repeat(40);
  expect(store.fccReady(pin, 8082)).toBe(false);
  store.markFccReady(pin, 8082);
  await store.flush();
  expect(saves[0].fccSetup).toStrictEqual({ commit: pin, port: 8082 });
  const loaded = new SessionStore(parseData(saves[0]).data, async () => {}, timers);
  expect(loaded.fccReady(pin, 8082)).toBe(true);
  expect(loaded.fccReady(pin, 8083)).toBe(false);
  expect(loaded.fccReady("b".repeat(40), 8082)).toBe(false);
  expect(parseData({ ...saves[0], fccSetup: { commit: pin, port: -1 } }).data.fccSetup).toBeUndefined();
});
