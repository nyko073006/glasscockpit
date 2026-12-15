import { copyFileSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { CockpitSettings } from "../../src/core/settings.ts";

export const STARTER_ZIP = "glasscockpit-starter-vault.zip";
export const STARTER_NAME = "Glasscockpit Starter";

const projekt = "02 Projekte/Pausenlotse";
const ressourcen = "04 Ressourcen";
const daily = "05 Daily Notes";
const vorlage = ressourcen + "/Tagesvorlage";

// Nur einzeln freigegebene Quellen. Weder einen benutzten Vault noch .obsidian kopieren.
const notizen: Record<string, string> = {
  "Index.md": "Index.md",
  "TASKS.md": "TASKS.md",
  "Arbeitsregeln.md": "CLAUDE.md",
  "Arbeitsweise.md": "00 Kontext/Arbeitsweise.md",
  "Ideen.md": "01 Inbox/Ideen.md",
  "Pausenlotse.md": projekt + "/Pausenlotse - PMO HUB.md",
  "Pausenlotse.html": projekt + "/Pausenlotse.html",
  "Abnahme.md": projekt + "/Abnahme.md",
  "Fehlerlog.md": projekt + "/Fehlerlog.md",
  "Offline.md": projekt + "/Decisions/001 Offline.md",
  "Entwurf.md": projekt + "/Handoffs/2025-03-03 Entwurf.md",
  "Erweiterung.md": projekt + "/Handoffs/2025-03-04 Erweiterung.md",
  "Projektpflege.md": "03 Bereiche/Projektpflege.md",
  "Eigenes Projekt.md": ressourcen + "/Eigenes Projekt.md",
  "Tagesvorlage.md": vorlage + ".md",
  "2025-03-03.md": daily + "/2025-03-03.md",
  "2025-03-04.md": daily + "/2025-03-04.md",
  "Erste Skizze.md": "06 Archiv/Erste Skizze.md",
};

const settings = {
  language: "de", indexFile: "Index.md", tasksFile: "TASKS.md", tasksAddHeading: "Heute",
  inboxDir: "01 Inbox", dailyDir: daily, hubsDir: "02 Projekte", handoffsDir: "Handoffs", hubSuffix: " - PMO HUB.md",
  skipPermissions: false, codexSkipPermissions: false, autoHandoff: false, handoffRootsEnabled: false,
  remindersEnabled: false, todayBriefing: false, pullIntervalMin: 0, writeTokensFile: false, ideBridge: false,
  telegramOnDone: false, telegramOnQuestion: false,
} satisfies Partial<CockpitSettings>;

/** Baut nur den Inhalt neben dem geprüften Plugin. Keine Sitzungen oder lokalen Profilwerte. */
export function prepareStarter(root: string, stage: string): string {
  const quelle = join(root, "starter");
  if (!lstatSync(quelle).isDirectory()) throw new Error("starter muss ein echter Ordner sein");
  const vault = join(stage, STARTER_NAME);
  const config = join(vault, ".obsidian");
  const plugins = join(config, "plugins");
  mkdirSync(plugins, { recursive: true });
  mkdirSync(join(vault, "07 Anhaenge"));
  for (const [name, ziel] of Object.entries(notizen)) {
    const datei = join(quelle, name);
    if (!lstatSync(datei).isFile()) throw new Error(`Keine reguläre Starter-Datei: ${name}`);
    mkdirSync(dirname(join(vault, ziel)), { recursive: true });
    if (ziel === settings.indexFile) {
      // Das Cockpit zeigt das Alter des erzeugten Index an.
      const kopf = `---\ngenerated_at: "${new Date().toISOString()}"\n---\n`;
      writeFileSync(join(vault, ziel), kopf + readFileSync(datei, "utf8"));
    } else {
      copyFileSync(datei, join(vault, ziel));
    }
  }
  const json = (name: string, wert: unknown) =>
    writeFileSync(join(config, name + ".json"), JSON.stringify(wert, null, 2) + "\n");
  json("community-plugins", ["glasscockpit"]);
  json("app", { attachmentFolderPath: "07 Anhaenge" });
  json("daily-notes", { folder: daily, format: "YYYY-MM-DD", template: vorlage });
  const start = { id: "starter-note", type: "leaf", state: {
    type: "markdown", state: { file: settings.indexFile, mode: "preview" },
  } };
  json("workspace", {
    main: { id: "starter-main", type: "split", direction: "vertical",
      children: [{ id: "starter-tabs", type: "tabs", children: [start] }] },
    active: start.id,
  });
  return plugins;
}

export function writeStarterSettings(plugin: string): void {
  const data = { schemaVersion: 1, sessions: [], settings };
  writeFileSync(join(plugin, "data.json"), JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
}
