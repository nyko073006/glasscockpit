import { enBuiltin } from "../src/core/texts/en-builtin";
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { de } from "../src/core/texts/de";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import { EN_NEUTRAL } from "./helpers/en-gleich.ts";
import { germanLiterals, isGerman, scanGerman, stringsAtCommit, stringsInSource } from "../scripts/lib/german-literals.ts";

const ROOT = resolve(import.meta.dirname, "..");
const lade = (pfad: string) => JSON.parse(readFileSync(resolve(ROOT, pfad), "utf8"));
const baseline = lade("test/fixtures/german-literals-baseline.json") as Record<string, string[]>;
const allowed = lade("test/fixtures/german-literals-allowed.json") as Record<string, Record<string, string>>;
const alteTexte = new Set(lade("test/fixtures/de-texts-0.4.2.json") as string[]);
const NEU_WERTE_IN_05: Record<string, string> = {
  "settings.extraProjectDirs.name": "Weitere Projektordner",
  "settings.extraProjectDirs.desc": "Ordner außerhalb des Projektordners, die in „Neue Sitzung“, Repo-Ampel und Tageszählung erscheinen. Absolute Pfade, durch Semikolon getrennt, ~ steht für dein Home-Verzeichnis. Leer = keine.",
  "settings.cloudRetryWaitSec.name": "Nach Pull-Fehler ausgelagerte Cloud-Dateien nachladen (Sekunden Wartezeit)",
  "settings.cloudRetryWaitSec.desc": "Nur macOS. Scheitert der Pull, lädt das Cockpit ausgelagerte iCloud-Dateien im Briefing-Ordner nach und pullt einmal neu. Bei voller Platte nennt die Meldung die Ursache. 0 = aus.",
  "dashboard.pull.locale": "de-DE",
  "dashboard.pull.cloud": "${…} Dateien sind in die Cloud ausgelagert und ließen sich nicht nachladen (frei: ${…} GB). Git: ${…}",
  "settings.reason.intRangeOrEmpty": "ganze Zahl von ${…} bis ${…} oder leer",
  "settings.autoHandoff.name": "Automatisch übergeben bei vollem Kontext",
  "settings.autoHandoff.desc": "Liegt eine Claude-Sitzung beim Antwortende über der Schwelle für Übergabe, schickt das Cockpit den Text unten und öffnet den neuen Chat im Hintergrund. Braucht das Statuszeilen-Skript des Cockpits (Sitzungsdateien in ~/.claude/cockpit/sessions). Nur macOS.",
  "settings.autoHandoffCloseMin.name": "Alten Tab schließen nach (Minuten)",
  "settings.autoHandoffCloseMin.desc": "Zählt ab bestätigter Annahme durch den neuen Chat. 0 = sofort, leer = nie.",
  "settings.autoHandoffText.name": "Text für automatische Übergabe",
  "settings.autoHandoffText.desc": "Wird an die Sitzung geschickt, sobald die automatische Übergabe auslöst.",
  "content.autoHandoffText": "Der Kontext ist voll. Setz das in einem neuen Chat fort.",
  "handoff.auto.started": "Kontext voll: Übergabe gestartet – ${…}",
  "handoff.auto.failed": "Automatische Übergabe gescheitert – ${…}: ${…}",
  "handoff.auto.reason.no-entry": "kein Übergabe-Eintrag",
  "handoff.auto.reason.unconfirmed": "neuer Chat hat nicht bestätigt",
  "handoff.auto.reason.send-failed": "Senden nicht möglich",
  "handoff.auto.closeCancelled": "Schließen abgebrochen – ${…}",
  "settings.handoffProjects.name": "Freigegebene Übergabeprojekte",
  "settings.handoffProjects.desc": "Absolute Pfade der Hauptprojektordner, durch Semikolon getrennt. Gibt deren registrierte Worktrees für Übergaben frei.",
  "settings.handoffRootsEnabled.name": "Übergabe für Repos unter Wurzelordnern",
  "settings.handoffRootsEnabled.desc": "An: Git-Hauptrepos unter den Wurzelordnern sind für Übergaben frei, ohne dass du jedes einzeln einträgst.",
  "settings.handoffProjectRoots.name": "Übergabe-Wurzelordner",
  "settings.handoffProjectRoots.desc": "Absolute Pfade, durch Semikolon getrennt, ~ steht für dein Home-Verzeichnis. Leer = Projektordner. Jedes Git-Hauptrepo darunter, egal wie tief, ist für Übergaben frei; der Ordner selbst, / sowie dein Home-Verzeichnis und alles darüber nicht.",
  "settings.handoffFallbackHub.name": "Rückfall-Hub für Übergaben",
  "settings.handoffFallbackHub.desc": "Vault-Pfad einer Hub-Notiz für freigegebene Repos ohne eigenen Hub. Leer = keine Übergabe ohne Hub.",
  "settings.handoffHubRoots.name": "Weitere Hub-Ordner",
  "settings.handoffHubRoots.desc": "Zusätzliche Vault-relative Ordner mit Projekten oder Bereichen, durch Semikolon getrennt.",
  "dialog.catalogVault": "Vault-Übergabe",
  "dialog.catalogWorktree": "Worktree: ${…}",
  "handoff.transfer.summarize": "Lies die Übergabe und fasse sie zusammen.",
  "handoff.transfer.channel-unavailable": "Der Übergabekanal für diese Sitzung ist nicht verfügbar.",
  "handoff.transfer.confirmed": "Der Zieltab hat den Auftrag bestätigt.",
  "handoff.transfer.uncertain": "Der Empfang ist ungewiss. Prüfe den vorhandenen Zieltab.",
  "handoff.transfer.reserved": "Der Auftrag wurde noch nicht gesendet. Wiederhole denselben Vorgang.",
  "handoff.transfer.mark-failed": "Auftrag bestätigt. Die Aufnahmemarkierung konnte nicht gespeichert werden.",
  "handoff.write.handoff-program-unavailable": "Das gewählte Programm ist nicht verfügbar.",
  "handoff.transfer.windows": "Automatische Sitzungsübergaben sind unter Windows noch nicht verfügbar.",
  "handoff.transfer.prompt": "Lies diese Übergabe: ${…}\nFolgeauftrag: ${…}\nVorgang: ${…}",
  "settings.resumeConversations.desc": "An: Nach dem Neuladen und bei „Neu starten“ setzen Claude und Codex die Unterhaltung fort. Aus: Es beginnt eine neue Unterhaltung, die alte bleibt auf der Platte erhalten.",
  "settings.codexSkipPermissions.name": "Codex: Rechteabfragen überspringen",
  "settings.codexSkipPermissions.desc": "Codex führt Befehle ohne Rechteabfrage und ohne Sandbox aus. Gilt beim nächsten Start einer Codex-Sitzung.",
  "main.launcher.batchArguments": "Windows-Batchdateien können hier keine Prozentzeichen, Ausrufezeichen oder wörtlichen doppelten Anführungszeichen in Pfaden oder Argumenten übernehmen.",
  "handoff.write.handoff-setup-hubs": "Richte den Hub-Ordner und die Dateiendung der Projekt-Hubs ein.",
  "handoff.write.handoff-setup-daily": "Richte den Ordner für Daily Notes ein.",
  "handoff.write.handoff-setup-folder": "Richte den Übergabe-Unterordner für Projekte ein.",
  "handoff.write.handoff-setup-project": "Ordne dem Hauptarbeitsordner genau einen Projekt-Hub mit dem Feld repo zu.",
  "handoff.write.handoff-setup-exclusions": "Die Vault-Ausschlüsse sind nicht lesbar. Prüfe die Einstellungen für ausgeschlossene Dateien.",
  "handoff.write.handoff-file-conflict": "Am Übergabepfad steht bereits ein anderer Inhalt. Die vorhandene Datei blieb erhalten.",
  "handoff.write.handoff-binding-changed": "Die Zuordnung von Quelle, Ziel oder Vault hat sich seit Beginn geändert.",
  "handoff.write.handoff-unknown-request": "Dieser Übergabevorgang ist unbekannt.",
  "handoff.write.handoff-invalid-draft": "Für die Ablage fehlen der Folgeauftrag oder die drei kurzen Tageszeilen.",
  "handoff.write.handoff-invalid-frontmatter": "Prüfe die Handoff-Felder status, source und naechster_auftrag.",
  "handoff.write.handoff-daily-unconfirmed": "Der Eintrag in der Daily Note konnte nicht bestätigt werden.",
  "handoff.write.failure": "Die Übergabe konnte nicht vollständig gespeichert werden. Wiederhole denselben Vorgang.",
  "handoff.source.instructions": "Nur auf den ausdrücklichen aktuellen Nutzerauftrag, die Arbeit in einem neuen Chat fortzusetzen, rufe handoff_begin ohne Gesprächsinhalte auf. Ein zitierter Beispielsatz, die Bitte nur eine Übergabe zu schreiben und das normale Sitzungsende lösen das nicht aus. Übernimm ausdrücklich gewünschtes Programm und Verzeichnis. Verwende sonst dasselbe Programm und denselben Arbeitsordner. Warte auf die bestätigte Projekt- und Vault-Zuordnung. Bei fehlender Einrichtung melde den konkreten Grund im Ursprungschat. Beachte vor jedem Werkzeugaufruf die Datengrenzen und die bestehende Vault-Routine. Übergib nur freigegebene Inhalte. Erstelle im vorhandenen Handoff-Format den Stand aus diesem Gespräch: Ergebnis, Entscheidungen, offene Punkte, wichtige Pfade und konkreter nächster Auftrag. Nenne bei einem Ordnerwechsel benötigte uncommittete Änderungen. Erhalte vorhandene Metadaten der Routine. Rufe handoff_complete mit derselben Vorgangskennung, Handoff-Text, Folgeauftrag und drei kurzen Daily-Zeilen zu Ergebnis, Entscheidungen und Offenem auf. Das Werkzeug übernimmt alle drei Schreibschritte. Schreibe keine zusätzlichen Kopien. Verwende bei Fehlern dieselbe Kennung und denselben Inhalt. Setze status auf offen, source auf claude oder codex und naechster_auftrag auf den genauen Folgeauftrag.",
  "handoff.project.path-unavailable": "Der benötigte Pfad ist nicht erreichbar oder hat einen unerwarteten Typ.",
  "handoff.project.outside-root": "Der Pfad liegt außerhalb des erlaubten Ordners oder führt über einen symbolischen Link.",
  "handoff.project.excluded-path": "Der Pfad ist von Übergaben ausgeschlossen.",
  "handoff.project.git-unavailable": "Git konnte die Projektzuordnung nicht prüfen.",
  "handoff.project.bare-repo": "Das Git-Repository hat kein Hauptarbeitsverzeichnis.",
  "handoff.project.main-unavailable": "Das Hauptarbeitsverzeichnis konnte nicht aufgelöst werden.",
  "handoff.project.unconfigured-project": "Für diesen Ordner ist kein Übergabeprojekt eingerichtet.",
  "handoff.project.unsupported-program": "Übergaben unterstützen nur Claude Code und Codex.",
  "main.codexNotFound": "Codex nicht gefunden. Installiere Codex und stelle sicher, dass der Befehl codex im Login-PATH liegt.",
  "main.activeNotClaude": "Aktive Sitzung ist keine Claude-Sitzung",
  "settings.program.entry": "Befehl „${…}“",
  "settings.program.remove": "Entfernen",
  "settings.program.save": "Speichern",
  "settings.program.add": "Hinzufügen",
  "settings.program.duplicate": "Verwende jeden Programmnamen nur einmal.",
  "settings.program.invalid": "Gib einen Namen und eine gültige Befehlszeile an. Schließe alle geöffneten Anführungszeichen.",
  "settings.program.commandLine": "Befehlszeile",
  "settings.program.commandName": "Name",
  "settings.program.commandsDesc": "Lege einen Namen und eine Befehlszeile fest. Einfache und doppelte Anführungszeichen gruppieren Argumente mit Leerzeichen.",
  "settings.program.commands": "Eigene Befehle",
  "settings.program.desc": "Steht in der Programmwahl an erster Stelle. Ist es nicht verfügbar, steht dort Claude Code.",
  "settings.program.name": "Standardprogramm",
  "settings.claudeExclusion.desc": "An: Was in Obsidian unter „Dateien und Links → Ausgeschlossene Dateien“ steht, kann Claude in Sitzungen aus Glasscockpit weder lesen noch bearbeiten, auch nicht per cat, egal in welchem Ordner die Sitzung läuft. Ohne Sandbox lesen Shell-Befehle wie grep -r über einen ganzen Ordner trotzdem mit. Der Ausschluss gilt nur für Claude-Sitzungen aus Glasscockpit. Codex, eigene Befehle und Shell-Tabs sind davon ausgenommen. Gilt ab dem nächsten Sitzungsstart; beim Start zeigt eine graue Zeile, was gesperrt ist.",
  "program.claude": "Claude Code",
  "program.codex": "Codex",
  "dialog.programCwd": "Wo soll ${…} starten?",
  "dialog.programVault": "${…} (Vault)",
  "dialog.programHome": "${…} (Home)",
  "dialog.programFolder": "${…} in ${…}",
  "dialog.program": "Programm wählen",
  "command.new-custom-command-session": "Neue Sitzung mit eigenem Befehl",
  "command.new-codex-session": "Neue Codex-Sitzung",
  "dialog.noResults": "Keine Ergebnisse gefunden.",
  "settings.language.name": "Sprache / Language",
  "settings.focusHeading.desc": "Die Punkte unter dieser Überschrift im heutigen Briefing erscheinen in der Karte „Heute“. Die Cockpit-Ansicht zeigt die ersten zwei. Eine Zeile.",
  "settings.ideDiff.desc": "Zeigt Änderungen von Claude in einem Tab mit „Annehmen“ und „Ablehnen“. Claude wartet dort auf deine Entscheidung. Dafür muss die IDE-Brücke eingeschaltet sein. Starte eine neue Sitzung, damit Claude die Diff-Ansicht erkennt. Ist „Rechteabfragen überspringen“ eingeschaltet, zeigt Claude im Bypass-Modus keine Diffs. Mit Shift+Tab kannst du in der Sitzung zum normalen Modus wechseln. Beim Ausschalten der Diff-Ansicht werden offene Diffs abgelehnt. Danach erscheinen Abfragen im Terminal.",
  "settings.language.desc": "„Wie Obsidian“ wählt Deutsch, wenn Obsidian auf Deutsch läuft, sonst Englisch. Standardtexte und die Suche nach den voreingestellten Überschriften im Vault folgen der Sprache. Eigene Texte und Überschriften bleiben erhalten. Befehlsnamen wechseln nach dem Neuladen von Obsidian.",
  "settings.language.auto": "Wie Obsidian",
  "settings.language.de": "Deutsch",
  "settings.language.en": "English",
  "settings.reason.choice": "${…} oder ${…}",
  // Einzelteile aus älteren zusammengesetzten Anzeigen bzw. dem Erinnerungen-Skript.
  "today.changedWhileReading": "Bestand hat sich während des Lesens geändert",
  "usage.invalidJson": "kein gültiges JSON",
  "usage.daysHours": "${…} Tagen ${…} Std.",
  "age.days": "vor ${…} Tagen",
};
// Technische Literale, die nur in dieser Datei eine Bedeutung haben. Tote Ausnahmen werden gemeldet.
const SPRACHFREI: Record<string, string[]> = {
  "src/core/settings.ts": ["number", "string", "boolean", "object", ".md", "settings", "de", "win32", "darwin", "aus"],
  "src/core/radar-list.ts": [],
  "src/host/settings-tab.ts": ["aria-label", "codex", "obsidian", "os", "win32", "aus", "group", "change", "blur", "number", "rotate-ccw"],
};
// Englische Einzelwörter ohne Gegenstück in der deutschen Tabelle oder im historischen Bestand.
const EN_EINZELWOERTER = new Set([
  "Accept", "Add", "Cancel", "Discard", "Dismiss", "Overwrite", "Project", "Reject", "Rename", "Restart", "Save", "Saved", "User", "current",
  "Alphabetical", "Binaries", "Bright", "Buffer", "Close", "Context", "Create", "ERROR", "Handoff",
  "List", "Notifications", "OFF", "ON", "Radars", "Reload", "Reminders", "Remove", "Search",
  "Searches", "Sessions", "Sound", "Today", "Warnings", "Week", "black", "blue", "commands", "commit",
  "cropped", "modified", "no", "now", "on", "pulling", "reset", "sessions", "today",
  "white", "working", "yes",
]);
// Platzhalter, die als gespeicherter Text bleiben (Vorlagen mit {ordner}, {datei}, {auftrag}); jedes andere Wort in Klammern zählt mit.
const ohnePlatzhalter = (text: string) => text.replace(/\{(?:ordner|datei|auftrag)\}/g, "");
// Die Terminal-Testausgabe prüft ausdrücklich die Darstellung der Umlautzeichen.
const EN_AUSNAHMEN: Record<string, string> = {
  "main.testOutput.umlauts": "Umlaut test: äöüß € ÄÖÜ",
};

function wertFuerVergleich(wert: unknown): string {
  if (typeof wert === "string") return wert;
  if (typeof wert === "function") return wert(...Array(wert.length).fill("${…}"));
  throw new TypeError("Textwert muss ein String oder eine Funktion sein");
}

// Der mitgelieferte Claude-Befehlskatalog war in 0.4.2 bereits englisch. Seine deutschen Fassungen sind neu.
function historischerBefehlstext(key: string, value: string): boolean {
  return Object.prototype.hasOwnProperty.call(enBuiltin, key) && enBuiltin[key as keyof typeof enBuiltin] === value && alteTexte.has(value);
}

function englischZulaessig(key: string, text: string, deutscheWerte: Set<string>): boolean {
  if (deutscheWerte.has(text)) return EN_NEUTRAL[key] === text;
  if (alteTexte.has(text)) return EN_NEUTRAL[key] === text || (historischerBefehlstext(key, text) && !isGerman(text));
  if (isGerman(ohnePlatzhalter(text)) && EN_AUSNAHMEN[key] !== text) return false;
  return !/^\p{L}+$/u.test(text) || EN_EINZELWOERTER.has(text);
}

const einstellungsSchluessel = new Set(Object.keys(DEFAULT_SETTINGS));
const textSchluessel = new Set(Object.keys(de));
function sprachfreiesLiteral(text: string): boolean {
  return einstellungsSchluessel.has(text) || textSchluessel.has(text) || textSchluessel.has(`settings.reason.${text}`)
    || /^(?:\.\.?\/[\w./-]+|cockpit-[\w-]+|#[\da-f]{6})$/iu.test(text)
    || ["settings.reason.${…}", "settings.${…}.name", "settings.native.step.${…}"].includes(text);
}

function fehlendeTexte(texte: string[], vergleich: string[]): string[] {
  const uebrig = [...vergleich];
  return texte.filter((text) => {
    const index = uebrig.indexOf(text);
    if (index < 0) return true;
    uebrig.splice(index, 1);
    return false;
  });
}

function baselineTexte(datei: string): string[] {
  const texte = baseline[datei] ?? [];
  expect(Array.isArray(texte), `${datei}: Baseline muss eine Textliste sein; Formatumstellung mit npm run i18n:baseline -- --raise`).toBe(true);
  expect(texte.every((text) => typeof text === "string"), `${datei}: Baseline darf nur Strings enthalten`).toBe(true);
  return texte;
}

function scanOhneErlaubte(): Record<string, string[]> {
  return Object.fromEntries(Object.entries(scanGerman(ROOT, ["src/core", "src/host", "src/main.ts"]))
    .map(([datei, texte]) => [datei, texte.filter((text) => !(text in (allowed[datei] ?? {})))]));
}

// Merkmal des privaten Repos: `.publicignore` ist dort getrackt und fehlt im Export.
const privatesRepo = existsSync(resolve(ROOT, ".publicignore"));
let historischeRevisionVorhanden = true;
try {
  execFileSync("git", ["cat-file", "-e", "a7b766d^{commit}"], { cwd: ROOT, stdio: "ignore" });
} catch {
  historischeRevisionVorhanden = false;
}

describe("deutsche Literale", () => {
  it("erkennt deutsche Texte und Template-Rohtexte", () => {
    expect(isGerman("Sitzung beendet")).toBe(true);
    expect(isGerman("Datei-Viewer")).toBe(true);
    // Bewusste Lücke: „Neue Shell“ hat weder Umlaut noch Listenwort; Plan 46 fängt solche Texte über die Vergleichsdatei.
    expect(isGerman("Neue Shell")).toBe(false);
    expect(isGerman("cockpit-attention")).toBe(false);
    expect(isGerman("Same as Obsidian")).toBe(false);
    expect(isGerman("datei-viewer")).toBe(false);
    expect(germanLiterals("const a = `${n} ist fertig`; ")).toEqual(["${…} ist fertig"]);
    expect(germanLiterals("const a = `${n} Einträge`; ")).toEqual(["${…} Einträge"]);
    expect(germanLiterals("const a = `Übergabe gescheitert`; ")).toEqual(["Übergabe gescheitert"]);
    expect(germanLiterals('const a = "Übergabe gescheitert";')).toEqual(["Übergabe gescheitert"]);
    expect(germanLiterals('const a = `\\u00dcbergabe ${n}\\n`;')).toEqual(["Übergabe ${…}\n"]);
    expect(germanLiterals('const a = "\\u00dcbergabe\\n";')).toEqual(["Übergabe\n"]);
    expect(germanLiterals('const a = `Übergabe\\r ${n}`;')).toEqual(["Übergabe\r ${…}"]);
    expect(germanLiterals('console["log"]("Übergabe gescheitert")')).toEqual([]);
  });

  it("weist Projektverzeichnis als ungeprüftes englisches Einzelwort zurück", () => {
    expect(englischZulaessig("settings.projectsRoot.name", "Projektverzeichnis", new Set())).toBe(false);
  });

  it("weist einen deutschen Tabellenwert auch unter einem anderen englischen Schlüssel zurück", () => {
    expect(englischZulaessig("settings.projectsRoot.name", "Wie Obsidian", new Set(["Wie Obsidian"]))).toBe(false);
  });

  it("weist Speichern als einzelnes Literal in einer sprachfreien Datei zurück", () => {
    expect(sprachfreiesLiteral("Speichern")).toBe(false);
  });

  it("vergleicht Textmultimengen einschließlich Duplikaten und leerer Dateien", () => {
    expect(fehlendeTexte(["Sitzung", "Sitzung"], ["Sitzung"])).toEqual(["Sitzung"]);
    expect(fehlendeTexte(["Sitzung", "Datei"], ["Datei", "Sitzung"])).toEqual([]);
    expect(fehlendeTexte(["Ordner"], ["Sitzung"])).toEqual(["Ordner"]);
    expect(fehlendeTexte(["Sitzung"], [])).toEqual(["Sitzung"]);
    expect(fehlendeTexte([], ["Sitzung"])).toEqual([]);
  });

  it("vergleicht Strings unverändert und Textfunktionen mit einem Platzhalter je Parameter", () => {
    expect(wertFuerVergleich("Übergabe\n")).toBe("Übergabe\n");
    expect(wertFuerVergleich(() => "Übergabe")).toBe("Übergabe");
    expect(wertFuerVergleich((anzahl: string) => `${anzahl} Einträge`)).toBe("${…} Einträge");
    expect(wertFuerVergleich((datei: string, ordner: string) => `${datei} ist in ${ordner}`)).toBe("${…} ist in ${…}");
  });

  it("Vergleichsdatei 0.4.2 enthält die Stichproben", () => {
    expect(alteTexte.has("Abbrechen")).toBe(true);
    expect(alteTexte.has("Rechteabfragen überspringen")).toBe(true);
    expect([...alteTexte].some((t) => t.includes("${…}") && /[äöüÄÖÜß]/u.test(t))).toBe(true);
    expect(alteTexte.has("Sprache der Oberfläche. „Wie Obsidian“: Deutsch, wenn Obsidian auf Deutsch läuft, sonst Englisch. Befehlsnamen wechseln erst nach dem Neuladen von Obsidian.")).toBe(false);
  });

  // Das öffentliche Repo enthält die private Historie mit a7b766d nicht.
  it.skipIf(!historischeRevisionVorhanden && !privatesRepo)("Vergleichsdatei 0.4.2 entspricht den Quelltexten am Commit a7b766d", () => {
    expect(historischeRevisionVorhanden, "Commit a7b766d fehlt im privaten Repo").toBe(true);
    expect(alteTexte).toEqual(new Set(stringsAtCommit(ROOT, "a7b766d")));
    // Liest jede Quelldatei am alten Commit per git; unter fremder CPU-Last dauert das über 10 s.
  }, 60_000);

  it("keine Datei hat neue deutsche Literale gegenüber der Baseline", () => {
    for (const [datei, texte] of Object.entries(scanOhneErlaubte())) {
      const neu = fehlendeTexte(texte, baselineTexte(datei));
      expect(neu, `${datei}: neue deutsche Literale: ${neu.join(" | ")}; Text übersetzen oder bewusst erhöhen mit npm run i18n:baseline -- --raise`).toEqual([]);
    }
  });

  it("Baseline sinkt mit", () => {
    const scan = scanOhneErlaubte();
    // Über die Baseline iterieren: Auch eine Datei, die auf null deutsche Literale fällt, muss die Baseline senken.
    for (const datei of Object.keys(baseline)) {
      const entfernt = fehlendeTexte(baselineTexte(datei), scan[datei] ?? []);
      expect(entfernt, `${datei}: entfernte deutsche Literale: ${entfernt.join(" | ")}; Baseline per npm run i18n:baseline senken`).toEqual([]);
    }
  });

  it("jede erlaubte Ausnahme kommt in ihrer Datei vor", () => {
    for (const [file, entries] of Object.entries(allowed)) {
      const source = readFileSync(resolve(ROOT, file), "utf8");
      const values = stringsInSource(source);
      for (const [value, reason] of Object.entries(entries)) {
        expect(reason.length, `${file}: Begründung fehlt für ${value}`).toBeGreaterThan(0);
        expect(values, `${file}: tote Ausnahme ${value}`).toContain(value);
      }
    }
  });

  it("sprachfreie Dateien enthalten ausschließlich technische Literale", () => {
    for (const [datei, ausnahmen] of Object.entries(SPRACHFREI)) {
      const literale = stringsInSource(readFileSync(resolve(ROOT, datei), "utf8"));
      for (const ausnahme of ausnahmen) expect(literale, `${datei}: tote Ausnahme ${ausnahme}`).toContain(ausnahme);
      const treffer = literale.filter((text) => !sprachfreiesLiteral(text) && !ausnahmen.includes(text));
      expect(treffer, `${datei}: Text gehört in die Texttabelle: ${treffer.join(" | ")}`).toEqual([]);
    }
  });

  it("deutsche Tabelle verwendet 0.4.2-Werte wortgleich oder ausdrücklich neue Werte", async () => {
    const { de } = await import("../src/core/texts/de.ts");
    for (const [schluessel, wert] of Object.entries(de)) {
      const text = schluessel === "main.load.fehlt.hint"
        ? de["main.load.fehlt.hint"](de["settings.native.button"])
        : wertFuerVergleich(wert);
      const englischerBefehl = enBuiltin[schluessel as keyof typeof enBuiltin];
      const neueUebersetzung = historischerBefehlstext(schluessel, englischerBefehl) && text !== englischerBefehl;
      expect(alteTexte.has(text) || NEU_WERTE_IN_05[schluessel] === text || neueUebersetzung, `${schluessel}: ${text}`).toBe(true);
    }
  });

  it("englische Tabelle enthält kein Deutsch", async () => {
    const { en } = await import("../src/core/texts/en.ts");
    const deutscheWerte = new Set(Object.values(de).map(wertFuerVergleich));
    for (const [schluessel, wert] of Object.entries(en)) {
      const text = wertFuerVergleich(wert);
      expect(englischZulaessig(schluessel, text, deutscheWerte), `${schluessel}: englischen Text prüfen: ${text}`).toBe(true);
    }
  });

  it("jeder Eintrag der Listen neutraler Werte und Ausnahmen wird noch gebraucht", async () => {
    const { en } = await import("../src/core/texts/en.ts");
    const tabelle = en as Record<string, unknown>;
    for (const [schluessel, wert] of Object.entries(EN_NEUTRAL)) {
      expect(schluessel in tabelle, `${schluessel}: Schlüssel fehlt in en`).toBe(true);
      expect(wertFuerVergleich(tabelle[schluessel]), `${schluessel}: Wert weicht ab`).toBe(wert);
      expect(alteTexte.has(wert) || Object.values(de).map(wertFuerVergleich).includes(wert), `${schluessel}: neutrale Ausnahme streichen`).toBe(true);
    }
    for (const [schluessel, wert] of Object.entries(EN_AUSNAHMEN)) {
      expect(schluessel in tabelle, `${schluessel}: Schlüssel fehlt in en`).toBe(true);
      expect(wertFuerVergleich(tabelle[schluessel]), `${schluessel}: Wert weicht ab`).toBe(wert);
      expect(isGerman(ohnePlatzhalter(wert)), `${schluessel}: Deutsch-Test trifft nicht mehr, Ausnahme streichen`).toBe(true);
    }
  });

  it("der Platzhalter-Filter entfernt nur die drei Vorlagenwörter", () => {
    expect(ohnePlatzhalter("Sent to {ordner} and {datei} and {auftrag}")).toBe("Sent to  and  and ");
    // Gegenprobe: Ein deutsches Wort in Klammern bleibt stehen und wird vom Deutsch-Test gefunden.
    expect(ohnePlatzhalter("Opens the {sitzung} and {übergabe}")).toBe("Opens the {sitzung} and {übergabe}");
    expect(isGerman(ohnePlatzhalter("Opens the {übergabe} now"))).toBe(true);
    expect(isGerman(ohnePlatzhalter("Sent to {ordner}"))).toBe(false);
  });

  it("Textfunktionen haben in beiden Sprachen dieselbe Parameterzahl", async () => {
    const { en }: { en: Record<string, unknown> } = await import("../src/core/texts/en.ts");
    const { de }: { de: Record<string, unknown> } = await import("../src/core/texts/de.ts");
    for (const schluessel of new Set([...Object.keys(en), ...Object.keys(de)])) {
      const englisch = en[schluessel];
      const deutsch = de[schluessel];
      if (typeof englisch !== "function" && typeof deutsch !== "function") continue;
      expect(typeof englisch, `${schluessel}: englische Textfunktion fehlt`).toBe("function");
      expect(typeof deutsch, `${schluessel}: deutsche Textfunktion fehlt`).toBe("function");
      if (typeof englisch === "function" && typeof deutsch === "function") {
        expect(deutsch.length, `${schluessel}: unterschiedliche Parameterzahl der Textfunktionen`).toBe(englisch.length);
      }
    }
  });
});
