import { texts } from "./i18n";
import type { Texts } from "./texts/en";
// Auswahl für „Neue Sitzung“ (Abend 7).
import { posix, win32 } from "node:path";
import { lastSegment, joinPath, isAbsolutePath, trimTrailingSep, type Platform } from "./platform-path";
import { expandHome } from "./settings";
import { fillHandoffPrompt, type OpenHandoff } from "./handoffs";
import { isUnset } from "./unset";

export interface SessionChoice {
  catalog?: import("./handoff-catalog").CatalogItem;
  label: string;
  cwd: string;
  baseName: string;
  /** Abend 19h: Start aus einem Handoff. */
  handoff?: { path: string; prompt: string; repoMissing: boolean; project?: string; task?: string };
}

export function handoffLabel(project: string, task: string, repoMissing: boolean, t: Texts): string {
  const base = t["dialog.handoff"](project, task ? `, ${task}` : "");
  return repoMissing ? t["dialog.missingRepo"](base) : base;
}

/** Menüeinträge „Weiter: …“ (Abend 19h). Fehlt repo oder der Ordner, startet die Sitzung im Vault. Pfade in inFlight (gerade aufgenommen) erscheinen nicht. */
export function handoffChoices(items: readonly OpenHandoff[], vault: string, template: string, exists: (dir: string) => boolean, inFlight: ReadonlySet<string> = new Set(), platform: Platform = "darwin", t: Texts = texts("de")): SessionChoice[] {
  return items.filter((h) => !inFlight.has(h.path)).map((h) => {
    const ok = h.repo !== null && exists(h.repo);
    const cwd = ok ? (h.repo as string) : vault;
    const repoMissing = h.repo !== null && !ok;
    return {
      label: handoffLabel(h.project, h.task, repoMissing, t),
      cwd,
      baseName: lastSegment(platform, cwd) || "claude",
      handoff: { path: h.path, prompt: fillHandoffPrompt(template, { datei: h.path, auftrag: h.task }), repoMissing, project: h.project, task: h.task },
    };
  });
}

/** Einstellung „Ausgeblendete Ordner“ (Nachtrag Abend 41): an Kommas trennen, trimmen, leere Teile weg. */
export function parseHiddenDirs(text: string): string[] {
  return text.split(",").map((t) => t.trim()).filter((t) => t !== "");
}

/** Pfad ohne `.`-Segmente und doppelte Trenner (win32: `/` wird `\\`), Trenner am Ende weg, Wurzel bleibt ("/" bzw. "C:\\"). */
export function normalizeDir(platform: Platform, p: string): string {
  // `..` wird nie zusammengezogen (ein fehlender Zwischenordner würde sonst übersprungen); parseExtraDirs verwirft solche Pfade.
  if (hasDotDot(platform, p)) return trimTrailingSep(platform, p);
  return trimTrailingSep(platform, platform === "win32" ? win32.normalize(p) : posix.normalize(p));
}

/** Enthält p ein `..`-Segment? Trenner: `/`, unter win32 auch `\\`. */
function hasDotDot(platform: Platform, p: string): boolean {
  return p.split(platform === "win32" ? /[\\/]+/ : /\/+/).includes("..");
}

/**
 * Vergleichsschlüssel für „derselbe Ordner“: normalisiert, unter win32 ohne Rücksicht auf Groß-/Kleinschreibung.
 * Anders als normalizeDir zieht er `..` lexikalisch zusammen (nur für den Vergleich, etwa bei projectsRoot „/h/test/..“);
 * Pfadwerte und Existenzprüfung bleiben unberührt.
 */
export function dirKey(platform: Platform, p: string): string {
  const n = trimTrailingSep(platform, platform === "win32" ? win32.normalize(p) : posix.normalize(p));
  return platform === "win32" ? n.toLocaleLowerCase("en") : n;
}

/** Einstellung „Weitere Projektordner“: an Semikolon trennen, trimmen, leere weg, ~ auflösen, nicht absolute weg, normalisieren, Duplikate weg. */
export function parseExtraDirs(text: string, home: string, platform: Platform = "darwin"): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(";")) {
    const t = raw.trim();
    if (t === "") continue;
    // `..` auf dem Rohtext prüfen: expandHome zieht unter win32 sonst vorher zusammen („~\\nichtda\\..\\src“).
    if (hasDotDot(platform, t)) continue;
    const abs = expandHome(t, home, platform);
    if (!isAbsolutePath(platform, abs)) continue;
    const dir = normalizeDir(platform, abs);
    const key = dirKey(platform, dir);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(dir);
  }
  return out;
}

/** Name des Claude-Projektordners unter ~/.claude/projects: jedes Zeichen außer A-Z, a-z, 0-9 wird zu „-“ (wie Claude Code). */
export function claudeProjectDirName(cwd: string): string {
  return cwd.replace(/[^A-Za-z0-9]/g, "-");
}

/**
 * Vault, Home, dann jeder nicht versteckte Ordner aus dirs (deutsch sortiert) unter projectsRoot. Ordner, deren ganzer Name einem
 * Eintrag aus hidden gleicht (ohne Rücksicht auf Groß- und Kleinschreibung), fallen weg (Nachtrag Abend 41); Vault und Home nie. Mit lastUsed (Zeit je cwd,
 * je Ordner einmal gelesen) stehen benutzte Ordner absteigend nach Zeit vorn; Zeit ≤ 0 oder nicht endlich gilt als 0 und bleibt
 * alphabetisch hinter allen benutzten (Gleichstand ebenso, stabile Sortierung).
 */
export function sessionChoices(
  vault: string,
  home: string,
  projectsRoot: string,
  dirs: readonly string[],
  lastUsed?: (cwd: string) => number,
  hidden: readonly string[] = [],
  platform: Platform = "darwin",
  extraDirs: readonly string[] = [],
): SessionChoice[] {
  const root = projectsRoot.replace(/\/+$/, "");
  const hide = new Set(hidden.map((h) => h.toLocaleLowerCase("de")));
  const all = dirs
    .filter((d) => !d.startsWith(".") && !hide.has(d.toLocaleLowerCase("de")))
    .map((d) => ({ label: `claude in ${d}`, cwd: platform === "win32" ? joinPath(platform, projectsRoot, d) : `${root}/${d}`, baseName: d }));
  // Weitere Projektordner: Existenz hat der Aufrufer geprüft; ausgeblendete Namen gelten nur für projectsRoot.
  // Kein Doppel zu Projektordnern, Vault und Home.
  const taken = new Set([...all.map((p) => p.cwd), vault, home].map((p) => dirKey(platform, p)));
  for (const dir of extraDirs) {
    const key = dirKey(platform, dir);
    if (taken.has(key)) continue;
    taken.add(key);
    const name = lastSegment(platform, dir) || dir;
    all.push({ label: `claude in ${name}`, cwd: dir, baseName: name });
  }
  const alpha = all.sort((a, b) => a.baseName.localeCompare(b.baseName, "de"));
  const projects = lastUsed
    ? alpha
        .map((p) => {
          const t = lastUsed(p.cwd);
          return { p, t: Number.isFinite(t) && t > 0 ? t : 0 };
        })
        .sort((a, b) => b.t - a.t)
        .map((x) => x.p)
    : alpha;
  return [
    { label: "claude (Vault)", cwd: vault, baseName: "claude" },
    { label: "claude (Home)", cwd: home, baseName: "claude" },
    ...projects,
  ];
}

/**
 * Der Vault steht bei jeder Eingabe ganz oben (bei Gleichstand wie „claude“ entscheidet sonst die Fuzzy-Wertung), der Rest
 * behält seine Reihenfolge. Fehlt der Vault in der Liste (Eingabe passt nicht), bleibt alles, wie es ist. Neue Liste.
 */
export function vaultFirst<T>(list: readonly T[], vault: string, cwdOf: (item: T) => string): T[] {
  return [...list.filter((i) => cwdOf(i) === vault), ...list.filter((i) => cwdOf(i) !== vault)];
}

export interface ProjectDirs {
  root: string;
  dirs: string[];
  /** Fehlertext, wenn die Lesung scheiterte; sonst undefined. */
  error?: string;
}

/**
 * Ordnernamen unter dem Projekte-Ordner. Nicht eingerichtet (leer): es wird nicht gelesen (read nie aufgerufen), kein Fehler,
 * denn `readdirSync("")` wirft und würde bei frischer Installation bei jedem Öffnen eine Notice auslösen.
 */
export function loadProjectDirs(
  projectsRoot: string,
  home: string,
  read: (root: string) => string[],
  platform: Platform = "darwin",
): ProjectDirs {
  const root = expandHome(projectsRoot, home, platform);
  if (isUnset(projectsRoot)) return { root, dirs: [] };
  try {
    return { root, dirs: read(root) };
  } catch (fehler) {
    return { root, dirs: [], error: fehler instanceof Error ? fehler.message : String(fehler) };
  }
}
