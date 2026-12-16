import { execFile } from "node:child_process";
import { lstat, readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { posix, win32 } from "node:path";
import { GIT_STATUS_TIMEOUT_MS } from "../core/constants";
import { isExcluded, type IgnoreFilter } from "../core/exclusion";
import { texts } from "../core/i18n";
import type { Texts } from "../core/texts/en";
import type { HandoffTargetKind } from "../core/handoff-transfer";
import { isAbsolutePath, relativeInside, type Platform } from "../core/platform-path";
import { providerFor } from "../core/providers";
import type { SessionRecord } from "../core/session-model";

export interface HandoffPathPolicy {
  platform: Platform;
  vaultRoot?: string;
  /** Bei jedem Vorgang frisch und vollständig gelesen. */
  excluded?: readonly IgnoreFilter[];
  deniedRoots?: readonly string[];
}
export interface HandoffPathRequest {
  /** Vertrauenswürdige Projekt- oder Vault-Wurzel aus der aktuellen Einrichtung. */
  root: string;
  /** Absoluter Pfad eines eingerichteten Ablagebereichs innerhalb von root. */
  area?: string;
  path: string;
  /** new-file erlaubt eine fehlende Datei, wenn der Elternordner bereits existiert. */
  kind: "file" | "directory" | "new-file";
}
export interface HandoffProjectOptions extends HandoffPathPolicy {
  gitPath?: string;
  /** Ausdrücklich eingerichtete Hauptcheckouts und Projektordner ohne Git. */
  projects: readonly string[];
  /**
   * Wurzelordner: Jedes Git-Hauptrepo strikt darunter (beliebig tief) ist frei. Fehlende Ordner, `/`,
   * Laufwerkswurzeln, das Home-Verzeichnis und alles darüber werden übergangen. Ordner ohne Git bleiben Listensache.
   */
  roots?: readonly string[];
  /** Home-Verzeichnis (Vorgabe und Rückfall: os.homedir()); Wurzeln, die es umfassen, werden übergangen. */
  home?: string;
}
export interface HandoffProject {
  mainCwd: string;
  worktreeCwd: string;
  worktrees: readonly string[];
}
export interface HandoffTargetRequest {
  targetKind?: HandoffTargetKind;
  directory?: "same" | "main";
}
export interface HandoffTarget {
  sourceKind: HandoffTargetKind;
  sourceCwd: string;
  targetKind: HandoffTargetKind;
  targetCwd: string;
}

export type HandoffProjectErrorCode =
  | "path-unavailable"
  | "outside-root"
  | "excluded-path"
  | "git-unavailable"
  | "bare-repo"
  | "main-unavailable"
  | "unconfigured-project"
  | "unsupported-program";

export class HandoffProjectError extends Error {
  readonly code: HandoffProjectErrorCode;

  constructor(code: HandoffProjectErrorCode) {
    super(texts("de")[`handoff.project.${code}`]);
    this.name = "HandoffProjectError";
    this.code = code;
  }

  reason(t: Texts): string {
    return t[`handoff.project.${this.code}`];
  }
}

const pathApi = (platform: Platform) => platform === "win32" ? win32 : posix;
const parts = (platform: Platform, path: string) => path.split(platform === "win32" ? /[\\/]/ : "/");
const within = (platform: Platform, root: string, path: string) => relativeInside(platform, root, path) !== null;
const equal = (platform: Platform, a: string, b: string) => relativeInside(platform, a, b) === "";
const missing = (err: unknown) => (err as NodeJS.ErrnoException).code === "ENOENT";

function validateAbsolute(platform: Platform, path: string): void {
  if (!isAbsolutePath(platform, path) || path.includes("\0") || parts(platform, path).includes("..")) {
    throw new HandoffProjectError("outside-root");
  }
  if (platform !== "win32") return;
  const relative = path.slice(win32.parse(path).root.length);
  if (/^[\\/]{2}[?.][\\/]/.test(path) ||
      parts(platform, relative).some((part) => /[:]|[. ]$/.test(part))) {
    throw new HandoffProjectError("outside-root");
  }
}

async function canonicalDirectory(path: string, platform: Platform): Promise<string> {
  validateAbsolute(platform, path);
  try {
    const actual = await realpath(path);
    if ((await stat(actual)).isDirectory()) return actual;
  } catch {
    // Betriebssystemfehler enthalten vollständige Pfade.
  }
  throw new HandoffProjectError("path-unavailable");
}

async function assertAllowed(paths: readonly string[], policy: HandoffPathPolicy): Promise<void> {
  const { platform, vaultRoot, excluded = [], deniedRoots = [] } = policy;
  if (paths.some((path) => parts(platform, path).some((part) => /^(?:\.git|\.env(?:\..*)?)$/i.test(part)))) {
    throw new HandoffProjectError("excluded-path");
  }
  for (const denied of deniedRoots) {
    validateAbsolute(platform, denied);
    const canonical = await realpath(denied).catch((err) => {
      if (missing(err)) return denied;
      throw new HandoffProjectError("path-unavailable");
    });
    if (paths.some((path) => within(platform, denied, path) || within(platform, canonical, path))) {
      throw new HandoffProjectError("excluded-path");
    }
  }
  if (excluded.length === 0) return;
  if (!vaultRoot) throw new HandoffProjectError("path-unavailable");

  const vault = await canonicalDirectory(vaultRoot, platform);
  for (const path of paths) {
    for (const base of [vaultRoot, vault]) {
      const rel = relativeInside(platform, base, path);
      if (!rel) continue;
      const segments = rel.split("/");
      for (let i = 0; i < segments.length; i++) {
        const part = segments.slice(0, i + 1).join("/");
        if (isExcluded(excluded, part) || (i < segments.length - 1 && isExcluded(excluded, `${part}/`))) {
          throw new HandoffProjectError("excluded-path");
        }
      }
    }
  }
}

/** Vor jeder Nutzung aufrufen und den zurückgegebenen tatsächlichen Pfad verwenden. */
export async function checkHandoffPath(request: HandoffPathRequest, policy: HandoffPathPolicy): Promise<string> {
  const { platform } = policy;
  const api = pathApi(platform);
  validateAbsolute(platform, request.root);
  validateAbsolute(platform, request.path);
  if (request.area !== undefined) validateAbsolute(platform, request.area);
  const root = api.normalize(request.root);
  const area = api.normalize(request.area ?? root);
  const path = api.normalize(request.path);
  const areaRel = relativeInside(platform, root, area);
  const rel = relativeInside(platform, root, path);
  if (areaRel === null || rel === null || !within(platform, area, path) ||
      (equal(platform, area, path) && request.kind !== "directory")) {
    throw new HandoffProjectError("outside-root");
  }
  await assertAllowed([root, area, path], policy);
  const canonicalRoot = await canonicalDirectory(root, platform);
  if (areaRel !== "" && !equal(platform, await canonicalDirectory(area, platform), api.join(canonicalRoot, areaRel))) {
    throw new HandoffProjectError("outside-root");
  }
  const expected = api.join(canonicalRoot, rel);
  const parent = rel === "" ? canonicalRoot : await canonicalDirectory(api.dirname(path), platform);
  if (rel !== "" && !equal(platform, parent, api.dirname(expected))) throw new HandoffProjectError("outside-root");
  const entry = await lstat(path).catch((err) => {
    if (missing(err) && request.kind === "new-file") return null;
    throw new HandoffProjectError("path-unavailable");
  });
  const actual = entry ? await realpath(path).catch(() => { throw new HandoffProjectError("path-unavailable"); }) : expected;
  if ((rel !== "" && entry?.isSymbolicLink()) || !equal(platform, actual, expected)) {
    throw new HandoffProjectError("outside-root");
  }
  await assertAllowed([canonicalRoot, actual], policy);
  if (request.kind === "directory") return canonicalDirectory(actual, platform);
  if (entry && (!entry.isFile() || entry.nlink !== 1)) throw new HandoffProjectError("path-unavailable");
  return actual;
}

type Worktree = { path: string; bare: boolean; prunable: boolean };

function parseWorktrees(output: string): Worktree[] {
  const rows: Worktree[] = [];
  let row: Worktree | null = null;
  for (const field of output.split("\0")) {
    if (field.startsWith("worktree ") && !row) {
      row = { path: field.slice("worktree ".length), bare: false, prunable: false };
    } else if (field === "" && row) {
      rows.push(row);
      row = null;
    } else if (field === "bare" && row) {
      row.bare = true;
    } else if ((field === "prunable" || field.startsWith("prunable ")) && row) {
      row.prunable = true;
    }
  }
  return rows;
}

/** Nur Git-Metadaten. Sitzungsumgebungen dürfen Repo, Worktree oder Git-Konfiguration nicht umleiten. */
function runGit(cwd: string, args: string[], options: HandoffProjectOptions): Promise<string | null> {
  const { platform, gitPath } = options;
  return new Promise((resolve, reject) => {
    if (platform === "win32" && (!gitPath || !isAbsolutePath(platform, gitPath) || !/\.exe$/i.test(gitPath))) {
      reject(new HandoffProjectError("git-unavailable"));
      return;
    }
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
    execFile(gitPath ?? "git", ["--no-optional-locks", ...args], {
      cwd, env: { ...env, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0" },
      timeout: GIT_STATUS_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024, windowsHide: true,
    }, (err, output, stderr) => {
      if (!err) resolve(output);
      else if (err.code === 128 && stderr.startsWith("fatal: not a git repository")) resolve(null);
      else reject(new HandoffProjectError("git-unavailable"));
    });
  });
}

async function listWorktrees(cwd: string, options: HandoffProjectOptions): Promise<Worktree[]> {
  const output = await runGit(cwd, ["worktree", "list", "--porcelain", "-z"], options);
  if (output === null) return [];
  const rows = parseWorktrees(output);
  if (rows.length === 0) throw new HandoffProjectError("git-unavailable");
  return rows;
}

function gitPathLine(text: string, platform: Platform): string {
  return text.replace(platform === "win32" ? /\r?\n$/ : /\n$/, "");
}

async function gitDirectory(cwd: string, options: HandoffProjectOptions): Promise<string> {
  const output = await runGit(cwd, ["rev-parse", "--absolute-git-dir"], options);
  if (output === null) throw new HandoffProjectError("main-unavailable");
  return canonicalDirectory(gitPathLine(output, options.platform), options.platform);
}

/** Prüft den jeweiligen Git-Verwaltungseintrag zurück bis zur konkreten .git-Datei des Checkouts. */
async function hasWorktreeBacklink(tree: string, commonDir: string, options: HandoffProjectOptions): Promise<boolean> {
  const { platform } = options;
  const api = pathApi(platform);
  const marker = api.join(tree, ".git");
  if (!(await lstat(marker)).isFile()) return false;
  const ownDir = await gitDirectory(tree, options);
  if (!equal(platform, api.dirname(ownDir), api.join(commonDir, "worktrees"))) return false;
  const backlink = api.join(ownDir, "gitdir");
  const info = await lstat(backlink);
  if (!info.isFile() || info.nlink !== 1 || info.size > 64 * 1024) return false;
  const pointer = gitPathLine(await readFile(backlink, "utf8"), platform);
  return pointer !== "" && equal(platform, api.resolve(ownDir, pointer), marker);
}

async function gitMarker(path: string) {
  return lstat(path).catch((err) => {
    if (missing(err)) return null;
    throw new HandoffProjectError("git-unavailable");
  });
}

/** Git kann für reine Arbeitsordner fehlen. Metadaten unterscheiden sie von beschädigten und Bare-Repos. */
async function hasGitMarker(cwd: string, platform: Platform): Promise<boolean> {
  const api = pathApi(platform);
  for (let dir = cwd; ; dir = api.dirname(dir)) {
    if (await gitMarker(api.join(dir, ".git"))) return true;
    const head = await gitMarker(api.join(dir, "HEAD"));
    if ((head?.isFile() || head?.isSymbolicLink()) && await gitMarker(api.join(dir, "objects"))) return true;
    if (dir === api.dirname(dir)) return false;
  }
}

function sourceProgram(kind: SessionRecord["kind"]): HandoffTargetKind {
  const provider = providerFor(kind);
  if (provider?.handoff) return provider.id;
  throw new HandoffProjectError("unsupported-program");
}

export class HandoffProjectResolver {
  private readonly options: HandoffProjectOptions;

  constructor(options: HandoffProjectOptions) {
    this.options = options;
  }

  /** Ordnet auch einen Quellordner unterhalb der Arbeitswurzel zu. */
  async resolveProject(sourceCwd: string): Promise<HandoffProject> {
    const { platform } = this.options;
    const cwd = await this.checkedDirectory(sourceCwd);
    if (!(await hasGitMarker(cwd, platform))) {
      const plain = (await this.configuredProjects()).filter((path) => within(platform, path, cwd));
      const project = plain.sort((a, b) => b.length - a.length)[0];
      if (!project) throw new HandoffProjectError("unconfigured-project");
      return { mainCwd: project, worktreeCwd: project, worktrees: [project] };
    }
    const rows = await listWorktrees(cwd, this.options);
    const [mainEntry] = rows;
    if (!mainEntry) throw new HandoffProjectError("main-unavailable");
    if (mainEntry.bare) {
      const bare = await this.checkedDirectory(mainEntry.path).catch(() => null);
      throw new HandoffProjectError(bare && within(platform, bare, cwd) ? "bare-repo" : "main-unavailable");
    }
    const main = await this.checkedDirectory(mainEntry.path).catch((err) => {
      if (err instanceof HandoffProjectError && err.code === "path-unavailable") throw new HandoffProjectError("main-unavailable");
      throw err;
    });
    // Maßgeblich ist das Hauptrepo, nie der Quellordner: Listeneintrag gleich main oder Wurzel strikt darüber.
    if (!(await this.configuredProjects()).some((project) => equal(platform, project, main)) &&
        !(await this.availableRoots()).some((root) => within(platform, root, main) && !equal(platform, root, main))) {
      throw new HandoffProjectError("unconfigured-project");
    }
    const mainRows = equal(platform, cwd, main) ? rows : await listWorktrees(main, this.options);
    const mainFromRegistry = mainRows[0] && await this.checkedDirectory(mainRows[0].path).catch(() => null);
    if (!mainFromRegistry || mainRows[0].bare || !equal(platform, mainFromRegistry, main)) {
      throw new HandoffProjectError("main-unavailable");
    }
    const authorized = await this.registeredDirectories(main, mainRows);
    const worktree = authorized
      .filter((tree) => within(platform, tree, cwd) && rows.some((row) => equal(platform, row.path, tree)))
      .sort((a, b) => b.length - a.length)[0];
    if (!worktree) throw new HandoffProjectError("unconfigured-project");
    return { mainCwd: main, worktreeCwd: worktree, worktrees: authorized };
  }

  async getWorktrees(projectCwd: string): Promise<readonly string[]> {
    const project = await this.resolveProject(projectCwd);
    if (!equal(this.options.platform, project.mainCwd, await this.checkedDirectory(projectCwd))) {
      throw new HandoffProjectError("unconfigured-project");
    }
    return project.worktrees;
  }

  async resolveTarget(source: Pick<SessionRecord, "cwd" | "kind">, request: HandoffTargetRequest = {}): Promise<HandoffTarget> {
    const sourceKind = sourceProgram(source.kind);
    const targetKind = sourceProgram(request.targetKind ?? sourceKind);
    const sourceCwd = await this.checkedDirectory(source.cwd);
    const project = await this.resolveProject(sourceCwd);
    let targetCwd = sourceCwd;
    if (request.directory === "main") {
      if (!(await hasGitMarker(project.mainCwd, this.options.platform))) throw new HandoffProjectError("main-unavailable");
      targetCwd = project.mainCwd;
    }
    return { sourceKind, sourceCwd, targetKind, targetCwd };
  }

  private checkedDirectory(path: string): Promise<string> {
    return checkHandoffPath({ root: path, path, kind: "directory" }, this.options);
  }

  private async configuredProjects(): Promise<string[]> {
    const available: string[] = [];
    for (const path of this.options.projects) {
      const project = await this.checkedDirectory(path).catch(() => null);
      if (project) available.push(project);
    }
    return available;
  }

  /** Aufgelöste Wurzeln ohne fehlende Ordner, `/`, Laufwerkswurzeln und Ordner, die das Home umfassen. */
  async availableRoots(): Promise<string[]> {
    const { platform, roots = [], home } = this.options;
    if (roots.length === 0) return [];
    const api = pathApi(platform);
    const resolvedHome = (home === undefined ? null : await this.checkedDirectory(home).catch(() => null)) ??
      await this.checkedDirectory(homedir()).catch(() => null);
    const available: string[] = [];
    for (const path of roots) {
      const root = await this.checkedDirectory(path).catch(() => null);
      if (!root || api.dirname(root) === root || (resolvedHome !== null && within(platform, root, resolvedHome))) continue;
      available.push(root);
    }
    return available;
  }

  private async registeredDirectories(main: string, rows: Worktree[]): Promise<string[]> {
    const { platform } = this.options;
    const directories = [main];
    if (rows.length === 1) return directories;
    const commonDir = await gitDirectory(main, this.options);
    for (const row of rows.slice(1)) {
      if (row.bare || row.prunable) continue;
      const tree = await this.checkedDirectory(row.path).catch(() => null);
      if (!tree || !equal(platform, tree, row.path)) continue;
      if (await hasWorktreeBacklink(tree, commonDir, this.options).catch(() => false)) directories.push(tree);
    }
    return directories;
  }
}
