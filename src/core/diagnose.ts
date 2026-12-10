import { texts } from "./i18n";
import type { Texts } from "./texts/en";
import { DIAG_SNAPSHOT_MS } from "./constants";
import type { SessionStats } from "./session-manager";

export interface FoundLine {
  index: number;
  text: string;
}

/** Messung an einer View: Kamen Daten an, stehen sie im xterm-Puffer, wurden sie gezeichnet? */
export interface PaneProbe {
  /** Datenportionen, die diese View an xterm übergeben hat (ohne Replay-Aufruf). */
  viewChunks: number;
  /** Zeichen im Replay beim Anhängen. */
  replayChars: number;
  bufferLine: FoundLine | null;
  domLine: FoundLine | null;
  cols: number;
  rows: number;
  widthPx: number;
  heightPx: number;
  renders: number;
}

export interface ViewDiagnosis {
  sessionId: string | null;
  session: SessionStats | null;
  /** Momentaufnahme DIAG_SNAPSHOT_MS nach dem Anhängen, null, solange sie fehlt. */
  early: PaneProbe | null;
  now: PaneProbe | null;
}

const MAX_LINE = 80;

/** Erste Zeile mit sichtbarem Text, Leerzeichen am Ende entfernt. */
export function firstNonEmptyLine(lines: readonly string[]): FoundLine | null {
  for (let index = 0; index < lines.length; index++) {
    const text = lines[index].trimEnd();
    if (text.trim() !== "") return { index, text };
  }
  return null;
}

function lineText(label: string, line: FoundLine | null, t: Texts): string {
  if (!line) return t["main.diagnosis.empty"](label);
  const text = line.text.length > MAX_LINE ? `${line.text.slice(0, MAX_LINE)}…` : line.text;
  return t["main.diagnosis.sample"](label, line.index, text);
}

function probeLines(label: string, probe: PaneProbe | null, missing: string, t: Texts): string[] {
  if (!probe) return [`  ${label}: ${missing}`];
  return [
    t["main.diagnosis.probe"](
      label, probe.viewChunks, probe.replayChars, probe.renders,
      probe.cols, probe.rows, probe.widthPx, probe.heightPx,
    ),
    lineText(t["main.diagnosis.buffer"], probe.bufferLine, t),
    lineText("DOM", probe.domLine, t),
  ];
}

function sessionLine(view: ViewDiagnosis, t: Texts): string[] {
  if (view.sessionId === null) return [];
  const s = view.session;
  if (!s) return [t["main.diagnosis.ptyMissing"]];
  const state = s.running ? t["main.diagnosis.running"] : t["main.diagnosis.exit"](s.exitCode);
  return [
    t["main.diagnosis.pty"](
      state, s.chunks, s.chars, s.ringChars,
      s.cols, s.rows, s.subscribers,
    ),
  ];
}

/**
 * Diagnosebericht aller Terminal-Views. Liest sich von oben nach unten:
 * PTY-Portionen (Daten kamen an), Puffer-Zeile (xterm hat sie), DOM-Zeile (gezeichnet).
 */
export function formatDiagnosis(views: readonly ViewDiagnosis[], t: Texts = texts("de")): string {
  if (views.length === 0) return t["main.diagnosis.noTerminal"];
  const early = t["main.diagnosis.after"](DIAG_SNAPSHOT_MS / 1000);
  return views
    .map((view, i) =>
      [
        `Terminal ${i + 1}, ${view.sessionId === null ? t["main.diagnosis.noSessionId"] : t["main.diagnosis.session"](view.sessionId)}`,
        ...sessionLine(view, t),
        ...probeLines(early, view.early, t["main.diagnosis.noSnapshot"], t),
        ...probeLines(t["main.diagnosis.now"], view.now, t["main.diagnosis.noPane"], t),
      ].join("\n"),
    )
    .join("\n\n");
}

/** Herkunft des PATH für den Claude-Start (Abend 5). */
export interface LaunchInfo {
  binary: string | null;
  origin: "login-shell" | "fest";
  /** Warum die Login-Shell nicht geliefert hat, nur bei origin "fest". */
  reason: string | null;
  dirs: readonly string[];
}

/** Kopf des Diagnoseberichts: Welches claude startet, und woher kommt der PATH? */
export function formatLaunchInfo(info: LaunchInfo, t: Texts = texts("de")): string {
  const origin = info.origin === "login-shell" ? t["main.diagnosis.loginShell"] : t["main.diagnosis.fixed"](info.reason ?? t["main.diagnosis.noReason"]);
  const lines = [
    `claude: ${info.binary ?? t["main.diagnosis.notFound"]}`,
    t["main.diagnosis.path"](origin, info.dirs.length),
  ];
  if (!info.binary) lines.push(...info.dirs.map((dir) => `  ${dir}`));
  return lines.join("\n");
}
