// Exportiert den bereinigten Stand des privaten Repos in das öffentliche Repo. Typen entfernt Node selbst (ab 22.18).
// Nimmt nur getrackte Dateien (git ls-files), ohne handoffs/, CLAUDE.local.md, .publicignore und die Einträge aus
// .publicignore, prüft das Ziel mit scripts/check-public.mjs und committet erst danach.
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

/** Markierungszeile des pre-push-Hooks; nur Hooks mit ihr darf der Export überschreiben. */
export const HOOK_MARKE = "# glasscockpit-release-guard";
export const HOOK_ZEILE = `${HOOK_MARKE} (von npm run export-public angelegt, nicht von Hand ändern)`;
export const HOOK_INHALT = `#!/bin/sh
${HOOK_ZEILE}
exec node scripts/release-guard.mjs "$@"
`;

/** Immer draußen: Pfade (Ordner mit / am Ende) und die Ausschlussdatei selbst. */
export const FESTE_AUSSCHLUESSE = ["handoffs/", "CLAUDE.local.md", ".publicignore"];

export interface ExportOptionen {
  /** Wurzel des privaten Repos. */
  root: string;
  /** Wurzel des öffentlichen Repos; muss schon ein git-Repo sein (git init). */
  target: string;
  /** Commit-Nachricht; sonst „Export aus dem privaten Repo (<Kurz-Hash>)“. */
  message?: string;
  /** Löscht bewusst auch nicht ignorierte, ungetrackte Dateien und überschreibt fremde Soll-Pfade. */
  force?: boolean;
}

export interface ExportErgebnis {
  files: number;
  committed: boolean;
}

/** Zeilen aus .publicignore: leere und #-Zeilen entfallen. */
export function parseIgnore(text: string): string[] {
  return text
    .split("\n")
    .map((z) => z.trim())
    .filter((z) => z !== "" && !z.startsWith("#"));
}

/** Passt der Pfad (mit / getrennt) auf einen Eintrag? „ordner/“ = Präfix, sonst Muster mit * (ohne /) und ** (mit /). */
export function istAusgeschlossen(pfad: string, eintraege: readonly string[]): boolean {
  return eintraege.some((e) => {
    if (e.endsWith("/")) return pfad.startsWith(e);
    const muster = e
      .split("**")
      .map((teil) => teil.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*"))
      .join(".*");
    return new RegExp(`^${muster}$`).test(pfad);
  });
}

function git(cwd: string, args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}

function alleDateien(dir: string, basis = dir, aus: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (dir === basis && name === ".git") continue;
    const voll = join(dir, name);
    if (lstatSync(voll).isDirectory()) alleDateien(voll, basis, aus);
    else aus.push(relative(basis, voll).split("\\").join("/"));
  }
  return aus;
}

/** Alle Ordner-Vorfahren eines Pfads (relativ, mit /), vom obersten nach unten. */
function vorfahren(p: string): string[] {
  const teile = p.split("/");
  return teile.slice(0, -1).map((_, i) => teile.slice(0, i + 1).join("/"));
}

/** Erster Vorfahr von p (relativ, mit /), der im Ziel ein Symlink ist, sonst null. Bricht ab, sobald ein Vorfahr fehlt oder kein Ordner ist. */
function symlinkVorfahr(target: string, p: string): string | null {
  for (const vorfahr of vorfahren(p)) {
    const info = lstatSync(join(target, vorfahr), { throwIfNoEntry: false });
    if (!info) return null;
    if (info.isSymbolicLink()) return vorfahr;
    if (!info.isDirectory()) return null;
  }
  return null;
}

function zielInfo(path: string) {
  try {
    return lstatSync(path, { throwIfNoEntry: false });
  } catch (fehler) {
    // Ein regulärer Dateivorfahr kann den Pfad versperren. Der Vorfahr wird getrennt geprüft.
    if ((fehler as NodeJS.ErrnoException).code === "ENOTDIR") return undefined;
    throw fehler;
  }
}

/** Auf Dateisystemen ohne Groß-/Kleinschreibung zählt die tatsächliche Schreibweise im Ziel. */
function vorhandenerZielpfad(target: string, basis: string, p: string): string {
  if (symlinkVorfahr(target, p) !== null) return p;
  const voll = join(target, p);
  const info = zielInfo(voll);
  return info && !info.isSymbolicLink() ? relative(basis, realpathSync.native(voll)).split("\\").join("/") : p;
}

function leereOrdnerEntfernen(dir: string, basis: string) {
  for (const name of readdirSync(dir)) {
    if (dir === basis && name === ".git") continue;
    const voll = join(dir, name);
    if (lstatSync(voll).isDirectory()) {
      leereOrdnerEntfernen(voll, basis);
      if (readdirSync(voll).length === 0) rmdirSync(voll);
    }
  }
}

export function exportPublic({ root, target, message, force }: ExportOptionen): ExportErgebnis {
  if (!existsSync(join(target, ".git"))) {
    throw new Error(`Ziel ist kein git-Repo (${target}): erst git init, dann exportieren`);
  }
  if (realpathSync(target) === realpathSync(root)) {
    throw new Error("Ziel und Quell-Repo sind derselbe Ordner");
  }

  // Hook-Prüfungen vor jedem Schreiben.
  // ASSUMPTION: core.hooksPath auf jeder Ebene (auch global) bricht ab, weil der Hook sonst in einem geteilten Ordner landen würde.
  const hooksPath = spawnSync("git", ["config", "--get", "core.hooksPath"], { cwd: target, encoding: "utf8" });
  if (hooksPath.status === 0 && hooksPath.stdout.trim() !== "") {
    throw new Error(
      `core.hooksPath ist im Ziel gesetzt (${hooksPath.stdout.trim()}): der pre-push-Hook würde in einem geteilten Ordner landen, nichts geschrieben`,
    );
  }
  // ASSUMPTION: Hook-Ordner ohne --path-format=absolute abfragen und lexikalisch absolut machen, weil git sonst auch den Ordner-Symlink auflöst und lstat dann nichts sähe.
  const hookOrdner = resolve(target, git(target, ["rev-parse", "--git-path", "hooks"]).trim());
  const hookPfad = join(hookOrdner, "pre-push");
  if (lstatSync(hookOrdner, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new Error(`Hook-Ordner im Ziel ist ein Symlink (${hookOrdner}): der Export schreibt nicht hindurch, nichts geschrieben`);
  }
  // ASSUMPTION: Eigener Hook = Zeile 2 stimmt (nach trimEnd) exakt mit HOOK_ZEILE überein, weil das einfacher und strenger ist als „Marke irgendwo“.
  const hookInfo = lstatSync(hookPfad, { throwIfNoEntry: false });
  if (hookInfo?.isSymbolicLink()) {
    throw new Error(`pre-push-Hook im Ziel ist ein Symlink (${hookPfad}): der Export schreibt nicht hindurch, nichts geschrieben`);
  }
  if (hookInfo && readFileSync(hookPfad, "utf8").split("\n")[1]?.trimEnd() !== HOOK_ZEILE) {
    throw new Error(`Fremder pre-push-Hook im Ziel (${hookPfad}): der Export überschreibt ihn nicht, nichts geschrieben`);
  }
  const hookSchreiben = () => {
    mkdirSync(hookOrdner, { recursive: true });
    writeFileSync(hookPfad, HOOK_INHALT);
    chmodSync(hookPfad, 0o755);
  };

  const ignorePfad = join(root, ".publicignore");
  const eintraege = [...FESTE_AUSSCHLUESSE, ...(existsSync(ignorePfad) ? parseIgnore(readFileSync(ignorePfad, "utf8")) : [])];
  const dateien = git(root, ["ls-files", "-z"])
    .split("\0")
    .filter((p) => p !== "" && !istAusgeschlossen(p, eintraege));

  // Erst prüfen, dann schreiben: Symlinks und fehlende Dateien gehören nicht in den Export.
  for (const p of dateien) {
    const info = lstatSync(join(root, p), { throwIfNoEntry: false });
    if (!info) throw new Error(`${p} ist getrackt, fehlt aber im Arbeitsbaum`);
    if (info.isSymbolicLink()) throw new Error(`${p} ist ein Symlink, der Export kopiert nur Dateien`);
  }

  // Fremde Dateien vor dem ersten Schreibzugriff erkennen; sie dürfen nicht still verschwinden.
  const soll = new Set(dateien);
  const getracktImZiel = new Set(git(target, ["ls-files", "-z"]).split("\0").filter((p) => p !== ""));
  const ignoriertImZiel = new Set(git(target, ["ls-files", "-z", "--others", "--ignored", "--exclude-standard"]).split("\0").filter((p) => p !== ""));
  const zielDateien = alleDateien(target);
  const zielBasis = realpathSync.native(target);
  const quellpfadAmZiel = new Map(dateien.map(p => [vorhandenerZielpfad(target, zielBasis, p), p]));
  const getracktAmZiel = new Set([...getracktImZiel].map(p => vorhandenerZielpfad(target, zielBasis, p)));
  const sollVorfahren = new Set<string>();
  for (const p of dateien) for (const v of vorfahren(p)) sollVorfahren.add(v);
  const vorfahrenAmZiel = new Set([...sollVorfahren].map(p => vorhandenerZielpfad(target, zielBasis, p)));

  // Ignorierte Dateien bleiben liegen, wenn sie weder einen Soll-Pfad belegen noch einen Datei-Ordner-Tausch sperren.
  const behalten = new Set(zielDateien.filter(p =>
    ignoriertImZiel.has(p) && !quellpfadAmZiel.has(p) && !vorfahrenAmZiel.has(p) && !vorfahren(p).some(v => quellpfadAmZiel.has(v)),
  ));
  const linkFremd = new Set<string>();
  for (const p of dateien) {
    const v = symlinkVorfahr(target, p);
    if (v !== null) {
      if (!getracktImZiel.has(v)) linkFremd.add(v);
    } else if (zielInfo(join(target, p))?.isSymbolicLink() && !getracktImZiel.has(p)) {
      linkFremd.add(p);
    }
  }
  const fremdBasis = zielDateien.filter(p => {
    if (getracktImZiel.has(p) || getracktAmZiel.has(p) || behalten.has(p)) return false;
    const quelle = quellpfadAmZiel.get(p);
    const ziel = join(target, p);
    return lstatSync(ziel).isSymbolicLink() || quelle === undefined || !readFileSync(ziel).equals(readFileSync(join(root, quelle)));
  });
  const fremd = [...new Set([...fremdBasis, ...linkFremd])].sort();
  if (fremd.length > 0 && !force) {
    throw new Error(`Nicht getrackte Dateien im Ziel, die der Export löschen oder überschreiben würde: ${fremd.join(", ")}. Nichts geschrieben. Bewusst löschen: --force`);
  }

  // Altes entfernen, was nicht mehr dazugehört
  for (const p of zielDateien) {
    if (!soll.has(p) && !behalten.has(p)) rmSync(join(target, p), { force: true });
  }
  // Git kann ein gemischt geschriebenes Staging-Pfadset still unvollständig übernehmen.
  // Auf case-insensitiven Dateisystemen bleiben beim case-only rename alle Inhalte erhalten.
  for (const p of sollVorfahren) {
    const vorhanden = vorhandenerZielpfad(target, zielBasis, p);
    const alt = join(target, vorhanden);
    if (vorhanden !== p && zielInfo(alt)?.isDirectory()) renameSync(alt, join(target, p));
  }
  for (const p of dateien) {
    // Mit --force nur den Link-Ordner entfernen (ohne recursive), nie hinter ihn schreiben.
    const link = symlinkVorfahr(target, p);
    if (link !== null) rmSync(join(target, link));
    const noch = symlinkVorfahr(target, p);
    if (noch !== null) throw new Error(`${noch} ist im Ziel ein Symlink, der Export schreibt nicht hindurch`);
    mkdirSync(dirname(join(target, p)), { recursive: true });
    // Mit --force den Link ersetzen, niemals in seine externe Zieldatei schreiben.
    const ziel = join(target, p);
    const info = lstatSync(ziel, { throwIfNoEntry: false });
    if (info?.isSymbolicLink()) rmSync(ziel);
    if (info?.isDirectory()) {
      // Darin liegende Dateikonflikte wurden vorab geprüft und einzeln entfernt.
      leereOrdnerEntfernen(ziel, target);
      rmdirSync(ziel);
    }
    copyFileSync(join(root, p), ziel);
  }
  leereOrdnerEntfernen(target, target);

  // Die exportierte .gitignore kann die bisherigen Regeln entfernen. Behaltenes bleibt ungetrackt.
  git(target, ["add", "-u"]);
  execFileSync("git", ["--literal-pathspecs", "add", "-f", "--pathspec-from-file=-", "--pathspec-file-nul"], {
    cwd: target,
    input: dateien.map((p) => `${p}\0`).join(""),
  });

  const indexpfade = new Set(git(target, ["ls-files", "-z"]).split("\0"));
  const fehlen = dateien.filter(p => !indexpfade.has(p));
  if (fehlen.length > 0) throw new Error(`Export unvollständig im Git-Index: ${fehlen.join(", ")}. Kein Commit.`);

  const wachter = join(target, "scripts", "check-public.mjs");
  if (!existsSync(wachter)) throw new Error("check:public: scripts/check-public.mjs fehlt im Export");
  const pruefung = spawnSync(process.execPath, [wachter], { cwd: target, encoding: "utf8" });
  if (pruefung.status !== 0) {
    const ausgabe = `${pruefung.stdout}${pruefung.stderr}`.trim().split("\n").slice(-15).join("\n");
    throw new Error(`check:public im Export fehlgeschlagen (Exit-Code ${pruefung.status}), kein Commit:\n${ausgabe}`);
  }

  const geaendert = spawnSync("git", ["diff", "--cached", "--quiet"], { cwd: target }).status !== 0;
  if (!geaendert) {
    hookSchreiben();
    return { files: dateien.length, committed: false };
  }

  const kurz = git(root, ["rev-parse", "--short", "HEAD"]).trim();
  git(target, ["commit", "-q", "-m", message ?? `Export aus dem privaten Repo (${kurz})`]);
  hookSchreiben();
  return { files: dateien.length, committed: true };
}
