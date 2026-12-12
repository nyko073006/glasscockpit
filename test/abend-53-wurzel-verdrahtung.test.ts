import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, writeFile, rm, realpath, symlink } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Vault, TFile } from "obsidian";
import { parse } from "yaml";
import { catalogEnabled, effectiveHandoffRoots, readCatalogFiles } from "../src/host/handoff-vault";
import type { HandoffWriteConfig } from "../src/host/handoff-write";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd, stdio: "pipe" });
const vault = { getFolderByPath: () => null, getFileByPath: () => null } as unknown as Vault;
const cached = (_: TFile) => null;

async function setup() {
  const base = await realpath(await mkdtemp(join(tmpdir(), "Wurzel-")));
  const wurzel = join(base, "Projekte");
  const repo = join(wurzel, "x");
  await mkdir(join(repo, "handoffs"), { recursive: true });
  git(repo, "init", "-q");
  await writeFile(join(repo, "a.txt"), "a");
  git(repo, "add", "a.txt");
  git(repo, "commit", "-q", "-m", "i");
  await writeFile(join(repo, "handoffs", "HANDOFF-1.md"), "---\nstatus: offen\n---\n# Eins");
  const config = (roots: string[]): HandoffWriteConfig => ({ policy: { platform: "darwin", vaultRoot: join(base, "vault") },
    hubRoots: [], hubSuffix: "HUB.md", handoffsDir: "Notizen", dailyDir: "", home: base, projects: [], roots });
  return { base, wurzel, repo, config };
}

describe("Katalog mit Wurzelordnern (Abend 53)", () => {
  it("findet bei leerer Liste <wurzel>/x/handoffs; Worktree direkt unter der Wurzel erzeugt keinen Fehler", async () => {
    const { base, wurzel, repo, config } = await setup();
    try {
      git(repo, "worktree", "add", "-q", join(wurzel, "x-wt"), "-b", "wt");
      const r = await readCatalogFiles(vault, cached, config([wurzel]), parse);
      expect(r.errors).toEqual([]);
      expect(r.files.map(f => f.path)).toEqual([join(repo, "handoffs", "HANDOFF-1.md")]);
      expect((await readCatalogFiles(vault, cached, config([]), parse)).files).toEqual([]);
    } finally { await rm(base, { force: true, recursive: true }); }
  });

  it("Wurzel als Symlink und in Kleinschreibung: Nachprüfung findet dieselbe Datei", async () => {
    const { base, wurzel, config } = await setup();
    try {
      const link = join(base, "Link");
      await symlink(wurzel, link);
      for (const root of [link, wurzel.toLowerCase()]) {
        const first = await readCatalogFiles(vault, cached, config([root]), parse);
        expect(first.errors).toEqual([]);
        expect(first.files).toHaveLength(1);
        const again = await readCatalogFiles(vault, cached, config([root]), parse, first.files[0]);
        expect(again.files).toEqual(first.files);
      }
    } finally { await rm(base, { force: true, recursive: true }); }
  });
});

describe("Katalog und Resolver teilen eine Quelle für Wurzeln", () => {
  async function repo(dir: string) {
    await mkdir(join(dir, "handoffs"), { recursive: true });
    git(dir, "init", "-q");
    await writeFile(join(dir, "a.txt"), "a");
    git(dir, "add", "a.txt");
    git(dir, "commit", "-q", "-m", "i");
    await writeFile(join(dir, "handoffs", "HANDOFF-1.md"), "---\nstatus: offen\n---\n# Eins");
    return dir;
  }
  const cfg = (base: string, home: string, roots: string[]): HandoffWriteConfig => ({ policy: { platform: "darwin", vaultRoot: join(base, "vault") },
    hubRoots: [], hubSuffix: "HUB.md", handoffsDir: "Notizen", dailyDir: "", home, projects: [], roots });

  it("G1: Wurzel umfasst das Home -> keine Dateien, keine Fehler", async () => {
    const base = await realpath(await mkdtemp(join(tmpdir(), "rv-t3-")));
    try {
      const users = join(base, "Users");
      const home = await repo(join(users, "nutzer"));
      await repo(join(users, "Shared"));
      const r = await readCatalogFiles(vault, cached, cfg(base, home, [users]), parse);
      expect(r.files).toEqual([]);
      expect(r.errors).toEqual([]);
    } finally { await rm(base, { force: true, recursive: true }); }
  });

  it("G1c: Wurzel mit .. und relative Wurzel werden übergangen", async () => {
    const base = await realpath(await mkdtemp(join(tmpdir(), "rv-t3-")));
    try {
      const w = join(base, "Projekte");
      await repo(join(w, "x"));
      for (const root of [`${w}/../Projekte`, "Projekte"]) {
        const r = await readCatalogFiles(vault, cached, cfg(base, base, [root]), parse);
        expect(r.files).toEqual([]);
        expect(r.errors).toEqual([]);
      }
    } finally { await rm(base, { force: true, recursive: true }); }
  });

  it("ein Punktordner unter der Wurzel wird nicht gelistet", async () => {
    const base = await realpath(await mkdtemp(join(tmpdir(), "rv-t3-")));
    try {
      const w = join(base, "Projekte");
      await repo(join(w, ".versteckt"));
      await repo(join(w, "sichtbar"));
      const r = await readCatalogFiles(vault, cached, cfg(base, base, [w]), parse);
      expect(r.errors).toEqual([]);
      expect(r.files.map(f => f.path)).toEqual([join(w, "sichtbar", "handoffs", "HANDOFF-1.md")]);
    } finally { await rm(base, { force: true, recursive: true }); }
  });
});

describe("Wirksame Wurzeln und Verdrahtung", () => {
  it("G2: Schalter an, Feld leer, projectsRoot leer -> keine Wurzeln", () => {
    expect(effectiveHandoffRoots({ handoffRootsEnabled: true, handoffProjectRoots: "", projectsRoot: "" }, "/h", "darwin")).toEqual([]);
    expect(effectiveHandoffRoots({ handoffRootsEnabled: true, handoffProjectRoots: " ; ", projectsRoot: "  " }, "/h", "darwin")).toEqual([]);
  });
  it("catalogEnabled: Liste oder Wurzeln schalten den Katalog an", () => {
    expect(catalogEnabled("", [])).toBe(false);
    expect(catalogEnabled("  ", [])).toBe(false);
    expect(catalogEnabled("/p", [])).toBe(true);
    expect(catalogEnabled("", ["/w"])).toBe(true);
  });
  const s = { handoffRootsEnabled: true, handoffProjectRoots: "", projectsRoot: "~/Developer" };
  it("Schalter aus -> [], Feld leer -> [projectsRoot], Feld gesetzt -> diese Pfade", () => {
    expect(effectiveHandoffRoots({ ...s, handoffRootsEnabled: false, handoffProjectRoots: "/a" }, "/h", "darwin")).toEqual([]);
    expect(effectiveHandoffRoots(s, "/h", "darwin")).toEqual(["/h/Developer"]);
    expect(effectiveHandoffRoots({ ...s, handoffProjectRoots: "/a; ~/b ;/a" }, "/h", "darwin")).toEqual(["/a", "/h/b"]);
  });
  it("beide Resolver-Baustellen und transferConfig reichen roots UND home weiter", () => {
    const src = (f: string) => readFileSync(new URL("../src/" + f, import.meta.url), "utf8");
    expect(src("host/handoff-write.ts")).toMatch(/new HandoffProjectResolver\(\{[^}]*roots: config\.roots, home: config\.home/);
    expect(src("host/handoff-vault.ts")).toMatch(/new HandoffProjectResolver\(\{[^}]*roots, home: config\.home/);
    expect(src("main.ts")).toMatch(/roots: effectiveHandoffRoots\(settings, homedir\(\), hostPlatform\(\)\)[\s\S]{0,40}fallbackHub: handoffFallbackHub/);
    expect(src("main.ts")).toMatch(/catalogEnabled\(s\.handoffProjects, effectiveHandoffRoots\(s, homedir\(\), hostPlatform\(\)\)\)/);
  });
});
