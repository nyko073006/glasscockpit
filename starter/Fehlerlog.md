# Fehlerlog · Pausenlotse

[[Pausenlotse - PMO HUB|Projektübersicht]] · [[Abnahme|Test wiederholen]]

## 2025-03-04 · Zwei Vorschläge gleichzeitig sichtbar

**Beobachtung** · Im ersten Versuch blieben beim Wechsel von einer auf drei Minuten beide Vorschläge sichtbar.

**Ursache** · Die Auswahlfelder hatten unterschiedliche Gruppennamen. Der Browser behandelte sie wie zwei unabhängige Fragen.

**Lösung** · Alle Zeitangaben verwenden denselben Gruppennamen „dauer“. Eine Auswahl ersetzt dadurch die vorherige.

**Gegenprobe** · In einer Testkopie den Gruppennamen der zweiten Option ändern und beide anklicken. Beide Texte bleiben stehen. In der gelieferten Fassung wechseln die Texte auch beim Zurückschalten. Bei jeder Erweiterung beide Richtungen prüfen.
