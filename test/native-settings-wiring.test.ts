import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "./helpers/files";
import { settingsTabSource } from "./helpers/settings-source";

const tab = settingsTabSource();
const main = readFileSync(join(ROOT, "src/main.ts"), "utf8");

describe("Abend 26 (5): Einstellungen verdrahtet", () => {
  it("Abschnitt mit Status und Knopf „Binärdateien laden“, der downloadNative mit den echten Abhängigkeiten ruft", () => {
    expect(tab).toContain("Binärdateien laden");
    expect(tab).toContain("nativeStatusText(");
    expect(tab).toContain("nativeInstalled(");
    expect(tab).toMatch(/downloadNative\([^)]*realDownloadDeps\(platform, this\.texts\(\)\)/s);
    expect(tab).toContain("this.plugin.manifest.version");
  });
  it("der Knopf ist während des Ladens gesperrt und das Ergebnis erscheint als Notice", () => {
    expect(tab).toMatch(/setDisabled\(true\)[\s\S]*downloadNative[\s\S]*this\.nativeBusy = false;\s*this\.refreshNative\?\.\(\)/);
    expect(tab).toMatch(/new Notice\([^;]*settings\.native\.failed[^;]*r\.reason\(current\)/);
  });
});

describe("Abend 40 (3): Aufräumen beim Laden verdrahtet", () => {
  it("onload räumt .native-download-* im Plugin-Ordner auf, auf allen Plattformen und ohne zu warten", () => {
    const onload = main.slice(main.indexOf("async onload()"), main.indexOf("onunload()"));
    expect(/const pluginDir = pluginDirOf\(this\.app, this\.manifest\);[\s\S]*if \(pluginDir\) \{\s*void cleanupStaleDownloads\(pluginDir\)/.test(onload)).toBe(true);
    expect(onload).toContain("r.inBenutzung > 0");
  });
});
