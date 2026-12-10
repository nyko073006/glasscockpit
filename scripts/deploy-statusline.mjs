// Kopiert statusline/statusline-command.sh atomar nach ~/.claude/statusline-command.sh.
// Atomar, weil laufende Sitzungen das Skript alle 30 Sekunden starten: temporäre Datei im Zielordner,
// chmod 755, dann rename. Nie direkt in die Zieldatei schreiben.
// Optional: Zielpfad als erstes Argument (Tests); Vorgabe ist ~/.claude/statusline-command.sh.
import { chmodSync, copyFileSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const QUELLE = join(ROOT, "statusline", "statusline-command.sh");
const ZIEL = process.argv[2] ? resolve(process.argv[2]) : join(homedir(), ".claude", "statusline-command.sh");

const ordner = dirname(ZIEL);
mkdirSync(ordner, { recursive: true });
function kopiereAtomar(quelle, ziel, modus) {
  const tmp = join(ordner, `.statusline.${process.pid}.tmp`);
  try {
    copyFileSync(quelle, tmp);
    chmodSync(tmp, modus);
    renameSync(tmp, ziel);
  } finally {
    rmSync(tmp, { force: true });
  }
}
const helfer = join(ordner, "fable-usage.mjs");
if (ZIEL === helfer) throw new Error("Statusskript und Helfer benötigen verschiedene Dateinamen.");
kopiereAtomar(join(ROOT, "statusline", "fable-usage.mjs"), helfer, 0o644);
kopiereAtomar(QUELLE, ZIEL, 0o755);
console.log(`Statuszeile kopiert: ${QUELLE} -> ${ZIEL}`);
