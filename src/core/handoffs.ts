import { isDeepStrictEqual } from "node:util";
import { isAlias, isMap, isNode, isScalar, parseDocument, visit } from "yaml";
import { texts } from "./i18n";
import type { Texts } from "./texts/en";
import { readFrontmatter, splitFrontmatter, type YamlParse } from "./frontmatter";

/** Ein offener Handoff je Projekt (Abend 19h). repo: Ordner aus dem HUB, null = Start im Vault. */
export interface OpenHandoff { project: string; path: string; created: string; task: string; repo: string | null }
export interface HandoffSource { path: string; name: string; text: string }

const DAY = /^\d{4}-\d{2}-\d{2}$/;
// erstellt zeilenweise lesen: parseYaml kann ein unquotiertes Datum als Date liefern.
const CREATED = /^erstellt[ \t]*:[ \t]*["']?(\d{4}-\d{2}-\d{2})["']?[ \t]*$/;

export function createdOf(frontmatter: string, name: string, embeddedDate = false): string | null {
  for (const line of frontmatter.split("\n")) {
    const m = CREATED.exec(line);
    if (m) return m[1];
  }
  const head = embeddedDate ? /\d{4}-\d{2}-\d{2}/.exec(name)?.[0] ?? "" : name.slice(0, 10);
  return DAY.test(head) ? head : null;
}

export function newestOpen(project: string, repo: string | null, files: readonly HandoffSource[], parse: YamlParse): { item: OpenHandoff | null; errors: string[] } {
  const errors: string[] = [];
  let best: OpenHandoff | null = null;
  for (const f of files) {
    const { frontmatter } = splitFrontmatter(f.text);
    if (frontmatter === null) { errors.push(`Handoff ohne Frontmatter: ${f.path}`); continue; }
    const { fields } = readFrontmatter(f.text, parse);
    if (fields.status !== "offen") continue;
    const created = createdOf(frontmatter, f.name);
    if (!created) { errors.push(`Handoff ohne Datum: ${f.path}`); continue; }
    const item = { project, path: f.path, created, task: fields.naechster_auftrag ?? "", repo };
    if (!best || created > best.created || (created === best.created && f.path > best.path)) best = item;
  }
  return { item: best, errors };
}

export function sortHandoffs(items: readonly OpenHandoff[]): OpenHandoff[] {
  return [...items].sort((a, b) => (a.created === b.created ? a.project.localeCompare(b.project, "de") : a.created < b.created ? 1 : -1));
}

/** Ersetzt {datei} und {auftrag}; Funktion statt Text, damit $ wörtlich bleibt (wie fillPrompt). */
export function fillHandoffPrompt(template: string, v: { datei: string; auftrag: string }): string {
  return template.replace(/\{datei\}/g, () => v.datei).replace(/\{auftrag\}/g, () => v.auftrag);
}

const STATUS = /^status[ \t]*:(.*?)(\r?)$/;
const QUOTED = /^(?:"([^"]*)"|'([^']*)')[ \t]*(?:#.*)?$/;

/** Wert wie YAML: in Anführungszeichen alles bis zum schließenden; sonst bis zum Kommentar (" #", Leerraum davor nötig). */
function statusValue(raw: string): string {
  const v = raw.trim();
  const q = QUOTED.exec(v);
  if (q) return q[1] ?? q[2];
  return v.replace(/(^|[ \t]+)#.*$/, "").trim();
}
/** Setzt status: <status> und das gleichnamige Datumsfeld <status>: <day> (fehlt es, direkt nach status); alle anderen Zeilen bleiben bytegleich. */
function markStatus(text: string, status: "aufgenommen" | "verworfen", day: string, t: Texts = texts("de")): { ok: true; content: string } | { ok: false; reason: string } {
  const lines = text.split("\n");
  if (lines[0]?.replace(/\r$/, "").replace(/^\uFEFF/, "") !== "---") return { ok: false, reason: t["main.noFrontmatter"] };
  const end = lines.findIndex((l, i) => i > 0 && l.replace(/\r$/, "") === "---");
  if (end < 0) return { ok: false, reason: t["main.noFrontmatter"] };
  const field = new RegExp(`^${status}[ \\t]*:.*?(\\r?)$`);
  let statusAt = -1; let fieldAt = -1; let cr = "";
  for (let i = 1; i < end; i++) {
    const s = STATUS.exec(lines[i]);
    if (s && statusAt < 0) { if (statusValue(s[1]) !== "offen") return { ok: false, reason: t["main.handoffNotOpen"] }; statusAt = i; cr = s[2]; }
    else if (field.test(lines[i]) && fieldAt < 0) fieldAt = i;
  }
  if (statusAt < 0) return { ok: false, reason: t["main.handoffNotOpen"] };
  lines[statusAt] = `status: ${status}${cr}`;
  const dated = `${status}: ${day}${cr}`;
  if (fieldAt >= 0) lines[fieldAt] = dated; else lines.splice(statusAt + 1, 0, dated);
  return { ok: true, content: lines.join("\n") };
}

/** Seltene gültige YAML-Formen (quotierte Schlüssel, Flow-Maps und Blockskalare):
 * Ändert nur die vom YAML-Parser bestimmten Wertebereiche und lässt den übrigen Quelltext stehen. */
function markYamlTaken(text: string, day: string, t: Texts): ReturnType<typeof markStatus> {
  const opening = /^\uFEFF?---(\r?\n)/.exec(text);
  if (!opening) return { ok: false, reason: t["main.noFrontmatter"] };
  const close = /^---\r?$/gm;
  close.lastIndex = opening[0].length;
  const end = close.exec(text)?.index;
  if (end === undefined) return { ok: false, reason: t["main.noFrontmatter"] };
  const raw = text.slice(opening[0].length, end);
  const doc = parseDocument(raw);
  const map = doc.contents;
  const failure = { ok: false, reason: t["main.handoffNotOpen"] } as const;
  if (!isMap(map) || doc.errors.length || !map.range) return failure;
  const status = doc.get("status", true);
  const scalar = isAlias(status) ? status.resolve(doc) : status;
  if (!isScalar(scalar) || typeof scalar.value !== "string" || scalar.value.trim() !== "offen") return failure;
  const patches: { begin: number; end: number; value: string }[] = [];
  function replace(key: string, value: string): boolean {
    const node = doc.get(key, true);
    if (!isNode(node) || !node.range) return false;
    if (isScalar(node) && node.anchor) {
      // Ein Alias in einem anderen Feld muss seinen bisherigen Wert behalten.
      visit(doc, { Alias(_key, alias) {
        // Die beiden Zielfelder erhalten eigene Ersetzungen, auch wenn sie selbst Aliase sind.
        if (alias === status || alias === doc.get("aufgenommen", true)) return;
        if (alias.range && alias.resolve(doc) === node)
          patches.push({ begin: alias.range[0], end: alias.range[1], value: JSON.stringify(node.value) });
      } });
    }
    const [begin, end] = node.range;
    const eol = raw.slice(begin, end).match(/\r?\n$/)?.[0] ?? "";
    patches.push({ begin, end, value: (begin === end ? " " : "") + value + eol });
    return true;
  }
  if (!replace("status", "aufgenommen")) return failure;
  if (doc.has("aufgenommen")) {
    if (!replace("aufgenommen", day)) return failure;
  } else if (map.flow) {
    const begin = map.range[0] + 1;
    patches.push({ begin, end: begin, value: "aufgenommen: " + day + ", " });
  } else {
    const indent = raw.slice(raw.lastIndexOf("\n", map.range[0] - 1) + 1, map.range[0]);
    patches.push({ begin: raw.length, end: raw.length, value: indent + "aufgenommen: " + day + opening[1] });
  }
  let updated = raw;
  for (const edit of patches.sort((a, b) => b.begin - a.begin))
    updated = updated.slice(0, edit.begin) + edit.value + updated.slice(edit.end);
  const verified = parseDocument(updated);
  if (verified.errors.length || verified.get("status") !== "aufgenommen" || verified.get("aufgenommen") !== day)
    return failure;
  return { ok: true, content: text.slice(0, opening[0].length) + updated + text.slice(end) };
}

/** Ein YAML-Alias kann auch bei zwei syntaktisch gültigen Fassungen fremde Werte verändern. */
function preservesFields(original: string, marked: string): boolean {
  const values = (source: string) => {
    const doc = parseDocument(splitFrontmatter(source).frontmatter ?? "");
    if (doc.errors.length) return null;
    const map: unknown = doc.toJS({ mapAsMap: true });
    if (!(map instanceof Map)) return null;
    map.delete("status");
    map.delete("aufgenommen");
    return map;
  };
  try {
    const a = values(original);
    const b = values(marked);
    return !!a && !!b && isDeepStrictEqual(a, b);
  } catch { return false; }
}

/** Setzt status: aufgenommen und aufgenommen: <day>; alle anderen Zeilen bleiben bytegleich. */
export function markTakenUp(text: string, day: string, t: Texts = texts("de")): { ok: true; content: string } | { ok: false; reason: string } {
  const result = markStatus(text, "aufgenommen", day, t);
  if (result.ok) {
    const front = splitFrontmatter(result.content).frontmatter;
    const checked = parseDocument(front ?? "");
    if (!checked.errors.length && checked.get("status") === "aufgenommen" && checked.get("aufgenommen") === day &&
        preservesFields(text, result.content)) return result;
  }
  const yaml = markYamlTaken(text, day, t);
  return yaml.ok && !preservesFields(text, yaml.content) ? { ok: false, reason: t["main.handoffNotOpen"] } : yaml;
}

/** Nachtrag 43g: Handoff im Dialog „Wo soll claude starten?“ weggemacht. status: verworfen und verworfen: <day>, sonst bytegleich. */
export function markDismissed(text: string, day: string, t: Texts = texts("de")): { ok: true; content: string } | { ok: false; reason: string } {
  return markStatus(text, "verworfen", day, t);
}

export function isoDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export interface StartWatch { onChange(cb: () => void): () => void; isRunning(): boolean; timeoutMs: number; setTimer(fn: () => void, ms: number): unknown; clearTimer(handle: unknown): void }

/** true, sobald isRunning() stimmt; false nach timeoutMs. Meldet sich in beiden Fällen ab.
 *  off/handle sind vorab deklariert: ruft onChange den Callback synchron auf, liegen sie sonst in der TDZ. */
export function awaitRunning(w: StartWatch): Promise<boolean> {
  if (w.isRunning()) return Promise.resolve(true);
  return new Promise((resolve) => {
    let done = false;
    let off: (() => void) | null = null;
    let handle: unknown = null;
    let armed = false;
    const finish = (v: boolean) => {
      if (done) return;
      done = true;
      off?.();
      if (armed) w.clearTimer(handle);
      resolve(v);
    };
    const unsubscribe = w.onChange(() => { if (w.isRunning()) finish(true); });
    if (done) unsubscribe(); else off = unsubscribe;
    if (done) return;
    handle = w.setTimer(() => finish(false), w.timeoutMs);
    armed = true;
  });
}

/** Gehört `path` zu den Handoffs (Handoff-Ordner oder HUB-Datei unter hubsDir)? Leere hubsDir/handoffsDir: nie; leerer hubSuffix zählt nicht. */
export function touchesHandoffs(path: string, s: { hubsDir: string; handoffsDir: string; hubSuffix: string }): boolean {
  const hubs = s.hubsDir.trim().replace(/^\/+|\/+$/g, "");
  const handoffs = s.handoffsDir.trim().replace(/^\/+|\/+$/g, "");
  if (hubs === "" || handoffs === "") return false;
  if (!path.startsWith(`${hubs}/`)) return false;
  return path.includes(`/${handoffs}/`) || (s.hubSuffix !== "" && path.endsWith(s.hubSuffix));
}
