# Dein erstes eigenes Projekt

Beginne mit einem Ergebnis, das du jemandem zeigen kannst. Beispiel „Ich möchte eine Seite, auf der ich ein Lieblingsrezept ausdrucken kann.“

## 1 · Einen Platz schaffen

Lege unter „02 Projekte“ einen Ordner mit deinem Projektnamen an. Darin brauchst du eine Übersichtsnotiz, einen Unterordner „Handoffs“ und eine Notiz „Fehlerlog“. Benenne die Übersicht wie im Beispiel und ersetze nur „Rezeptbuch“. Obsidian ergänzt die Dateiendung selbst.

```text
Rezeptbuch - PMO HUB
```

Kopiere den folgenden Inhalt in die leere Übersicht. Die erste Linie muss ganz oben stehen. „repo“ bleibt leer, solange deine Dateien im Vault liegen.

```markdown
---
repo: ""
status: aktiv
---
# Rezeptbuch

Ziel · Ein Rezept lässt sich auf einer Seite ausdrucken.
Erster Schritt · Eine Rezeptseite mit Zutaten und Zubereitung anlegen.
Test · In der Druckvorschau sind alle Zutaten auf Seite eins sichtbar.
```

Ergänze in der Übersicht einen Link zum Fehlerlog über die Obsidian-Linkauswahl. Wähle den richtigen Projektordner, wenn mehrere Fehlerlogs angezeigt werden. Verlinke die Übersicht auch im [[Index]]. Lege den ersten Schritt unter „Heute“ in [[TASKS]] an.

## 2 · Gemeinsam arbeiten

Du kannst direkt in Obsidian schreiben. Für Claude Code oder Codex brauchst du zusätzlich das jeweilige installierte und angemeldete Programm. Öffne „Neue Sitzung“. Falls mehrere Programme angeboten werden, wähle eines aus. Klicke dann ausdrücklich auf den Eintrag mit „(Vault)“. Falls du „Weiter“ für Pausenlotse siehst, überspringe diesen Eintrag. Ein möglicher erster Auftrag ist

```text
Lies CLAUDE.md und die Übersicht im Projekt Rezeptbuch. Erkläre mir den ersten Schritt in einfachen Worten. Zeige mir einen Vorschlag und warte mit Änderungen, bis ich zugestimmt habe.
```

Wenn dein Code bereits anderswo liegt, lass ihn dort. Trage unter Einstellungen → Glasscockpit → Projektordner den Ordner ein, der deine Projekte enthält. Für „Weiter“ trägst du zusätzlich den vollständigen Pfad zum konkreten Projekt in die Eigenschaft „repo“ der Übersicht ein. Regeln im Vault stehen einer Sitzung außerhalb des Vaults nicht automatisch zur Verfügung. Lass die Regeln deines bestehenden Projekts bestehen.

## 3 · Den Faden behalten

Schreibe in die heutige tägliche Notiz, was funktioniert, was du entschieden hast und was offen bleibt. Bei einem Fehler helfen fünf Angaben wie im [[02 Projekte/Pausenlotse/Fehlerlog|Beispiel]].

Für eine Übergabe lege unter „Handoffs“ eine neue Notiz an. Beginne den Namen mit dem heutigen Datum und ergänze ein Stichwort. Ersetze Datum, Programm und Auftrag in der Vorlage. Wähle für „source“ das verwendete Programm, etwa „claude“ oder „codex“.

```markdown
---
status: offen
erstellt: "2025-03-05"
source: claude
naechster_auftrag: "Prüfe die Druckvorschau und passe die Abstände auf eine Seite an."
---
# Rezeptbuch · Druckansicht
Ergebnis · Das Rezept ist in Rezept.html lesbar.
Entscheidung · Zutaten stehen vor den Schritten.
Offen · Bei großen Schriften rutscht der letzte Schritt auf Seite zwei.
Test · Druckvorschau mit normaler und großer Schrift öffnen.
```

Im Claude-Menü erscheint pro Projekt die neueste offene Übergabe. Für die manuelle Weiterarbeit kannst du den Auftrag auch einfach lesen. Setze erledigte Übergaben auf „abgeschlossen“. Die automatische Übergabe zwischen Chats und der Codex-Katalog für externe Git-Projekte brauchen eine separate Einrichtung.

[[Index|Zurück zum Start]]
