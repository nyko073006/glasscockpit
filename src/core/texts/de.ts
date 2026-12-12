import { deBuiltin } from "./de-builtin";
import { deContent } from "./de-content";
import { deDialogs } from "./de-dialogs";
import { deMain } from "./de-main";
import { deCockpit } from "./de-cockpit";
import { deCards } from "./de-cards";
import type { Texts } from "./en";
import { deSettings } from "./de-settings";

const deCommands = {
  "program.claude": "Claude Code",
  "program.codex": "Codex",
  "dialog.programCwd": (name: string) => `Wo soll ${name} starten?`,
  "dialog.catalogVault": "Vault-Übergabe",
  "dialog.catalogWorktree": (name: string) => `Worktree: ${name}`,
  "dialog.programVault": (name: string) => `${name} (Vault)`,
  "dialog.programHome": (name: string) => `${name} (Home)`,
  "dialog.programFolder": (name: string, folder: string) => `${name} in ${folder}`,
  "dialog.program": "Programm wählen",
  "command.new-custom-command-session": "Neue Sitzung mit eigenem Befehl",
  "command.new-codex-session": "Neue Codex-Sitzung",
  "command.open-dashboard": "Dashboard öffnen",
  "command.open-cockpit-split": "Cockpit-Ansicht öffnen",
  "command.open-terminal": "Terminal öffnen",
  "command.create-tasks-file": "Aufgabenliste anlegen",
  "command.new-session": "Neue Sitzung",
  "command.new-shell": "Neue Shell",
  "command.new-claude-session": "Neue Claude-Sitzung",
  "command.new-claude-session-home": "Neue Claude-Sitzung im Home",
  "command.restart-fresh": "Sitzung frisch starten",
  "command.copy-session-id": "Session-ID kopieren",
  "command.copy-last-code-block": "Letzten Codeblock kopieren",
  "command.open-session-in-split": "Aktive Sitzung in neuem Split öffnen",
  "command.write-test-output": "Testausgabe schreiben",
  "command.diagnose-sessions": "Diagnose",
  "command.mention-selection": "Auswahl an Claude erwähnen",
  "command.next-effort": "Effort für nächste Sitzung",
  "command.toggle-telegram": "Telegram an/aus",
  "command.toggle-sound": "Ton an/aus",
  "command.launch-skill": "Skill starten",
  "command.launch-agent": "Agent starten",
  "command.insert-slash": "Slash-Befehl einfügen",
} as const;

export const de: Texts = {
  ...deBuiltin,
  ...deContent,
  ...deSettings,
  ...deCommands,
  ...deMain,
  ...deDialogs,
  ...deCockpit,
  ...deCards,
  "dashboard.title": "Cockpit-Dashboard",
  "dashboard.pull.now": "Jetzt pullen",
  "dashboard.openSettings": "Einstellungen öffnen",
  "dashboard.unset": "nicht eingerichtet",
  "dashboard.unsetShort": "aus",
  "dashboard.briefing": "Briefing",
  "dashboard.continue": "Hiermit weiterarbeiten",
  "dashboard.checksUnavailable": "Abhaken ist in diesem Briefing gerade nicht möglich; in der Karte „Heute“ geht es weiter.",
  "dashboard.pull.gitMissing": "git nicht gefunden",
  "dashboard.pull.unknown": "unbekannt",
  "dashboard.pull.unknownError": "unbekannter Fehler",
  "dashboard.pull.noVault": "Vault-Pfad unbekannt",
  "dashboard.pull.idle": "noch nicht gepullt",
  "dashboard.pull.running": "pullt …",
  "dashboard.pull.noRepo": "kein Git-Repo",
  "dashboard.pull.timeout": (seconds: number) => `Zeitüberschreitung nach ${seconds} s`,
  "dashboard.pull.locale": "de-DE",
  "dashboard.pull.cloud": (count: number, freeGb: string | null, git: string) => {
    const files = count === 1 ? "1 Datei ist in die Cloud ausgelagert und ließ sich nicht nachladen" : `${count} Dateien sind in die Cloud ausgelagert und ließen sich nicht nachladen`;
    const space = freeGb === null ? "" : ` (frei: ${freeGb} GB)`;
    return `${files}${space}. Git: ${git}`;
  },
  "dashboard.pull.exit": (code: string) => `git endete mit Code ${code}`,
  "dashboard.pull.ok": (time: string) => `zuletzt gepullt ${time}, ok`,
  "dashboard.pull.error": (time: string, error: string) => `Pull ${time} fehlgeschlagen: ${error}`,
  "dashboard.pull.unset": (state: string, setting: string) => `${state}: Einstellung „${setting}“`,
  "dashboard.unsetHint": (setting: string) => `Nicht eingerichtet: Einstellung „${setting}“ ausfüllen.`,
  "dashboard.readError": (error: string) => `Datei nicht lesbar: ${error}`,
  "dashboard.missingDir": (dir: string) => `Ordner ${dir}/ fehlt`,
  "dashboard.noBriefings": (dir: string) => `Keine Briefings in ${dir}/`,
  "dashboard.openLink": (target: string, error: string) => `Link lässt sich nicht öffnen: ${target} (${error})`,
  "settings.nextEffort.name": deCommands["command.next-effort"],
  "settings.nextEffort.desc": `aus: kein Flag, es gilt settings.json. Jede andere Stufe gibt die nächste vom Cockpit gestartete Claude-Sitzung als --effort <stufe> mit. Laufende Sitzungen bleiben unverändert. Auch in der Effort-Liste im Cockpit (der Bildschirm links) und per Command „${deCommands["command.next-effort"]}“ einstellbar.`,
  "settings.language.name": "Sprache / Language",
  "settings.language.desc": "„Wie Obsidian“ wählt Deutsch, wenn Obsidian auf Deutsch läuft, sonst Englisch. Standardtexte und die Suche nach den voreingestellten Überschriften im Vault folgen der Sprache. Eigene Texte und Überschriften bleiben erhalten. Befehlsnamen wechseln nach dem Neuladen von Obsidian.",
  "settings.language.auto": "Wie Obsidian",
  "settings.language.de": "Deutsch",
  "settings.language.en": "English",
};
