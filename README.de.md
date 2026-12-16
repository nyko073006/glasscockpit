# Glasscockpit

[English](README.md) | Deutsch

![Cockpit-Ansicht mit Beispieldaten](docs/images/cockpit.png)

Glasscockpit startet [Claude Code](https://code.claude.com), [Codex](https://developers.openai.com/codex/cli), Free Claude Code (FCC, nur macOS) und eigene Befehle in Terminal-Tabs im Obsidian-Vault. Ein Dashboard zeigt Limits, Kontextgröße, Vault-Lage und GitHub-Suchergebnisse, wahlweise als Karten oder als Cockpit-Bild. Die Karte „Heute“ führt die Punkte des heutigen Briefings, fällige Erinnerungen aus der macOS-App Erinnerungen (wahlweise) und die Aufgabenliste in einer Liste zusammen; dort abgehakte Punkte sind auch im gerenderten Briefing abgehakt, die Briefing-Datei selbst bleibt unverändert. Das Foto oben zeigt Beispieldaten.

Vorbild war das Plugin Agentic OS von skaile.de; Glasscockpit ist ein eigenständiger Nachbau mit eigenem Code.

## Funktionen

- **Sitzungen als Tabs** mit Claude Code, Codex, FCC, eigenen Befehlen und Shells. Die gemeinsame Fußleiste zeigt Messwerte und Aktionen für den jeweiligen Chat.
- **Dashboard:** Limits, Kontextgröße, Tokens des Tages, Karte „Heute“, Aufgaben, Vault-Lage, Briefing, Radare und GitHub-Suchen, als Karten oder als Cockpit-Bild.
- **Handoffs fortsetzen:** Offene Übergabe-Notizen erscheinen als „Weiter“ und starten die nächste Sitzung im richtigen Repo.
- **Meldungen:** Tab-Markierung, Ton, Banner oder Telegram, wenn Claude oder FCC fertig ist oder fragt. Unter macOS stehen dieselben Meldungen nach der Hook-Freigabe auch für Codex zur Verfügung.
- **Launcher:** Skills, Agents und Slash-Befehle per Befehlspalette, Effort für die nächste Sitzung.
- **Terminal-Komfort und Schutz:** Pfade per Cmd+Klick (unter Windows Ctrl+Klick) öffnen und bearbeiten, `/clear` per Klick, Mindestkontrast, IDE-Brücke, ausgeschlossene Dateien für Claude gesperrt.

## Voraussetzungen

- macOS auf Apple Silicon (Intel-Macs sind ungetestet) oder Windows (siehe „Windows“ unten).
- Obsidian ab 1.13 (nur Desktop).
- Installiere die CLI, die du verwenden möchtest, und melde dich dort an. Unterstützt sind Claude Code (`claude`) und Codex (`codex`). Die Codex-Signale wurden mit CLI 0.175.0 geprüft. Eigene Befehle brauchen ihr jeweiliges Programm.
- `jq` für die Statuszeile (optional, siehe „Erste Schritte“). FCC benötigt unter macOS Claude Code und `uv`.

## Windows

Windows wird neben macOS unterstützt, mit diesen Unterschieden.

- Windows 10 ab Version 1903 (Build 18309) oder Windows 11; x64 und ARM64. Bei einem älteren Build meldet das Plugin die fehlende Version.
- Claude Code ab 2.1.139. Die Hooks für die Alarmsignale nutzen das Feld `args`, das ältere Versionen nicht kennen.
- Die Binärdateien: Weg B bringt sie in `native/win32-<arch>/` mit. Bei Weg A lädt „Binärdateien laden“ sie herunter (unter Windows ohne `xattr`-Schritt).
- Die Fußleiste liest Claudes Kontext aus der passenden Sitzungsdatei und Kontolimits aus `usage.json`, sofern vorhanden. Das mitgelieferte Bash-Skript ist für macOS gedacht. „Tokens für die Statuszeile schreiben“ bleibt unter Windows gesperrt. Codex braucht eine bekannte Gesprächs-ID (UUID) und genau einen passenden Rollout. Windows liefert keine Codex-Hook-Signale. Die bestätigte Übergabe ist gesperrt. FCC bleibt ausgeblendet, die Einstellungen nennen den Grund.
- Keine Sandbox: Claude Code hat dort keine, darum ist „Auch Shell-Befehle sperren (Sandbox)“ gesperrt. Ausgeschlossene Dateien sperren nur Regeln (Einstellung „Ausgeschlossene Dateien für Claude sperren“).
- Ctrl statt Cmd (etwa „Pfade per Ctrl+Klick öffnen“); Ctrl+C kopiert nur mit Auswahl, sonst geht ^C an Claude.
- Smart App Control kann die Terminal-Bibliothek blockieren, weil `conpty.node` nicht signiert ist. Das Plugin meldet dann eine blockierte Bibliothek.
- Shell-Tabs starten `pwsh.exe` (PowerShell 7), wenn vorhanden, sonst Windows PowerShell. Die Einstellung „Shell unter Windows“ überschreibt das.
- IDE-Brücke: Ist `claude` der npm-Shim `claude.cmd`, kann die Brücke die Verbindung keinem Tab zuordnen (keine `@`-Erwähnung aus dem Editor, keine Frage-Markierung bei Diffs). Mit `claude.exe` klappt die Zuordnung.
- Der Alarmton läuft in Obsidian (WAV oder MP3); ein leeres Feld oder ein Mac-Pfad (beginnt mit `/` oder `~/`) spielt den Windows-Ton; die Banner-Einstellung heißt „Windows-Benachrichtigung“.

## Installation

### Mit einem neuen Vault starten

[Starter-Vault herunterladen (ZIP)](https://github.com/nyko073006/glasscockpit/releases/latest/download/glasscockpit-starter-vault.zip) · Deutsch · Obsidian Desktop ab 1.13 auf macOS oder Windows

1. Entpacke das ZIP an einen neuen Ort. Lass deinen bisherigen Vault unverändert.
2. Wähle in Obsidian „Ordner als Vault öffnen“ und den Ordner **Glasscockpit Starter**, in dem die Datei `Index.md` liegt. Öffne „Index“, falls die Startseite nicht angezeigt wird.
3. Das Paket enthält Glasscockpit mit den Terminal-Bibliotheken. Erlaube Community-Plugins nur, wenn du der Quelle vertraust. Prüfe bei Bedarf unter Einstellungen → Community-Plugins, ob Glasscockpit aktiviert ist.
4. Öffne „TASKS“ und setze deinen ersten Haken. Mit ⌘ P oder Strg P → „Glasscockpit: Dashboard öffnen“ öffnest du das Cockpit. Klicke auf „Heute“ und klappe „Erledigt“ auf.

Die Beispielseite Pausenlotse funktioniert offline. Aufgaben, Tagesnotizen, Projektübersicht, Fehlerlog, Übergaben und eine allgemeine `CLAUDE.md` sind dabei. Erst für KI-Sitzungen brauchst du ein eingerichtetes Programm. Die automatische Übergabe ist aus. Das Plugin kann vorhandene lokale Claude-Daten auswerten und schreibt Schwellenwerte ins Benutzerprofil. Details stehen unter [Offenlegung](#offenlegung). Für Updates aktualisierst du nur das Plugin. Entpacke den Starter nie über deine eigenen Notizen.

### Glasscockpit in einem bestehenden Vault installieren

**Weg A: ohne ZIP (Community-Plugins oder BRAT).**

1. Plugin aus der Community-Plugin-Liste in Obsidian installieren oder mit BRAT (Repository `nyko073006/glasscockpit`). Beide holen nur `main.js`, `manifest.json` und `styles.css`.
2. Glasscockpit unter Einstellungen, Community-Plugins aktivieren.
3. Einstellungen, Glasscockpit, Abschnitt „Binärdateien“, „Binärdateien laden“ drücken. Das Plugin lädt die Terminal-Bibliothek `node-pty` für deinen Rechner einmalig herunter und prüft sie (siehe „Netzwerk“ unten). Danach eine Sitzung starten.

**Weg B: das komplette ZIP.**

1. Plugin-ZIP mit Versionsnummer (`glasscockpit-<version>.zip`) aus dem GitHub-Release laden: [https://github.com/nyko073006/glasscockpit/releases/latest](https://github.com/nyko073006/glasscockpit/releases/latest)
2. Entpacken. Es entsteht ein Ordner `glasscockpit` mit `main.js`, `manifest.json`, `styles.css` und `native/`.
3. Den Ordner nach `<dein Vault>/.obsidian/plugins/` legen.
4. In Obsidian unter Einstellungen, Community-Plugins, Glasscockpit aktivieren.

In `native/` liegt die Terminal-Bibliothek `node-pty` als kompilierte Binärdatei (Weg B bringt sie mit, Weg A lädt sie). Auf macOS entfernt das Plugin beim ersten Start für diesen Ordner das Quarantäne-Flag (`xattr`); unter Windows gibt es diesen Schritt nicht.

**Woher die Dateien stammen.** Ab Version 0.3.6 tragen die Dateien jedes Releases eine GitHub-Attestierung, einen Herkunftsnachweis, dass sie aus diesem Repo veröffentlicht wurden. Eine geladene Datei prüfst du mit `gh attestation verify <Datei> --repo nyko073006/glasscockpit`. Gebaut wird lokal, nicht in GitHub Actions: Die Attestierung belegt, woher die Dateien veröffentlicht wurden, nicht wie sie gebaut wurden.

## Erste Schritte

In der Befehlspalette „Neue Sitzung“ aufrufen und Programm sowie Arbeitsordner wählen. „Dashboard öffnen“ zeigt das Cockpit.

### Empfohlene Vault-Struktur (optional)

Liegt dein Repo unter `~/Code/MeineApp`, trage unter Einstellungen → Glasscockpit bei „Projektordner“ den übergeordneten Ordner `~/Code` ein. Wähle dann „Neue Sitzung“ → „Claude Code“ → „MeineApp“. Deine `CLAUDE.md` und dein Ordner `memory/` können im Repo bleiben.

Für den Start reicht ein leerer Vault. Wenn du Aufgaben und Übergaben für mehrere Projekte sammeln möchtest, kannst du ihn so aufbauen.

```text
Vault/
├── CLAUDE.md
├── Index.md
├── TASKS.md
├── 00 Kontext/
├── 01 Inbox/
├── 02 Projekte/
│   └── MeineApp/
│       ├── MeineApp - PMO HUB.md
│       ├── Fehlerlog.md
│       └── Handoffs/
├── 03 Bereiche/
├── 04 Ressourcen/
├── 05 Daily Notes/
├── 06 Archiv/
└── 07 Anhaenge/
```

**Aufgaben.** Lege im Vault `TASKS.md` mit Markdown-Checkboxen wie `- [ ] Login testen` an und trage `TASKS.md` unter „Aufgabenliste“ ein. Glasscockpit importiert keine Aufgaben aus deinen Repos.

**Übergaben.** Trage unter „Projekt-Ordner (Vault)“ den Wert `02 Projekte` ein und unter „Handoff-Unterordner“ den Wert `Handoffs`. Wie du eine Sitzung fortsetzt, steht unter [Handoffs](#handoffs).

**Projekt verknüpfen.** Damit die nächste Sitzung im richtigen Repo startet, setze diesen Block ganz an den Anfang von `MeineApp - PMO HUB.md` und passe den Pfad an.

```yaml
---
repo: ~/Code/MeineApp
---
```

### Sprache und Programme

Unter Einstellungen → Glasscockpit übernimmt „Sprache / Language“ die Sprache von Obsidian oder stellt Deutsch oder Englisch ein. Bestehende Vaults behalten beim ersten Upgrade Deutsch. Die Einträge der Befehlspalette wechseln beim Neuladen von Obsidian.

Codex erscheint in „Neue Sitzung“, wenn Glasscockpit das Programm im PATH der Login-Shell findet. Unter „Eigene Befehle“ hinterlegst du benannte Befehlszeilen. Unter „Standardprogramm“ wählst du den bevorzugten Start. Der Tab für einen eigenen Befehl bietet ein reguläres Terminal mit Datei-Links und Bild-Paste. Er behält seine Befehlszeile auch nach Umbenennen oder Entfernen der Vorlage und führt sie bei einem Neustart erneut aus. „FCC (eingebaut)“ erscheint unter macOS nach erfolgreicher Einrichtung mit installiertem Claude Code. Eigene Befehle namens „fcc“ oder „FCC“ bleiben getrennte Einträge.

Unter „Weitere Projektordner“ kannst du einzelne Ordner außerhalb des Projektordners ergänzen. Trenne absolute Pfade durch Semikolon. `~` steht für deinen persönlichen Ordner. Vorhandene Ordner erscheinen einmal in „Neue Sitzung“, auch bei leerem Projektordner. „Ausgeblendete Ordner“ gilt nur für dessen Unterordner. Die Repo-Ampel und die Tageszählung berücksichtigen auch Git-Repos aus der Zusatzliste. Die Liste erteilt keine Übergabefreigabe.

Die wichtigsten Befehle in der Palette

| Befehl | Wirkung |
|---|---|
| „Neue Sitzung“ | Programm und Ordner wählen. Claude und FCC bieten offene Übergaben an. Auf dem Mac zeigt Codex auch Übergaben aus freigegebenen Projekten. |
| „Neue Claude-Sitzung“, „Neue Claude-Sitzung im Home“ | Claude im Vault oder im Home-Ordner starten. |
| „Neue Codex-Sitzung“ | Ordner wählen und Codex starten. |
| „Neue Sitzung mit eigenem Befehl“ | Eine hinterlegte Befehlszeile und den Ordner wählen. |
| „Neue Shell“ | Einen Shell-Tab öffnen. |
| „Dashboard öffnen“, „Cockpit-Ansicht öffnen“ | Dashboard als Karten oder als Cockpit-Bild. |
| „Skill starten“, „Agent starten“, „Slash-Befehl einfügen“ | Launcher für die zuletzt aktive Sitzung. |
| „Auswahl an Claude erwähnen“ | Markierte Stelle der Notiz als @-Erwähnung an die Sitzung geben (braucht die IDE-Brücke). |
| „Session-ID kopieren“ | Die Claude-ID oder eine bekannte Codex-ID kopieren. |
| „Letzten Codeblock kopieren“ | Den letzten Codeblock einer Claude-Antwort kopieren. |
| „Sitzung frisch starten“ | Neue Claude-Unterhaltung im selben Tab, die alte bleibt erhalten. |

Die meisten Vault-Einstellungen sind zu Beginn leer. Leer heißt „nicht eingerichtet“, nie Fehler. Karte oder Feld zeigen dann „aus“ oder „nicht eingerichtet“, und das Plugin liest dafür nichts:

| Einstellung | Leer bedeutet |
|---|---|
| Projektordner | „Neue Sitzung“ bietet keine Projekt-Unterordner an. |
| Briefing-Ordner | Keine Briefing-Karte, kein automatisches `git pull`. |
| Aufgabenliste | Die Karte „Heute“ zeigt „fehlt“ mit einem Knopf zum Anlegen. Vorgabename: `Cockpit Tasks.md`. |
| Inbox-Ordner, Index-Datei, Ordner der Daily Notes | Die Vault-Anzeige steht in dieser Zeile auf „aus“. |
| Lint-Befehl | Kein Lint-Knopf. |
| Radare | Keine Radar-Lampen. Ein Radar ist ein Name plus der Pfad zu einer JSON-Statusdatei, die du selbst schreibst. |

Telegram, die Research-Suchen und die übrigen Schalter haben eigene Vorgaben. Sie stehen unter „Offenlegung“.

### Fußleiste und Hilfe

„Fußleiste im Terminal“ ist standardmäßig an. Unter jedem Anbieter-Tab stehen Modell, Effort, belegter Kontext in Tokens und Prozent, gemeldete Limits mit lokaler Reset-Zeit sowie Signale. Zeige auf ein ausgegrautes Feld, um den Grund zu sehen. Fehlende Messwerte erscheinen als Gedankenstrich oder Hinweis. Nach mehr als zwei Minuten ist der Kontext als veraltet markiert und löst keine Warnung aus. Nach einem Reset verschwindet der alte Prozentwert.

| Anbieter | Woher kommen die Werte? | Signale |
|---|---|---|
| Claude Code | Das Cockpit-Statusskript schreibt je Gespräch den Kontext und für das Konto die gemeldeten 5-Stunden- und Wochenlimits. | macOS und Windows |
| Codex | Der eindeutig zur UUID gehörende lokale Gesprächsverlauf (Rollout) liefert die letzten Eingabe-Tokens, die Fenstergröße und gemeldete Limits. Ohne Zuordnung bleiben die Werte leer. Keine Kontextwarnung. | macOS nach Hook-Freigabe |
| FCC | Das aktuelle Skript schreibt den Kontext separat. Limits kommen nur vom FCC-Server. Die geprüfte Version liefert keine Kontingente. Dann steht dort „vom Anbieter nicht gemeldet“. | macOS wie Claude |

„Clear“ fügt bei Claude und FCC `/clear` ein, „Neu“ bei Codex `/new`. Erst Enter sendet den Befehl. „Übergabe“ fordert direkt eine Fortsetzung in einem frischen Chat an. Die Aktionen gelten für den angeklickten Tab. Eine offene Rückfrage oder eine noch nicht gesendete Eingabe blockiert sie. „Vor /clear prüfen“ kann vor dem Einfügen beider Befehle auf Lücken in der Übergabe hinweisen.

„?“ öffnet die lokale Hilfe ohne Modellanfrage. Fragst du im Chat „Was kann das hier?“, erhält das Modell über seine Startanweisung einen Verweis auf dieselbe, pro Sitzung aktualisierte Hilfedatei. Eine Frage im Chat geht wie andere Eingaben an den Anbieter.

### FCC auf dem Mac einrichten

FCC ist ein separat installiertes Programm. Das normale `claude` sendet über einen lokalen FCC-Server an die eingestellten Modellanbieter. **NVIDIA darf die an NVIDIA gesendeten Eingaben zum Training verwenden.** Prüfe vor dem Start auch die Ausweichanbieter. Gesprächsinhalte, gelesene Dateien und Übergaben können dort ankommen.

1. Öffne unter Einstellungen → Glasscockpit → „FCC-Server“ den Assistenten „FCC einrichten“. „Weiter“ prüft die Installation. Fehlt `uv`, übernimm mit „Befehl kopieren“ den offiziellen Installationsbefehl von Astral, führe ihn selbst im Terminal aus und wähle „Erneut prüfen“.
2. Fehlt FCC, installiert „FCC installieren“ über `uv` die geprüfte Version aus dem Git-Repository, Commit `276b602ff85522d0fb6560f0db8dd2867fcf0385`. Der Assistent prüft die Quelle und die gefundenen Programme. Bei einer Abweichung erscheint ein eigener Konfliktschritt. Prüfe die Liste der von `uv` verwalteten Tools. „Erneut prüfen“ ändert nichts. Glasscockpit deinstalliert nie automatisch. Falls du die vorhandene Installation entfernen möchtest, kannst du mit „Befehl kopieren“ diesen Befehl übernehmen und selbst ausführen.

   ```sh
   uv tool uninstall free-claude-code
   ```

3. „Server starten“ nutzt einen laufenden FCC-Server oder startet ihn für die Einrichtung. Öffne mit „Admin-Seite öffnen“ die lokale FCC-Seite im Browser. Gib deinen NVIDIA-Schlüssel ausschließlich dort ein, aktiviere die API-Authentifizierung und speichere die Einstellungen.
4. „Verbindung testen“ sendet nur den festen Prüftext „Reply with exactly GLASSCOCKPIT_OK.“ über FCC an das Modell. Erst eine authentifizierte Antwort mit genau `GLASSCOCKPIT_OK` schaltet FCC für diesen Commit und Port frei. Bei einem Fehler bleibt die Ersteinrichtung offen. „Fertig“ gibt den Server frei.

| Einstellung | Wirkung |
|---|---|
| „FCC-Port“ | Vorgabe 8082. Laufende Sitzungen behalten ihren Port. Für einen neuen Port ist die Probe erneut nötig. |
| „FCC-Server automatisch starten“ | Standardmäßig an. Ein eigener Server endet nach dem letzten Tab oder Assistenten. Ein bereits laufender fremder FCC-Server bleibt unangetastet. Ausgeschaltet brauchen neue Tabs einen laufenden Server. Der ausdrückliche Start im Assistenten bleibt möglich. |
| „IDE-Brücke für FCC“ | Standardmäßig aus. Zusammen mit „IDE-Brücke für Claude-Sitzungen“ erlaubt der Schalter Auswahlen, offene Notizen und Diffs. Ausschalten sperrt die Brücke sofort und schließt offene FCC-Diffs. Direkter Dateizugriff bleibt möglich. |

Du kannst FCC in jedem Arbeitsordner starten. Im Vault und im persönlichen Ordner verlangt „Ordner bestätigen“ jeweils eine eigene Zustimmung. Nur eindeutig aufgelöste Ordner werden gespeichert. Die Fußleiste aktualisiert die Liste möglicher Empfänger aller Modellstufen und aktiven Ausweichwege. Bei ausgeschalteter Leiste zeigt der Tab-Titel die Empfänger. Bei „Ziel unbekannt“ verlangt jeder Start zusätzlich „Einmal erlauben“.

### Statuszeile

Claude Code kann eine Statuszeile anzeigen. Dieses Repo bringt eine mit, die zugleich Usage-Karte, Token-Zähler und Kontext-Anzeige speist. Sie braucht `jq`. Mit Node.js ab 22.18 und einer angemeldeten Claude-Code-Version mit `get_usage` zeigt sie zusätzlich den gemeldeten Fable-Wochenverbrauch. Je nach Konto erscheinen 5h, Fable, beide oder keines der Fenster. Jedes hat seine eigene Restzeit. Die Abfrage läuft je Sitzung höchstens alle fünf Minuten im Hintergrund. Ohne den Helfer gilt die bisherige 5h-Anzeige.

```sh
npm run deploy:statusline
```

Das kopiert `statusline/statusline-command.sh` nach `~/.claude/statusline-command.sh`. Der Helfer `fable-usage.mjs` liegt daneben. Vorhandene Kopien werden ersetzt. Danach in `~/.claude/settings.json` auf das Skript zeigen:

```json
{ "statusLine": { "type": "command", "command": "~/.claude/statusline-command.sh", "refreshInterval": 30 } }
```

Ohne das Skript fehlen neue Claude- und FCC-Kontextwerte und neue Claude-Kontolimits. Codex liest weiter seinen Rollout. Die FCC-Zielanzeige bleibt verfügbar. Ein altes Skript kann bei FCC-Starts Claudes Limits verfälschen. Glasscockpit warnt beim Start. Klicke in der Fußleiste auf „Statusskript veraltet · Aktualisieren“ und bestätige mit „Aktualisieren“. Das Plugin sichert das vorhandene Skript und ersetzt es durch die mitgelieferte Version. Eigene Anpassungen bleiben in der Sicherung.

### Übergabe-Signal (optional)

Ein Stop-Hook zeigt nach einer Antwort ein farbiges Banner „Session clearable“, wenn Claude die Session als übergabereif meldet: ein Codeblock, dessen erste Zeile mit `Handoff:` beginnt, oder das Wort „clearable“ ohne „nicht“ davor. Das Banner kommt erst, wenn die Session genug Kontext und genug eigene Nachrichten hat. Beide Schwellen stehen in den Einstellungen („Handoff frühestens ab Kontext (%)“, Vorgabe 10, und „Handoff frühestens ab Nachrichten“, Vorgabe 2). Slash-Befehle zählen nicht als Nachricht. Den Kontext liest der Hook aus der Statuszeile; ohne sie gilt nur die Nachrichten-Schwelle. Er braucht `python3`.

```sh
npm run deploy:hook
```

Das kopiert `hooks/clearable-banner.py` nach `~/.claude/hooks/clearable-banner.py`. Danach in `~/.claude/settings.json` eintragen:

```json
{ "hooks": { "Stop": [ { "hooks": [ { "type": "command", "command": "python3 \"$HOME/.claude/hooks/clearable-banner.py\" 2>/dev/null || true", "timeout": 10 } ] } ] } }
```

Damit Claude das Signal setzt, braucht es eine Anweisung in deiner `CLAUDE.md`, etwa: „Ist die Session übergabereif, endet die Antwort mit einem Codeblock, der mit `Handoff:` beginnt.“

`npm run deploy:hook` kopiert außerdem `hooks/clear-sicherung.py` neben den Banner-Hook. Das ist ein zweiter, optionaler Hook für das Ende einer Sitzung (etwa nach `/clear`): Er sucht den letzten Handoff-Block der endenden Sitzung und trägt deren Kennung und Transkriptpfad ins Frontmatter der dort genannten Handoff-Datei ein (`vorgaenger_session`, `vorgaenger_transkript`), damit die nächste Sitzung ihre Vorgängerin findet. Er blockiert nichts und gibt nichts aus. Nur eintragen, wenn du ihn willst:

```json
{ "hooks": { "SessionEnd": [ { "hooks": [ { "type": "command", "command": "python3 \"$HOME/.claude/hooks/clear-sicherung.py\" 2>/dev/null || true" } ] } ] } }
```

## Handoffs

Das Plugin kann ein Projekt aus der Handoff-Notiz einer früheren Sitzung fortsetzen. Es ist aus, bis zwei Pfade gesetzt sind.

| Einstellung | Bedeutung |
|---|---|
| `hubsDir` | Vault-Ordner mit je einem Unterordner pro Projekt. Leer = aus. |
| `handoffsDir` | Ordnername in jedem Projektordner, der die Handoff-Notizen enthält. Leer = aus. |
| `hubSuffix` | Endung der Hub-Notiz des Projekts. Vorgabe `" - PMO HUB.md"`. |
| `handoffPrompt` | Erste Nachricht der fortgesetzten Sitzung. `{datei}` wird der Handoff-Pfad, `{auftrag}` der nächste Auftrag. |

Ein Handoff ist eine Markdown-Notiz mit diesem Frontmatter:

```yaml
status: offen            # offen = wartet, aufgenommen = übernommen
erstellt: 2026-01-05
naechster_auftrag: Kurzbeschreibung des nächsten Auftrags
```

Die Hub-Notiz kann den Repo-Ordner des Projekts mit `repo: ~/pfad/zum/repo` nennen. `~` ist dein Home-Ordner. Ohne `repo` oder bei fehlendem Ordner startet die Sitzung im Vault, und der Eintrag sagt das.

In den Menüs für Claude und FCC zählt pro Projekt der neueste offene Handoff. Das Feld „Neue Sitzung“ im Dashboard zeigt „N offen“. Das Menü für neue Sitzungen führt jeden als „Weiter“ vor den normalen Einträgen, und Enter ohne Eingabe nimmt den obersten Eintrag. Das Plugin setzt `status: aufgenommen` (und `aufgenommen: <Datum>`) erst, wenn die Sitzung läuft; ein gescheiterter Start lässt den Handoff offen.

### Auf dem Mac in einem frischen Chat weiterarbeiten

Gib in den Handoff-Einstellungen den absoluten Pfad jedes erlaubten Git-Hauptrepos an. Verweise im Projekt-Hub auf dieses Repo und richte die Ordner für Hubs, Übergaben und Tagesnotizen ein. Mehrere Hauptrepos oder zusätzliche Vault-relative Hub-Ordner trennst du durch Semikolon.

Repos unter Wurzelordnern brauchen keinen eigenen Eintrag. Der Schalter „Übergabe für Repos unter Wurzelordnern“ ist ab Werk an: Jedes Git-Hauptrepo unter dem Projektordner ist dann für Übergaben frei, egal wie tief es liegt. Das gilt nach dem Update für jeden, der einen Projektordner gesetzt hat. Andere Wurzeln trägst du unter „Übergabe-Wurzelordner“ ein (absolute Pfade, durch Semikolon getrennt, `~` für dein Home). Der Wurzelordner selbst, `/`, dein Home und jeder Ordner darüber zählen nie. Ordner ohne Git und Worktrees, deren Hauptrepo außerhalb liegt, bleiben gesperrt, solange sie nicht in der Liste stehen. Willst du nur die Liste, schalte den Schalter aus.

Hat ein freigegebenes Repo keinen eigenen Hub, scheitert die Übergabe, bis du unter „Rückfall-Hub für Übergaben“ den Vault-Pfad einer Hub-Notiz einträgst. Dorthin schreibt die Übergabe dann. Die Notiz muss auf die Hub-Endung enden und darf nicht in einem ausgeschlossenen Ordner liegen.

Wähle „Übergabe“ oder bitte in einem Claude-Code-, Codex- oder FCC-Tab etwa „Setze diesen Auftrag in einem neuen Chat fort.“ Du kannst das Zielprogramm nennen oder ausdrücklich ins Hauptrepo wechseln. Standardmäßig verwendet der neue Chat das aktuelle Programm und den bisherigen Arbeitsordner. Der Quellchat bleibt offen. Bestätige gewöhnliche Rechteabfragen der CLI, wenn du fortfahren möchtest. Die Übergabe hält den Folgeauftrag im Projekt und im Vault fest und ergänzt die Tagesnotiz. Sobald der neue Chat die erste Nachricht quittiert, gilt die Vault-Übergabe als aufgenommen. Prüfe bei unklarem Empfang den Zieltab, bevor du einen weiteren Chat startest.

| Quelle auf macOS | Mögliche Ziele bei verfügbarem Programm und Übergabekanal | Automatisch bei vollem Kontext |
|---|---|---|
| Claude Code | Claude Code, Codex, FCC | Ja |
| Codex | Claude Code, Codex, FCC | Nein |
| FCC | Claude Code, Codex, FCC | Ja |

Für FCC gelten auch als Ziel die Einrichtung und die Startbestätigungen. Ein Wechsel kann die Übergabe an einen anderen Modellanbieter senden. Unter Windows erklärt der Tooltip von „Übergabe“ die fehlende Zustellung.

Für die manuelle Wahl öffnest du in der Befehlspalette „Glasscockpit: Neue Codex-Sitzung“ oder wählst „Neue Sitzung“ → „Codex“. Wähle anschließend die Vault-Notiz oder Worktree-Datei. Auch ältere Worktree-Übergaben stehen zur Auswahl. Passen mehrere Worktrees, wählst du den gewünschten Ordner. Fehlt der Folgeauftrag, bittet die erste Nachricht um eine Zusammenfassung der Datei. Die automatische Übergabe und der bestätigte Codex-Start aus einer Übergabe stehen nur auf macOS zur Verfügung.

#### Freigaben für die zwei Übergabewerkzeuge

Claude Code fragt normalerweise vor den Werkzeugaufrufen. Um diese zwei Werkzeuge dauerhaft zu erlauben, ergänze die folgenden Einträge in der vorhandenen Liste unter `permissions.allow` in deinen Claude-Code-Einstellungen. [Claude-Code-Berechtigungen](https://code.claude.com/docs/en/permissions)

```json
["mcp__glasscockpit_handoff__handoff_begin", "mcp__glasscockpit_handoff__handoff_complete"]
```

Codex zeigt neue oder geänderte Hook-Definitionen zur Prüfung an. Prüfe die für Glasscockpit hinzugefügten Hooks, bevor du ihnen vertraust. Eine unveränderte, bereits bestätigte Definition blieb im nächsten Tab freigegeben.

**Optional für ein separates Codex-Profil:** Startest du Obsidian mit einem eigenen `CODEX_HOME` ausschließlich für Glasscockpit, ergänze in der `config.toml` dieses Profils die folgenden Regeln. Der Plugin-Launcher liefert beim Start den zugehörigen lokalen MCP-Transport. Ein normaler Codex-Start mit diesen beiden Tabellen allein scheitert an der fehlenden Transportdefinition. Behalte in deinem allgemeinen Codex-Profil die normale Einzelabfrage bei. [Codex-Konfigurationsreferenz](https://learn.chatgpt.com/docs/config-file/config-reference)

```toml
[mcp_servers.glasscockpit_handoff.tools.handoff_begin]
approval_mode = "approve"

[mcp_servers.glasscockpit_handoff.tools.handoff_complete]
approval_mode = "approve"
```

### Automatisch übergeben bei vollem Kontext (macOS)

Schalte in den Einstellungen im Abschnitt „Dashboard“ „Automatisch übergeben bei vollem Kontext“ ein (Vorgabe aus). Beendet eine Claude- oder FCC-Sitzung eine Antwort an oder über der Handoff-Schwelle (`contextHandoff`, Vorgabe 175.000 Tokens), schickt das Cockpit den Übergabetext an diese Sitzung. Derselbe Anbieter setzt die Arbeit dann wie oben beschrieben in einem neuen Chat fort. Der neue Tab öffnet im Hintergrund: Der Tab, den du gerade ansiehst, bleibt vorn und behält die Tastatur. Hat der neue Chat seinen Start bestätigt, schließt der alte Tab nach der eingestellten Zahl Minuten (Vorgabe 15, leer = nie).

Das Cockpit löst nur aus, wenn die Eingabezeile leer ist und keine Rückfrage offen ist. Es löst nicht in der ersten Antwort eines Chats aus und nicht gleich nach dem Start eines neuen Chats mit großem Handoff. Hat Claude nach Erreichen der Schwelle schon selbst übergeben, löst das Cockpit nicht aus. Tippst du nach dem Übergabetext im alten Tab, bleibt er offen. Voraussetzung ist das Statuszeilen-Skript des Cockpits, das die Kontextgröße schreibt. Nach dem Neuladen von Obsidian entfällt ein ausstehendes Schließen, der alte Tab bleibt offen. FCC verwendet dafür seine eigene Kontextdatei.

## Mindestkontrast im Terminal

Claude Code schickt manchen Text (etwa die Frage einer Auswahlmaske) fest in Weiß. In einem hellen Obsidian-Theme ist er dann unsichtbar. Die Einstellung „Mindestkontrast im Terminal“ (1 bis 21, Vorgabe 4,5, 1 = aus) hebt Text, der für den Hintergrund zu blass ist, auf dieses Kontrastverhältnis an. Sie wirkt sofort auf offene Terminals.

## Pfade per Cmd+Klick öffnen

Dateipfade im Terminal öffnen sich per Cmd+Klick: absolut, mit `~` oder relativ zum Startordner der Sitzung, jeweils auch mit `:zeile` oder `:zeile:spalte`. Mit gedrückter Cmd-Taste ist ein Pfad unterstrichen, aber nur, wenn er als Datei existiert. Öffnen tut nur Cmd mit der linken Taste; Cmd mit der mittleren oder rechten Taste oder zusammen mit Ctrl oder Alt tut nichts. Dateien im Vault öffnen als Tab, alle anderen in einem Fenster mit kleinem Code-Editor: Cmd+S speichert, Esc schließt. TypeScript, JavaScript, JSON, Swift, CSS, Python, YAML, SQL, HTML und Shell erscheinen in den Code-Farben des Themes; beim Tippen schlägt das Fenster Wörter aus der Datei und Schlüsselwörter der Sprache vor (Enter übernimmt, Esc schließt erst die Liste, Ctrl+Leertaste öffnet sie; abschaltbar mit „Datei-Viewer: Vorschläge beim Tippen“). Hat sich die Datei seit dem Öffnen geändert (etwa durch Claude), fragt das Fenster vor dem Überschreiben. Größere Textdateien als die „Datei-Viewer: Höchstgröße (MB)“ (Vorgabe 2) zeigt es nicht. Bilder (png, jpg, jpeg, gif, webp, svg, bmp, ico) erscheinen eingepasst im Fenster; der Zoom geht wie beim Text (Cmd+Plus, Cmd+Minus, Cmd+Mausrad), bei 100 % sind es echte Pixel mit Scrollen, Cmd+0 passt das Bild wieder ein, und der Titel nennt Maße in Pixeln und Dateigröße (bei SVG nur die Größe). Für Bilder gilt eine eigene Höchstgröße („Datei-Viewer: Höchstgröße Bilder (MB)“, Vorgabe 20) und ein Schalter („Datei-Viewer: Bilder anzeigen“). Andere Binärdateien zeigt es nicht, ein Knopf öffnet sie (und Bilder) im Standardprogramm. Markdown-Dateien (.md) färbt das Fenster nach Fließtext, Code, Befehlen, Überschriften, Links, Markern und Frontmatter; der Text bleibt Rohtext, die Farben und die Befehlsliste sind einstellbar („Datei-Viewer: Markdown färben“, „Datei-Viewer: Farbe …“, „Datei-Viewer: Befehle in Backticks“). Ausschalten mit „Pfade per Cmd+Klick öffnen“. In Shell-Sitzungen gilt nach `cd` weiter der Startordner. Das Fenster startet mit 90 % der Breite und Höhe des Obsidian-Fensters (Einstellungen „Datei-Viewer: Startbreite (%)“ und „Datei-Viewer: Starthöhe (%)“, 40 bis 100) in der Schriftgröße aus „Datei-Viewer: Schriftgröße (px)“ (Vorgabe 14), lange Zeilen brechen um. Cmd+Plus, Cmd+Minus und Cmd+0 (oder Cmd+Mausrad) zoomen den Text, 50 bis 200 %; die Tasten werden abgefangen, Obsidians eigener Zoom bleibt unberührt. Die Titelzeile ziehen verschiebt das Fenster, eine Kante oder Ecke ziehen ändert die Größe, ein Doppelklick auf die Titelzeile stellt die Startgröße wieder her. Nichts wird gemerkt: Das nächste Fenster öffnet wieder in Startgröße und mit 100 %.

Liegt ein relativer Pfad nicht im Startordner, sucht das Cockpit ihn in den Ordnern, in denen Claude in dieser Sitzung gearbeitet hat: Ziele von `cd`, Ordner gelesener und bearbeiteter Dateien. Nennt Claude in einer Vault-Sitzung `src/main.ts:10` aus einem Repo, wird das so ein Link. Gibt es die Datei in mehreren dieser Ordner, etwa im Repo und in einem Worktree, öffnet sie aus dem Ordner, in dem Claude zuletzt gearbeitet hat; der Fenstertitel zeigt den vollen Pfad. Ausschalten mit „Relative Pfade auch in Claudes Ordnern suchen“.

Auch Pfade mit Leerzeichen im Namen funktionieren, etwa `02 Projekte/Bericht Mai.pdf`. In Anführungszeichen (`open "02 Projekte/Bericht Mai.pdf"`) zählt der ganze Text zwischen den Zeichen. Ohne Anführungszeichen verlängert das Cockpit ein Wort über einzelne Leerzeichen (höchstens 16 Wörter), solange der Ordnerteil existiert, und nimmt den längsten Pfad, den es als Datei gibt; Text dahinter gehört nicht zum Link. Claude Code bricht lange Zeilen an Leerzeichen um, ein solcher Pfad kann deshalb über bis zu drei Zeilen laufen und bleibt ein Link (bei vier oder fünf Zeilen nur in den mittleren, darüber gar nicht). Relative Pfade mit Leerzeichen ohne Anführungszeichen werden nur im Startordner der Sitzung gesucht, nicht in Claudes Ordnern. Mit „Pfade mit Leerzeichen erkennen“ lässt sich das ausschalten; dann endet ein Pfad am ersten Leerzeichen.

## /clear per Klick einfügen

Ein freistehendes `/clear` im Terminal einer Claude- oder FCC-Sitzung (etwa im Abschlusssatz einer Antwort oder im Hook-Banner) ist ein Link: Beim Überfahren ist es unterstrichen, ein Klick schreibt `/clear ` in Claudes Eingabezeile. Enter drückst du selbst. Markieren per Ziehen über das Wort fügt nichts ein, außer im Modus „Eingabezeile fest (Vollbild)“: Dort gibt es keine xterm-Auswahl, auch ein Ziehen innerhalb von `/clear` fügt ein; Shift+Ziehen erzwingt die Auswahl und fügt nichts ein. Shell-Sitzungen haben diesen Link nicht. Ausschalten mit „/clear per Klick einfügen“.

## Banner ausblenden

Das Banner (Einstellung „macOS-Banner“, unter Windows „Windows-Benachrichtigung“) schließt sich nach der Zeit „Banner ausblenden nach (Sekunden)“ von selbst (1 bis 60, Vorgabe 6); auf macOS steht es danach nicht in der Mitteilungszentrale. Je Sitzung gibt es höchstens ein Banner: Ein neues ersetzt das alte. Beim Ausschalten des Plugins werden offene Banner geschlossen. Ein Klick holt die Sitzung nach vorn. Ist `@electron/remote` in Obsidian nicht verfügbar, zeigt das Plugin das Banner über das Fenster; dann gibt es keine Garantie, dass es sich schließt.

## Stille Zwischenstände

Ein Chat, der Agents, Workflows oder Hintergrund-Befehle startet, beendet seine Antwort, und jeder fertige Agent weckt ihn wieder auf, damit er einen Zwischenstand schreibt. Ohne Filter würde jede dieser Antworten melden. Mit „Zwischenstände bei laufenden Agents nicht melden“ (in der Vorgabe an) bleibt ein Antwortende still, solange noch etwas im Hintergrund läuft: kein Telegram, kein Ton, kein Banner, keine Markierung am Tab. Gemeldet wird erst die Antwort, nach der nichts mehr läuft. Fragen melden sich immer. Der Tab zeigt vor seinem Titel, wie viele Hintergrundaufgaben laufen, als „⏳ 2“ („Laufende Hintergrundaufgaben im Tab zeigen (⏳)“).

Das Plugin liest das aus dem Claude-Transkript: Eine Aufgabe läuft vom Start (ein im Hintergrund gestarteter Agent oder Workflow, ein Bash-Befehl mit `run_in_background`, ein in den Hintergrund verschobenes MCP-Werkzeug, ein per SendMessage fortgesetzter Agent) bis zur Fertig-Meldung. Ein Start ohne Fertig-Meldung zählt nach „Höchstalter einer Hintergrundaufgabe (Minuten)“ (1 bis 1440, Vorgabe 60) nicht mehr, damit eine verlorene Meldung eine Sitzung nicht für immer stumm schaltet. Das Monitor-Werkzeug erkennt es nicht; ein Antwortende dahinter meldet wie bisher.

## Rechteabfragen überspringen

„Rechteabfragen überspringen“ gilt für Claude und FCC und ist standardmäßig aus.

**Warnung:** Ist er an, starten neue Sitzungen mit `--dangerously-skip-permissions`. Claude führt dann Befehle aus und ändert Dateien, ohne zu fragen. Schalte ihn nur in Ordnern und Vaults an, in denen du das hinnimmst.

Der Schalter wirkt nur auf Sitzungen, die danach starten. Laufende Sitzungen behalten ihren Modus.

## Codex-Signale und Fortsetzen

Beim ersten Codex-Start aus Glasscockpit unter macOS zeigt Codex die neuen Hooks zur Prüfung an. Prüfe die einzelnen Einträge im Codex-Dialog und vertraue den Glasscockpit-Hooks, wenn du Meldungen für fertige Antworten, Rechtefragen und Rückfragen erhalten möchtest. Codex merkt sich die Freigabe, solange die Hook-Definitionen gleich bleiben. Nach dem Überspringen der Freigabe kannst du den Terminal-Tab weiter nutzen.

Bei eingeschaltetem „Unterhaltung fortsetzen“ öffnet Glasscockpit nach einem Obsidian-Neustart die bekannte Claude-, FCC- oder Codex-Sitzung. Ohne gespeicherte Codex-ID öffnet Codex seine Sitzungsauswahl für den Ordner, auch unter Windows. Dort gibt es keine Codex-Hooks, die nach „Neu“ eine neue UUID melden könnten. Unter macOS ersetzt der Start-Hook die UUID nach `/new`. Der separate Schalter „Codex: Rechteabfragen überspringen“ ist standardmäßig aus. Eingeschaltet startet er Codex ohne Rechteabfragen und Sandbox.

## Ausgeschlossene Dateien für Claude gesperrt

Was in Obsidian unter Einstellungen → Dateien und Links → Ausgeschlossene Dateien steht, ist für jede Claude- oder FCC-Sitzung gesperrt, die Glasscockpit startet, egal in welchem Ordner sie läuft. Claude kann diese Dateien weder lesen noch bearbeiten, auch nicht per `cat`. Das Plugin gibt die Regeln jeder Sitzung per `--settings` mit; deine eigenen Claude-Einstellungsdateien bleiben unverändert. Eine graue Zeile beim Start der Sitzung nennt, wie viele Einträge gesperrt sind.

- „Ausgeschlossene Dateien für Claude sperren“ (Vorgabe an) schaltet das ab.
- Ohne Sandbox lesen Shell-Befehle, die einen ganzen Ordner durchsuchen (`grep -r`, Skripte), ausgeschlossene Dateien trotzdem. „Auch Shell-Befehle sperren (Sandbox)“ (Vorgabe aus) lässt Sitzungen in Claudes Sandbox laufen, die auch das sperrt, außer Befehlen aus `sandbox.excludedCommands` in deinen eigenen Claude-Einstellungen: Sie laufen weiter außerhalb der Sandbox. In der Sandbox schreibt Claude nur im Arbeitsordner und im Temp-Ordner, Netzzugriffe brauchen eine Freigabe.
- Shell-Tabs und Claude-Sitzungen außerhalb von Glasscockpit sind nicht erfasst. Änderungen an der Liste gelten für danach gestartete Sitzungen.
- Ein Eintrag, der mehr als 500 einzelne Regeln bräuchte, wird nicht gesperrt; die graue Zeile nennt ihn.
- Bei eingeschalteter IDE-Brücke bekommt Claude Pfad und Auswahl einer ausgeschlossenen Notiz nicht.

## Offenlegung

Das folgt den Offenlegungsregeln der Obsidian-Entwicklerrichtlinien.

**Führt Programme aus.**
- Für FCC auf macOS prüft und installiert `uv` das separate Programm. Glasscockpit kann `fcc-server` starten und fragt bei `fcc-codex` den Proxy-Zugang ab.
- `claude`, `codex` und die für Terminal-Tabs gewählten eigenen Programme. Shell-Tabs nutzen deine `$SHELL`. Unter macOS nutzen die optionalen Codex-Hooks das System-Perl für die lokalen Signale. Auf macOS startet das Plugin beim Laden deine Login-Shell (`$SHELL -i -l -c`), um `PATH` und `LANG` zu lesen. Die FCC-Einrichtung kann diese Prüfung wiederholen.
- `git pull --ff-only` im Briefing-Ordner, nur wenn du einen einträgst (Vorgabe alle 5 Minuten, solange ein Dashboard offen ist).
- `git status` in deinen Projektordnern für die Repo-Anzeige. Kein Fetch.
- Auf macOS: `afplay` für den Alarmton, `xattr` für das Quarantäne-Flag, `ps` für den Elternprozess der IDE-Brücke, `ioreg` für die Leerlaufzeit (Telegram).
- Auf macOS, nur wenn „Erinnerungen in „Heute“ (nur macOS)“ an ist (in der Vorgabe aus): `/usr/bin/osascript` mit AppleScript für die App Erinnerungen. Es liest Kennung, Name, Liste und Fälligkeit aller offenen Erinnerungen aller Listen; die Karte „Heute“ zeigt davon nur die fälligen aus den gewählten Listen. Hakst du eine Erinnerung in der Karte ab, setzt es sie auf erledigt oder wieder offen. Nichts davon wird über das Netz gesendet. Name und Kennung der im Cockpit abgehakten Erinnerungen stehen in der `data.json` des Plugins im Vault und bleiben dort, bis an einem späteren Tag wieder eine Erinnerung abgehakt wird, auch wenn du den Schalter ausschaltest; wer den Vault synchronisiert, synchronisiert sie mit. Der Schalter steht in der `data.json` und gilt damit auf jedem Mac, der diesen Vault synchronisiert; dort fragt macOS beim ersten Lesen erneut nach der Freigabe. Nicht unter Windows.
- Unter Windows: `powershell.exe` für die Hooks; `pwsh.exe` oder Windows PowerShell für Shell-Tabs und als deine Shell; `cmd.exe`, um `claude.cmd` zu starten; `taskkill` beim erzwungenen Beenden einer Sitzung; `tar.exe` beim Entpacken der Binärdateien. Kein `afplay`, `xattr`, `ps` oder `ioreg`. Die Systemprogramme (`powershell.exe`, `cmd.exe`, `taskkill`, `tar.exe`) werden aus dem Windows-Ordner `System32` gestartet, nicht über `PATH` gesucht. Ausnahme ist `pwsh.exe`: Es wird in den `PATH`-Ordnern gesucht, Windows PowerShell aus `System32` ist der Rückfall.

**Liest außerhalb des Vaults.**
- `~/.claude/projects/`: die Claude-Transkripte, um Tokens zu zählen, den letzten Codeblock zu finden, die aktive Sitzung zu zeigen, die Ordner zu kennen, in denen Claude gearbeitet hat (für relative Pfade), und zu wissen, welche Hintergrundaufgaben noch laufen (stille Zwischenstände). Dazu bestimmen in „Neue Sitzung“ die Änderungszeiten der Transkriptdateien (ohne ihren Inhalt zu lesen) die Reihenfolge der Projektordner; mit der Einstellung "Reihenfolge in „Neue Sitzung“" auf "Alphabetisch" bleibt das aus.
- `~/.claude/skills/`, `agents/`, `commands/`, `settings.json` und `plugins/installed_plugins.json`: für die Listen im Launcher. Dieselben Ordner im Vault und im Projektordner werden ebenfalls gelesen.
- Im Claude-Profil liest das Plugin das Statusskript zur Versionsprüfung, unter `cockpit/` die Datei `usage.json` für Claude und die zur UUID passende Datei aus `sessions/` oder `fcc/sessions/`. FCC nutzt dasselbe Claude-Profil und denselben Transkriptordner.
- Für Codex liest es die globale `config.toml`, um eigene Anweisungen zu erhalten, und im Standardordner für Codex-Sitzungen den eindeutig zugeordneten Rollout für die Fußleiste.
- Nur bei aktivem Telegram: die `.env`-Datei aus den Einstellungen (Vorgabe `~/.claude/channels/telegram/.env`) für das Bot-Token und `access.json` daneben für die Chat-ID. Das Token wird bei jeder Nachricht neu gelesen und vom Plugin nie gespeichert.
- Radar-Statusdateien unter den Pfaden, die du einträgst.
- Pfade, die im Terminal stehen: beim Überfahren mit der Maus nur ein `stat` auf die Pfade dieser Zeile, der Inhalt erst nach Cmd+Klick (Schalter „Pfade per Cmd+Klick öffnen“).

**Schreibt außerhalb des Vaults.**
- Die Statuszeile speichert die Limitwerte und Abrufzeiten unter `cockpit/fable/` im aktiven Claude-Profil. Der gemeinsame Stand `usage.json` liegt dort unter `cockpit/`.
- Das aktuelle Skript schreibt FCC-Kontext nur unter `cockpit/fcc/sessions/` und lässt Claudes Sitzungsdateien und `usage.json` unverändert. Eine bestätigte Skriptaktualisierung legt eine Sicherung neben dem Skript an.
- Die temporäre Hilfedatei enthält Funktionen, Einstellungen und mögliche Empfänger je Sitzung. Glasscockpit entfernt sie beim Sitzungsende oder Entladen.
- `~/.claude/cockpit/tokens-today.json` (heutige Output-Tokens für die Statuszeile, unter Windows nicht geschrieben; Schalter „Tokens für die Statuszeile schreiben“, Vorgabe an), `thresholds.json` (Kontext-Schwellen aus deinen Einstellungen) und `research.json` (Zwischenspeicher der GitHub-Ergebnisse).
- Die Datei, die du im Datei-Viewer mit Cmd+S speicherst, und nur diese (Schalter „Pfade per Cmd+Klick öffnen“, Vorgabe an). Gespeichert wird über eine Temp-Datei im selben Ordner, die umbenannt wird.
- `~/.claude/ide/<port>.lock`: Lockfile der IDE-Brücke (Schalter „IDE-Brücke“, Vorgabe an). Damit sehen vom Plugin gestartete Claude-Sitzungen deine Auswahl und können Notizen öffnen. Der Server hört nur auf `127.0.0.1`. Das Lockfile verschwindet beim Beenden.
- `npm run deploy:statusline` schreibt `~/.claude/statusline-command.sh` und den benachbarten Helfer `fable-usage.mjs`. Das startest du selbst.
- `npm run deploy:hook` schreibt `~/.claude/hooks/clearable-banner.py` und `~/.claude/hooks/clear-sicherung.py`, das startest du ebenfalls selbst. Der Banner-Hook liest `~/.claude/cockpit/thresholds.json`, `sessions/*.json` und das Transkript der Sitzung und schreibt ein Protokoll nach `~/.claude/hooks/clearable-banner.log`.
- `clear-sicherung.py`, nur wenn du ihn als SessionEnd-Hook einträgst: liest `~/.claude/cockpit/thresholds.json` (Handoff-Präfix) und das Transkript der endenden Sitzung, schreibt die zwei Felder `vorgaenger_session` und `vorgaenger_transkript` in die Handoff-Datei aus ihrem letzten Handoff-Block (über eine Temp-Datei, die umbenannt wird; der Rest der Datei bleibt bytegleich) und hängt je Sitzungsende eine Zeile an `~/.claude/cockpit/clear-log.jsonl` an (Zeit, Grund, Sitzungskennung, Transkriptpfad, Arbeitsordner, Handoff-Pfad, ob gestempelt wurde, und ggf. ein Fehlertext).

**Schreibt im Vault.** Die `data.json` des Plugins (Einstellungen, bestätigter FCC-Commit und Port, bestätigte Ordnerpfade, Sitzungsliste, die in der Karte „Heute“ oder im Briefing abgehakten Briefing-Punkte, die abgehakten Erinnerungen und die in der Karte „Heute“ abgehakten Aufgaben (Text, vereinfacht); jede der drei Listen bleibt, bis an einem späteren Tag wieder ein Punkt derselben Art abgehakt wird), den Ordner `native/darwin-<arch>/` (unter Windows `native/win32-<arch>/`) im Plugin-Ordner bei „Binärdateien laden“ (dazu währenddessen einen Hilfsordner `.native-download-*`, danach entfernt), die Aufgabendatei bei „Anlegen“, beim Abhaken einer Aufgabe oder bei einer neuen Aufgabe aus der Karte „Heute“ und das Ergebnis von `git pull` im Briefing-Ordner. Unter Windows zusätzlich `.sessions/<id>.settings.json` im Plugin-Ordner, eine Einstellungsdatei je Claude-Sitzung. Das Plugin entfernt diese Dateien beim Stoppen der Sitzung sowie beim Laden und Entladen. Nach einem Absturz bleiben sie bis zum nächsten Start liegen.

**Netzwerk.**
- Die optionale macOS-Statuszeile fragt den Kontoverbrauch über die angemeldete Claude-CLI im Hintergrund ab. Die Anfrage enthält keinen Modellprompt.
- GitHub-Suche (`api.github.com/search/repositories`) für die Research-Karte, ohne Token. Gesendet werden nur die Suchzeilen aus den Einstellungen. Ohne Token erlaubt GitHub 10 Suchen pro Minute.
- Telegram (`api.telegram.org`), nur wenn du „Telegram, wenn eine Sitzung fertig ist“ oder „… eine Frage hat“ einschaltest (beide in der Vorgabe aus). Gesendet wird ein kurzer Statustext.
- Binär-Download, nur wenn du in den Einstellungen „Binärdateien laden“ drückst, nie von selbst: ein ZIP (rund 40 KB) mit dem kompilierten `node-pty` für deinen Rechner von `github.com/nyko073006/glasscockpit/releases/download/<Plugin-Version>/glasscockpit-native-<darwin|win32>-<arch>.zip`. Das Plugin sendet dabei nichts außer der Anfrage selbst. Die Adresse steht fest im Code. Bevor etwas installiert wird, wird jede Datei des Downloads mit einer SHA256-Liste verglichen, die im Plugin eingebaut ist (keine Zusatzdateien, keine Symlinks, jede Summe muss stimmen); bei jeder Abweichung bleibt alles unverändert. Die geladenen Dateien sind nativer Code, den Obsidian danach lädt; die Summen sind deshalb die Absicherung: Sie stammen aus dem Plugin selbst, nicht aus dem Download.
- Claude Code und Codex verbinden sich aus ihren eigenen CLI-Prozessen mit ihren Anbietern. Glasscockpit verarbeitet die lokale Codex-Signaldatei und verwendet die gewählten Benachrichtigungseinstellungen.
- Bei der FCC-Installation lädt `uv` den geprüften Git-Stand und Abhängigkeiten. Glasscockpit fragt Status und Konfiguration nur lokal über `127.0.0.1` am gewählten Port ab. FCC leitet die Modellprobe und spätere Anfragen an die konfigurierten Anbieter weiter. FCC verwaltet den NVIDIA-Schlüssel. Glasscockpit hält den Proxy-Zugang nur vorübergehend im Speicher.

**Keine Telemetrie.** Das Plugin sendet keine Nutzungsdaten, keine Analytics und keine Absturzberichte.

**Keine Verbindung.** Glasscockpit hat keine Verbindung zu Anthropic oder Obsidian und wird von keinem von beiden unterstützt. „Claude“ und „Obsidian“ sind Marken der jeweiligen Inhaber.

## Upgrade von 0.4.2

Schließe FCC- und Codex-Tabs und Tabs mit eigenen Befehlen, bevor du zu 0.4.2 zurückkehrst. Version 0.4.2 verwirft diese Sitzungseinträge und kann die zugehörigen Tabs als Claude-Sitzungen öffnen.

## Grenzen

- Nur macOS und Windows. In `native/` liegen Binärdateien für Apple Silicon (arm64) und Intel (x64) auf macOS sowie für x64 und ARM64 unter Windows; der Loader wählt nach System und Architektur. Auf macOS ist arm64 getestet, x64 ist in Obsidian ungetestet. FCC läuft nur unter macOS. Unter Windows hängen Messwerte von den verfügbaren Dateien und der Gesprächs-ID ab. Die Claude-Sandbox fehlt dort.
- Teile der IDE-Brücke nutzen ein inoffizielles Protokoll von Claude Code und können bei einem Update brechen. Fehler gehen nur in die Entwicklerkonsole.
- Manches lässt sich nur in Obsidian prüfen. Die Tests decken die Logik ab, nicht das ganze Plugin.

## Lizenz

MIT, siehe [LICENSE](LICENSE). Drittlizenzen stehen in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

Das Hintergrundbild `assets/cockpit-bg.jpg` wurde mit Google Flow (Nano Banana Pro) KI-generiert.
