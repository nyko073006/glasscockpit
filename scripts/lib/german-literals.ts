import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { transformSync } from "esbuild";
import * as acorn from "acorn";
import * as walk from "acorn-walk";
import { execFileSync } from "node:child_process";

const WOERTER = "der|die|das|und|nicht|ist|mit|für|ein|eine|einen|kein|keine|wird|wurde|bei|nach|oder|auf|aus|noch|schon|nur|alle|Sitzung|Sitzungen|Ordner|Datei|Dateien|Einstellung|Fehler|fertig|gestartet|beendet|geladen|gefunden|öffnen|Knopf|Karte";
const WORT_IM_TEXT = new RegExp(`(?:^|[^\\p{L}\\p{N}_])(?:${WOERTER})(?=$|[^\\p{L}\\p{N}_])`, "iu");
const WORT_IM_TITEL = new RegExp(`(?:^|-)(?:${WOERTER})(?:-|$)`, "iu");

export function isGerman(text: string): boolean {
  if (/[äöüÄÖÜß„“]/u.test(text)) return true;
  if (/[\s]/u.test(text)) return WORT_IM_TEXT.test(text);
  // Test (a) verlangt „Datei-Viewer“; Schlüssel, Pfade und CSS-Klassen sind klein geschrieben.
  return /^[A-ZÄÖÜ]/u.test(text) && WORT_IM_TITEL.test(text);
}

export function germanLiterals(tsSource: string): string[] {
  return stringsInSource(tsSource).filter(isGerman);
}

export function stringsInSource(tsSource: string): string[] {
  const js = transformSync(tsSource, { loader: "ts", target: "esnext", charset: "utf8" }).code;
  const ast = acorn.parse(js, { ecmaVersion: "latest", sourceType: "module" });
  const konsolen: Array<{ start: number; end: number }> = [];
  walk.simple(ast, { CallExpression(node) {
    const callee = node.callee;
    if (callee.type === "MemberExpression" && callee.object.type === "Identifier" && callee.object.name === "console") konsolen.push({ start: node.start, end: node.end });
  }});
  const texte: string[] = [];
  walk.simple(ast, {
    Literal(node) { if (typeof node.value === "string" && /\p{L}/u.test(node.value) && !konsolen.some((r) => node.start >= r.start && node.end <= r.end)) texte.push(node.value); },
    TemplateLiteral(node) {
      if (konsolen.some((r) => node.start >= r.start && node.end <= r.end)) return;
      const text = node.quasis.map((q, i) => `${i ? "${…}" : ""}${q.value.cooked ?? q.value.raw}`).join("");
      if (/\p{L}/u.test(text)) texte.push(text);
    },
  });
  return texte;
}

export function stringsAtCommit(root: string, commit: string): string[] {
  const files = execFileSync("git", ["ls-tree", "-r", "--name-only", commit, "src/"], { cwd: root, encoding: "utf8" }).trim().split("\n").filter((f) => f.endsWith(".ts"));
  const all = new Set<string>();
  for (const file of files) {
    const source = execFileSync("git", ["show", `${commit}:${file}`], { cwd: root, encoding: "utf8" });
    for (const value of stringsInSource(source)) all.add(value);
  }
  return [...all].sort((a, b) => a.localeCompare(b, "en"));
}

function dateienUnter(pfad: string): string[] {
  return readdirSync(pfad, { withFileTypes: true }).flatMap((e) => {
    const voll = join(pfad, e.name);
    if (e.isDirectory()) return dateienUnter(voll);
    return e.isFile() && e.name.endsWith(".ts") ? [voll] : [];
  });
}

export function scanGerman(root: string, dirs: readonly string[]): Record<string, string[]> {
  const basis = resolve(root);
  const alle = dirs.flatMap((d) => (d.endsWith(".ts") ? [resolve(basis, d)] : dateienUnter(resolve(basis, d))));
  const aus: Record<string, string[]> = {};
  for (const datei of [...new Set(alle)].sort()) {
    const rel = relative(basis, datei).split(sep).join("/");
    if (rel.startsWith("src/core/texts/")) continue;
    const texte = germanLiterals(readFileSync(datei, "utf8"));
    aus[rel] = texte;
  }
  return aus;
}

export function countGerman(root: string, allowed: Record<string, Record<string, string>>): Record<string, number> {
  return Object.fromEntries(Object.entries(scanGerman(root, ["src/core", "src/host", "src/main.ts"])).map(([file, texts]) => [file, texts.filter((text) => !(text in (allowed[file] ?? {}))).length]));
}
