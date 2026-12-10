import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { radarFullHint, radarVisibleHint, addRadar, canAddRadar, removeRadar, renameRadar, setRadarFile } from "../src/core/radar-list";
import { SessionStore } from "../src/core/session-store";
import { FakeTimers } from "./helpers/fakes";
import { DEFAULT_SETTINGS, parseSettings, validateSetting, type RadarEntry } from "../src/core/settings";
import { RADAR_SLOTS } from "../src/core/constants";
import { texts, type Reason } from "../src/core/i18n";
import { settingsTabSource } from "./helpers/settings-source";
import { isGerman } from "../scripts/lib/german-literals.ts";

const grund = (r: Reason | null) => r?.(texts("de")) ?? null;

// Abend 21.3: Radar-Liste der Einstellungsseite als reine Logik.
const one: RadarEntry[] = [{ name: "Test", stateFile: "~/x/state.json" }];

describe("Radar-Liste bearbeiten", () => {
  it("hinzufügen hängt einen leeren Eintrag an, ohne die Eingabe zu ändern", () => {
    const out = addRadar([]);
    expect(out).toEqual([{ name: "", stateFile: "" }]);
    expect(one).toHaveLength(1);
    expect(addRadar(one)).toHaveLength(2);
  });
  it("bei voller Liste (RADAR_SLOTS) ist Hinzufügen gesperrt und ändert nichts", () => {
    const full = addRadar(addRadar([]));
    expect(full).toHaveLength(RADAR_SLOTS);
    expect(canAddRadar([])).toBe(true);
    expect(canAddRadar(one)).toBe(true);
    expect(canAddRadar(full)).toBe(false);
    expect(addRadar(full)).toEqual(full);
    expect(radarFullHint(texts("de"))).toContain(String(RADAR_SLOTS));
    expect(radarVisibleHint(texts("de"))).toContain("zwei");
  });
  it("entfernen nimmt genau den Eintrag, falscher Index ändert nichts", () => {
    const two: RadarEntry[] = [{ name: "A", stateFile: "a" }, { name: "B", stateFile: "b" }];
    expect(removeRadar(two, 0)).toEqual([{ name: "B", stateFile: "b" }]);
    expect(removeRadar(two, 1)).toEqual([{ name: "A", stateFile: "a" }]);
    expect(removeRadar(two, 5)).toEqual(two);
    expect(removeRadar(two, -1)).toEqual(two);
  });
  it("umbenennen und Pfad setzen treffen nur den Eintrag", () => {
    const two: RadarEntry[] = [{ name: "A", stateFile: "a" }, { name: "B", stateFile: "b" }];
    expect(renameRadar(two, 1, "Neu")).toEqual([{ name: "A", stateFile: "a" }, { name: "Neu", stateFile: "b" }]);
    expect(setRadarFile(two, 0, "~/z.json")).toEqual([{ name: "A", stateFile: "~/z.json" }, { name: "B", stateFile: "b" }]);
    expect(renameRadar(two, 9, "x")).toEqual(two);
  });
  it("jedes Ergebnis besteht die Prüfung der Einstellung", () => {
    expect(grund(validateSetting("radars", addRadar(addRadar([]))))).toBeNull();
    expect(grund(validateSetting("radars", renameRadar(one, 0, "Test")))).toBeNull();
  });
});

// Abend 46, Task 5 (d): Die Hinweise der Radar-Liste kommen aus der Texttabelle der gewählten Sprache.
describe("Radar-Hinweise zweisprachig", () => {
  it("deutsch: der Wortlaut von 0.4.2", () => {
    expect(radarFullHint(texts("de"))).toBe(`Es sind ${RADAR_SLOTS} Radare eingetragen, mehr passen nicht ins Bild. Erst einen entfernen.`);
    expect(radarVisibleHint(texts("de"))).toBe("Im Cockpit erscheinen höchstens zwei Radare. Eine fehlende Datei zeigt die Lampe grau, eine kaputte oder unlesbare rot.");
  });
  it("englisch: eigener englischer Text mit der Platzzahl", () => {
    expect(radarFullHint(texts("en"))).toBe(`${RADAR_SLOTS} radars are set up. There is no room for more. Remove one first.`);
    expect(radarVisibleHint(texts("en"))).toBe("The cockpit shows at most two radars. A missing file turns the lamp gray, a broken or unreadable one red.");
    for (const t of [radarFullHint(texts("en")), radarVisibleHint(texts("en"))]) {
      expect(isGerman(t), t).toBe(false);
      expect(t).not.toBe(radarFullHint(texts("de")));
      expect(t).not.toBe(radarVisibleHint(texts("de")));
    }
  });
});

describe("Vault-Ordner: Wurzel-Fallen", () => {
  it.each([".", "./", "./.", "a/./b", " . ", "/./"])("lehnt %j ab", (v) => {
    expect(grund(validateSetting("briefingsDir", v))).not.toBeNull();
    expect(grund(validateSetting("inboxDir", v))).not.toBeNull();
    expect(grund(validateSetting("dailyDir", v))).not.toBeNull();
  });
  it.each(["a/ ../b", "a/ ./b", " .. /a", "..\\x", "a\\..\\b", ".\\", "a\\.\\b", "a/..\\b"])("lehnt versteckte Segmente %j ab", (v) => {
    for (const k of ["briefingsDir", "inboxDir", "dailyDir"] as const) expect(grund(validateSetting(k, v)), `${k} ${v}`).not.toBeNull();
    for (const k of ["indexFile", "tasksFile"] as const) expect(grund(validateSetting(k, v + ".md")), `${k} ${v}`).not.toBeNull();
  });
  it("tasksFile: Punkt-Segmente abgelehnt, leer bleibt verboten, normale Datei gültig", () => {
    expect(grund(validateSetting("tasksFile", "./Tasks.md"))).not.toBeNull();
    expect(grund(validateSetting("tasksFile", "a/./Tasks.md"))).not.toBeNull();
    expect(grund(validateSetting("tasksFile", "a/ .. /Tasks.md"))).not.toBeNull();
    expect(grund(validateSetting("tasksFile", ""))).not.toBeNull();
    expect(grund(validateSetting("tasksFile", "Cockpit Tasks.md"))).toBeNull();
    expect(grund(validateSetting("tasksFile", "Ordner/Cockpit Tasks.md"))).toBeNull();
  });
  it("Grund nennt die Wurzel", () => {
    expect(grund(validateSetting("briefingsDir", "."))).toContain("Wurzel");
  });
  it.each(["", "  ", "Briefings", "a/b", "/a/b/", "…/x", ".hidden", "a.b/c"])("lässt %j zu", (v) => {
    expect(grund(validateSetting("briefingsDir", v))).toBeNull();
  });
  it("Dateien: . und .. als Segment werden abgelehnt, eine echte .md-Datei bleibt gültig", () => {
    expect(grund(validateSetting("indexFile", ".."))).not.toBeNull();
    expect(grund(validateSetting("indexFile", "."))).not.toBeNull();
    expect(grund(validateSetting("indexFile", "./index.md"))).not.toBeNull();
    expect(grund(validateSetting("indexFile", "Ordner/Index.md"))).toBeNull();
    expect(grund(validateSetting("indexFile", ""))).toBeNull();
  });
});

describe("Einstellungsseite (Quelltext)", () => {
  const src = settingsTabSource();
  it("hat Lint-Befehl, Radar-Liste mit Entfernen und gesperrtem Hinzufügen", () => {
    expect(src).toContain('"lintCommand", "Lint-Befehl"');
    expect(src).toContain("Entfernen");
    expect(src).toContain("canAddRadar");
    expect(src).toContain("setDisabled(full)");
    expect(src).toContain('updateSetting("radars"');
  });
  it("die fünf Vault-Pfade nennen „Leer = aus“", () => {
    for (const k of ["projectsRoot", "briefingsDir", "inboxDir", "indexFile", "dailyDir"]) {
      const line = src.split("\n").find((l) => l.includes(`textField("${k}"`)) ?? "";
      expect(line, k).toContain("Leer = aus");
    }
  });
});

describe("Radar-Änderung wirkt sofort (Verdrahtung)", () => {
  const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
  it("onSettingsChange liest bei geänderter Radar-Liste die Feed-Quelle neu", () => {
    const i = main.indexOf("store.onSettingsChange((s) =>", main.indexOf("const feedSource"));
    expect(i).toBeGreaterThan(-1);
    const block = main.slice(i, i + 500);
    expect(block).toContain("feedSettingsKey(s)");
    expect(readFileSync(new URL("../src/host/feed-source.ts", import.meta.url), "utf8")).toContain("s.focusHeading, s.radars");
    expect(block).toContain("feedSource.refresh()");
  });
});
