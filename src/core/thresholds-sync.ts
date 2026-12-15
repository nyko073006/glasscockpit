import { mergeThresholdsFileText, thresholdsFileText, type ThresholdSettings } from "./gauges";

/** Ergebnis des Lesens wie readSnapshotFile im Host: fehlende Datei ist kein Fehler. */
export type ThresholdsRead = { kind: "missing" } | { kind: "ok"; text: string } | { kind: "error"; message: string };

type Deps = { read: () => Promise<ThresholdsRead>; write: (text: string) => Promise<void>; log: (message: string) => void };

/**
 * Schwellen eine Quelle (Festlegung 1, Abend 18): Das Plugin schreibt contextWarn und contextHandoff nach thresholds.json,
 * das Statuszeilen-Skript liest sie. Dazu die Handoff-Freigabe (Abend 26b) für den clearable-Stop-Hook. Geschrieben wird beim Laden und nur, wenn sich der Inhalt ändert. Ein Schreibfehler
 * geht ins Log und wird beim nächsten Aufruf erneut versucht; er wirft nie.
 * Die Datei hat weitere Schreiber: vorher lesen, nur die eigenen Schlüssel ersetzen. Ist sie unlesbar oder kein
 * JSON-Objekt, bleibt sie unangetastet (Log, neuer Versuch beim nächsten Aufruf).
 */
export class ThresholdsSync {
  private readonly deps: Deps;
  private written: string | null = null;

  constructor(deps: Deps) {
    this.deps = deps;
  }

  async sync(s: ThresholdSettings): Promise<void> {
    const own = thresholdsFileText(s);
    if (own === this.written) return;
    try {
      const alt = await this.deps.read();
      if (alt.kind === "error") throw new Error(`nicht lesbar: ${alt.message}`);
      const text = alt.kind === "missing" ? own : mergeThresholdsFileText(alt.text, s);
      if (text === null) throw new Error("kein JSON-Objekt, bleibt unverändert");
      if (alt.kind !== "ok" || text !== alt.text) await this.deps.write(text);
      this.written = own;
    } catch (fehler) {
      this.deps.log(`Cockpit: thresholds.json nicht geschrieben: ${fehler instanceof Error ? fehler.message : String(fehler)}`);
    }
  }
}
