// Übergabe-Lampe: reine Bewertung, ob Handoff, Daily Note und Git für /clear bereit sind.
// Kein Zugriff auf Dateien oder Git: der Host liefert die Eingaben (src/host/handoff-check.ts).
import { texts } from "./i18n";
import type { Texts } from "./texts/en";
import { posix, win32 } from "node:path";
import { beginntMit } from "./transcript-code";
/** Git-Stand des Startordners: none = kein Repo, unknown = Fehler oder Zeitlimit. */
export type GitClean = "clean" | "dirty" | "none" | "unknown";

/** *MtimeMs null heißt: Datei fehlt. startedAtMs null: Sitzungsstart unbekannt, dann genügt Existenz. */
export interface HandoffCheckInput {
  hasBlock: boolean;
  handoffPath: string | null;
  startedAtMs: number | null;
  handoffMtimeMs: number | null;
  dailyUnset: boolean;
  dailyMtimeMs: number | null;
  git: GitClean;
}

export interface HandoffCheck {
  /** Der Host behält die Messwerte für einen Sprachwechsel ohne erneute Git- oder Dateiabfrage. */
  input?: HandoffCheckInput;
  tone: "green" | "red" | "gray";
  gaps: string[];
  lines: string[];
  tooltip: string;
}

export function noSessionCheck(t: Texts): HandoffCheck {
  return { tone: "gray", gaps: [], lines: [t["cockpit.handoff.noSession"]], tooltip: t["cockpit.handoff.noSessionTip"] };
}

function istWindowsPfad(p: string): boolean {
  return /^[A-Za-z]:/.test(p) || p.startsWith("\\\\");
}

function verbinde(basis: string, rel: string): string {
  return (istWindowsPfad(basis) ? win32 : posix).join(basis, rel);
}

function ohneUmschluss(s: string): string {
  const m = /^(`|"|')(.*)\1$/.exec(s);
  return m ? m[2].trim() : s;
}

/**
 * Mögliche Pfade des Handoffs aus der ersten Zeile des Blocks (nach dem Präfix), in Prüfreihenfolge. Absolut und ~ ergeben
 * einen Kandidaten, relativ zuerst gegen den Vault (auch mit dessen Ordnernamen vorn), dann gegen den Startordner.
 * Leer heißt: nicht lesbar. Text hinter „.md“ (etwa „(Abschnitt 4)“) wird abgeschnitten.
 */
export function handoffPathCandidates(block: string, prefix: string, home: string, vaultBase: string | null, cwd: string): string[] {
  if (prefix.trim() === "" || !beginntMit(block, prefix)) return [];
  const zeile = block.split("\n").find((z) => z.trim() !== "");
  if (zeile === undefined) return [];
  let rest = ohneUmschluss(zeile.trimStart().slice(prefix.length).trim());
  const md = rest.toLowerCase().indexOf(".md");
  if (md >= 0) rest = rest.slice(0, md + 3).replace(/^[`"']+|[`"']+$/g, "").trim();
  if (rest === "") return [];
  if (rest === "~" || rest.startsWith("~/") || rest.startsWith("~\\")) return [home + rest.slice(1)];
  if (rest.startsWith("/") || /^[A-Za-z]:[\\/]/.test(rest) || rest.startsWith("\\\\")) return [rest];
  const kandidaten: string[] = [];
  if (vaultBase !== null) {
    kandidaten.push(verbinde(vaultBase, rest));
    const name = vaultBase.split(/[\\/]/).filter((x) => x !== "").pop();
    if (name !== undefined && /^[\\/]/.test(rest.slice(name.length)) && rest.startsWith(name)) {
      const eltern = vaultBase.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]*$/, "");
      kandidaten.push(verbinde(eltern === "" ? "/" : eltern, rest));
    }
  }
  kandidaten.push(verbinde(cwd, rest));
  return kandidaten.filter((k, i) => kandidaten.indexOf(k) === i);
}

function dateiname(pfad: string): string {
  const teile = pfad.split(/[\\/]/);
  return teile[teile.length - 1];
}

/** "Geändert" heißt mtime > Sitzungsstart; bei unbekanntem Start genügt die Existenz. */
function geaendert(mtime: number, start: number | null): boolean {
  return start === null || mtime > start;
}

export function evaluateHandoffCheck(i: HandoffCheckInput, t: Texts = texts("de")): HandoffCheck {
  if (!i.hasBlock) {
    return { tone: "gray", gaps: [], lines: [t["cockpit.handoff.noBlock"]], tooltip: t["cockpit.handoff.noBlockTip"] };
  }
  const lines: string[] = [];
  if (i.handoffPath === null) lines.push(t["cockpit.handoff.noPath"]);
  else if (i.handoffMtimeMs === null) lines.push(t["cockpit.handoff.noFile"](i.handoffPath));
  else if (!geaendert(i.handoffMtimeMs, i.startedAtMs)) lines.push(t["cockpit.handoff.oldFile"]);
  else lines.push(t["cockpit.handoff.written"](dateiname(i.handoffPath)));

  if (i.dailyUnset) lines.push(t["cockpit.handoff.noDailyDir"]);
  else if (i.dailyMtimeMs === null) lines.push(t["cockpit.handoff.noDaily"]);
  else if (!geaendert(i.dailyMtimeMs, i.startedAtMs)) lines.push(t["cockpit.handoff.oldDaily"]);
  else lines.push(t["cockpit.handoff.wroteDaily"]);

  if (i.git === "dirty") lines.push(t["cockpit.handoff.dirty"]);
  else if (i.git === "unknown") lines.push(t["cockpit.handoff.unknown"]);
  else if (i.git === "none") lines.push(t["cockpit.handoff.noRepo"]);
  else lines.push(t["cockpit.handoff.clean"]);

  const gaps = lines.filter((l) => l.startsWith("✗ ")).map((l) => l.slice(2));
  if (gaps.length === 0) return { tone: "green", gaps, lines, tooltip: t["cockpit.handoff.ready"] };
  const n = gaps.length === 1 ? t["cockpit.handoff.oneGap"] : t["cockpit.handoff.manyGaps"](String(gaps.length));
  return { tone: "red", gaps, lines, tooltip: t["cockpit.handoff.gaps"](n, gaps.join("\n")) };
}

/** Lücken für die Rückfrage vor /clear: nur bei eingeschalteter Prüfung und roter Lampe, sonst null. */
export function clearNeedsConfirm(check: HandoffCheck | null, enabled: boolean): string[] | null {
  return enabled && check !== null && check.tone === "red" ? check.gaps : null;
}
