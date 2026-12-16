import { deDialogs } from "./texts/de-dialogs.ts";
import { deContent } from "./texts/de-content.ts";
import type { Platform } from "./platform-path";

// Eigener Namensraum, damit das Original-Plugin parallel laufen kann (Festlegung vom 04.10.2026).
export const PLUGIN_ID = "glasscockpit";
export const VIEW_TYPE_TERMINAL = `${PLUGIN_ID}-terminal`;
export const VIEW_TYPE_DASHBOARD = `${PLUGIN_ID}-dashboard`;
export const CSS_PREFIX = "cockpit-";

// Terminal-Pane (Abend 2). Schriftgröße und Scrollback sind seit Abend 11 Einstellungen (DEFAULT_FONT_SIZE, DEFAULT_SCROLLBACK).
export const TERMINAL_LINE_HEIGHT = 1.25;
// Entscheidung vom 04.10.2026: Monaco, fest, unabhängig von Obsidians Monospace-Einstellung.
export const TERMINAL_FONT_FAMILY = "Monaco, Menlo, monospace";
// Option bleibt Option: Option+L tippt auf der deutschen Mac-Tastatur das @.
export const TERMINAL_MAC_OPTION_IS_META = false;
// Unter Windows Cascadia Mono (Windows Terminal), Rückfall Consolas.
export function terminalFontFamily(platform: Platform): string {
  return platform === "win32" ? '"Cascadia Mono", Consolas, monospace' : TERMINAL_FONT_FAMILY;
}

// Shell (Abend 3).
export const SHELL_FALLBACK = "/bin/zsh";
export const PTY_FALLBACK_SIZE = { cols: 120, rows: 30 } as const;

// Sitzungen (Abend 4).
export const RING_MAX_CHARS = 262144;
// Schonfrist nach dem Schließen der letzten View: Obsidian baut Views beim Verschieben neu auf.
export const KILL_GRACE_MS = 3000;
// Diagnose „leere Pane“: Momentaufnahme so lange nach dem Anhängen.
export const DIAG_SNAPSHOT_MS = 2000;

// Claude Code starten (Abend 5).
export const CLAUDE_BINARY = "claude";
// `$SHELL -i -l -c` liefert den PATH der Login-Shell, länger wird nicht gewartet.
export const LOGIN_SHELL_TIMEOUT_MS = 5000;

// Eingabe (Abend 6).
// Zeilenumbruch im Claude-Prompt: Ctrl+J (LF). Laut Doku `chat:newline`-Standard, geht in jedem Terminal ohne Setup.
// Das Kitty-Protokoll (`\x1b[13;2u`) kann xterm.js nicht, Option+Enter scheidet aus (macOptionIsMeta aus).
export const SHIFT_ENTER_SEQUENCE = "\n";
// Zweites Cmd+V (Tastenhandler und paste-Ereignis feuern beide) innerhalb dieser Zeit wird verworfen.
export const PASTE_DEBOUNCE_MS = 200;

// Codeblock-Leiste (Abend 6).
// Vom Transkript wird nur das Ende gelesen; die halbe erste Zeile überspringt lastAnswerText.
export const TRANSCRIPT_TAIL_BYTES = 524288;
export const TRANSCRIPT_POLL_MS = 2000;
// Fehlt die Transkriptdatei (Claude legt sie erst mit der ersten Nachricht an), Ordnerliste höchstens so oft lesen.
export const TRANSCRIPT_SEARCH_MS = 10000;
// Automatische Übergabe (Abend 54b): Claude Code schreibt die Antwort erst nach dem Fertig-Signal ins Transkript (gemessen
// 12.12.2026, claude 2.1.346 interaktiv: 7/7 Läufe 98-103 ms danach). Vor dem frischen Lesen wartet die View, bis die mtime
// des Transkripts nicht vor dem Fertig liegt, höchstens TRANSCRIPT_SETTLE_MS, und fragt dabei alle TRANSCRIPT_SETTLE_STEP_MS.
export const TRANSCRIPT_SETTLE_MS = 3000;
export const TRANSCRIPT_SETTLE_STEP_MS = 150;
// Obergrenze für den ganzen Refresh samt Lesen; danach wertet die automatische Übergabe mit dem alten Stand aus.
export const TRANSCRIPT_REFRESH_MAX_MS = 5000;
export const CODE_LABEL_MAX = 40;
// Tooltip eines Knopfs: so viele Zeilen mit so vielen Zeichen.
export const CODE_TOOLTIP_LINES = 6;
export const CODE_TOOLTIP_LINE_LEN = 100;
// Handoff-Knopf (Abend 19b): fester Knopf vorn in der Leiste. Das Präfix ist die Vorgabe der Einstellung handoffPrefix
// (gelesen wird store.settings()), die Beschriftung bleibt fest.
export const DEFAULT_HANDOFF_PREFIX = "Handoff:";
export const HANDOFF_BUTTON_LABEL = deDialogs["dialog.copyHandoff"];

// Sitzungen speichern (Abend 7).
// Feste Technik-Invarianten, keine Einstellungen.
export const SAVE_DEBOUNCE_MS = 300;
export const SESSION_NAME_MAX = 40;
// Vorgaben der Einstellungen; gelesen wird immer store.settings(), nie diese Konstanten direkt.
// Leer = nicht eingerichtet (Abend 21): Repo-Ampel, LOC und Commits bleiben aus, „Neue Sitzung“ bietet nur Vault und Home.
export const DEFAULT_LANGUAGE = "auto" as const;
export const DEFAULT_PROJECTS_ROOT = "";
export const DEFAULT_MAX_SESSIONS = 10;
export const DEFAULT_NOTIFY_ON_DONE = true;
export const DEFAULT_NOTIFY_ON_QUESTION = true;
export const DEFAULT_MARK_TAB = true;
export const DEFAULT_ALERT_SOUND = true;
export const DEFAULT_ALERT_BANNER = true;
export const DEFAULT_SOUND_FILE = "/System/Library/Sounds/Glass.aiff";
/** Windows-Ton (Abend 43): Systemton unter <SystemRoot>\Media. Ohne SystemRoot gilt C:\Windows. */
export function windowsSoundFile(systemRoot: string): string {
  const root = systemRoot.replace(/[\\/]+$/, "") || "C:\\Windows";
  return `${root}\\Media\\Windows Notify System Generic.wav`;
}
export const DEFAULT_ALERT_GAP_MS = 3000;
// Stille Zwischenstände (Abend 28): Solange Agents, Workflows oder Hintergrund-Befehle laufen, meldet ein Antwortende nichts (Fragen
// immer). Ein Start ohne Fertig-Meldung zählt nach DEFAULT_QUIET_MAX_AGE_MIN Minuten nicht mehr als laufend, damit eine verlorene
// Meldung nicht für immer stumm schaltet. Der Tab zeigt die Zahl der laufenden Aufgaben (⏳).
export const DEFAULT_QUIET_WHILE_AGENTS = true;
export const DEFAULT_QUIET_MAX_AGE_MIN = 60;
export const DEFAULT_SHOW_OPEN_TASKS = true;

// Härtung (Abend 11). Vorgaben der Einstellungen im Abschnitt „Terminal“; gelesen wird store.settings().
export const DEFAULT_RESUME_CONVERSATIONS = true;
// Abend 19c: Sitzungen, die beim Abschalten des Plugins offen waren, beim Einschalten wieder öffnen.
export const DEFAULT_REOPEN_AFTER_DISABLE = true;
export const DEFAULT_FONT_SIZE = 13;
export const DEFAULT_SCROLLBACK = 5000;
/** Mindestkontrast (WCAG-Verhältnis) im Terminal; 1 = aus. Claude Code schickt Text fest weiß, im hellen Theme unsichtbar. */
export const DEFAULT_MIN_CONTRAST = 4.5;
/** Schatten am aktiven Tab im hellen Theme (Nachtrag 41c): dort heben sich die Tabs sonst kaum ab. */
export const DEFAULT_TAB_SHADOW = true;
/** Body-Klasse, an der das CSS des Tab-Schattens hängt. */
export const TAB_SHADOW_CLASS = `${CSS_PREFIX}tab-shadow`;
/** Sekunden, nach denen ein macOS-Banner sich selbst schließt (sonst stapeln sie sich in der Mitteilungszentrale). */
export const DEFAULT_BANNER_SECONDS = 6;
// Beenden mit Eskalation: SIGHUP sofort, lebt der Prozess nach dieser Zeit noch, folgt SIGKILL. Technik-Invariante,
// keine Einstellung: Gemessen am 05.10.2026 endet claude auf SIGHUP in unter 1 s; die Frist deckt nur Prozesse ab,
// die SIGHUP ignorieren oder gerade beschäftigt sind. Eine längere Frist hält Neu starten nur unnötig auf.
// Unter Windows (Abend 41) gilt dieselbe Frist: pty.kill() ohne Signal sofort, danach taskkill /T /F.
export const KILL_ESCALATION_MS = 2000;

// Launcher (Abend 8).
// Pause zwischen eingefügtem Mehrzeiler und Enter. Technik-Invariante, keine Einstellung: Claude Code muss das
// Bracketed Paste erst verarbeitet haben, sonst wird das Enter als Teil des Einfügens geschluckt.
export const SEND_ENTER_DELAY_MS = 80;

// Dashboard (Abend 9).
// Leer = nicht eingerichtet (Abend 21).
export const DEFAULT_BRIEFINGS_DIR = "";
export const DEFAULT_PULL_INTERVAL_MIN = 5;
export const DEFAULT_CLOUD_RETRY_WAIT_SEC = 30;
// Platzhalter {ordner} wird beim Senden durch briefingsDir ersetzt.
export const DEFAULT_CONTINUE_PROMPT = deContent["content.continuePrompt"];
// Feste Technik-Invarianten, keine Einstellungen: git schreibt mehrere Dateien nacheinander (Neuladen sammeln),
// und ein hängender Pull darf den Takt nicht für immer sperren.
export const BRIEFING_RELOAD_DEBOUNCE_MS = 400;
/** Nachlauf, bis Handoff-Änderungen im Vault den Feed neu lesen lassen (Abend 19h). */
export const HANDOFF_RELOAD_DEBOUNCE_MS = 1500;
export const GIT_PULL_TIMEOUT_MS = 30000;
export const CLOUD_SCAN_TIMEOUT_MS = 10000;
export const CLOUD_DOWNLOAD_TIMEOUT_MS = 10000;
export const CLOUD_SCAN_MAX_BUFFER = 4 * 1024 * 1024;
export const CLOUD_FIND = "/usr/bin/find";
export const CLOUD_BRCTL = "/usr/bin/brctl";
// Repo-Ampel (Abend 18): Zeitlimit je Repo für `git status`, feste Technik-Invariante (ein hängendes Repo hält die anderen nicht auf).
export const GIT_STATUS_TIMEOUT_MS = 10000;
// Takt, in dem der Plugin-Timer prüft, ob ein Pull fällig ist (Abstand selbst: Einstellung pullIntervalMin).
export const PULL_TICK_MS = 30000;

// Tasks und Skill-Karte (Abend 10).
export const DEFAULT_TASKS_FILE = "Cockpit Tasks.md";
export const DEFAULT_SKILL_BUTTONS = 12;
// Feste Technik-Invarianten, keine Einstellungen: Obsidian meldet bei einem Schreibvorgang mehrere Ereignisse
// (modify, changed), die zu einem Neuladen zusammenlaufen; und die Liste „zuletzt benutzt“ in data.json bleibt
// begrenzt, damit die Datei nicht ohne Ende wächst (die Zahl der Knöpfe ist die Einstellung skillButtons, max. 30).
export const TASKS_RELOAD_DEBOUNCE_MS = 300;
// Karte „Heute“ (Abend 44): Nach einem angenommenen Mausklick auf eine Zeile verwirft die Karte weitere Mausklicks auf Zeilen
// so lange. Schützt vor dem zweiten Klick eines Doppelklicks auf die nachgerückte Zeile, lässt zügiges Abhaken nacheinander zu.
export const TODAY_CLICK_GUARD_MS = 350;
export const RECENT_SKILLS_MAX = 30;

// Cockpit-Ansicht (Abend 15). Vorgabe der Einstellung „Dashboard-Ansicht“ (Abschnitt „Dashboard“): cockpit = Bild mit
// Instrumenten, list = die Karten untereinander (das Dashboard bis Abend 14, unverändert).
export const DEFAULT_DASHBOARD_LAYOUT = "cockpit";
export const DASHBOARD_LAYOUTS = ["cockpit", "list"] as const;
// Ausschnitt der Cockpit-Ansicht (Abend 19b), Einstellung „Cockpit-Ausschnitt“ (Abschnitt „Dashboard“): crop = zugeschnitten
// (`VIEW_CROP` in core/cockpit-panels), full = das ganze Bild.
export const DEFAULT_COCKPIT_CROP = "crop";
export const COCKPIT_CROPS = ["crop", "full"] as const;
// Reihenfolge der Projektordner in „Neue Sitzung“ (Nachtrag Abend 40a), Einstellung „Reihenfolge in „Neue Sitzung““ (Abschnitt „Sitzungen“):
// recent = jüngste Claude-Unterhaltung zuerst, nie benutzte alphabetisch darunter; alpha = alphabetisch wie bisher.
export const DEFAULT_NEW_SESSION_ORDER = "recent";
export const NEW_SESSION_ORDERS = ["recent", "alpha"] as const;
// Ausgeblendete Ordner in „Neue Sitzung“ (Nachtrag Abend 41), Einstellung „Ausgeblendete Ordner“ (Abschnitt „Sitzungen“): Namen von
// Unterordnern des Projektordners, mit Komma getrennt, ohne Rücksicht auf Groß- und Kleinschreibung; leer = alle zeigen.
// Vorgabe: der Sammelordner der Worktrees (`~/Developer/worktrees`), der kein Projekt ist.
export const DEFAULT_HIDDEN_PROJECT_DIRS = "worktrees";
// Weitere Projektordner: absolute Pfade außerhalb des Projektordners, mit Semikolon getrennt, ~ = Home; leer = nichts zusätzlich.
export const DEFAULT_EXTRA_PROJECT_DIRS = "";

// Telegram (Abend 11). Nach außen gehende Nachrichten nur nach ausdrücklichem Einschalten.
export const DEFAULT_TELEGRAM_ON_DONE = false;
export const DEFAULT_TELEGRAM_ON_QUESTION = false;
export const DEFAULT_TELEGRAM_ENV_FILE = "~/.claude/channels/telegram/.env";
// Leer = allowFrom[0] aus access.json im Ordner der .env-Datei.
export const DEFAULT_TELEGRAM_CHAT_ID = "";
export const DEFAULT_TELEGRAM_IDLE_MIN = 2;
// Feste Technik-Invarianten, keine Einstellungen: Zeitlimits für ioreg und den Versand.
export const IDLE_PROBE_TIMEOUT_MS = 3000;
export const TELEGRAM_TIMEOUT_MS = 10000;
// Download der node-pty-Binärdateien (Abend 26): ein Knopfdruck, ein ZIP von rund 40 KB je Plattform. Die Obergrenze
// fängt eine falsche oder bösartige Antwort ab, bevor sie auf die Platte geschrieben wird.
export const NATIVE_DOWNLOAD_TIMEOUT_MS = 120000;
export const NATIVE_DOWNLOAD_MAX_BYTES = 20 * 1024 * 1024;
// Windows-Lader (Abend 40): ab diesem Build nimmt node-pty ConPTY, darunter fiele es auf winpty zurück, das nicht mitkommt
// (windowsPtyAgent.js:38). Technik-Invariante des Pakets, keine Einstellung. 18309 ist Windows 10 Version 1903.
export const WINDOWS_MIN_BUILD = 18309;

// Usage-Karte (Abend 12). Abstand zwischen zwei Lesevorgängen (Schnappschuss und Transkripte), nur bei sichtbarem Dashboard.
export const DEFAULT_USAGE_POLL_SEC = 60;
// Feste Technik-Invarianten, keine Einstellungen: Die Schnappschussdatei schreibt das Statuszeilen-Skript
// (~/.claude/statusline-command.sh), beide Seiten müssen denselben Pfad nennen; die Transkripte liegen dort,
// wo Claude Code sie ablegt. USAGE_TICK_MS ist nur der Prüftakt, der Abstand selbst ist usagePollSec.
export const USAGE_SNAPSHOT_FILE = "~/.claude/cockpit/usage.json";
export const TRANSCRIPTS_DIR = "~/.claude/projects";
export const USAGE_TICK_MS = 5000;

// Zähler und Statuszeile (Abend 13). Der Zähler läuft ab dem Laden des Plugins, nicht nur bei offenem Dashboard.
// Die Tagessumme für die Statuszeile (~/.claude/statusline-command.sh liest sie); beide Seiten nennen denselben Pfad.
export const DEFAULT_WRITE_TOKENS_FILE = true;
export const TOKENS_TODAY_FILE = "~/.claude/cockpit/tokens-today.json";

// IDE-Brücke (Abend 16). Aus heißt: kein Server, kein Lockfile, keine Variablen; wirkt für neu gestartete Sitzungen.
export const DEFAULT_IDE_BRIDGE = true;
export const DEFAULT_FCC_IDE_BRIDGE = false;
// Diff-Ansicht (Abend 17). An heißt: Claude wartet bei jeder Dateiänderung auf Annehmen oder Ablehnen in Obsidian. Deshalb
// Vorgabe aus; nur mit ideBridge zusammen wirksam.
export const DEFAULT_IDE_DIFF = false;
// Datei-Viewer (Abend 27): Pfade im Terminal per Cmd+Klick öffnen; Höchstgröße in MB, darüber ein Hinweis statt Inhalt.
export const DEFAULT_FILE_LINKS = true;
export const DEFAULT_FILE_VIEWER_MAX_MB = 2;
// Datei-Viewer lesbar (Nachtrag 41d): Startgröße des Fensters in Prozent des Obsidian-Fensters (mittig) und Startschrift in px;
// gelesen beim Öffnen. Zoom, Ziehen und Größe ändern nur das offene Fenster, nicht diese Werte.
export const DEFAULT_FILE_VIEWER_WIDTH_PCT = 90;
export const DEFAULT_FILE_VIEWER_HEIGHT_PCT = 90;
export const DEFAULT_FILE_VIEWER_FONT_SIZE = 14;
// Relative Pfade über Claudes Ordner (Abend 27b): an heißt, ein relativer Pfad, der im Startordner keine Datei ist, wird auch in den
// Ordnern aus Claudes Werkzeugaufrufen dieser Sitzung gesucht (bei mehreren Treffern der Ordner, in dem Claude zuletzt gearbeitet hat).
export const DEFAULT_FILE_LINKS_CLAUDE_DIRS = true;
// Pfade mit Leerzeichen (Abend 38): an heißt, ein Pfad mit Leerzeichen im Namen wird ganz zum Link, wenn es die Datei gibt (in Anführungszeichen
// immer, sonst über einzelne Leerzeichen verlängert); aus heißt, Pfade enden am ersten Leerzeichen wie bisher.
export const DEFAULT_FILE_LINKS_SPACES = true;
// Klick auf /clear (Abend 35): an heißt, ein freistehendes „/clear“ im Terminal einer Claude- oder Agent-Sitzung ist ein Link; ein
// Klick schreibt „/clear “ (ohne Enter) in die Eingabezeile. Shell-Sitzungen haben nie einen.
export const DEFAULT_CLEAR_LINK = true;
// Nachtrag 43j: Klick auf /clear fragt nach, wenn die Übergabe der Sitzung offen ist (Lampe rot). Die Lampe selbst zeigt immer.
export const DEFAULT_CHECK_BEFORE_CLEAR = true;
// Nachtrag 43h: Web-URLs (http, https) im Terminal per Cmd+Klick (Windows: Ctrl+Klick) im Standardbrowser öffnen.
export const DEFAULT_WEB_LINKS = true;
// Datei-Viewer als Code-Editor (Abend 32): Die Vorschlagsliste öffnet beim Tippen von selbst; aus heißt nur per Ctrl+Leertaste.
export const DEFAULT_FILE_VIEWER_AUTOCOMPLETE = true;
// Markdown-Farben im Datei-Viewer (Nachtrag 43b): .md-Dateien werden gefärbt (Text, Code, Befehle, Überschriften, Links, Marker,
// Frontmatter); der Text bleibt Rohtext. Die Farben stehen im CSS (hell und dunkel), die Einstellung überschreibt sie je Teil.
// Text in Backticks, der mit einem dieser Wörter beginnt (oder mit $ oder ./), gilt als Befehl, sonst als Code.
export const DEFAULT_FILE_VIEWER_MARKDOWN = true;
export const DEFAULT_FILE_VIEWER_MD_COMMANDS =
  "npm npx node git gh cd ls cat grep rg find mkdir rm mv cp curl brew claude obsidian codex agy python python3 pip make sed awk open ssh chmod echo export source xcodebuild swift";
// Bilder im Datei-Viewer (Nachtrag 43c): an heißt, png, jpg, gif, webp, svg, bmp und ico zeigt das Fenster als Bild (eingepasst, zoombar);
// aus heißt Hinweis und Knopf „Mit Standardprogramm öffnen“. Größere Bilder als die Höchstgröße (MB) zeigt es nicht, nur Hinweis und Knopf.
export const DEFAULT_FILE_VIEWER_IMAGES = true;
export const DEFAULT_FILE_VIEWER_IMAGE_MAX_MB = 20;
// So viele Pfade aus Werkzeugaufrufen merkt sich ein Transkript-Leser (die ältesten fallen zuerst raus) und so viele Basisordner
// (die Pfade selbst und ihre Elternordner, neueste zuerst) gibt er heraus; jeder Basisordner kostet ein statSync je Kandidat.
export const MAX_TOOL_PATHS = 32;
export const MAX_LINK_BASES = 64;
// Stille Zwischenstände (Abend 28): So viele Starts und Enden von Hintergrundaufgaben merkt sich ein Transkript-Leser, die ältesten
// fallen zuerst raus, damit der Speicher nicht wächst. Technik-Invariante, keine Einstellung.
export const MAX_BG_TASKS = 256;
// Eingabezeile fest (Abend 19f): an startet Claude im Vollbild (Alternate Screen, Maus in Claude). Vorgabe aus = klassisch mit
// xterm-Scrollback und xterm-Textauswahl. Wirkt für neu gestartete Sitzungen.
export const DEFAULT_FIXED_PROMPT = false;
// Rechteabfragen überspringen (Abend 20, vorher fest an): an startet Claude mit --dangerously-skip-permissions und führt Befehle
// ohne Rückfrage aus. Vorgabe aus; wirkt für neu gestartete Sitzungen.
export const DEFAULT_SKIP_PERMISSIONS = false;
export const DEFAULT_CODEX_SKIP_PERMISSIONS = false;
/** Abend 33: Obsidians ausgeschlossene Dateien für Claude-Sitzungen sperren (13.10.2026: an, abschaltbar). */
export const DEFAULT_CLAUDE_EXCLUSION = true;
/** Abend 33: zusätzlich Claudes Sandbox, damit auch grep -r und Skripte scheitern; aus, weil sie Schreiben und Netz einschränkt. */
export const DEFAULT_CLAUDE_EXCLUSION_SANDBOX = false;
// Obsidian-Ansicht der Diffs (Abend 17).
export const VIEW_TYPE_DIFF = `${PLUGIN_ID}-diff`;
// Feste Technik-Invariante, keine Einstellung: Auswahländerungen kommen in dichter Folge (jede Cursorbewegung), Claude
// bekommt nur den Stand nach dem letzten Ereignis.
export const IDE_SELECTION_DEBOUNCE_MS = 250;
// Feste Technik-Invariante: So lange wartet ein Claude-Start auf den Server der Brücke (Plugin-Start); danach startet die
// Sitzung ohne die Variablen, statt zu hängen.
export const IDE_ENV_WAIT_MS = 3000;

// Research-Karte (Abend 14). Vorgaben der Einstellungen im Abschnitt „Research“; gelesen wird store.settings().
// Eine Suche je Zeile: `<anfrage> | stars|updated | anzahl`.
export const DEFAULT_RESEARCH_SEARCHES = [
  "claude-code stars:>8 | updated | 8",
  "claude skill OR claude subagent stars:>5 | stars | 8",
  "claude-code OR claude-agent stars:>30 | stars | 8",
].join("\n");
// So lange gilt der Stand einer Suche, bevor die Karte GitHub erneut fragt.
export const DEFAULT_RESEARCH_MAX_AGE_MIN = 120;
// Feste Technik-Invarianten, keine Einstellungen: Der Zwischenspeicher liegt neben usage.json und tokens-today.json.
// RESEARCH_TICK_MS ist nur der Prüftakt (fällig wird nach researchMaxAgeMin), und die GitHub-Suche ohne Token erlaubt
// nur wenige Anfragen je Minute, ein hängender Abruf darf den Lauf aber nicht sperren.
export const RESEARCH_CACHE_FILE = "~/.claude/cockpit/research.json";
export const RESEARCH_TICK_MS = 30 * 60 * 1000;
export const RESEARCH_TIMEOUT_MS = 15000;

// Cockpit füllen (Abend 18). Vorgaben der Einstellungen im Abschnitt „Dashboard“ (Schwellen, Pfade) und „Terminal“ (Effort).
// Kontext-Schwellen: dieselben Werte wie CTX_WARN und CTX_HANDOFF im Statuszeilen-Skript, aus einer Quelle (thresholds.json).
export const DEFAULT_CONTEXT_WARN = 150000;
export const DEFAULT_CONTEXT_HANDOFF = 175000;
// Handoff-Freigabe (Nutzerwunsch 10./11.10.2026): Eine Session gilt erst als übergabereif, wenn beides erreicht ist, damit
// wirklich etwas passiert ist. Geht über thresholds.json an den Stop-Hook, der das clearable-Banner zeigt.
export const DEFAULT_CLEARABLE_MIN_CONTEXT_PCT = 10;
export const DEFAULT_CLEARABLE_MIN_PROMPTS = 2;
// Output-Tokens je Tag (Haupt- und Sub-Agents): Median und p90 aus „Output-Kennzahlen.md“ (76 aktive Tage, gemessen am 21.10.2026).
export const DEFAULT_TOKENS_DAY_MEDIAN = 800000;
export const DEFAULT_TOKENS_DAY_P90 = 4500000;
export const DEFAULT_FOCUS_HEADING = deContent["content.focusHeading"];
// Karte „Heute“ (Abend 44): Briefing-Punkte an, neue Aufgaben unter dieser Überschrift der Aufgabenliste (leer = Dateiende),
// Erinnerungen aus (nur macOS), Listen leer = alle, Überfällige an, Abstand in Minuten (0 = nur beim Öffnen und per Knopf).
export const DEFAULT_TODAY_BRIEFING = true;
export const DEFAULT_TASKS_ADD_HEADING = deContent["content.tasksAddHeading"];
export const DEFAULT_REMINDERS_ENABLED = false;
export const DEFAULT_REMINDERS_LISTS = "";
export const DEFAULT_REMINDERS_OVERDUE = true;
export const DEFAULT_REMINDERS_INTERVAL_MIN = 5;
// Zeitlimit eines osascript-Aufrufs der Erinnerungen (Stapelabfrage gemessen rund 4 s).
export const REMINDERS_TIMEOUT_MS = 20000;
// Höchstens so viele Einträge je Tag im Erledigt-Stand (briefingDone.keys, remindersDone.items, tasksDone.keys) der data.json.
export const TODAY_DONE_MAX = 500;
// Leer = nicht eingerichtet (Abend 21): inboxDir, indexFile, dailyDir.
export const DEFAULT_INBOX_DIR = "";
// Handoffs (Abend 19h): Leer = nicht eingerichtet. hubsDir im Vault, handoffsDir je Projektordner.
export const DEFAULT_HANDOFF_PROJECTS = "";
export const DEFAULT_HANDOFF_HUB_ROOTS = "";
// Abend 53: Wurzelordner-Freigabe und Rückfall-Hub.
export const DEFAULT_HANDOFF_ROOTS_ENABLED = true;
export const DEFAULT_HANDOFF_PROJECT_ROOTS = "";
export const DEFAULT_HANDOFF_FALLBACK_HUB = "";
export const DEFAULT_HUBS_DIR = "";
export const DEFAULT_HANDOFFS_DIR = "";
export const DEFAULT_HUB_SUFFIX = " - PMO HUB.md";
export const DEFAULT_HANDOFF_PROMPT = deContent["content.handoffPrompt"];
// Abend 54: automatische Übergabe bei vollem Kontext.
export const DEFAULT_AUTO_HANDOFF = false;
export const DEFAULT_AUTO_HANDOFF_CLOSE_MIN = 15;
export const DEFAULT_AUTO_HANDOFF_TEXT = deContent["content.autoHandoffText"];
// Erst wenn der Kontext seit der letzten Übergabe so viele Tokens gewachsen ist, löst die nächste automatisch aus.
export const AUTO_HANDOFF_MIN_GROWTH = 20_000;
// Nach so vielen ms ohne laufende Sitzung bleibt der Handoff offen.
export const HANDOFF_START_TIMEOUT_MS = 60_000;
export const DEFAULT_INDEX_FILE = "";
export const DEFAULT_LINT_AFTER_DAYS = 7;
export const DEFAULT_DAILY_DIR = "";
// Effort der nächsten Cockpit-Sitzung: aus = kein Flag (es gilt settings.json), sonst `--effort <stufe>`.
export const EFFORT_STEPS = ["aus", "low", "medium", "high", "xhigh", "max"] as const;
export const DEFAULT_NEXT_EFFORT = "aus";
// Radare (Abend 21): Liste `radars` in den Einstellungen, Vorgabe leer; so viele sind höchstens sichtbar (Platz im Bild).
export const RADAR_SLOTS = 2;
// Lint-Taste im Zoom der Vault-Lage: gesendeter Text, leer = Taste aus.
export const DEFAULT_LINT_COMMAND = "";
// Feste Technik-Invarianten, keine Einstellungen: Der Pfad der Schwellendatei, die das Statuszeilen-Skript liest, und die
// Zeilenzahl des Sitzungsradars (Platz im HUD-Rahmen), die Länge der Namen darin.
export const THRESHOLDS_FILE = "~/.claude/cockpit/thresholds.json";
// Ordner der Sitzungsdateien, die das Statuszeilen-Skript je Claude-Sitzung schreibt (<COCKPIT_DIR>/sessions); beide Seiten nennen denselben Pfad.
export const SESSION_FILES_DIR = "~/.claude/cockpit/sessions";
export const STATUSLINE_FILE = "~/.claude/statusline-command.sh";
export const STATUSLINE_VERSION = 1;
export const FCC_SESSION_FILES_DIR = "~/.claude/cockpit/fcc/sessions";
export const CODEX_SESSIONS_DIR = "~/.codex/sessions";
export const DEFAULT_PROVIDER_FOOTER = true;
export const DEFAULT_STATUSLINE_WARNING = true;
export const DEFAULT_BUILTIN_FCC = false;
export const DEFAULT_FCC_PORT = 8082;
export const DEFAULT_FCC_AUTO_SERVER = true;
export const FCC_START_TIMEOUT_MS = 15_000;
export const FCC_START_POLL_MS = 250;
export const PROVIDER_POLL_MS = 3000;
export const FCC_STATUS_TIMEOUT_MS = 2000;
export const FCC_PROBE_TIMEOUT_MS = 30_000;
export const CODEX_SEARCH_RETRY_MS = 15000;
export const RADAR_MAX_ROWS = 5;
export const RADAR_NAME_MAX = 18;

// Weich scrollen (Nachtrag 43f): Vorgaben der drei Einstellungen. Tempo ist ein Faktor auf den Weg des Rads (1 = Weg 1:1),
// das Höchsttempo begrenzt die Zeilen je Bild (Bremse bei schnellen Wischen).
export const DEFAULT_SMOOTH_SCROLL = true;
export const DEFAULT_SCROLL_SPEED = 1;
export const DEFAULT_SCROLL_MAX_PER_FRAME = 3;
// Raststufen (Nachtrag 43f, Messung 29.10.2026): Ein Mausrad liefert einzelne, weit getrennte Ereignisse. Kommt ein Ereignis nach
// mindestens WHEEL_NOTCH_PAUSE_MS Pause und ist es klein, zählt es eine ganze Zeile statt seines Bruchteils. Im Pixelmodus muss es
// dafür mindestens WHEEL_NOTCH_MIN_PX groß sein, sonst wäre der erste Ausschlag eines Trackpads schon eine Raststufe.
// Messwerte (29.10.2026): langsame Raststufen 12 bis 13 px nach mindestens 105 ms Pause (eine nach 30 ms); große Mausereignisse
// 102 bis 309 px nach höchstens 98 ms; ein Trackpad-Wisch beginnt nach der Pause mit 1 bis 3 px und hat innerhalb des Wischs nie mehr
// als 60 ms Abstand. Deshalb 80 ms zwischen 60 und 105 ms und 8 px zwischen 3 und 12 px.
export const WHEEL_NOTCH_PAUSE_MS = 80;
export const WHEEL_NOTCH_MIN_PX = 8;

export const DEFAULT_CUSTOM_COMMANDS = [];
export const DEFAULT_PROGRAM = "claude";
