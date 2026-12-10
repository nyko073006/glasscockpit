import { texts } from "./i18n";
import type { Texts } from "./texts/en";
// Obsidians „Ausgeschlossene Dateien“ als Leseverbote für Claude-Sitzungen (Abend 33), rein: Liste, Pfade und Vault-Pfad kommen vom Host.
// Regeln wie Obsidian 1.14.4 (metadataCache.updateUserIgnoreFilters, gemessen 13.10.2026): Eintrag getrimmt, leere fallen weg;
// länger als 2 Zeichen mit "/" vorn und hinten = regulärer Ausdruck aus dem Inneren, sonst Pfadanfang; beides ohne Groß-/Kleinschreibung.
// Claude-Regeln: "//" = absoluter Pfad; Read-deny sperrt auch Edit/Write, Edit-Regel zusätzlich für NotebookEdit (code.claude.com permissions).
// Glob-Zeichen per Backslash maskiert (gemessen 13.10.2026, claude 2.1.296: "Akte \[alt\] \*/**" sperrt, unmaskiert nicht).
// Ausnahme "?": gemessen mit claude 2.1.296 trifft weder "\?" noch "[?]" ein wörtliches "?", das unmaskierte "?" schon.
// Es steht für genau ein Zeichen und kann deshalb höchstens zu viel sperren, nie zu wenig.

import type { Platform } from "./platform-path";

export type IgnoreFilter = { kind: "prefix" | "regex"; text: string; re: RegExp };
export interface VaultEntry { path: string; folder: boolean }
export interface ExclusionTargets { prefixes: string[]; folders: string[]; files: string[]; skipped: string[]; active: number }
export interface ExclusionInput { enabled: boolean; sandbox: boolean; raw: unknown; entries: readonly VaultEntry[]; vaultAbs: string; failure?: string | null; platform?: Platform }
export interface ExclusionPlan { settings: Record<string, unknown>; notice: string | null; filters: IgnoreFilter[] }

/** Mehr eigene Regeln je Eintrag sperren den Eintrag nicht (Startargument bleibt klein; Spec Abend 33, 13.10.2026). */
export const MAX_RULES_PER_FILTER = 500;

const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/g;
const GLOB_SPECIAL = /[\\*[\]{}()!]/g;

export function parseIgnoreFilters(raw: unknown, t: Texts = texts("de")): { filters: IgnoreFilter[]; errors: string[] } {
  if (raw === undefined || raw === null) return { filters: [], errors: [] };
  if (!Array.isArray(raw)) return { filters: [], errors: [t["main.exclusion.notList"]] };
  const filters: IgnoreFilter[] = [];
  const errors: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") {
      errors.push(t["main.exclusion.item"](JSON.stringify(item)));
      continue;
    }
    const text = item.trim();
    if (text.length === 0) continue;
    if (text.length > 2 && text.startsWith("/") && text.endsWith("/")) {
      try {
        filters.push({ kind: "regex", text, re: new RegExp(text.slice(1, -1), "i") });
      } catch {
        errors.push(t["main.exclusion.pattern"](text));
      }
    } else {
      filters.push({ kind: "prefix", text, re: new RegExp("^" + text.replace(REGEX_SPECIAL, "\\$&"), "i") });
    }
  }
  return { filters, errors };
}

/** Liegt path echt unter einem der Ordner? Je Pfad ein Nachschlagen pro Ebene, unabhängig von der Ordneranzahl. */
function under(path: string, folders: ReadonlySet<string>): boolean {
  for (let i = path.indexOf("/"); i !== -1; i = path.indexOf("/", i + 1)) {
    if (folders.has(path.slice(0, i))) return true;
  }
  return false;
}

/** Eine Ordnerregel deckt alles darunter: Ordner unter Ordnern und Dateien unter Ordnern fallen weg. */
function collapse(folders: Iterable<string>, files: Iterable<string>): { folders: string[]; files: string[] } {
  const all = new Set(folders);
  const roots = [...all].filter((p) => !under(p, all));
  const rootSet = new Set(roots);
  return { folders: roots, files: [...new Set(files)].filter((p) => !under(p, rootSet)) };
}

export function excludedTargets(filters: readonly IgnoreFilter[], entries: readonly VaultEntry[], t: Texts = texts("de")): ExclusionTargets {
  const prefixes: string[] = [];
  const folders = new Set<string>();
  const files = new Set<string>();
  const skipped: string[] = [];
  let active = 0;
  for (const f of filters) {
    const ownFolders: string[] = [];
    const ownFiles: string[] = [];
    for (const entry of entries) {
      if (f.kind === "prefix") {
        const subject = entry.folder ? entry.path + "/" : entry.path;
        // In der eingetragenen Schreibweise deckt die Musterregel den Treffer; eigene Regel nur bei anderer Groß-/Kleinschreibung.
        if (!f.re.test(subject) || subject.startsWith(f.text)) continue;
        (entry.folder ? ownFolders : ownFiles).push(entry.path);
      } else if (!entry.folder && f.re.test(entry.path)) {
        ownFiles.push(entry.path);
      }
    }
    // Gezählt wird, was nach dem Zusammenfassen als eigene Regel bleibt (Spec: höchstens 500 eigene Regeln je Eintrag).
    const own = collapse(ownFolders, ownFiles);
    const count = own.folders.length + own.files.length;
    if (count > MAX_RULES_PER_FILTER) {
      skipped.push(t["main.exclusion.paths"](f.text, count));
      continue;
    }
    active++;
    if (f.kind === "prefix") prefixes.push(f.text);
    for (const p of own.folders) folders.add(p);
    for (const p of own.files) files.add(p);
  }
  // Einträge untereinander: Ordner eines Eintrags verdecken Pfade eines anderen.
  const kept = collapse(folders, files);
  return { prefixes: [...new Set(prefixes)].sort(), folders: kept.folders.sort(), files: kept.files.sort(), skipped, active };
}

export function escapeGlob(s: string): string {
  return s.replace(GLOB_SPECIAL, "\\$&");
}

/** Meldung für einen Vault auf einem Netzwerkpfad: Claude normalisiert nur Laufwerkspfade (C:\Users -> /c/Users), für \\server\… gibt es keine Regel. */

/**
 * Vault-Pfad in der Form, die Claude unter Windows beim Abgleich sieht (code.claude.com permissions: C:\Users\alice -> /c/Users/alice):
 * Laufwerk klein, Trenner "/", Rest unverändert, ohne Trenner am Ende. Alles ohne Laufwerksbuchstaben (UNC, "\x", "C:foo") gibt null.
 */
export function windowsRuleRoot(vaultAbs: string): string | null {
  const m = /^([A-Za-z]):(?:[\\/]+(.*))?$/.exec(vaultAbs);
  if (!m) return null;
  const rest = (m[2] ?? "").split(/[\\/]+/).filter((part) => part !== "");
  return ["/" + m[1].toLowerCase(), ...rest].join("/");
}

export function exclusionRules(vaultAbs: string, t: ExclusionTargets, platform: Platform = "darwin"): string[] {
  // darwin: der Vault-Pfad beginnt mit "/", unter win32 ist die Wurzel "/c/…" (windowsRuleRoot), ohne Laufwerk gibt es keine Regeln.
  const root = platform === "win32" ? windowsRuleRoot(vaultAbs) : vaultAbs.replace(/\/+$/, "");
  if (root === null) return [];
  const abs = (rel: string) => escapeGlob(`${root}/${rel}`);
  const patterns: string[] = [];
  for (const p of t.prefixes) {
    if (p.endsWith("/")) patterns.push(`${abs(p)}**`);
    else patterns.push(`${abs(p)}*`, `${abs(p)}*/**`);
  }
  for (const f of t.folders) patterns.push(`${abs(f)}/**`);
  for (const f of t.files) patterns.push(abs(f));
  // abs beginnt mit "/", "Read(/" davor ergibt "//" = absoluter Pfad.
  const rules = patterns.flatMap((x) => [`Read(/${x})`, `Edit(/${x})`]);
  return [...new Set(rules)].sort();
}

export function exclusionSettings(rules: readonly string[], sandbox: boolean): Record<string, unknown> {
  if (rules.length === 0) return {};
  const out: Record<string, unknown> = { permissions: { deny: [...rules] } };
  // Ohne allowUnsandboxedCommands: false könnte Claude per dangerouslyDisableSandbox außerhalb der Sandbox weiterlaufen.
  if (sandbox) out.sandbox = { enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false };
  return out;
}

export function exclusionNotice(s: { active: number; skipped: readonly string[]; errors: readonly string[]; sandbox: boolean; failure?: string | null }, t: Texts = texts("de")): string | null {
  if (s.failure) return t["main.exclusion.readFail"](s.failure);
  if (s.active === 0 && s.skipped.length === 0 && s.errors.length === 0) return null;
  const parts: string[] = [];
  if (s.active > 0) {
    const n = s.active === 1 ? t["main.exclusion.one"] : t["main.exclusion.count"](s.active);
    parts.push(t["main.exclusion.active"](n, s.sandbox ? t["main.exclusion.sandboxOn"] : t["main.exclusion.sandboxOff"]));
  } else {
    parts.push(t["main.exclusion.none"]);
  }
  if (s.skipped.length > 0) parts.push(t["main.exclusion.skipped"](s.skipped.join(", ")));
  if (s.errors.length > 0) parts.push(t["main.exclusion.errors"](s.errors.join("; ")));
  return parts.join(" ");
}

export function isExcluded(filters: readonly IgnoreFilter[], path: string): boolean {
  return filters.some((f) => f.re.test(path));
}

export function planExclusion(i: ExclusionInput, t: Texts = texts("de")): ExclusionPlan {
  if (!i.enabled) return { settings: {}, notice: null, filters: [] };
  if (i.failure) return { settings: {}, notice: exclusionNotice({ active: 0, skipped: [], errors: [], sandbox: false, failure: i.failure }, t), filters: [] };
  const platform = i.platform ?? "darwin";
  const { filters, errors } = parseIgnoreFilters(i.raw, t);
  // Vault auf einem Netzwerkpfad: keine Regel möglich. Ohne Einträge in der Liste gibt es nichts zu sperren und nichts zu melden.
  if (platform === "win32" && windowsRuleRoot(i.vaultAbs) === null && (filters.length > 0 || errors.length > 0)) {
    return { settings: {}, notice: t["main.exclusion.unc"], filters };
  }
  const targets = excludedTargets(filters, i.entries, t);
  const rules = exclusionRules(i.vaultAbs, targets, platform);
  // Unter Windows gibt es keine Sandbox (Claude Code beendet sich beim Start mit failIfUnavailable); der Block bleibt weg.
  const sandbox = platform !== "win32" && i.sandbox && rules.length > 0;
  return {
    settings: exclusionSettings(rules, sandbox),
    notice: exclusionNotice({ active: targets.active, skipped: targets.skipped, errors, sandbox }, t),
    filters,
  };
}
