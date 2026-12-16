import { describe, expect, it } from "vitest";
import { emptyData, parseDataText, type CockpitData } from "../src/core/session-model";
import { SessionStore } from "../src/core/session-store";
import { FakeTimers } from "./helpers/fakes";

const TAG = "2026-12-11";
const ORDNER = "/projekt";
const PFAD = "/projekt/handoff.md";
const AUFTRAG = "Mit der Prüfung des Entwurfs fortfahren.";
const abbild = (data: CockpitData) => parseDataText(JSON.stringify(data)).data;

function speicher() {
  let stand = emptyData();
  const laden = () => new SessionStore(abbild(stand), async (data) => { stand = abbild(data); }, new FakeTimers());
  return { laden, stand: () => stand };
}

describe("Sitzungsübergabe", () => {
  it("lädt nur Übergabeziele mit einer Anbieterkennung", () => {
    const eintrag = (targetKind: string) => ({
      sourceId: "quelle", requestId: targetKind, startedDay: TAG, status: "ready",
      targetKind, targetCwd: ORDNER, handoffPath: PFAD, nextTaskHash: "a".repeat(64),
    });
    const handoffTransfers = ["claude", "agent", "codex", "shell", "command", "constructor"].map(eintrag);
    const { data } = parseDataText(JSON.stringify({ ...emptyData(), handoffTransfers }));
    expect(data.handoffTransfers).toEqual([eintrag("claude"), eintrag("codex")]);
  });

  it("reserviert nach zwei Abschlüssen genau ein Ziel und verwirft Quittungen aus der Nachbarsitzung", async () => {
    const store = speicher().laden();
    expect(store).toHaveProperty("handoffs");
    const von = store.handoffs;
    await von.begin("quelle-a", "vorgang-a", TAG);
    await von.begin("quelle-b", "vorgang-b", TAG);
    const abschliessen = () => von.ready("vorgang-a", "codex", ORDNER, PFAD, AUFTRAG);
    const abschluesse = await Promise.all([abschliessen(), abschliessen()]);
    expect(abschluesse.map((r) => r.ok && r.changed)).toEqual([true, false]);
    const reservierungen = await Promise.all([
      von.bindTarget("vorgang-a", "ziel-a"), von.bindTarget("vorgang-a", "zweites-ziel"),
    ]);
    expect(reservierungen.map((r) => r.ok && r.changed)).toEqual([true, false]);
    expect(von.all().filter((r) => "targetId" in r)).toHaveLength(1);
    expect(await von.confirm("vorgang-a", "ziel-a")).toEqual({ ok: false, reason: "wrong-state" });
    await von.expectConfirmation("vorgang-a", "ziel-a");
    expect(await von.confirm("vorgang-a", "quelle-b")).toEqual({ ok: false, reason: "conflict" });
    expect(von.get("vorgang-a")?.status).toBe("awaiting-confirmation");
    expect(await von.confirm("vorgang-a", "ziel-a")).toMatchObject({ ok: true, changed: true });
    expect(await von.confirm("vorgang-a", "ziel-a")).toMatchObject({ ok: true, changed: false });
    expect(von.get("vorgang-b")?.status).toBe("storing");
  });
});

describe("Dauerhafte Sitzungsübergabe", () => {
  it("bindet Herkunft, lokalen Tag, Ziel und Auftrag über Neustarts und zeigt ungewissen Empfang", async () => {
    const disk = speicher();
    let von = disk.laden().handoffs;
    expect(von.all()).toEqual([]);
    await von.begin("quelle", "vorgang", TAG);
    von = disk.laden().handoffs;
    expect(von.get("vorgang")).toMatchObject({ sourceId: "quelle", startedDay: TAG, status: "storing" });
    expect(await von.begin("nebenquelle", "vorgang", TAG)).toEqual({ ok: false, reason: "conflict" });
    expect(await von.begin("quelle", "vorgang", "2026-12-12")).toEqual({ ok: false, reason: "conflict" });
    expect(await von.begin("quelle", "vorgang", TAG)).toMatchObject({ ok: true, changed: false });
    expect(await von.ready("vorgang", "shell" as "claude", ORDNER, PFAD, AUFTRAG)).toEqual({ ok: false, reason: "invalid" });
    await von.ready("vorgang", "claude", ORDNER, PFAD, AUFTRAG);

    von = disk.laden().handoffs;
    expect(von.get("vorgang")).toMatchObject({ status: "ready", handoffPath: PFAD });
    expect(JSON.stringify(disk.stand())).not.toContain(AUFTRAG);
    expect(await von.ready("vorgang", "codex", ORDNER, PFAD, AUFTRAG)).toEqual({ ok: false, reason: "conflict" });
    expect(await von.ready("vorgang", "claude", "/anders", PFAD, AUFTRAG)).toEqual({ ok: false, reason: "conflict" });
    expect(await von.ready("vorgang", "claude", ORDNER, "/anders.md", AUFTRAG)).toEqual({ ok: false, reason: "conflict" });
    expect(await von.ready("vorgang", "claude", ORDNER, PFAD, "Anderer Auftrag")).toEqual({ ok: false, reason: "conflict" });
    await von.bindTarget("vorgang", "ziel");

    von = disk.laden().handoffs;
    expect(von.get("vorgang")).toMatchObject({ status: "reserved", targetId: "ziel" });
    expect(await von.bindTarget("vorgang", "ziel")).toMatchObject({ ok: true, changed: false });
    expect(await von.bindTarget("vorgang", "neues-ziel")).toEqual({ ok: false, reason: "conflict" });
    expect(await von.ready("vorgang", "claude", ORDNER, PFAD, AUFTRAG)).toMatchObject({ ok: true, changed: false });
    const sendeversuche = await Promise.all([
      von.expectConfirmation("vorgang", "ziel"), von.expectConfirmation("vorgang", "ziel"),
    ]);
    expect(sendeversuche.map((r) => r.ok && r.changed)).toEqual([true, false]);

    von = disk.laden().handoffs;
    expect(von.get("vorgang")).toMatchObject({ status: "awaiting-confirmation", targetId: "ziel" });
    expect(await von.expectConfirmation("vorgang", "ziel")).toMatchObject({ ok: true, changed: false });
    await von.markUncertain("vorgang", "ziel");

    von = disk.laden().handoffs;
    expect(von.get("vorgang")).toMatchObject({ status: "uncertain", targetId: "ziel" });
    expect(await von.expectConfirmation("vorgang", "ziel")).toEqual({ ok: false, reason: "wrong-state" });
    expect(await von.confirm("vorgang", "andere-sitzung")).toEqual({ ok: false, reason: "conflict" });
    await von.confirm("vorgang", "ziel");

    von = disk.laden().handoffs;
    expect(von.get("vorgang")).toMatchObject({ status: "confirmed", targetId: "ziel" });
    expect(await von.confirm("vorgang", "ziel")).toMatchObject({ ok: true, changed: false });
    expect(await von.markUncertain("vorgang", "ziel")).toEqual({ ok: false, reason: "wrong-state" });
  });

  it("erteilt bei Schreibfehlern keine Versandfreigabe und wartet bei Quittierungsfehlern weiter", async () => {
    let stand = emptyData();
    let schreibenFehlgeschlagen = false;
    const fehler: unknown[] = [];
    const laden = () => new SessionStore(abbild(stand), async (data) => {
      if (schreibenFehlgeschlagen) throw new Error("Datenträger voll");
      stand = abbild(data);
    }, new FakeTimers(), 300, (f) => fehler.push(f));
    const store = laden();
    const von = store.handoffs;
    await von.begin("quelle", "vorgang", TAG);
    await von.ready("vorgang", "codex", ORDNER, PFAD, AUFTRAG);

    schreibenFehlgeschlagen = true;
    expect(await von.bindTarget("vorgang", "ziel")).toEqual({ ok: false, reason: "save-failed" });
    await expect(store.flush()).resolves.toBeUndefined();
    expect(laden().handoffs.get("vorgang")?.status).toBe("ready");
    expect(von.get("vorgang")?.status).toBe("ready");

    schreibenFehlgeschlagen = false;
    expect(await von.bindTarget("vorgang", "ziel")).toMatchObject({ ok: true, changed: true });
    schreibenFehlgeschlagen = true;
    expect(await von.expectConfirmation("vorgang", "ziel")).toEqual({ ok: false, reason: "save-failed" });
    expect(laden().handoffs.get("vorgang")?.status).toBe("reserved");
    schreibenFehlgeschlagen = false;
    expect(await von.expectConfirmation("vorgang", "ziel")).toMatchObject({ ok: true, changed: true });

    schreibenFehlgeschlagen = true;
    expect(await von.confirm("vorgang", "ziel")).toEqual({ ok: false, reason: "save-failed" });
    expect(await laden().handoffs.expectConfirmation("vorgang", "ziel")).toMatchObject({ ok: true, changed: false });
    expect(fehler).toHaveLength(3);
  });

  it("wartet auf ältere Snapshots und übernimmt die Reservierung in nachfolgenden Snapshots", async () => {
    let stand = emptyData();
    let verzögert = false;
    let älterenAbschliessen: () => void = () => { throw new Error("Kein älterer Snapshot gestartet"); };
    const begonneneSpeicherungen: Array<string | undefined> = [];
    const statusfolge: Array<string | undefined> = [];
    const timers = new FakeTimers();
    const store = new SessionStore(stand, async (data) => {
      begonneneSpeicherungen.push(data.handoffTransfers?.[0]?.status);
      if (verzögert) {
        verzögert = false;
        await new Promise<void>((resolve) => { älterenAbschliessen = resolve; });
      }
      stand = abbild(data);
      statusfolge.push(stand.handoffTransfers?.[0]?.status);
    }, timers, 300);
    await store.handoffs.begin("quelle", "vorgang", TAG);
    await store.handoffs.ready("vorgang", "codex", ORDNER, PFAD, AUFTRAG);
    await store.flush();

    verzögert = true;
    store.setOpenAtUnload(["alter-tab"]);
    timers.advance(300);
    const reservierung = store.handoffs.bindTarget("vorgang", "ziel");
    store.setOpenAtUnload(["neuer-tab"]);
    timers.advance(300);
    await Promise.resolve();
    expect(begonneneSpeicherungen).toEqual(["storing", "ready", "ready"]);
    expect(statusfolge).toEqual(["storing", "ready"]);

    älterenAbschliessen();
    expect(await reservierung).toMatchObject({ ok: true, changed: true });
    await store.flush();
    expect(statusfolge).toEqual(["storing", "ready", "ready", "reserved", "reserved"]);
    expect(stand.openAtUnload).toEqual(["neuer-tab"]);
    expect(stand.handoffTransfers).toMatchObject([{ status: "reserved", targetId: "ziel" }]);
  });

  it("lädt Altbestände und übernimmt nur definierte Übergabefelder", () => {
    expect(parseDataText(JSON.stringify(emptyData())).data.handoffTransfers).toBeUndefined();
    const alt = {
      sourceId: "quelle", requestId: "alt", startedDay: TAG, status: "storing",
      prompt: AUFTRAG, targetId: "unzulässig solange gespeichert wird",
    };
    const parsed = parseDataText(JSON.stringify({
      ...emptyData(), handoffTransfers: [alt, alt, { ...alt, requestId: "defekt", status: "reserved" }],
    }));
    expect(parsed.reason).toBeNull();
    expect(parsed.data.handoffTransfers).toEqual([{ sourceId: "quelle", requestId: "alt", startedDay: TAG, status: "storing" }]);
  });
});

it("reserviert nur frische IDs und akzeptiert die Wiederholung der eigenen Reservierung nach Tab-Erzeugung", async () => {
  const store = speicher().laden();
  const von = store.handoffs;
  await von.begin("quelle-a", "vorgang-a", TAG);
  await von.begin("quelle-b", "vorgang-b", TAG);
  await von.ready("vorgang-a", "codex", ORDNER, PFAD, AUFTRAG);
  store.add({ id: "bestand", name: "Shell", kind: "shell", cwd: ORDNER, createdAt: TAG });
  expect(await von.bindTarget("vorgang-a", "quelle-b")).toEqual({ ok: false, reason: "conflict" });
  expect(await von.bindTarget("vorgang-a", "bestand")).toEqual({ ok: false, reason: "conflict" });
  expect(await von.bindTarget("vorgang-a", "ziel")).toMatchObject({ ok: true, changed: true });
  store.add({ id: "ziel", name: "Codex", kind: "codex", cwd: ORDNER, createdAt: TAG });
  expect(await von.bindTarget("vorgang-a", "ziel")).toMatchObject({ ok: true, changed: false });
});

it("verlangt eine Speicherbestätigung für die Versandfreigabe, auch wenn der gewöhnliche Schreibweg still fehlschlägt", async () => {
  let stand = emptyData();
  let verwirft = false;
  const store = new SessionStore(stand, async (data, confirmOnDisk) => {
    if (!verwirft) stand = abbild(data);
    else if (confirmOnDisk) throw new Error("Die Datei enthält den gesendeten Stand nicht.");
  }, new FakeTimers());
  const von = store.handoffs;
  await von.begin("quelle", "vorgang", TAG);
  await von.ready("vorgang", "codex", ORDNER, PFAD, AUFTRAG);
  await von.bindTarget("vorgang", "ziel");
  verwirft = true;
  expect(await von.expectConfirmation("vorgang", "ziel")).toEqual({ ok: false, reason: "save-failed" });
  expect(stand.handoffTransfers?.[0]?.status).toBe("reserved");
});

it("lässt während einer laufenden Reservierung keine gewöhnliche Sitzung mit der Ziel-ID entstehen", async () => {
  let store: SessionStore;
  const eintrag: ReturnType<SessionStore["add"]>[] = [];
  const ziel = { id: "ziel", name: "Shell", kind: "shell" as const, cwd: ORDNER, createdAt: TAG };
  store = new SessionStore(emptyData(), async (data) => {
    if (data.handoffTransfers?.[0]?.status === "reserved") eintrag.push(store.add(ziel));
  }, new FakeTimers());
  await store.handoffs.begin("quelle", "vorgang", TAG);
  await store.handoffs.ready("vorgang", "codex", ORDNER, PFAD, AUFTRAG);
  expect(await store.handoffs.bindTarget("vorgang", "ziel")).toMatchObject({ ok: true, changed: true });
  expect(eintrag).toMatchObject([{ ok: false }]);
  expect(store.get("ziel")).toBeNull();
});

it("ältere Abbilder und verspätete Fehler überstimmen einen neuen Versandversuch nicht", async () => {
  const transfers = speicher().laden().handoffs;
  await transfers.begin("quelle", "req", TAG);
  await transfers.ready("req", "codex", ORDNER, PFAD, AUFTRAG);
  await transfers.bindTarget("req", "ziel");
  await transfers.expectConfirmation("req", "ziel");
  const old = transfers.all();
  expect((await transfers.reserveUnsent("req", "ziel", 0)).ok).toBe(true);
  const retry = transfers.all();
  const { mergeHandoffProgress, parseHandoffTransfers } = await import("../src/core/handoff-transfer");
  expect(mergeHandoffProgress(old, retry)).toEqual(retry);
  expect(mergeHandoffProgress(retry, old)).toEqual(retry);
  expect(parseHandoffTransfers(JSON.parse(JSON.stringify(retry)))).toEqual(retry);
  await transfers.expectConfirmation("req", "ziel");
  expect(await transfers.reserveUnsent("req", "ziel", 0)).toEqual({ ok: false, reason: "conflict" });
  expect(transfers.get("req")).toMatchObject({ status: "awaiting-confirmation", attempt: 1 });
});
