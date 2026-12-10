import { execFileSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { exportPublic, HOOK_INHALT, HOOK_MARKE, HOOK_ZEILE } from "../scripts/lib/export-public";
import { ON_WINDOWS } from "./helpers/platform";
import { ROOT } from "./helpers/files";

const aufraeumen: string[] = [];
const VORHER_ENV = process.env.COCKPIT_PUBLIC_DENYLIST;

const DATEISYSTEM_IGNORIERT_GROSSKLEIN = (() => {
  const dir = mkdtempSync(join(tmpdir(), "glasscockpit-case-"));
  try {
    writeFileSync(join(dir, "a"), "");
    return existsSync(join(dir, "A"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
})();

function tmp(praefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), `glasscockpit-${praefix}-`));
  aufraeumen.push(dir);
  return dir;
}
function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}
function schreibe(wurzel: string, datei: string, inhalt: string) {
  mkdirSync(dirname(join(wurzel, datei)), { recursive: true });
  writeFileSync(join(wurzel, datei), inhalt);
}
function neuesRepo(name: string): string {
  const dir = tmp(name);
  git(dir, "init", "-q");
  git(dir, "config", "user.name", "Test");
  git(dir, "config", "user.email", "123+tester@users.noreply.github.com");
  return dir;
}
function erwartetExportFehler(aktion: () => unknown, meldung: string) {
  let fehler: unknown;
  try { aktion(); } catch (e) { fehler = e; }
  expect(fehler).toBeInstanceOf(Error);
  expect((fehler as Error).message).toBe(meldung);
}

/** Quell-Repo mit Dateien, die nicht in den Export gehören, teils mit force-add getrackt. */
function quelle(): string {
  const dir = neuesRepo("quelle");
  schreibe(dir, "README.md", "# Test");
  schreibe(dir, "src/a.ts", "export const a = 1;\n");
  schreibe(dir, "handoffs/HANDOFF-1.md", "privat");
  schreibe(dir, "CLAUDE.local.md", "privat");
  schreibe(dir, "secret/x.md", "intern");
  schreibe(dir, "notiz.tmp", "intern");
  schreibe(dir, "docs/entwurf-intern.md", "intern");
  schreibe(dir, ".publicignore", "# Kommentar\n\nsecret/\nnotiz.tmp\ndocs/*-intern.md\n");
  // Wächter samt Kern wandert mit, wie im echten Repo
  cpSync(join(ROOT, "scripts", "check-public.mjs"), join(dir, "scripts", "check-public.mjs"), { recursive: true });
  mkdirSync(join(dir, "src", "core"), { recursive: true });
  cpSync(join(ROOT, "src", "core", "public-check.ts"), join(dir, "src", "core", "public-check.ts"));
  git(dir, "add", "-f", "-A");
  git(dir, "commit", "-q", "-m", "Basis");
  schreibe(dir, "deploy.local.json", '{"target":"/privat"}'); // ungetrackt
  return dir;
}

beforeEach(() => {
  const liste = join(tmp("liste"), "denylist.txt");
  writeFileSync(liste, "GEHEIMBEGRIFF\n");
  process.env.COCKPIT_PUBLIC_DENYLIST = liste;
});
afterEach(() => {
  if (VORHER_ENV === undefined) delete process.env.COCKPIT_PUBLIC_DENYLIST;
  else process.env.COCKPIT_PUBLIC_DENYLIST = VORHER_ENV;
  for (const d of aufraeumen.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("Abend 25 (4): Export ins öffentliche Repo", () => {
  it.each([false, true])("lässt eine ignorierte Datei im Ziel liegen (force=%s)", (force) => {
    const q = quelle();
    const z = neuesRepo("ziel");
    schreibe(z, ".gitignore", ".impeccable/\n");
    schreibe(z, ".impeccable/x.json", "bleibt erhalten");
    git(z, "add", ".gitignore");
    git(z, "commit", "-q", "-m", "Basis");
    expect(() => exportPublic({ root: q, target: z, force })).not.toThrow();
    expect(existsSync(join(z, ".impeccable/x.json"))).toBe(true);
    expect(readFileSync(join(z, ".impeccable/x.json"), "utf8")).toBe("bleibt erhalten");
    expect(git(z, "ls-files")).not.toContain(".impeccable/x.json");
  });

  it.each(["node_modules/x/y.js", "AGENTS.md"])("lässt über info/exclude ignoriertes %s liegen", (pfad) => {
    const q = quelle();
    const z = neuesRepo("ziel");
    schreibe(z, ".git/info/exclude", "node_modules/\nAGENTS.md\n");
    schreibe(z, pfad, "bleibt erhalten");
    expect(() => exportPublic({ root: q, target: z })).not.toThrow();
    expect(readFileSync(join(z, pfad), "utf8")).toBe("bleibt erhalten");
    expect(git(z, "ls-files")).not.toContain(pfad);
  });

  it("bricht bei ignoriertem Soll-Pfad mit abweichendem Inhalt ab", () => {
    const q = quelle();
    const z = neuesRepo("ziel");
    schreibe(z, ".git/info/exclude", "README.md\n");
    schreibe(z, "README.md", "fremd");
    erwartetExportFehler(() => exportPublic({ root: q, target: z }), "Nicht getrackte Dateien im Ziel, die der Export löschen oder überschreiben würde: README.md. Nichts geschrieben. Bewusst löschen: --force");
    expect(readFileSync(join(z, "README.md"), "utf8")).toBe("fremd");
  });

  // Symlinks brauchen unter Windows zusätzliche Rechte; auf dem Mac läuft der Test.
  it.skipIf(ON_WINDOWS)("bricht bei ungetracktem Symlink mit gleichem Inhalt ab", () => {
    const q = quelle();
    const z = neuesRepo("ziel");
    const extern = join(tmp("extern"), "datei.md");
    writeFileSync(extern, "# Test");
    symlinkSync(extern, join(z, "README.md"));
    erwartetExportFehler(() => exportPublic({ root: q, target: z }), "Nicht getrackte Dateien im Ziel, die der Export löschen oder überschreiben würde: README.md. Nichts geschrieben. Bewusst löschen: --force");
    expect(readFileSync(extern, "utf8")).toBe("# Test");
    expect(lstatSync(join(z, "README.md")).isSymbolicLink()).toBe(true);
    expect(existsSync(join(z, ".git/hooks/pre-push"))).toBe(false);
  });

  // Symlinks brauchen unter Windows zusätzliche Rechte; auf dem Mac läuft der Test.
  it.skipIf(ON_WINDOWS)("force ersetzt den Symlink, ohne die externe Datei zu verändern", () => {
    const q = quelle();
    const z = neuesRepo("ziel");
    const extern = join(tmp("extern"), "datei.md");
    writeFileSync(extern, "externer Inhalt");
    symlinkSync(extern, join(z, "README.md"));
    exportPublic({ root: q, target: z, force: true });
    expect(readFileSync(extern, "utf8")).toBe("externer Inhalt");
    expect(lstatSync(join(z, "README.md")).isSymbolicLink()).toBe(false);
    expect(readFileSync(join(z, "README.md"), "utf8")).toBe("# Test");
  });

  // Symlinks brauchen unter Windows zusätzliche Rechte; auf dem Mac läuft der Test.
  it.skipIf(ON_WINDOWS)("bricht bei ignoriertem Symlink-Ordner mit Soll-Pfaden darunter ab", () => {
    const q = quelle();
    schreibe(q, "docs/module.md", "Modul aus der Quelle\n");
    git(q, "add", "docs/module.md");
    const z = neuesRepo("ziel");
    const extern = tmp("extern");
    schreibe(extern, "module.md", "extern");
    symlinkSync(extern, join(z, "docs"));
    schreibe(z, ".git/info/exclude", "docs\n");

    expect.soft(() => exportPublic({ root: q, target: z })).toThrow(/Nicht getrackte Dateien im Ziel.*docs/);
    expect.soft(readFileSync(join(extern, "module.md"), "utf8")).toBe("extern");
    expect.soft(readdirSync(extern)).toEqual(["module.md"]);
    expect.soft(() => git(z, "rev-parse", "--verify", "-q", "HEAD")).toThrow();
    expect.soft(existsSync(join(z, ".git/hooks/pre-push"))).toBe(false);
  });

  // Symlinks brauchen unter Windows zusätzliche Rechte; auf dem Mac läuft der Test.
  it.skipIf(ON_WINDOWS)("force ersetzt den Symlink-Ordner, ohne hinter den Link zu schreiben", () => {
    const q = quelle();
    schreibe(q, "docs/module.md", "Modul aus der Quelle\n");
    git(q, "add", "docs/module.md");
    const z = neuesRepo("ziel");
    const extern = tmp("extern");
    schreibe(extern, "module.md", "extern");
    symlinkSync(extern, join(z, "docs"));
    schreibe(z, ".git/info/exclude", "docs\n");

    expect.soft(() => exportPublic({ root: q, target: z, force: true })).not.toThrow();
    expect.soft(readFileSync(join(extern, "module.md"), "utf8")).toBe("extern");
    expect.soft(readdirSync(extern)).toEqual(["module.md"]);
    expect.soft(lstatSync(join(z, "docs")).isDirectory()).toBe(true);
    expect.soft(readFileSync(join(z, "docs/module.md"), "utf8")).toBe(readFileSync(join(q, "docs/module.md"), "utf8"));
  });

  // Symlinks brauchen unter Windows zusätzliche Rechte; auf dem Mac läuft der Test.
  it.skipIf(ON_WINDOWS)("ignorierter Symlink ohne Soll-Pfade darunter bleibt", () => {
    const q = quelle();
    schreibe(q, "docs/module.md", "Modul aus der Quelle\n");
    git(q, "add", "docs/module.md");
    const z = neuesRepo("ziel");
    const extern = tmp("extern");
    schreibe(extern, "module.md", "extern");
    symlinkSync(extern, join(z, "cache"));
    schreibe(z, ".git/info/exclude", "cache\n");

    expect(() => exportPublic({ root: q, target: z })).not.toThrow();
    expect(lstatSync(join(z, "cache")).isSymbolicLink()).toBe(true);
    expect(readFileSync(join(extern, "module.md"), "utf8")).toBe("extern");
    expect(readdirSync(extern)).toEqual(["module.md"]);
  });

  it("getrackte Datei im Ziel, die in der Quelle zum Ordner wird, läuft ohne ENOTDIR durch", () => {
    const q = quelle();
    schreibe(q, "lib/sub/x.md", "neu\n");
    git(q, "add", "lib/sub/x.md");
    const z = neuesRepo("ziel");
    schreibe(z, "lib", "alt");
    git(z, "add", "lib");
    git(z, "commit", "-q", "-m", "alt");

    expect(() => exportPublic({ root: q, target: z })).not.toThrow();
    expect(readFileSync(join(z, "lib/sub/x.md"), "utf8")).toBe("neu\n");
  });

  // Groß-/Kleinschreibung: APFS fragt case-insensitive, Git-Pfade vergleichen wir als Text.
  for (const [name, force] of [["bricht bei ignoriertem Symlink-Ordner Docs (Groß/Klein) ab", false], ["force ersetzt den Symlink-Ordner Docs (Groß/Klein), ohne hinter den Link zu schreiben", true]] as const) {
    it.skipIf(ON_WINDOWS || !DATEISYSTEM_IGNORIERT_GROSSKLEIN)(name, () => {
      const q = quelle();
      schreibe(q, "docs/module.md", "Modul aus der Quelle\n");
      git(q, "add", "docs/module.md");
      const z = neuesRepo("ziel");
      const extern = tmp("extern");
      schreibe(extern, "module.md", "extern");
      symlinkSync(extern, join(z, "Docs"));
      schreibe(z, ".git/info/exclude", "Docs\n");

      if (!force) {
        expect.soft(() => exportPublic({ root: q, target: z })).toThrow(/Nicht getrackte Dateien im Ziel.*docs/);
      } else {
        expect.soft(() => exportPublic({ root: q, target: z, force: true })).not.toThrow();
        expect.soft(lstatSync(join(z, "docs")).isDirectory()).toBe(true);
        expect.soft(readFileSync(join(z, "docs/module.md"), "utf8")).toBe("Modul aus der Quelle\n");
      }
      expect.soft(readFileSync(join(extern, "module.md"), "utf8")).toBe("extern");
      expect.soft(readdirSync(extern)).toEqual(["module.md"]);
    });
  }

  it("bricht ab, statt eine unversionierte Datei im Ziel zu löschen", () => {
    const q = quelle();
    const z = neuesRepo("ziel");
    schreibe(z, "AGENTS.md", "bleibt erhalten");
    schreibe(z, "a/b/c.txt", "ebenfalls erhalten");
    erwartetExportFehler(() => exportPublic({ root: q, target: z }), "Nicht getrackte Dateien im Ziel, die der Export löschen oder überschreiben würde: AGENTS.md, a/b/c.txt. Nichts geschrieben. Bewusst löschen: --force");
    expect(existsSync(join(z, "AGENTS.md"))).toBe(true);
    expect(() => git(z, "rev-parse", "--verify", "-q", "HEAD")).toThrow();
    expect(existsSync(join(z, ".git/hooks/pre-push"))).toBe(false);
  });

  it("bricht ab, statt eine nicht getrackte Datei im Ziel zu überschreiben", () => {
    const q = quelle();
    const z = neuesRepo("ziel");
    schreibe(z, "README.md", "ungetrackter Zielinhalt");
    erwartetExportFehler(() => exportPublic({ root: q, target: z }), "Nicht getrackte Dateien im Ziel, die der Export löschen oder überschreiben würde: README.md. Nichts geschrieben. Bewusst löschen: --force");
    expect(readFileSync(join(z, "README.md"), "utf8")).toBe("ungetrackter Zielinhalt");
  });

  it.each([
    ["docs", "docs/modul.md"],
    ["README.md/lokal.txt", "README.md"],
    ...(DATEISYSTEM_IGNORIERT_GROSSKLEIN ? [["DOCS", "docs/modul.md"], ["Readme.md/lokal.txt", "README.md"]] : []),
  ])("prüft den ignorierten Datei-Ordner-Konflikt %s vor jeder Änderung", (zielPfad, quellPfad) => {
    const q = quelle();
    schreibe(q, quellPfad, "Export");
    git(q, "add", quellPfad);
    const z = neuesRepo("ziel");
    schreibe(z, ".git/info/exclude", zielPfad + "\nbehalten.local\n");
    schreibe(z, zielPfad, "nur lokal");
    schreibe(z, "behalten.local", "unabhängig");
    schreibe(z, "alt.txt", "getrackt");
    git(z, "add", "alt.txt");
    git(z, "commit", "-q", "-m", "Basis");
    const vorher = git(z, "rev-parse", "HEAD");

    expect.soft(() => exportPublic({ root: q, target: z })).toThrow(/Nicht getrackte Dateien im Ziel.*Nichts geschrieben/);
    expect(existsSync(join(z, zielPfad))).toBe(true);
    expect(readFileSync(join(z, zielPfad), "utf8")).toBe("nur lokal");
    expect.soft(existsSync(join(z, "alt.txt"))).toBe(true);
    expect(git(z, "rev-parse", "HEAD")).toBe(vorher);
    expect(existsSync(join(z, ".git/hooks/pre-push"))).toBe(false);
    expect(readFileSync(join(z, "behalten.local"), "utf8")).toBe("unabhängig");

    exportPublic({ root: q, target: z, force: true });
    expect(readFileSync(join(z, quellPfad), "utf8")).toBe("Export");
    expect(readFileSync(join(z, "behalten.local"), "utf8")).toBe("unabhängig");
    expect(git(z, "ls-files")).not.toContain("behalten.local");
    expect(existsSync(join(z, "alt.txt"))).toBe(false);
  });

  it("kann einen Zielordner mit leerem untergeordneten .git durch die Solldatei ersetzen", () => {
    const q = quelle();
    const z = neuesRepo("ziel");
    mkdirSync(join(z, "README.md", ".git"), { recursive: true });

    exportPublic({ root: q, target: z });

    expect(readFileSync(join(z, "README.md"), "utf8")).toBe("# Test");
    expect(existsSync(join(z, ".git/hooks/pre-push"))).toBe(true);
  });

  it.skipIf(!DATEISYSTEM_IGNORIERT_GROSSKLEIN)("ein Folgeexport erkennt getrackte Dateien mit anderer tatsächlicher Schreibweise", () => {
    const q = quelle();
    const z = neuesRepo("ziel");
    schreibe(z, ".git/info/exclude", "SRC/lokal.txt\n");
    schreibe(z, "SRC/lokal.txt", "unabhängig");
    exportPublic({ root: q, target: z });
    expect(git(z, "ls-files")).toContain("src/a.ts");
    schreibe(q, "src/a.ts", "export const a = 2;\n");

    exportPublic({ root: q, target: z });

    expect(readFileSync(join(z, "SRC/a.ts"), "utf8")).toBe("export const a = 2;\n");
    expect(readFileSync(join(z, "SRC/lokal.txt"), "utf8")).toBe("unabhängig");
    expect(git(z, "ls-files")).not.toContain("lokal.txt");
  });

  it("löscht getrackte Altdateien weiter", () => {
    const q = quelle();
    const z = neuesRepo("ziel");
    schreibe(z, "alt.txt", "getrackt");
    git(z, "add", "alt.txt");
    git(z, "commit", "-q", "-m", "Altdatei");
    exportPublic({ root: q, target: z });
    expect(existsSync(join(z, "alt.txt"))).toBe(false);
  });

  it("force löscht nicht getrackte Dateien", () => {
    const q = quelle();
    const z = neuesRepo("ziel");
    schreibe(z, "AGENTS.md", "wird gelöscht");
    expect(() => exportPublic({ root: q, target: z, force: true })).not.toThrow();
    expect(existsSync(join(z, "AGENTS.md"))).toBe(false);
  });

  it("handoffs/ und CLAUDE.local.md fehlen im Ziel, auch wenn sie im Quell-Repo getrackt sind", () => {
    const q = quelle();
    expect(git(q, "ls-files")).toContain("handoffs/HANDOFF-1.md");
    expect(git(q, "ls-files")).toContain("CLAUDE.local.md");
    const z = neuesRepo("ziel");
    exportPublic({ root: q, target: z });
    expect(existsSync(join(z, "handoffs"))).toBe(false);
    expect(existsSync(join(z, "CLAUDE.local.md"))).toBe(false);
    expect(git(z, "ls-files")).not.toMatch(/handoffs|CLAUDE\.local/);
  });

  it(".publicignore: Datei, Ordner und Muster fehlen, der Rest ist da und byte-gleich", () => {
    const q = quelle();
    const z = neuesRepo("ziel");
    exportPublic({ root: q, target: z });
    for (const weg of ["secret/x.md", "notiz.tmp", "docs/entwurf-intern.md", ".publicignore"]) {
      expect(existsSync(join(z, weg)), weg).toBe(false);
    }
    expect(readFileSync(join(z, "src/a.ts"), "utf8")).toBe("export const a = 1;\n");
    expect(existsSync(join(z, "README.md"))).toBe(true);
    expect(existsSync(join(z, "scripts/check-public.mjs"))).toBe(true);
  });

  it("nur getrackte Dateien: ungetrackte wie deploy.local.json bleiben draußen", () => {
    const q = quelle();
    const z = neuesRepo("ziel");
    exportPublic({ root: q, target: z });
    expect(existsSync(join(q, "deploy.local.json"))).toBe(true);
    expect(existsSync(join(z, "deploy.local.json"))).toBe(false);
  });

  it("legt den Erst-Commit mit der Nachricht an, Autor ist die lokale user.email", () => {
    const q = quelle();
    const z = neuesRepo("ziel");
    const r = exportPublic({ root: q, target: z, message: "Erst-Export\n\nClaude-Session: x" });
    expect(r.committed).toBe(true);
    expect(git(z, "rev-list", "--count", "HEAD")).toBe("1");
    expect(git(z, "log", "-1", "--format=%ae")).toBe("123+tester@users.noreply.github.com");
    expect(git(z, "log", "-1", "--format=%B")).toContain("Claude-Session: x");
  });

  it("check:public läuft im Ziel: ein Sperrbegriff bricht ab, ohne Commit", () => {
    const q = quelle();
    schreibe(q, "src/b.ts", "// enthält GEHEIMBEGRIFF\n");
    git(q, "add", "src/b.ts");
    const z = neuesRepo("ziel");
    expect(() => exportPublic({ root: q, target: z })).toThrow("check:public");
    expect(() => git(z, "rev-parse", "--verify", "-q", "HEAD")).toThrow();
  });

  it("ein Sperrbegriff in einer ausgeschlossenen Datei stört den Export nicht", () => {
    const q = quelle();
    schreibe(q, "handoffs/HANDOFF-1.md", "GEHEIMBEGRIFF");
    git(q, "add", "-f", "handoffs/HANDOFF-1.md");
    const z = neuesRepo("ziel");
    expect(exportPublic({ root: q, target: z }).committed).toBe(true);
  });

  it("zweiter Export: gelöschte Quelldatei verschwindet, ohne Änderung kein neuer Commit", () => {
    const q = quelle();
    const z = neuesRepo("ziel");
    exportPublic({ root: q, target: z });
    expect(exportPublic({ root: q, target: z }).committed).toBe(false);
    expect(git(z, "rev-list", "--count", "HEAD")).toBe("1");
    git(q, "rm", "-q", "src/a.ts");
    const r = exportPublic({ root: q, target: z });
    expect(r.committed).toBe(true);
    expect(existsSync(join(z, "src/a.ts"))).toBe(false);
    expect(existsSync(join(z, "src"))).toBe(true); // check-public.mjs liegt noch dort
  });

  it("zweiter Export: force-add-Datei bleibt trotz eigener .gitignore erlaubt", () => {
    const q = quelle();
    schreibe(q, ".gitignore", "*.log\n");
    schreibe(q, "keep.log", "bleibt bytegleich\n");
    git(q, "add", ".gitignore");
    git(q, "add", "-f", "keep.log");
    git(q, "commit", "-q", "-m", "Ignorierte Datei getrackt");

    const z = neuesRepo("ziel");
    exportPublic({ root: q, target: z });
    expect(() => exportPublic({ root: q, target: z })).not.toThrow();
    expect(readFileSync(join(z, "keep.log"))).toEqual(readFileSync(join(q, "keep.log")));
  });

  it("ein Ziel ohne git-Repo wird abgelehnt, ohne etwas zu schreiben", () => {
    const q = quelle();
    const z = tmp("ziel-ohne-git");
    expect(() => exportPublic({ root: q, target: z })).toThrow("git init");
    expect(existsSync(join(z, "README.md"))).toBe(false);
  });

  it("das Ziel darf nicht das Quell-Repo selbst sein", () => {
    const q = quelle();
    expect(() => exportPublic({ root: q, target: q })).toThrow("Quell-Repo");
  });
});

describe("Release-Wächter: Hook-Einrichtung im Export", () => {
  const VORHER = { g: process.env.GIT_CONFIG_GLOBAL, s: process.env.GIT_CONFIG_NOSYSTEM };
  beforeEach(() => {
    process.env.GIT_CONFIG_GLOBAL = "/dev/null";
    process.env.GIT_CONFIG_NOSYSTEM = "1";
  });
  afterEach(() => {
    if (VORHER.g === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = VORHER.g;
    if (VORHER.s === undefined) delete process.env.GIT_CONFIG_NOSYSTEM;
    else process.env.GIT_CONFIG_NOSYSTEM = VORHER.s;
  });

  it("A1: Export legt den Hook im Ziel an (Marke, Modus 0755), nicht im Quell-Repo, zweiter Export überschreibt ohne Fehler", () => {
    const q = quelle();
    const z = neuesRepo("ziel");
    rmSync(join(z, ".git/hooks"), { recursive: true, force: true });
    exportPublic({ root: q, target: z });
    const hook = join(z, ".git/hooks/pre-push");
    expect(existsSync(hook)).toBe(true);
    expect(readFileSync(hook, "utf8")).toBe(HOOK_INHALT);
    expect(HOOK_INHALT).toContain(HOOK_MARKE);
    expect(HOOK_INHALT.startsWith("#!/bin/sh\n")).toBe(true);
    expect(statSync(hook).mode & 0o777).toBe(0o755);
    expect(existsSync(join(q, ".git/hooks/pre-push"))).toBe(false);
    writeFileSync(hook, `#!/bin/sh\n${HOOK_ZEILE}\nexit 0\n`);
    expect(() => exportPublic({ root: q, target: z })).not.toThrow();
    expect(readFileSync(hook, "utf8")).toBe(HOOK_INHALT);
    expect(statSync(hook).mode & 0o777).toBe(0o755);
  });

  /** Entfernt README.md aus dem Quell-Repo (git rm, Commit): „Ziel unverändert“ deckt dann auch das Entfernen alter Dateien ab. */
  function entferneQuelldatei(q: string) {
    git(q, "rm", "-q", "README.md");
    git(q, "commit", "-q", "-m", "README entfernt");
  }

  function stand(z: string) {
    return {
      status: git(z, "status", "--porcelain"),
      dateien: git(z, "ls-files"),
      inhalt: readFileSync(join(z, "src/a.ts"), "utf8"),
      readme: existsSync(join(z, "README.md")),
      commits: git(z, "rev-list", "--count", "HEAD"),
    };
  }

  it("A2: fremder pre-push-Hook bricht den Export ab, Ziel unverändert", () => {
    const q = quelle();
    const z = neuesRepo("ziel");
    exportPublic({ root: q, target: z });
    const hook = join(z, ".git/hooks/pre-push");
    const fremd = "#!/bin/sh\necho fremd\n";
    writeFileSync(hook, fremd);
    const vorher = stand(z);
    schreibe(q, "src/a.ts", "export const a = 2;\n");
    git(q, "add", "src/a.ts");
    entferneQuelldatei(q);
    expect(() => exportPublic({ root: q, target: z })).toThrow(hook);
    expect(readFileSync(hook, "utf8")).toBe(fremd);
    expect(vorher.status).toBe("");
    expect(stand(z)).toEqual(vorher);
    expect(vorher.inhalt).toBe("export const a = 1;\n");
  });

  it("A2: gesetztes core.hooksPath bricht den Export ab, Ziel unverändert", () => {
    const q = quelle();
    const z = neuesRepo("ziel");
    exportPublic({ root: q, target: z });
    const vorher = stand(z);
    git(z, "config", "core.hooksPath", join(tmp("hooks")));
    schreibe(q, "src/a.ts", "export const a = 2;\n");
    git(q, "add", "src/a.ts");
    entferneQuelldatei(q);
    expect(() => exportPublic({ root: q, target: z })).toThrow("core.hooksPath");
    expect(vorher.status).toBe("");
    expect(stand(z)).toEqual(vorher);
    expect(vorher.inhalt).toBe("export const a = 1;\n");
  });

  it("A2: fremder Hook, der die Marke nur irgendwo erwähnt, wird nicht überschrieben", () => {
    for (const fremd of [
      `#!/bin/sh\necho "${HOOK_MARKE}"\n`,
      `#!/bin/sh\n${HOOK_MARKE}-alt\nexit 0\n`,
      `#!/bin/sh\necho fremd\n${HOOK_ZEILE}\n`,
    ]) {
      const q = quelle();
      const z = neuesRepo("ziel");
      exportPublic({ root: q, target: z });
      const hook = join(z, ".git/hooks/pre-push");
      writeFileSync(hook, fremd);
      schreibe(q, "src/a.ts", "export const a = 2;\n");
      git(q, "add", "src/a.ts");
      expect(() => exportPublic({ root: q, target: z }), fremd).toThrow(hook);
      expect(readFileSync(hook, "utf8")).toBe(fremd);
      expect(readFileSync(join(z, "src/a.ts"), "utf8")).toBe("export const a = 1;\n");
    }
  });

  // Symlinks brauchen unter Windows zusätzliche Rechte; auf dem Mac läuft der Test.
  it.skipIf(ON_WINDOWS)("A2: Hook-Ordner als Symlink bricht ab, extern unverändert und kein neuer Commit", () => {
    const q = quelle();
    const z = neuesRepo("ziel");
    const extern = tmp("extern");
    const vorher = readdirSync(extern);
    const ordner = join(z, ".git/hooks");
    rmSync(ordner, { recursive: true, force: true });
    symlinkSync(extern, ordner);

    expect.soft(() => exportPublic({ root: q, target: z })).toThrow(/Hook-Ordner im Ziel ist ein Symlink/);
    expect.soft(readdirSync(extern)).toEqual(vorher);
    expect.soft(() => git(z, "rev-parse", "--verify", "-q", "HEAD")).toThrow();
    expect.soft(existsSync(join(z, "README.md"))).toBe(false);
  });

  // Symlinks brauchen unter Windows zusätzliche Rechte; auf dem Mac läuft der Test.
  it.skipIf(ON_WINDOWS)("A2: Hook-Ordner als Symlink bricht auch mit force ab, extern unverändert", () => {
    const q = quelle();
    const z = neuesRepo("ziel");
    const extern = tmp("extern");
    const vorher = readdirSync(extern);
    const ordner = join(z, ".git/hooks");
    rmSync(ordner, { recursive: true, force: true });
    symlinkSync(extern, ordner);

    expect.soft(() => exportPublic({ root: q, target: z, force: true })).toThrow(/Hook-Ordner im Ziel ist ein Symlink/);
    expect.soft(readdirSync(extern)).toEqual(vorher);
    expect.soft(() => git(z, "rev-parse", "--verify", "-q", "HEAD")).toThrow();
    expect.soft(existsSync(join(z, "README.md"))).toBe(false);
  });

  it("A2: Hook-Pfad als hängender Symlink bricht ab, Symlink-Ziel wird nicht angelegt", () => {
    const q = quelle();
    const z = neuesRepo("ziel");
    const ziel = join(tmp("symziel"), "angelegt");
    mkdirSync(join(z, ".git/hooks"), { recursive: true });
    const hook = join(z, ".git/hooks/pre-push");
    symlinkSync(ziel, hook);
    expect(() => exportPublic({ root: q, target: z })).toThrow("Symlink");
    expect(existsSync(ziel)).toBe(false);
    expect(lstatSync(hook).isSymbolicLink()).toBe(true);
    expect(existsSync(join(z, "README.md"))).toBe(false);
  });

  it("A2: core.hooksPath in der globalen Konfiguration bricht den Export ab", () => {
    const q = quelle();
    const z = neuesRepo("ziel");
    const global = join(tmp("global"), "gitconfig");
    writeFileSync(global, `[core]\n\thooksPath = ${tmp("globalhooks")}\n`);
    process.env.GIT_CONFIG_GLOBAL = global;
    expect(() => exportPublic({ root: q, target: z })).toThrow("core.hooksPath");
    expect(existsSync(join(z, "README.md"))).toBe(false);
  });
});
