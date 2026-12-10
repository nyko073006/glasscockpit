import { readFileSync } from "node:fs";
import { join } from "node:path";
import { de } from "../../src/core/texts/de";
import { ROOT } from "./files";

/**
 * Quelltext der Einstellungsseite mit den deutschen Texten an Stelle der Tabellenzugriffe (`t["settings.x.name"]`).
 * Die Verkabelungswächter prüfen Reihenfolge, Schlüssel und Wortlaut der deutschen Texte im Quelltext; seit Abend 46
 * stehen die Texte in der Tabelle, hier werden sie wieder eingesetzt, damit die Wächter dieselbe Aussage behalten.
 */
export function settingsTabSource(): string {
  const source = readFileSync(join(ROOT, "src/host/settings-tab.ts"), "utf8");
  return source.replace(/(?:\bt|this\.texts\(\))\["(settings\.[\w.]+)"\](?:\(([^()]*)\))?/g, (all: string, key: string, args: string | undefined, offset: number, whole: string) => {
    const value = (de as Record<string, unknown>)[key];
    if (typeof value === "string") return JSON.stringify(value);
    // Textfunktion: Die Argumente des Aufrufs stehen als ${…} im Text (`(mod)` ergibt ${mod}, `(r.reason)` ergibt ${r.reason}).
    if (typeof value === "function" && args === undefined) throw new Error(`Textfunktion ${key} ohne einfachen Aufruf (innere Klammern oder kein Aufruf): Argument vorher in eine Variable ziehen`);
    if (whole[offset + all.length] === "(") throw new Error(`Aufruf mit inneren Klammern bei ${key}: Argument vorher in eine Variable ziehen`);
    if (typeof value === "function") return `\`${(value as (...a: string[]) => string)(...(args ?? "").split(",").map((a) => "${" + a.trim() + "}"))}\``;
    throw new Error(`Textschlüssel fehlt in de: ${key}`);
  });
}
