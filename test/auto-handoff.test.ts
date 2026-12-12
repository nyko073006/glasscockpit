import { describe, expect, it } from "vitest";
import { autoDone, DoneDedupe, DONE_DEDUPE_MS, type AutoDoneInput, type AutoState } from "../src/core/auto-handoff";

const base: AutoDoneInput = {
  nowMs: 0, enabled: true, claudeId: "c1", firedFor: null, contextTokens: 150_000, threshold: 175_000,
  inputClean: true, questionOpen: false, handoffBlock: null, requests: [],
};
const run = (state: AutoState | undefined, over: Partial<AutoDoneInput> = {}) => autoDone(state, { ...base, ...over });
const watch = (baseline: number | null = 150_000, extra: Partial<Extract<AutoState, { phase: "watch" }>> = {}): AutoState =>
  ({ phase: "watch", claudeId: "c1", baseline, knownRequests: [], blockAtStart: null, ...extra });

describe("autoDone: Beobachten", () => {
  it("startet bei neuer Claude-ID mit Grundwert, bekannten Anfragen und Block, ohne Auslösen", () => {
    const r = run(undefined, { contextTokens: 190_000, handoffBlock: "B", requests: [{ requestId: "r1", status: "confirmed" }] });
    expect(r.state).toEqual({ phase: "watch", claudeId: "c1", baseline: 190_000, knownRequests: ["r1"], blockAtStart: "B" });
    expect(r.action).toEqual({ kind: "none" });
  });
  it("beginnt bei anderer Claude-ID neu", () => {
    const r = run({ phase: "closing", claudeId: "alt" }, { contextTokens: 100_000 });
    expect(r.state).toMatchObject({ phase: "watch", claudeId: "c1", baseline: 100_000 });
    expect(r.action.kind).toBe("none");
  });
  it("setzt fehlenden Grundwert, sobald eine Zahl da ist", () => {
    const r = run(watch(null), { contextTokens: 120_000 });
    expect(r.state).toMatchObject({ phase: "watch", baseline: 120_000 });
    expect(r.action.kind).toBe("none");
  });
  it("löst bei Fertig 1 mit 150.000 nicht aus, bei Fertig 2 mit 176.000 aus", () => {
    const a = run(undefined, { contextTokens: 150_000 });
    expect(a.action.kind).toBe("none");
    const b = autoDone(a.state, { ...base, contextTokens: 176_000 });
    expect(b.action).toEqual({ kind: "trigger" });
    expect(b.state).toEqual({ phase: "sent", claudeId: "c1", knownRequests: [], requestId: null, donesSince: 0 });
  });
  it("Start mit 180.000: 190.000 löst nicht aus (Zuwachs 10.000), 200.000 schon", () => {
    const a = run(undefined, { contextTokens: 180_000 });
    const b = autoDone(a.state, { ...base, contextTokens: 190_000 });
    expect(b.action.kind).toBe("none");
    expect(b.state).toEqual(a.state);
    const c = autoDone(b.state, { ...base, contextTokens: 200_000 });
    expect(c.action).toEqual({ kind: "trigger" });
  });
  it("löst bei unter der Schwelle nicht aus", () => {
    expect(run(watch(100_000), { contextTokens: 174_999 }).action.kind).toBe("none");
  });
  it("wartet bei unsauberer Eingabezeile und löst danach aus", () => {
    const a = run(watch(), { contextTokens: 176_000, inputClean: false });
    expect(a.action.kind).toBe("none");
    expect(a.state).toEqual(watch());
    expect(autoDone(a.state, { ...base, contextTokens: 176_000 }).action).toEqual({ kind: "trigger" });
  });
  it("löst bei offener Rückfrage nicht aus", () => {
    expect(run(watch(), { contextTokens: 176_000, questionOpen: true }).action.kind).toBe("none");
  });
  it("löst bei ausgeschaltetem Schalter nie aus", () => {
    const r = run(watch(), { contextTokens: 176_000, enabled: false });
    expect(r.action.kind).toBe("none");
    expect(r.state).toEqual(watch());
  });
  it("löst nicht aus, wenn für diese Claude-ID schon ausgelöst wurde", () => {
    expect(run(watch(), { contextTokens: 176_000, firedFor: "c1" }).action.kind).toBe("none");
  });
  it("löst ohne Kontextzahl nicht aus", () => {
    const r = run(watch(), { contextTokens: null });
    expect(r.action.kind).toBe("none");
    expect(r.state).toEqual(watch());
  });
  it("löst bei Zuwachs ohne Grundwert nicht aus, setzt ihn nur", () => {
    const r = run(watch(null), { contextTokens: 176_000 });
    expect(r.action.kind).toBe("none");
    expect(r.state).toMatchObject({ baseline: 176_000 });
  });
});

describe("autoDone: Claude übergibt selbst", () => {
  it("geht bei neuer Anfrage auf off", () => {
    const r = run(watch(), { contextTokens: 176_000, requests: [{ requestId: "neu", status: "reserved" }] });
    expect(r.state).toEqual({ phase: "off", claudeId: "c1" });
    expect(r.action.kind).toBe("none");
  });
  it("geht bei geändertem Handoff-Block auf off", () => {
    const r = run(watch(150_000, { blockAtStart: "A" }), { contextTokens: 176_000, handoffBlock: "B" });
    expect(r.state).toEqual({ phase: "off", claudeId: "c1" });
    expect(r.action.kind).toBe("none");
  });
  it("geht bei erstmals vorhandenem Block auf off", () => {
    expect(run(watch(), { contextTokens: 176_000, handoffBlock: "B" }).state.phase).toBe("off");
  });
  it("bleibt bei unverändertem Block und bekannten Anfragen im Beobachten", () => {
    const s = watch(150_000, { blockAtStart: "A", knownRequests: ["r1"] });
    const r = run(s, { contextTokens: 160_000, handoffBlock: "A", requests: [{ requestId: "r1", status: "confirmed" }] });
    expect(r.state.phase).toBe("watch");
  });
});

describe("autoDone: Vergleich erst ab Schwelle (Fix-Runde 1)", () => {
  it("Handoff-Block bei 120.000, dann 150.000, dann 200.000 löst aus", () => {
    let r = run(undefined, { contextTokens: 100_000 });
    r = autoDone(r.state, { ...base, contextTokens: 120_000, handoffBlock: "B" });
    expect(r.state).toMatchObject({ phase: "watch", blockAtStart: "B" });
    r = autoDone(r.state, { ...base, contextTokens: 150_000, handoffBlock: "B" });
    expect(r.state.phase).toBe("watch");
    r = autoDone(r.state, { ...base, contextTokens: 200_000, handoffBlock: "B" });
    expect(r.action).toEqual({ kind: "trigger" });
  });
  it("neue Anfrage unter der Schwelle wird in den Schnappschuss übernommen", () => {
    const r = run(watch(), { contextTokens: 120_000, requests: [{ requestId: "x", status: "confirmed" }] });
    expect(r.state).toMatchObject({ phase: "watch", knownRequests: ["x"] });
  });
  it("ohne Kontextzahl bleibt der Zustand unverändert (kein Nachführen, kein off)", () => {
    const s = watch(150_000, { blockAtStart: "A", knownRequests: ["alt"] });
    const r = run(s, { contextTokens: null, handoffBlock: "B", requests: [{ requestId: "x", status: "confirmed" }] });
    expect(r.state).toEqual(s);
    expect(r.action.kind).toBe("none");
  });
  it("ohne Kontextzahl und ohne Grundwert bleibt der Grundwert offen", () => {
    const r = run(watch(null), { contextTokens: null, handoffBlock: "B" });
    expect(r.state).toEqual(watch(null));
  });
  it("G1: eigene Übergabe bei veraltetem Kontext (null), danach 185.000: kein trigger, off", () => {
    const eigen = [{ requestId: "eigen", status: "confirmed" as const }];
    const a = run(undefined, { contextTokens: 150_000 });
    const b = autoDone(a.state, { ...base, contextTokens: null, handoffBlock: "B", requests: eigen });
    const c = autoDone(b.state, { ...base, contextTokens: 185_000, handoffBlock: "B", requests: eigen });
    expect(c.action.kind).not.toBe("trigger");
    expect(c.state).toEqual({ phase: "off", claudeId: "c1" });
  });
  it("Grenzwert: genau 175.000 löst bei ausreichendem Zuwachs aus, 174.999 nicht", () => {
    expect(run(watch(100_000), { contextTokens: 175_000 }).action).toEqual({ kind: "trigger" });
    expect(run(watch(100_000), { contextTokens: 174_999 }).action.kind).toBe("none");
  });
  it("über der Schwelle ist der Schnappschuss eingefroren: neue Anfrage zwischen zwei Fertigs gibt off", () => {
    const a = run(watch(), { contextTokens: 176_000, inputClean: false });
    expect(a.state.phase).toBe("watch");
    const b = autoDone(a.state, { ...base, contextTokens: 180_000, inputClean: false, requests: [{ requestId: "n", status: "reserved" }] });
    expect(b.state).toEqual({ phase: "off", claudeId: "c1" });
  });
  it("Blockwechsel bei einem Fertig über der Schwelle gibt off", () => {
    const r = run(watch(150_000, { blockAtStart: "A" }), { contextTokens: 180_000, handoffBlock: "B" });
    expect(r.state.phase).toBe("off");
  });
  it("Block A, später null über der Schwelle: bleibt watch", () => {
    const r = run(watch(150_000, { blockAtStart: "A" }), { contextTokens: 176_000, handoffBlock: null, inputClean: false });
    expect(r.state).toMatchObject({ phase: "watch", blockAtStart: "A" });
  });
});

describe("autoDone: Gesendet", () => {
  const sent = (extra: Partial<Extract<AutoState, { phase: "sent" }>> = {}): AutoState =>
    ({ phase: "sent", claudeId: "c1", knownRequests: ["alt"], requestId: null, donesSince: 0, ...extra });
  const known = { requestId: "alt", status: "confirmed" as const };
  it("startet das Schließen, wenn der neue Eintrag bestätigt ist", () => {
    const r = run(sent(), { requests: [known, { requestId: "n", status: "confirmed" }] });
    expect(r.action).toEqual({ kind: "start-close", requestId: "n" });
    expect(r.state).toEqual({ phase: "closing", claudeId: "c1" });
  });
  it("meldet no-entry, wenn beim ersten Fertig kein neuer Eintrag da ist", () => {
    const r = run(sent(), { requests: [known] });
    expect(r.action).toEqual({ kind: "failed", reason: "no-entry" });
    expect(r.state).toEqual({ phase: "off", claudeId: "c1" });
  });
  it("bei unbestätigtem Eintrag: erstes Fertig none, zweites unconfirmed", () => {
    const a = run(sent(), { requests: [known, { requestId: "n", status: "awaiting-confirmation" }] });
    expect(a.action.kind).toBe("none");
    expect(a.state).toEqual({ phase: "sent", claudeId: "c1", knownRequests: ["alt"], requestId: "n", donesSince: 1 });
    const b = autoDone(a.state, { ...base, requests: [known, { requestId: "n", status: "awaiting-confirmation" }] });
    expect(b.action).toEqual({ kind: "failed", reason: "unconfirmed" });
    expect(b.state).toEqual({ phase: "off", claudeId: "c1" });
  });
  it("G4: liegengebliebener erster Eintrag plus bestätigter zweiter: Frist beginnt mit dem bestätigten", () => {
    const r = run(sent(), { requests: [known, { requestId: "erst", status: "storing" }, { requestId: "zweit", status: "confirmed" }] });
    expect(r.action).toEqual({ kind: "start-close", requestId: "zweit" });
  });
  it("merkt den Eintrag und nutzt ihn beim Folge-Fertig, auch wenn davor ein weiterer neuer steht", () => {
    const a = run(sent(), { requests: [known, { requestId: "n", status: "reserved" }] });
    expect(a.state).toMatchObject({ phase: "sent", requestId: "n" });
    const b = autoDone(a.state, { ...base, requests: [known, { requestId: "vorne", status: "uncertain" }, { requestId: "n", status: "awaiting-confirmation" }] });
    expect(b.action).toEqual({ kind: "failed", reason: "unconfirmed" });
    const c = autoDone(a.state, { ...base, requests: [known, { requestId: "vorne", status: "reserved" }, { requestId: "n", status: "confirmed" }] });
    expect(c.action).toEqual({ kind: "start-close", requestId: "n" });
  });
  it("startet das Schließen auch erst beim zweiten Fertig, wenn dann bestätigt", () => {
    const a = run(sent(), { requests: [known, { requestId: "n", status: "reserved" }] });
    const b = autoDone(a.state, { ...base, requests: [known, { requestId: "n", status: "confirmed" }] });
    expect(b.action).toEqual({ kind: "start-close", requestId: "n" });
  });
});

describe("autoDone: Schließen und Aus", () => {
  it("closing und off liefern immer none und bleiben", () => {
    for (const s of [{ phase: "closing", claudeId: "c1" }, { phase: "off", claudeId: "c1" }] as AutoState[]) {
      const r = run(s, { contextTokens: 190_000 });
      expect(r.action.kind).toBe("none");
      expect(r.state).toEqual(s);
    }
  });
  it("firedFor verhindert zweites Auslösen einer wieder aufgenommenen Claude-ID", () => {
    const a = run({ phase: "off", claudeId: "andere" }, { contextTokens: 100_000, firedFor: "c1" });
    const b = autoDone(a.state, { ...base, contextTokens: 190_000, firedFor: "c1" });
    expect(b.action.kind).toBe("none");
  });
});

describe("DoneDedupe", () => {
  it("lässt je Sitzung das erste zu, sperrt innerhalb der Frist, danach wieder", () => {
    const d = new DoneDedupe();
    expect(d.accept("s1", 1_000)).toBe(true);
    expect(d.accept("s1", 1_000 + DONE_DEDUPE_MS - 1)).toBe(false);
    expect(d.accept("s2", 1_500)).toBe(true);
    expect(d.accept("s1", 1_000 + DONE_DEDUPE_MS)).toBe(true);
  });
});
