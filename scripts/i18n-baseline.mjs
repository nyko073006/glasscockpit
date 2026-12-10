// Erfasst den aktuellen deutschen Literalbestand als ratchet Baseline (je Datei die sortierte Textliste, Duplikate mehrfach).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { scanGerman } from "./lib/german-literals.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const erlaubte = JSON.parse(readFileSync(join(ROOT, "test/fixtures/german-literals-allowed.json"), "utf8"));
const scan = scanGerman(ROOT, ["src/core", "src/host", "src/main.ts"]);
const texte = Object.fromEntries(
  Object.entries(scan)
    .map(([datei, liste]) => [datei, liste.filter((text) => !(text in (erlaubte[datei] ?? {}))).sort()])
    .filter(([, liste]) => liste.length > 0),
);
const ziel = join(ROOT, "test/fixtures/german-literals-baseline.json");
const vorher = JSON.parse(readFileSync(ziel, "utf8"));

// Mehrfachmenge: Texte aus `liste`, die in `vergleich` nicht (mehr) vorkommen.
function fehlend(liste, vergleich) {
  const uebrig = Array.isArray(vergleich) ? [...vergleich] : [];
  return liste.filter((text) => {
    const index = uebrig.indexOf(text);
    if (index < 0) return true;
    uebrig.splice(index, 1);
    return false;
  });
}

const formatAlt = Object.values(vorher).some((wert) => !Array.isArray(wert));
if (formatAlt && !process.argv.includes("--raise")) {
  console.error("Baseline im alten Zahlenformat. Umstellung: npm run i18n:baseline -- --raise");
  process.exit(1);
}
const anhebungen = Object.entries(texte).map(([datei, liste]) => [datei, fehlend(liste, vorher[datei])]).filter(([, neu]) => neu.length > 0);
if (!process.argv.includes("--raise") && anhebungen.length) {
  for (const [datei, neu] of anhebungen) console.error(`${datei}: neu (+${neu.length}): ${neu.join(" | ")}`);
  console.error("Baseline-Erhöhung verweigert. Bewusste Erhöhung: npm run i18n:baseline -- --raise");
  process.exit(1);
}
writeFileSync(ziel, `${JSON.stringify(texte, null, 2)}\n`);
const summe = Object.values(texte).reduce((a, b) => a + b.length, 0);
console.log(`Baseline: ${Object.keys(texte).length} Dateien, ${summe} Literale (${ziel})`);
