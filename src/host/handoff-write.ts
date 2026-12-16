import { isExcluded, parseIgnoreFilters } from "../core/exclusion";
import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, open, readFile, unlink } from "node:fs/promises";
import { basename, dirname, join, relative, sep } from "node:path";
import type { Texts } from "../core/texts/en";
import type { MetadataCache, TFile, Vault } from "obsidian";
import { dailyEntry, dailyTags, withChatUrl } from "../core/handoff-notes";
import { readFrontmatter, type YamlParse } from "../core/frontmatter";
import { isoDay } from "../core/handoffs";
import type { HandoffTransfer } from "../core/handoff-transfer";
import { relativeInside } from "../core/platform-path";
import { providerFor } from "../core/providers";
import type { SessionRecord } from "../core/session-model";
import { expandHome } from "../core/settings";
import { checkHandoffPath, HandoffProjectError, HandoffProjectResolver, type HandoffPathPolicy, type HandoffPathRequest, type HandoffTargetRequest } from "./handoff-project";

export interface HandoffWriteConfig {
  policy: HandoffPathPolicy & { vaultRoot: string };
  /** Explizit eingerichtete Vault-Wurzeln mit Projekt- oder Bereichsordnern als direkten Kindern. */
  hubRoots: readonly string[];
  hubSuffix: string;
  handoffsDir: string;
  dailyDir: string;
  home: string;
  gitPath?: string;
  projects?: readonly string[];
  /** Wirksame Wurzelordner (Abend 53); Schalter aus ergibt eine leere Liste. */
  roots?: readonly string[];
  /** Rückfall-Hub (Vault-Pfad) für Projekte ohne eigenen Hub. */
  fallbackHub?: string;
}
/** Nur das bereits indizierte Repo-Feld wird für die Auswahl benötigt. */
export function handoffCachedRepo(cache: Pick<MetadataCache, "getFileCache">, file: TFile): string | null {
  const value: unknown = cache.getFileCache(file)?.frontmatter?.repo;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

type BoundSource = Pick<SessionRecord, "id" | "cwd" | "kind"> & { conversationId: string; chatUrl?: string };
interface WriteHost {
  vault: Pick<Vault, "getFolderByPath" | "getFileByPath" | "process" | "create">;
  cachedRepo(file: TFile): string | null;
  config(): Promise<HandoffWriteConfig>;
  transfers: Pick<HandoffTransfer, "get" | "begin" | "ready">;
  parse: YamlParse;
  now(): Date;
}
export interface HandoffDraft {
  markdown: string;
  nextTask: string;
  /** Ergebnis, Entscheidungen und offene Punkte; jede Zeile kommt aus dem Gespräch. */
  daily: [string, string, string];
}
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const code = (error: unknown) => (error as NodeJS.ErrnoException)?.code;
const fail = (reason: string): never => { throw new Error(reason); };
/** Fehler im Ursprungschat ohne Dateipfade oder eingereichte Inhalte anzeigen. */
export function handoffWriteReason(error: unknown, t: Texts): string {
  if (error instanceof HandoffProjectError) return error.reason(t);
  const key = "handoff.write." + (error instanceof Error ? error.message : "");
  if (Object.prototype.hasOwnProperty.call(t, key)) {
    const message = t[key as keyof Texts];
    if (typeof message === "string") return message;
  }
  return t["handoff.write.failure"];
}

function safeRelative(value: string): boolean {
  return !!value.trim() && value.split(/[\\/]/).every(part => !!part && part !== "." && part !== ".." && !/[:#|^[\]]/.test(part) &&
    Array.from(part).every(char => char.charCodeAt(0) >= 32));
}

/** Dateien erst vollständig schreiben, dann unter dem endgültigen Namen exklusiv veröffentlichen. */
async function publish(path: string, content: string, guard: (path: string) => Promise<string>): Promise<void> {
  const temp = join(dirname(path), ".handoff-" + randomUUID() + ".tmp");
  const handle = await open(await guard(temp), "wx", 0o600);
  try {
    try { await handle.writeFile(content, "utf8"); }
    finally { await handle.close(); }
    try { await link(temp, await guard(path)); }
    catch (error) { if (code(error) !== "EEXIST") throw error; }
  } finally { await unlink(temp); }
  if (await readFile(await guard(path), "utf8") !== content) fail("handoff-file-conflict");
}

/** Der Aufrufer bindet die Instanz an den authentifizierten Quellkanal, nie an Angaben aus Tool-Argumenten. */
export class HandoffWriter {
  private host: WriteHost;
  private source: BoundSource;
  constructor(host: WriteHost, source: BoundSource) {
    this.host = host;
    const { id, kind, cwd, conversationId, chatUrl } = source;
    if (!conversationId?.trim()) fail("handoff-binding-changed");
    this.source = { id, kind, cwd, conversationId, chatUrl };
  }

  private async guard(request: HandoffPathRequest): Promise<string> {
    return checkHandoffPath(request, (await this.host.config()).policy);
  }

  /** Gemeinsame Hub-Regel für Index und Rückfall: Suffix, sichere Teile, nicht ausgeschlossen, Datei im Vault vorhanden. */
  private hubFile(path: string, hubSuffix: string, blocked: (path: string) => boolean): TFile | null {
    if (!path.endsWith(hubSuffix) || !safeRelative(path) || blocked(path)) return null;
    const file = this.host.vault.getFileByPath(path);
    return file && file.path === path ? file : null;
  }

  /** Rückfall-Hub aus der Einstellung: nur eine vorhandene Hub-Notiz im Vault, nicht ausgeschlossen. */
  private fallbackSelection(config: HandoffWriteConfig, blocked: (path: string) => boolean): { repo: string; path: string } | null {
    const path = (config.fallbackHub ?? "").trim().replace(/^[\\/]+/, "");
    if (!path || !this.hubFile(path, config.hubSuffix, blocked)) return null;
    return { repo: "", path: join(config.policy.vaultRoot, path) };
  }

  private async layout(options: HandoffTargetRequest) {
    const config = await this.host.config();
    const { policy, hubRoots, hubSuffix, dailyDir, handoffsDir } = config;
    const root = policy.vaultRoot;
    if (!hubRoots.length || !hubRoots.every(safeRelative) || !hubSuffix.endsWith(".md")) fail("handoff-setup-hubs");
    if (!safeRelative(dailyDir)) fail("handoff-setup-daily");
    if (!safeRelative(handoffsDir)) fail("handoff-setup-folder");
    const hubs: { repo: string; path: string }[] = [];
    const blocked = (path: string) => {
      if (policy.deniedRoots?.some(base => relativeInside(policy.platform, base, join(root, path)) !== null)) return true;
      return path.split("/").some((_part, index, parts) => {
        const prefix = parts.slice(0, index + 1).join("/");
        return isExcluded(policy.excluded ?? [], prefix) || isExcluded(policy.excluded ?? [], prefix + "/");
      });
    };
    const folders = hubRoots.filter(folder => !blocked(folder))
      .flatMap(folder => this.host.vault.getFolderByPath(folder)?.children ?? []);
    const indexed = folders.filter(folder => !blocked(folder.path))
      .flatMap(folder => this.host.vault.getFolderByPath(folder.path)?.children ?? []);
    for (const entry of indexed) {
      const file = entry.name.endsWith(hubSuffix) ? this.hubFile(entry.path, hubSuffix, blocked) : null;
      if (!file) continue;
      const path = join(root, file.path);
      const cached = this.host.cachedRepo(file);
      if (cached) hubs.push({ repo: expandHome(cached, config.home, policy.platform), path });
    }
    const resolver = new HandoffProjectResolver({ ...policy, gitPath: config.gitPath, projects: config.projects ?? hubs.map(hub => hub.repo),
      roots: config.roots, home: config.home });
    const project = await resolver.resolveProject(this.source.cwd);
    const matches = hubs.filter(hub => relativeInside(policy.platform, project.mainCwd, hub.repo) === "");
    if (matches.length > 1) fail("handoff-setup-project");
    // Ohne Treffer greift der Rückfall-Hub; jede Unstimmigkeit daran bleibt ein Einrichtungsfehler.
    const fallback = matches.length === 0 ? this.fallbackSelection(config, blocked) : null;
    if (matches.length === 0 && !fallback) fail("handoff-setup-project");
    const selected = matches[0] ?? fallback!;
    const path = await this.guard({ root, area: dirname(selected.path), path: selected.path, kind: "file" })
      .catch(error => { if (fallback) fail("handoff-setup-project"); throw error; });
    const fields = readFrontmatter(await readFile(path, "utf8"), this.host.parse).fields;
    // Ein veralteter Index darf keine Zuordnung freigeben. Nur den ausgewählten Hub lesen.
    if (!fallback && (!fields.repo || expandHome(fields.repo, config.home, policy.platform) !== selected.repo)) fail("handoff-setup-project");
    const name = basename(dirname(path));
    const hub = { ...selected, project: name, tag: (fields.tag || name.toLowerCase()).replace(/^#/, "").replace(/[^\p{L}\p{N}_/-]+/gu, "-") };
    const target = await resolver.resolveTarget(this.source, options);
    const daily = join(root, dailyDir);
    await this.guard({ root, path: daily, area: daily, kind: "directory" }).catch(error => {
      if (error instanceof HandoffProjectError && error.code === "path-unavailable") fail("handoff-setup-daily");
      throw error;
    });
    return { root, project: project.worktreeCwd, projectArea: join(project.worktreeCwd, "handoffs"), hub,
      vaultArea: join(dirname(hub.path), handoffsDir), daily, target };
  }

  async begin(options: HandoffTargetRequest = {}, repeat?: string) {
    const startDay = isoDay(this.host.now());
    const layout = await this.layout(options);
    const binding = hash(JSON.stringify([this.source, layout]));
    const requestId = repeat ?? randomUUID() + "." + binding;
    if (!requestId.endsWith("." + binding)) fail("handoff-binding-changed");
    const prior = this.host.transfers.get(requestId);
    if (repeat && !prior) fail("handoff-unknown-request");
    const day = prior?.startedDay ?? startDay;
    const filename = day + "-Handoff-" + hash(requestId).slice(0, 24) + ".md";
    for (const [root, area] of [[layout.project, layout.projectArea], [layout.root, layout.vaultArea]]) {
      // Vor der Neuanlage jedes Verzeichnisglied als neues Kind seiner geprüften Wurzel behandeln.
      let parent = root;
      for (const part of relative(root, area).split(sep)) {
        const path = join(parent, part);
        try { await this.guard({ root, path, kind: "directory" }); }
        catch {
          try {
            await this.guard({ root, path, kind: "new-file" });
            await mkdir(path);
          } catch (error) {
            // Eine konkurrierende Neuanlage kann bereits zwischen beiden Pfadprüfungen liegen.
            await this.guard({ root, path, kind: "directory" }).catch(() => { throw error; });
          }
          await this.guard({ root, path, kind: "directory" });
        }
        parent = path;
      }
      await this.guard({ root, area, path: join(area, filename), kind: "new-file" });
    }
    await this.guard({ root: layout.root, area: layout.daily, path: join(layout.daily, day + ".md"), kind: "new-file" });
    const result = await this.host.transfers.begin(this.source.id, requestId, day);
    if (!result.ok) fail(result.reason);
    return { requestId, day, filename, layout };
  }

  async complete(requestId: string, options: HandoffTargetRequest, draft: HandoffDraft) {
    const { day, filename, layout } = await this.begin(options, requestId);
    const { root, hub, target } = layout;
    if (!draft.nextTask.trim() || !Array.isArray(draft.daily) || draft.daily.length !== 3 ||
        !draft.daily.every(line => typeof line === "string" && line.trim() && !/[\r\n]/.test(line))) fail("handoff-invalid-draft");
    const projectPath = join(layout.projectArea, filename);
    const vaultPath = join(layout.vaultArea, filename);
    const projectGuard = (path: string) => this.guard({ root: layout.project, area: layout.projectArea, path, kind: "new-file" });
    const vaultGuard = (path: string) => this.guard({ root, area: layout.vaultArea, path, kind: "new-file" });
    const url = this.source.chatUrl;
    if (url && (!/^(?:https?:\/\/|codex:\/\/)[^\s()<>]+$/.test(url))) fail("handoff-invalid-frontmatter");
    const markdown = withChatUrl(draft.markdown, url ?? "unbekannt", this.host.parse);
    const rel = (path: string) => relative(root, path).split(sep).join("/");
    const wiki = (path: string) => "[[" + rel(path).replace(/\.md$/, "") + "]]";
    const program = providerFor(target.sourceKind)?.name ?? fail("unsupported-program");
    const original = url ? " · [Original-Chat](" + url + ")" : "";
    const dailyPath = join(layout.daily, day + ".md");
    const handoffCallout = "> [!info] Via " + program + " — " + wiki(hub.path) + original;
    const body = markdown.trimEnd();
    const marked = (body.split(/\r?\n/).includes(handoffCallout) ? body : body + "\n\n" + handoffCallout) + "\n\n<!-- glasscockpit:" + hash(requestId) + " -->\n";
    const fields = readFrontmatter(marked, this.host.parse).fields;
    if (fields.status !== "offen" || fields.naechster_auftrag !== draft.nextTask ||
        fields.source !== target.sourceKind || fields.chat_url !== (url ?? "unbekannt")) fail("handoff-invalid-frontmatter");
    if (await projectGuard(projectPath) !== await vaultGuard(vaultPath)) await publish(projectPath, marked, projectGuard);
    await publish(vaultPath, marked, vaultGuard);
    const lines = [handoffCallout, ...draft.daily.map(line => "- " + line), "- " + wiki(vaultPath)];
    const dailyGuard = () => this.guard({ root, area: layout.daily, path: dailyPath, kind: "new-file" });
    await dailyGuard();
    let file = this.host.vault.getFileByPath(rel(dailyPath));
    if (!file) {
      try { file = await this.host.vault.create(rel(await dailyGuard()), ""); }
      catch (error) { file = this.host.vault.getFileByPath(rel(await dailyGuard())); if (!file) throw error; }
    }
    const marker = "<!-- glasscockpit:" + hash(requestId) + " -->";
    await dailyGuard();
    const dayFile = file;
    const verifyFile = () => {
      if (dayFile.path !== rel(dailyPath) || this.host.vault.getFileByPath(dayFile.path) !== dayFile) fail("handoff-daily-unconfirmed");
    };
    const update = (text: string) => {
      verifyFile();
      return dailyEntry(dailyTags(text, hub.tag, this.host.parse), hub.project + " #" + hub.tag, lines, marker);
    };
    verifyFile();
    const result = await this.host.vault.process(dayFile, text => {
      const candidate = update(text);
      if (update(candidate) !== candidate) fail("handoff-daily-unconfirmed");
      return candidate;
    });
    if (update(result) !== result) fail("handoff-daily-unconfirmed");
    const ready = await this.host.transfers.ready(requestId, target.targetKind, target.targetCwd, await projectGuard(projectPath), draft.nextTask);
    if (!ready.ok) fail(ready.reason);
    return { requestId, projectPath, vaultPath, target, nextTask: draft.nextTask };
  }
}

/** Ermittelt vor jeder Nutzung die gerade eingerichteten Ordner und die Obsidian-Ausschlüsse. */
export async function handoffWriteConfig(
  vault: Pick<Vault, "configDir" | "adapter">,
  settings: Pick<import("../core/settings").CockpitSettings, "hubsDir" | "dailyDir" | "handoffsDir" | "hubSuffix">,
  policy: HandoffPathPolicy & { vaultRoot: string },
  home: string, gitPath?: string, additionalHubRoots: readonly string[] = [],
): Promise<HandoffWriteConfig> {
  const path = vault.configDir + "/app.json";
  let raw: unknown;
  try {
    if (await vault.adapter.exists(path)) {
      const config: unknown = JSON.parse(await vault.adapter.read(path));
      if (!config || typeof config !== "object" || Array.isArray(config)) fail("handoff-setup-exclusions");
      raw = (config as Record<string, unknown>).userIgnoreFilters;
    }
  } catch { fail("handoff-setup-exclusions"); }
  const filters = parseIgnoreFilters(raw);
  if (filters.errors.length) fail("handoff-setup-exclusions");
  const { hubsDir, ...directories } = settings;
  return { ...directories, home, gitPath, policy: { ...policy, excluded: [...(policy.excluded ?? []), ...filters.filters] },
    hubRoots: [hubsDir, ...additionalHubRoots].filter(Boolean) };
}
