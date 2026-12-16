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
  "help.title": "Hilfe zu Glasscockpit",
  "help.reference": "Lies bei Fragen zu Glasscockpit und seinen Funktionen zuerst die aktuelle Hilfe in „${…}“. Erkläre auch die Datenwege und Warnungen.",
  "help.failed": "Glasscockpit konnte den Hilfeverweis nicht vorbereiten. Die Sitzung startet ohne ihn.",
  "footer.hours": "${…} Std.",
  "settings.statuslineWarning.name": "Bei veraltetem Statusskript warnen",
  "settings.statuslineWarning.desc": "Bietet in der Fußleiste ein Update für das Glasscockpit-Statusskript an und warnt beim FCC-Start vor verfälschten Claude-Limits.",
  "help.intro": "Glasscockpit öffnet ${…} in einem Terminal-Tab in Obsidian. Die Fußleiste ist ${…}. „?“ öffnet diese lokale Hilfe ohne Modellanfrage.",
  "help.metrics": "Die Leiste zeigt Modell, Rechenaufwand (Effort), belegten Kontext und Limits mit Rücksetzzeiten, soweit gemeldet. Ein Strich steht für fehlende Daten.",
  "help.signals": "Signale für Arbeit, Rückfragen und fertige Antworten sind ${…}.",
  "help.warning": "Die Kontextwarnung zeigt, wann der Platz knapp wird und eine Übergabe sinnvoll ist.",
  "help.handoff": "„Übergabe“ (Handoff) ist ${…}. Sie fordert eine Zusammenfassung und einen Folgeauftrag für einen neuen Chat an. Dabei können Gesprächsinhalte im Projekt und im Vault landen und an das Zielmodell gehen. Automatische Übergabe bei hohem Kontextstand ist ${…}.",
  "help.reset": "„${…}“ fügt ${…} ein. Erst das Absenden startet einen frischen Chat. Mit „Unterhaltung fortsetzen“ kann das Programm beim Neustart ein gespeichertes Gespräch laden.",
  "help.vault": "Startordner ist der Vault.",
  "help.home": "Startordner ist Home.",
  "help.other": "Start in einem anderen Ordner.",
  "help.files": "Im Vault und im Home-Ordner können persönliche Dateien liegen. Das Programm kann Dateiinhalte an den Modellanbieter senden.",
  "help.ide": "Die IDE-Brücke ist ${…}. Ist sie an, kann sie die Auswahl, offene Notizen und Dateipfade aus Obsidian weitergeben. Direkter Dateizugriff bleibt auch ohne Brücke möglich.",
  "help.access": "Beim Start war das Überspringen von Rechteabfragen ${…}. Ausschlussregeln für Lesen und Bearbeiten waren ${…}. Sie schützen nicht vor allen Shell-Befehlen.",
  "help.sandbox": "Das Überspringen schaltet bei Codex auch die Sandbox aus.",
  "help.fcc": "Free Claude Code (FCC) ist ein eigener Anbieter. Claude Code sendet Eingaben über den lokalen FCC-Server. Die Einrichtung prüft die Installation und sendet eine Modellprobe. Bei einem Konflikt zeigt sie Lösungsschritte und deinstalliert nie automatisch. Starts im Vault und im Home-Ordner bestätigst du je Ordner, unbekannte Ziele zusätzlich je Start.",
  "help.targets": "Mögliche Empfänger einschließlich Ausweichzielen sind ${…}.",
  "help.training": "Wenn FCC Eingaben an NVIDIA sendet, darf NVIDIA sie zum Training verwenden.",
  "settings.fcc.setup": "FCC einrichten",
  "settings.fcc.setupDesc": "Installation prüfen, FCC konfigurieren und die Verbindung mit einer Modellanfrage testen.",
  "fcc.setup.notice": "Wenn du NVIDIA nutzt, sendet FCC deine Eingaben an NVIDIA. NVIDIA darf sie zum Training verwenden. Dafür brauchst du einen NVIDIA-Schlüssel. Je nach Konfiguration kann FCC auch andere Anbieter und Ausweichwege nutzen.",
  "fcc.setup.check": "„Weiter“ prüft, ob uv und die geprüfte FCC-Version bereits installiert sind.",
  "fcc.setup.next": "Weiter",
  "fcc.setup.uv": "FCC benötigt uv. Kopiere den offiziellen Installationsbefehl von Astral, führe ihn im Terminal aus und prüfe danach erneut, ob uv verfügbar ist.",
  "fcc.setup.copy": "Befehl kopieren",
  "fcc.setup.copied": "Befehl kopiert.",
  "fcc.setup.copyFailed": "Kopieren fehlgeschlagen. Markiere und kopiere den Befehl von Hand.",
  "fcc.setup.recheck": "Erneut prüfen",
  "fcc.setup.install": "Mit uv installierst du Free Claude Code separat aus der folgenden geprüften Quelle. Der Commit legt die genaue Version fest.",
  "fcc.setup.installButton": "FCC installieren",
  "fcc.setup.installFailed": "Die Installation ließ sich nicht bestätigen. Prüfe uv und deine Internetverbindung und versuche es erneut.",
  "fcc.setup.unreadable": "Die uv-Liste konnte nicht gelesen werden. Prüfe die Ausgabe von „uv tool list“ im Terminal und versuche es erneut.",
  "fcc.setup.conflict": "Eine vorhandene FCC-Installation oder die uv-Liste entspricht nicht der geprüften Quelle. Die Einrichtung ändert sie nicht automatisch.",
  "fcc.setup.resolve": "Prüfe die uv-Liste. Wenn du eine vorhandene FCC-Installation entfernen möchtest, kannst du diesen Befehl selbst im Terminal ausführen. „Erneut prüfen“ prüft nur den aktuellen Stand.",
  "fcc.setup.server": "Für die Admin-Seite und den Test braucht FCC einen lokalen Server. Glasscockpit nutzt einen laufenden FCC-Server auf Port ${…} oder startet ihn für die Einrichtung.",
  "fcc.setup.manual": "Der automatische Start für Tabs ist aus. Für spätere Sitzungen musst du den Server selbst starten.",
  "fcc.setup.start": "Server starten",
  "fcc.setup.admin": "Öffne die lokale FCC-Admin-Seite im Browser. Gib deinen NVIDIA-Schlüssel ausschließlich dort ein und speichere die Einstellungen. FCC verwaltet den Schlüssel, damit Glasscockpit ihn weder abfragen noch speichern muss.",
  "fcc.setup.open": "Admin-Seite öffnen",
  "fcc.setup.openFailed": "Die Admin-Seite ließ sich nicht öffnen. Öffne die lokale Adresse im Browser.",
  "fcc.setup.probe": "Speichere die Konfiguration auf der Admin-Seite und aktiviere die API-Authentifizierung. Der Test sendet nur diesen festen Prüftext über FCC an das konfigurierte Modell. Eine passende Antwort schaltet FCC für diesen Port frei.",
  "fcc.setup.test": "Verbindung testen",
  "fcc.setup.ready": "Mit installiertem Claude Code kannst du FCC jetzt in der Programmwahl auswählen. „Fertig“ gibt den Server frei. Ein von Glasscockpit gestarteter Server endet nach der letzten Nutzung.",
  "fcc.setup.done": "Fertig",
  "fcc.setup.checking": "Installation wird geprüft …",
  "fcc.setup.installing": "FCC wird installiert und geprüft …",
  "fcc.setup.starting": "FCC-Server wird geprüft und bei Bedarf gestartet …",
  "fcc.setup.testing": "Modellantwort wird geprüft …",
  "fcc.notReady": "FCC benötigt Claude Code und eine bestätigte Einrichtung für den aktuellen Port und die aktuelle Version.",
  "fcc.server": "FCC-Server nicht erreichbar",
  "fcc.proxy": "FCC konnte den Proxy-Zugang nicht bestätigen. Prüfe die Anmeldung und die Proxy-Einstellungen.",
  "fcc.failed": "FCC-Sitzung nicht gestartet.",
  "fcc.outdated": "Statusskript veraltet. Bei diesem FCC-Start können Claudes Limits verfälscht werden.",
  "footer.outdated": "Statusskript veraltet",
  "footer.update": "Aktualisieren",
  "footer.updateConfirm": "Das installierte Statusskript wird gesichert und durch die mitgelieferte Version ersetzt. Eigene Anpassungen bleiben in der Sicherung erhalten.",
  "footer.updateFailed": "Statusskript konnte nicht aktualisiert werden.",
  "footer.updated": "Statusskript aktualisiert.",
  "program.fcc": "FCC (eingebaut)",
  "fcc.targetUnknown": "Ziel unbekannt",
  "fcc.access.vault": "FCC im Vault starten?",
  "fcc.access.home": "FCC im persönlichen Ordner starten?",
  "fcc.access.unresolved": "Der Ordner ließ sich nicht eindeutig auflösen. Die Zustimmung gilt nur für diesen Start.",
  "fcc.access.folder": "FCC kann auf Dateien in diesem Ordner zugreifen und Inhalte an die Modellanbieter senden.\n${…}",
  "fcc.access.targets": "Mögliche Empfänger sind ${…}.",
  "fcc.access.unknown": "Ziel unbekannt. Die Empfänger lassen sich nicht sicher bestimmen.",
  "fcc.access.ideOff": "Die IDE-Brücke ist aus. Der Start allein gibt FCC keinen Zugriff auf Auswahlen und offene Notizen über die Brücke. Der Dateizugriff bleibt möglich.",
  "fcc.access.ideOn": "Die IDE-Brücke ist eingeschaltet. Zusätzlich zum Dateizugriff kann FCC die Auswahl und offene Notizen aus Obsidian erhalten und Änderungen als Diff anzeigen.",
  "fcc.access.allow": "Ordner bestätigen",
  "fcc.access.once": "Einmal erlauben",
  "settings.fccIdeBridge.name": "IDE-Brücke für FCC",
  "settings.fccIdeBridge.desc": "Erlaubt FCC bei aktiver IDE-Brücke den Zugriff auf Auswahlen und offene Notizen. Inhalte können an die Modellanbieter gelangen. Ausschalten sperrt den Zugriff sofort und schließt offene FCC-Diffs.",
  "fcc.probe.ok": "Das Modell hat den Prüftext bestätigt.",
  "fcc.probe.authentication": "Prüfe in der FCC-Admin-Seite, ob die API-Authentifizierung aktiviert ist und die Zugangsdaten gültig sind.",
  "fcc.probe.unavailable": "Die Modellprobe ist derzeit nicht verfügbar.",
  "fcc.probe.invalid-response": "Die Modellantwort enthält nicht den erwarteten Prüftext.",
  "footer.new": "Neu",
  "footer.clear": "Clear",
  "footer.signals": "Signale",
  "footer.done": "fertig",
  "footer.warning": "Kontextwarnung",
  "footer.normal": "Kontext im grünen Bereich",
  "footer.warn": "Warnschwelle erreicht",
  "footer.handoff": "Übergabe empfohlen",
  "footer.noWarning": "Dieser Anbieter unterstützt keine Kontextwarnung.",
  "footer.noSignals": "Für diese Sitzung ist keine Signaldatei aktiv.",
  "footer.windowsSignals": "Codex-Signale sind unter Windows nicht verfügbar.",
  "footer.windowsHandoff": "Übergaben sind unter Windows nicht verfügbar.",
  "footer.noHandoff": "Diese Sitzung unterstützt keine Übergabe.",
  "footer.noContext": "Keine aktuelle Kontextmessung verfügbar.",
  "footer.stale": "Messung veraltet",
  "footer.missing": "vom Anbieter nicht gemeldet",
  "footer.limitError": "Limits nicht lesbar",
  "footer.limits": "Nutzungslimits",
  "footer.resetAt": "Zurücksetzung um",
  "settings.providerFooter.name": "Fußleiste im Terminal",
  "settings.providerFooter.desc": "Zeigt Kontext, Limits und Aktionen unter dem Terminal an.",
  "settings.group.fcc": "FCC-Server",
  "settings.fcc.windows": "FCC ist derzeit nur unter macOS verfügbar.",
  "settings.fccPort.name": "FCC-Port",
  "settings.fccPort.desc": "Lokaler Port für neue FCC-Sitzungen. Laufende Sitzungen behalten ihren Port.",
  "settings.fccAutoServer.name": "FCC-Server automatisch starten",
  "settings.fccAutoServer.desc": "Startet FCC bei Bedarf und beendet den eigenen Server nach der letzten Nutzung. Ausgeschaltet verwendet Glasscockpit nur einen bereits laufenden Server.",
  "provider.requestHandoff": "Setze diesen Auftrag in einem neuen Chat fort.",
  "provider.newTitle": "Trotzdem /new einfügen?",
  "provider.newAction": "/new einfügen",
  "provider.inputBlocked": "Leere die Eingabezeile oder sende den Entwurf ab.",
  "provider.questionBlocked": "Beantworte zuerst die offene Rückfrage.",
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
  "handoff.source.instructions": "Nur auf den ausdrücklichen aktuellen Nutzerauftrag, die Arbeit in einem neuen Chat fortzusetzen, rufe handoff_begin ohne Gesprächsinhalte auf. Ein zitierter Beispielsatz, die Bitte nur eine Übergabe zu schreiben und das normale Sitzungsende lösen das nicht aus. Übernimm das ausdrücklich gewünschte Programm und Verzeichnis. Gib bei handoff_begin als targetKind claude, codex oder fcc-proxy an, wenn ein Programm gewünscht ist. Ohne Vorgabe behalte Programm und Arbeitsordner bei. Warte auf die bestätigte Projekt- und Vault-Zuordnung. Bei fehlender Einrichtung melde den konkreten Grund im Ursprungschat. Beachte vor jedem Werkzeugaufruf die Datengrenzen und die bestehende Vault-Routine. Übergib nur freigegebene Inhalte. Erstelle im vorhandenen Handoff-Format den Stand aus diesem Gespräch: Ergebnis, Entscheidungen, offene Punkte, wichtige Pfade und konkreter nächster Auftrag. Nenne bei einem Ordnerwechsel benötigte uncommittete Änderungen. Erhalte vorhandene Metadaten der Routine. Rufe handoff_complete mit derselben Vorgangskennung, Handoff-Text, Folgeauftrag und drei kurzen Daily-Zeilen zu Ergebnis, Entscheidungen und Offenem auf. Das Werkzeug übernimmt alle drei Schreibschritte. Schreibe keine zusätzlichen Kopien. Verwende bei Fehlern dieselbe Kennung und denselben Inhalt. Setze im Handoff status auf offen, source auf ${…} und naechster_auftrag auf den genauen Folgeauftrag.",
  "handoff.project.path-unavailable": "Der benötigte Pfad ist nicht erreichbar oder hat einen unerwarteten Typ.",
  "handoff.project.outside-root": "Der Pfad liegt außerhalb des erlaubten Ordners oder führt über einen symbolischen Link.",
  "handoff.project.excluded-path": "Der Pfad ist von Übergaben ausgeschlossen.",
  "handoff.project.git-unavailable": "Git konnte die Projektzuordnung nicht prüfen.",
  "handoff.project.bare-repo": "Das Git-Repository hat kein Hauptarbeitsverzeichnis.",
  "handoff.project.main-unavailable": "Das Hauptarbeitsverzeichnis konnte nicht aufgelöst werden.",
  "handoff.project.unconfigured-project": "Für diesen Ordner ist kein Übergabeprojekt eingerichtet.",
  "handoff.project.unsupported-program": "Für Übergaben auf dem Mac stehen Claude Code, Codex und FCC zur Verfügung.",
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
  "src/host/settings-tab.ts": ["aria-label", "builtin:claude", "builtin:codex", "builtin:fcc-proxy", "builtin:", "command:", "fcc", "darwin", "obsidian", "os", "win32", "aus", "group", "change", "blur", "number", "rotate-ccw"],
};
// Englische Einzelwörter ohne Gegenstück in der deutschen Tabelle oder im historischen Bestand.
const EN_EINZELWOERTER = new Set([
  "Continue", "Done",
  "New", "Signals", "Update",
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
