import { basename, dirname, join } from "node:path";
import { readFile, readdir, stat, lstat } from "node:fs/promises";
import type { Vault, TFile } from "obsidian";
import type { CatalogFile } from "../core/handoff-catalog";
import type { HandoffWriteConfig } from "./handoff-write";
import { checkHandoffPath, HandoffProjectResolver } from "./handoff-project";
import { readFrontmatter, type YamlParse } from "../core/frontmatter";
import { newestOpen, sortHandoffs, type HandoffSource, type OpenHandoff } from "../core/handoffs";
import { relativeInside, trimTrailingSep, type Platform } from "../core/platform-path";
import { expandHome } from "../core/settings";
import { isUnset } from "../core/unset";

type Entry = { name: string; path: string; extension?: string };
export interface HandoffVaultLike {
  getFolderByPath(path: string): { children: Entry[] } | null;
  cachedRead(file: { name: string; path: string }): Promise<string>;
}

const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Offene Handoffs aller Projekte unter hubsDir (Abend 19h). Leere Einstellung: nichts lesen (leerer Pfad = Vault-Wurzel). */
export async function readOpenHandoffs(vault: HandoffVaultLike, s: { hubsDir: string; handoffsDir: string; hubSuffix: string }, parse: YamlParse, home: string, platform: Platform): Promise<{ items: OpenHandoff[]; errors: string[] }> {
  if (isUnset(s.hubsDir) || isUnset(s.handoffsDir)) return { items: [], errors: [] };
  const items: OpenHandoff[] = [];
  const errors: string[] = [];
  for (const folder of vault.getFolderByPath(s.hubsDir)?.children ?? []) {
    if (folder.extension !== undefined) continue;
    const children = vault.getFolderByPath(folder.path)?.children ?? [];
    const hub = children.find((c) => c.extension === "md" && c.name.endsWith(s.hubSuffix));
    if (!hub) continue;
    let repoRaw = "";
    try { repoRaw = readFrontmatter(await vault.cachedRead(hub), parse).fields.repo ?? ""; }
    catch (e) { errors.push(`HUB nicht lesbar: ${hub.path} (${describe(e)})`); continue; }
    const repo = repoRaw.trim() === "" ? null : expandHome(repoRaw.trim(), home, platform);
    const files: HandoffSource[] = [];
    for (const f of vault.getFolderByPath(`${folder.path}/${s.handoffsDir.trim()}`)?.children ?? []) {
      if (f.extension !== "md") continue;
      try { files.push({ path: f.path, name: f.name, text: await vault.cachedRead(f) }); }
      catch (e) { errors.push(`Handoff nicht lesbar: ${f.path} (${describe(e)})`); }
    }
    const r = newestOpen(folder.name, repo, files, parse);
    errors.push(...r.errors);
    if (r.item) items.push(r.item);
  }
  return { items: sortHandoffs(items), errors };
}

/** Der Projektvorschlag im Sitzungsdialog erteilt keine Lesefreigabe. */
export function settingPaths(value: string): string[] {
  return [...new Set(value.split(";").map(path => path.trim()).filter(Boolean))];
}

/** Wirksame Wurzelordner: Schalter aus ergibt keine; leeres Feld nimmt den Projektordner (Abend 53). */
export function effectiveHandoffRoots(
  s: { handoffRootsEnabled: boolean; handoffProjectRoots: string; projectsRoot: string }, home: string, platform: Platform,
): string[] {
  if (!s.handoffRootsEnabled) return [];
  const listed = settingPaths(s.handoffProjectRoots);
  return (listed.length ? listed : [s.projectsRoot]).map(path => expandHome(path, home, platform)).filter(path => !isUnset(path));
}

/** Git-Hauptrepos direkt unter den vom Resolver gelieferten Wurzeln: Ordner, kein Punktname, kein Symlink, `.git` ein Ordner. */
async function mainReposUnder(roots: readonly string[]): Promise<string[]> {
  const found: string[] = [];
  for (const root of roots) {
    let entries;
    try { entries = await readdir(root, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink() || entry.name.startsWith(".")) continue;
      const repo = join(root, entry.name);
      if ((await lstat(join(repo, ".git")).catch(() => null))?.isDirectory()) found.push(repo);
    }
  }
  return found;
}

/** Katalog nur lesen, wenn eine Liste oder wirksame Wurzeln da sind (Abend 53). */
export function catalogEnabled(projectsList: string, roots: readonly string[]): boolean {
  return !isUnset(projectsList) || roots.length > 0;
}

export async function readCatalogFiles(
  vault: Pick<Vault, "getFolderByPath" | "getFileByPath">, cachedRepo: (file: TFile) => string | null,
  config: HandoffWriteConfig, parse: YamlParse, only?: CatalogFile,
): Promise<{ files: CatalogFile[]; errors: unknown[] }> {
  const files: CatalogFile[] = [];
  const errors: unknown[] = [];
  const { policy, hubRoots, handoffsDir, hubSuffix, roots = [] } = config;
  const root = policy.vaultRoot;
  const resolver = new HandoffProjectResolver({ ...policy, gitPath: config.gitPath, projects: config.projects ?? [], roots, home: config.home });
  const projects = [...new Set([...(config.projects ?? []), ...await mainReposUnder(await resolver.availableRoots())])];
  const clean = (path: string) => path.length > 0 && path.split(/[\\/]/).every(part => part && part !== "." && part !== ".." && !part.includes(":"));
  async function readArea(main: string, cwd: string, project: string, source: CatalogFile["source"], base: string, area: string) {
    if (only && (source !== only.source || cwd !== only.cwd || dirname(only.path) !== area)) return;
    try {
      // Eine fehlende Ablage ist normal. Vor jedem Inhaltszugriff die vollständige Grenze prüfen.
      try { await lstat(area); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return; throw e; }
      const dir = await checkHandoffPath({ root: base, path: area, area, kind: "directory" }, policy);
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        if (!entry.isFile() || !/\.md$/i.test(entry.name) || (source === "worktree" && !/handoff/i.test(entry.name))) continue;
        const path = join(area, entry.name);
        if (only && path !== only.path) continue;
        try {
          const checked = await checkHandoffPath({ root: base, area, path, kind: "file" }, policy);
          const content = await readFile(checked, "utf8");
          const info = await stat(checked, { bigint: true });
          files.push({ main, project, cwd, source, path, name: entry.name, content,
            physicalId: info.dev + ":" + info.ino, mtime: Number(info.mtimeMs) });
        } catch (e) { errors.push(e); }
      }
    } catch (e) { errors.push(e); }
  }
  const sameMain = (a: string, b: string) => relativeInside(policy.platform, a, trimTrailingSep(policy.platform, b)) === "";
  for (const configured of projects) {
    if (only && !sameMain(configured, only.main)) continue;
    try {
      const trees = await resolver.getWorktrees(configured);
      const main = trees[0];
      for (const cwd of trees) await readArea(main, cwd, basename(main), "worktree", cwd, join(cwd, "handoffs"));
      if (!clean(handoffsDir) || !hubSuffix.endsWith(".md") || only?.source === "worktree") continue;
      for (const hubRoot of hubRoots.filter(clean)) {
        for (const folder of vault.getFolderByPath(hubRoot)?.children ?? []) {
          if (!clean(folder.path) || dirname(folder.path) !== hubRoot) continue;
          for (const entry of vault.getFolderByPath(folder.path)?.children ?? []) {
            if (!entry.name.endsWith(hubSuffix) || dirname(entry.path) !== folder.path) continue;
            const hub = vault.getFileByPath(entry.path);
            const cached = hub && cachedRepo(hub);
            if (!cached || !sameMain(main, expandHome(cached, config.home, policy.platform))) continue;
            const hubPath = await checkHandoffPath({ root, area: join(root,folder.path), path: join(root,entry.path), kind: "file" }, policy);
            const repo = readFrontmatter(await readFile(hubPath, "utf8"), parse).fields.repo;
            if (repo && sameMain(main, expandHome(repo, config.home, policy.platform)))
              await readArea(main, main, folder.name, "vault", root, join(root,folder.path,handoffsDir));
          }
        }
      }
    } catch (e) { errors.push(e); }
  }
  return { files, errors };
}
