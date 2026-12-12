import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { emptyData, parseDataText, type CockpitData } from "../src/core/session-model";
import { SessionStore } from "../src/core/session-store";
import { openPluginDataGeneration, PluginDataPersistence } from "../src/host/plugin-data";
import { FakeTimers } from "./helpers/fakes";
import { ROOT } from "./helpers/files";

// Obsidians loadData fängt kaputtes JSON selbst ab (console.error „failed to read JSON“) und liefert
// undefined wie bei fehlender Datei. Gemessen am 04.10.2026 mit Obsidian 1.13.7 (readJson im App-Code).
// Wer data.json über loadData liest, sieht die kaputte Datei nie: keine Notice, keine Sicherung.
describe("data.json wird selbst gelesen", () => {
  it("main.ts ruft loadData nicht auf und nutzt parseDataText", () => {
    const main = readFileSync(join(ROOT, "src/main.ts"), "utf8");
    expect(main).not.toMatch(/\bloadData\s*\(/);
    expect(main).toMatch(/\bparseDataText\s*\(/);
  });
  it("bindet Laden und Speichern an dieselbe Plugin-Datengeneration", () => {
    const main = readFileSync(join(ROOT, "src/main.ts"), "utf8");
    expect(/openPluginDataGeneration\(this\.app\.vault, pfad\)/.test(main)).toBe(true);
    expect(/await pluginData\.ready;[\s\S]*await adapter\.read\(pfad\)/.test(main)).toBe(true);
    expect(/savePrimary: \(d\) => this\.saveData\(d\)/.test(main)).toBe(true);
    expect(/data = await persistence\.recover\(data, raw, readSucceeded\)/.test(main)).toBe(true);
    expect(/pluginData\.write\(\(\) => persistence\.save\(d, confirmOnDisk\)\)/.test(main)).toBe(true);
    expect(/writeRecoveryAtomic:[\s\S]*return writeFileAtomic\(/.test(main)).toBe(true);
    expect(/pluginData\.finish\(store\.flush\(\)\)/.test(main)).toBe(true);
  });
});

const DATENPFAD = ".obsidian/plugins/glasscockpit/data.json";

function signal() {
  let auslösen: () => void = () => { throw new Error("Signal fehlt"); };
  const warte = new Promise<void>((resolve) => { auslösen = resolve; });
  return { warte, auslösen };
}

async function vorbereiten(store: SessionStore) {
  await store.handoffs.begin("quelle", "vorgang", "2026-12-11");
  await store.handoffs.ready("vorgang", "codex", "/projekt", "/projekt/handoff.md", "Prüfen.");
  await store.handoffs.bindTarget("vorgang", "ziel");
}

describe("Plugin-Datengenerationen", () => {
  it("wartet sogar nach einer Modul-Neuauswertung auf den alten Unload und vergibt die Sendefreigabe nur einmal", async () => {
    const vault = {};
    const speicher = dateispeicher();
    let alterFlushVerzögert = false;
    const flushBegonnen = signal();
    const flushFortsetzen = signal();
    const save = async (data: CockpitData) => {
      if (alterFlushVerzögert) {
        alterFlushVerzögert = false;
        flushBegonnen.auslösen();
        await flushFortsetzen.warte;
      }
      speicher.primary = JSON.stringify(data);
    };
    const alt = openPluginDataGeneration(vault, DATENPFAD);
    const laden = (generation: ReturnType<typeof openPluginDataGeneration>) => speicher.laden(save, generation);
    const alterStore = await laden(alt);
    await vorbereiten(alterStore);
    alterFlushVerzögert = true;
    alterStore.setOpenAtUnload(["alter-tab"]);
    alt.finish(alterStore.flush());
    await flushBegonnen.warte;

    vi.resetModules();
    const neuBewertet = await import("../src/host/plugin-data");
    const neu = neuBewertet.openPluginDataGeneration(vault, DATENPFAD);
    let bereitsGelesen = false;
    const neuerStore = neu.ready.then(() => {
      bereitsGelesen = true;
      return laden(neu);
    });
    try {
      // Ein unabhängiger Vault mit gleichem relativen Pfad wartet nicht auf diesen Flush.
      const anderswo = neuBewertet.openPluginDataGeneration({}, DATENPFAD);
      await anderswo.ready;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      expect(bereitsGelesen).toBe(false);
    } finally {
      flushFortsetzen.auslösen();
    }
    const geladen = await neuerStore;
    expect(geladen.openAtUnload()).toEqual(["alter-tab"]);
    expect(await geladen.handoffs.expectConfirmation("vorgang", "ziel")).toMatchObject({ ok: true, changed: true });
    const verspätet = vi.fn(async () => { speicher.primary = JSON.stringify(emptyData()); });
    await expect(alt.write(verspätet)).rejects.toThrow();
    expect(verspätet).not.toHaveBeenCalled();

    const erneut = neuBewertet.openPluginDataGeneration(vault, DATENPFAD);
    await erneut.ready;
    expect(await (await laden(erneut)).handoffs.expectConfirmation("vorgang", "ziel")).toMatchObject({ ok: true, changed: false });
  });

  it("entdeckt ein aufgelöstes saveData ohne Dateischreibzugriff", async () => {
    const speicher = dateispeicher();
    let adapterFehlerAbgefangen = false;
    const store = await speicher.laden(async (data) => {
      if (!adapterFehlerAbgefangen) speicher.primary = JSON.stringify(data);
    });
    await vorbereiten(store);
    adapterFehlerAbgefangen = true;
    expect(await store.handoffs.expectConfirmation("vorgang", "ziel")).toEqual({ ok: false, reason: "save-failed" });
    expect(parseDataText(speicher.primary).data.handoffTransfers?.[0]?.status).toBe("reserved");
    adapterFehlerAbgefangen = false;
    expect(await store.handoffs.expectConfirmation("vorgang", "ziel")).toMatchObject({ ok: true, changed: true });
  });
});

function dateispeicher() {
  const speicher = {
    primary: JSON.stringify(emptyData()) as string | null,
    recovery: null as string | null,
    recoveryReadError: false,
    primaryReadError: false,
    recoveryWriteError: false,
    recoveryWriteUnverified: false,
    primaryWrites: 0,
    async laden(
      savePrimary?: (data: CockpitData) => Promise<void>,
      generation = openPluginDataGeneration({}, DATENPFAD),
    ) {
      await generation.ready;
      const persistence = new PluginDataPersistence({
        readPrimary: async () => {
          if (speicher.primaryReadError) throw new Error("Daten nicht lesbar");
          return speicher.primary ?? "";
        },
        savePrimary: async (data) => {
          speicher.primaryWrites++;
          if (savePrimary) await savePrimary(data);
          else speicher.primary = JSON.stringify(data);
        },
        readRecovery: async () => {
          if (speicher.recoveryReadError) throw new Error("Sicherung nicht lesbar");
          return speicher.recovery;
        },
        writeRecoveryAtomic: async (raw) => {
          if (speicher.recoveryWriteError) throw new Error("Rename fehlgeschlagen");
          speicher.recovery = raw;
          if (speicher.recoveryWriteUnverified) speicher.recoveryReadError = true;
        },
      });
      const data = await persistence.recover(parseDataText(speicher.primary).data, speicher.primary);
      return new SessionStore(data, (snapshot, bestätigen) => generation.write(
        () => persistence.save(snapshot, bestätigen),
      ), new FakeTimers());
    },
  };
  return speicher;
}

describe("Wiederherstellung von Übergaben", () => {
  it("erteilt nach einem Teilschreibfehler beim Bestätigen und erneutem Laden keine zweite Versandfreigabe", async () => {
    const speicher = dateispeicher();
    let teilschreiben = false;
    const zuerst = await speicher.laden(async (data) => {
      speicher.primary = teilschreiben ? "{" : JSON.stringify(data);
    });
    await vorbereiten(zuerst);
    expect(await zuerst.handoffs.expectConfirmation("vorgang", "ziel")).toMatchObject({ ok: true, changed: true });
    teilschreiben = true;
    expect(await zuerst.handoffs.confirm("vorgang", "ziel")).toEqual({ ok: false, reason: "save-failed" });
    expect(speicher.primary).toBe("{");
    const danach = await speicher.laden();
    expect(danach.handoffs.get("vorgang")?.status).toBe("confirmed");
    expect(await danach.handoffs.expectConfirmation("vorgang", "ziel")).toEqual({ ok: false, reason: "wrong-state" });
    expect(speicher.recovery).not.toContain("Prüfen.");
  });

  it("sichert den Stand vor einem gewöhnlichen Snapshotfehler auch beim ersten Laden aus einer älteren Version", async () => {
    const speicher = dateispeicher();
    const zuerst = await speicher.laden();
    await vorbereiten(zuerst);
    await zuerst.handoffs.expectConfirmation("vorgang", "ziel");
    speicher.recovery = null;
    const ausAltbestand = await speicher.laden(async () => { speicher.primary = "{"; });
    ausAltbestand.setOpenAtUnload(["tab"]);
    await ausAltbestand.flush();
    const danach = await speicher.laden();
    expect(danach.handoffs.get("vorgang")?.status).toBe("awaiting-confirmation");
    expect(await danach.handoffs.expectConfirmation("vorgang", "ziel")).toMatchObject({ ok: true, changed: false });
  });

  it("sperrt den Übergang bei Ausfall der Wiederherstellung vor dem primären Schreibzugriff", async () => {
    const speicher = dateispeicher();
    const store = await speicher.laden();
    await vorbereiten(store);
    const schreibenVorher = speicher.primaryWrites;
    speicher.recoveryWriteError = true;
    expect(await store.handoffs.expectConfirmation("vorgang", "ziel")).toEqual({ ok: false, reason: "save-failed" });
    expect(speicher.primaryWrites).toBe(schreibenVorher);
    store.setOpenAtUnload(["eigener-tab"]);
    await store.flush();
    expect(parseDataText(speicher.primary).data.openAtUnload).toEqual(["eigener-tab"]);
    speicher.recoveryWriteError = false;
    expect(await store.handoffs.expectConfirmation("vorgang", "ziel")).toMatchObject({ ok: true, changed: true });
  });

  it("löst auch bei abgebrochener Rückleseprüfung der atomaren Kopie oder der Primärdatei keinen erneuten Versand aus", async () => {
    for (const datei of ["recovery", "primary"]) {
      const speicher = dateispeicher();
      const store = await speicher.laden();
      await vorbereiten(store);
      speicher.recoveryWriteUnverified = datei === "recovery";
      speicher.primaryReadError = datei === "primary";
      expect(await store.handoffs.expectConfirmation("vorgang", "ziel")).toEqual({ ok: false, reason: "save-failed" });
      speicher.recoveryReadError = false;
      speicher.primaryReadError = false;
      const danach = await speicher.laden();
      expect(danach.handoffs.get("vorgang")?.status).toBe("awaiting-confirmation");
      expect(await danach.handoffs.expectConfirmation("vorgang", "ziel")).toMatchObject({ ok: true, changed: false });
    }
  });

  it("liest die vorübergehend unbestätigte Nebenstelle im selben Store erneut und speichert keinen älteren Primärzustand", async () => {
    const speicher = dateispeicher();
    const store = await speicher.laden();
    await vorbereiten(store);
    speicher.recoveryWriteUnverified = true;
    expect(await store.handoffs.expectConfirmation("vorgang", "ziel")).toEqual({ ok: false, reason: "save-failed" });
    expect(parseDataText(speicher.primary).data.handoffTransfers?.[0]?.status).toBe("reserved");
    speicher.recoveryWriteUnverified = false;
    speicher.recoveryReadError = false;
    store.setOpenAtUnload(["tab"]);
    await store.flush();
    const data = parseDataText(speicher.primary).data;
    expect(data.openAtUnload).toEqual(["tab"]);
    expect(data.handoffTransfers?.[0]?.status).toBe("awaiting-confirmation");
    // Der erste Versuch erteilte keine Freigabe. Sein eindeutiger Wiederholungsversuch darf sie im selben Store erhalten.
    expect(await store.handoffs.expectConfirmation("vorgang", "ziel")).toMatchObject({ ok: true, changed: true });
    const danach = await speicher.laden();
    expect(await danach.handoffs.expectConfirmation("vorgang", "ziel")).toMatchObject({ ok: true, changed: false });
  });

  it("erhält fortgeschrittene Positionen bei einem älteren Primärsnapshot und sperrt widersprüchliche Zuordnungen", async () => {
    const speicher = dateispeicher();
    const store = await speicher.laden();
    await vorbereiten(store);
    const reservierterStand = speicher.primary;
    await store.handoffs.expectConfirmation("vorgang", "ziel");
    speicher.primary = reservierterStand;
    const danach = await speicher.laden();
    expect(danach.handoffs.get("vorgang")?.status).toBe("awaiting-confirmation");
    expect(await danach.handoffs.expectConfirmation("vorgang", "ziel")).toMatchObject({ ok: true, changed: false });

    speicher.primary = reservierterStand?.replace('"targetId":"ziel"', '"targetId":"fremd"') ?? null;
    const konflikt = await speicher.laden();
    expect(await konflikt.handoffs.expectConfirmation("vorgang", "fremd")).toEqual({ ok: false, reason: "save-failed" });
  });

  it("lässt normale Saves nach kaputten Altdaten zu und merkt sich die unbekannte Übergabehistorie", async () => {
    const speicher = dateispeicher();
    const zuerst = await speicher.laden();
    await vorbereiten(zuerst);
    speicher.recoveryReadError = true;
    const danach = await speicher.laden();
    expect(await danach.handoffs.expectConfirmation("vorgang", "ziel")).toEqual({ ok: false, reason: "save-failed" });
    speicher.recoveryReadError = false;
    speicher.recovery = null;
    speicher.primary = "{";
    const ohneBeleg = await speicher.laden();
    speicher.recoveryWriteError = true;
    ohneBeleg.setOpenAtUnload(["tab"]);
    await ohneBeleg.flush();
    expect(speicher.primary).toBe("{");
    speicher.recoveryWriteError = false;
    expect(ohneBeleg.updateSetting("maxSessions", 7)).toEqual({ ok: true });
    await ohneBeleg.flush();
    const repariert = parseDataText(speicher.primary).data;
    expect(repariert.openAtUnload).toEqual(["tab"]);
    expect(repariert.settings.maxSessions).toBe(7);
    expect(await (await speicher.laden()).handoffs.begin("quelle", "vorgang", "2026-12-11")).toEqual({
      ok: false, reason: "save-failed",
    });
  });
});

it("holt nach einem Absturz an der Grenze zwischen atomarer Sicherung und primärem Schreiben keinen Versand nach", async () => {
  const speicher = dateispeicher();
  let hauptschreibenUnterbrochen = false;
  const store = await speicher.laden(async (data) => {
    if (hauptschreibenUnterbrochen) throw new Error("Hauptschreiben unterbrochen");
    speicher.primary = JSON.stringify(data);
  });
  await vorbereiten(store);
  hauptschreibenUnterbrochen = true;
  expect(await store.handoffs.expectConfirmation("vorgang", "ziel")).toEqual({ ok: false, reason: "save-failed" });
  expect(parseDataText(speicher.primary).data.handoffTransfers?.[0]?.status).toBe("reserved");
  const neuerProzess = await speicher.laden();
  expect(neuerProzess.handoffs.get("vorgang")?.status).toBe("awaiting-confirmation");
  expect(await neuerProzess.handoffs.expectConfirmation("vorgang", "ziel")).toMatchObject({ ok: true, changed: false });
});
