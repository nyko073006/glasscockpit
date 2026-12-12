import { GIT_PULL_TIMEOUT_MS } from "./constants";
import { type Reason, texts } from "./i18n";
import type { Texts } from "./texts/en";

export type PullResult =
  | { ok: true }
  | { ok: false; stderr: string; code?: number | null; timedOut?: boolean; notFound?: boolean; noVault?: boolean;
      cloud?: { count: number; freeBytes: number | null } };

export type PullStatus = "idle" | "running" | "ok" | "error" | "no-repo" | "unset";

export interface PullSnapshot {
  status: PullStatus;
  /** Zeitpunkt der letzten Änderung des Zustands (ms), null solange nichts passiert ist. */
  at: number | null;
  /** Fehlertext, nur bei status "error". */
  error: string | Reason | null;
}

/** Kurztext eines Fehlschlags: git fehlt, Zeitüberschreitung, erste nicht-leere stderr-Zeile, sonst der Exit-Code. */
function pullReason(result: PullResult): string | Reason {
  if (result.ok) return "";
  const cloud = result.cloud;
  if (cloud) {
    const git = pullReason({ ...result, cloud: undefined });
    return (t) => {
      const freeGb = cloud.freeBytes === null ? null : (cloud.freeBytes / 1e9).toLocaleString(t["dashboard.pull.locale"], {
        minimumFractionDigits: 1, maximumFractionDigits: 1,
      });
      return t["dashboard.pull.cloud"](cloud.count, freeGb, typeof git === "function" ? git(t) : git);
    };
  }
  if (result.noVault) return (t) => t["dashboard.pull.noVault"];
  if (result.notFound) return (t) => t["dashboard.pull.gitMissing"];
  if (result.timedOut) return (t) => t["dashboard.pull.timeout"](GIT_PULL_TIMEOUT_MS / 1000);
  const lines = result.stderr.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== "");
  // `--ff-only` bei auseinandergelaufenen Ständen schickt erst mehrere hint:-Zeilen, der Grund steht danach.
  const line = lines.find((l) => !l.startsWith("hint:")) ?? lines[0];
  return line ?? ((t) => t["dashboard.pull.exit"](String(result.code ?? t["dashboard.pull.unknown"])));
}

export function errorText(result: PullResult, t = texts("de")): string {
  const reason = pullReason(result);
  return typeof reason === "function" ? reason(t) : reason;
}

export function pullError(s: PullSnapshot, t: Texts): string {
  return typeof s.error === "function" ? s.error(t) : s.error ?? t["dashboard.pull.unknownError"];
}

export class PullState {
  private snap: PullSnapshot = { status: "idle", at: null, error: null };
  private readonly listeners = new Set<(s: PullSnapshot) => void>();

  snapshot(): PullSnapshot {
    return this.snap;
  }

  /** false, wenn schon ein Pull läuft; sonst Zustand "running". */
  tryStart(now: number): boolean {
    if (this.snap.status === "running") return false;
    this.set({ status: "running", at: now, error: null });
    return true;
  }

  /** Ergebnis ersetzt den Zustand ganz: ein Fehler löscht das frühere ok, ein ok den Fehler. */
  finish(result: PullResult, now: number): void {
    this.set(result.ok ? { status: "ok", at: now, error: null } : { status: "error", at: now, error: pullReason(result) });
  }

  setNoRepo(now: number): void {
    this.set({ status: "no-repo", at: now, error: null });
  }

  /** Briefing-Ordner nicht eingerichtet: kein Pull. */
  setUnset(now: number): void {
    this.set({ status: "unset", at: now, error: null });
  }

  subscribe(cb: (s: PullSnapshot) => void): () => void {
    this.listeners.add(cb);
    return () => { this.listeners.delete(cb); };
  }

  private set(s: PullSnapshot): void {
    this.snap = s;
    for (const cb of [...this.listeners]) cb(s);
  }
}

export function formatPullStatus(s: PullSnapshot, formatTime: (ms: number) => string, t = texts("de")): { text: string; error: boolean } {
  const time = s.at === null ? "" : formatTime(s.at);
  switch (s.status) {
    case "idle": return { text: t["dashboard.pull.idle"], error: false };
    case "running": return { text: t["dashboard.pull.running"], error: false };
    case "ok": return { text: t["dashboard.pull.ok"](time), error: false };
    case "error": return { text: t["dashboard.pull.error"](time, pullError(s, t)), error: true };
    case "no-repo": return { text: t["dashboard.pull.noRepo"], error: false };
    case "unset": return { text: t["dashboard.pull.unset"](t["dashboard.unset"], t["settings.briefingsDir.name"]), error: false };
  }
}

/** Fehlerobjekt von child_process.execFile, nur die Felder, die wir lesen. */
export interface ExecErrorLike {
  code?: unknown;
  killed?: boolean;
  signal?: string | null;
}

/** Ergebnis von execFile: kein Fehler = ok; ENOENT = git fehlt; killed/signal = Zeitüberschreitung. */
export function pullResultFromExec(err: ExecErrorLike | null, stderr: string): PullResult {
  if (err === null) return { ok: true };
  if (err.code === "ENOENT") return { ok: false, stderr, notFound: true };
  if (err.killed === true || (typeof err.signal === "string" && err.signal !== "")) return { ok: false, stderr, timedOut: true };
  return { ok: false, stderr, ...(typeof err.code === "number" ? { code: err.code } : {}) };
}

/** Ist der automatische Pull fällig? 0 Minuten = aus; noch nie versucht = fällig. */
export function pullDue(lastAttempt: number | null, now: number, intervalMin: number): boolean {
  if (intervalMin <= 0) return false;
  return lastAttempt === null || now - lastAttempt >= intervalMin * 60000;
}
