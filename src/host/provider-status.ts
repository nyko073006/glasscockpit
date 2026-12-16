import { lstat, realpath, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { codexStatusAt } from "../core/codex-usage";
import { claudeStatus, emptyStatus, outdatedStatusline, statuslineVersion, type ProviderStatus } from "../core/provider-status";
import { providerFor, type Provider } from "../core/providers";
import { parseSessionFile } from "../core/session-file";
import { conversationId, isUuid, type SessionRecord } from "../core/session-model";
import { parseUsageSnapshot } from "../core/usage";
import { CodexUsageReader } from "./codex-usage";
import { readOptionalTextFile, readSnapshotFile } from "./usage-fs";

/** Nur die angeforderte Sitzung lesen. Ohne Usage-Pfad bleibt das Claude-Konto unberührt. */
export async function readClaudeStatus(
  id: string | null, sessionDir: string, usagePath: string | null, nowMs: number,
): Promise<ProviderStatus> {
  const [file, snapshot] = await Promise.all([
    isUuid(id) ? readOptionalTextFile(join(sessionDir, id + ".json")) : null,
    usagePath === null ? null : readSnapshotFile(usagePath),
  ]);
  const session = file?.kind === "ok" ? parseSessionFile(file.text) : null;
  const usage = snapshot?.kind === "ok" ? parseUsageSnapshot(snapshot.text) : null;
  const status = claudeStatus(id, session, usage, nowMs);
  if (snapshot?.kind === "error" || (snapshot?.kind === "ok" && !usage)) status.limitState = "error";
  return status;
}

declare const GLASSCOCKPIT_STATUS_SCRIPT: string;

async function installedStatusline(path: string) {
  try {
    const target = await realpath(path);
    if (!(await lstat(target)).isFile()) return null;
    const script = await readOptionalTextFile(target);
    return script.kind === "ok" ? { target, text: script.text } : null;
  } catch {
    return null;
  }
}

export async function statuslineNeedsUpdate(path: string, enabled = true): Promise<boolean> {
  if (!enabled) return false;
  const script = await installedStatusline(path);
  return script !== null && outdatedStatusline(script.text);
}

/** Nur nach Bestätigung. Kein neues Profil anlegen und keine eigenen Anpassungen verlieren. */
export async function updateStatusline(path: string, bundled = GLASSCOCKPIT_STATUS_SCRIPT): Promise<boolean> {
  const previous = await installedStatusline(path);
  if (!previous || !outdatedStatusline(previous.text)) return false;
  if (statuslineVersion(bundled) === null || outdatedStatusline(bundled)) throw Error();
  const name = previous.target + "." + crypto.randomUUID();
  await writeFile(name + ".bak", previous.text, { flag: "wx", mode: 0o600 });
  const tmp = name + ".tmp";
  try {
    await writeFile(tmp, bundled, { flag: "wx", mode: 0o755 });
    const current = await installedStatusline(path);
    if (!current) return false;
    if (current.target !== previous.target || current.text !== previous.text) throw Error();
    await rename(tmp, previous.target);
    return true;
  } finally {
    await rm(tmp, { force: true });
  }
}

interface StatusDeps {
  observed?(tab: string, status: ProviderStatus, nowMs: number): void;
  outdated?: () => Promise<boolean>;
  fcc?: {
    sessionDir: string;
    port(id: string): number | undefined;
    api: Pick<import("./fcc-api").FccApi, "check" | "targets">;
  };
  sessionDir: string;
  usagePath: string | null;
  codexRoot: string;
  record(id: string): SessionRecord | null;
}

export class ProviderStatusSource {
  private readonly deps: StatusDeps;
  private readonly codex: CodexUsageReader;
  // Das Bindungsobjekt ist die Generation. Auch A → B → A erzeugt ein neues Objekt.
  private readonly bindings = new Map<string, {
    source: Provider["status"]; id: string; pending?: Promise<ProviderStatus>;
  }>();
  private readonly views = new Map<string, number>();
  private disposed = false;

  constructor(deps: StatusDeps) {
    this.deps = deps;
    this.codex = new CodexUsageReader(deps.codexRoot);
  }

  /** Eine Bindung je Sitzung, auch bei mehreren Views. Ein Wiederöffnen startet frisch. */
  retain({ id }: SessionRecord): () => void {
    this.views.set(id, (this.views.get(id) ?? 0) + 1);
    return () => {
      const remaining = (this.views.get(id) ?? 0) - 1;
      if (remaining > 0) this.views.set(id, remaining);
      else {
        this.views.delete(id);
        this.release(id);
      }
    };
  }

  async read(record: SessionRecord, nowMs: number): Promise<ProviderStatus> {
    const tab = record.id;
    const id = conversationId(record);
    const source = providerFor(record.kind)?.status;
    const current = () => {
      const live = this.deps.record(tab);
      return live?.id === tab && providerFor(live.kind)?.status === source && conversationId(live) === id;
    };
    if (this.disposed || !current()) return emptyStatus(null);
    let binding = this.bindings.get(tab);
    if (binding && (binding.id !== id || binding.source !== source)) {
      this.release(tab);
      binding = undefined;
    }
    if (!source || !id) return emptyStatus(null);
    if (!binding) {
      binding = { source, id };
      this.bindings.set(tab, binding);
    }
    // Splits der Sitzung teilen auch bei Claude denselben laufenden Dateizugriff.
    const pending = binding.pending ??= source === "codex-rollout"
      ? this.codex.read(id).then(status => codexStatusAt(status, nowMs))
      : this.readFiles(tab, id, source, nowMs);
    try {
      const status = await pending;
      if (this.bindings.get(tab) !== binding || status.conversationId !== id || !current()) return emptyStatus(null);
      this.deps.observed?.(tab, status, nowMs);
      return status;
    } catch (error) {
      if (this.bindings.get(tab) === binding && current()) this.deps.observed?.(tab, emptyStatus(id), nowMs);
      throw error;
    } finally {
      if (binding.pending === pending) binding.pending = undefined;
    }
  }

  private async readFiles(tab: string, id: string, source: Provider["status"], nowMs: number): Promise<ProviderStatus> {
    const { fcc, sessionDir, usagePath, outdated } = this.deps;
    const isFcc = source === "fcc-files";
    const port = isFcc ? fcc?.port(tab) : undefined;
    const [status, old, check, targets] = await Promise.all([
      isFcc ? (fcc ? readClaudeStatus(id, fcc.sessionDir, null, nowMs) : emptyStatus(id))
        : readClaudeStatus(id, sessionDir, usagePath, nowMs),
      outdated?.(),
      port && fcc ? fcc.api.check(port) : null,
      port && fcc ? fcc.api.targets(port) : null,
    ]);
    if (old) status.outdatedScript = true;
    if (isFcc) {
      if (check?.kind === "running" && check.status.port === port && fcc?.port(tab) === port) {
        status.targets = targets;
        status.windows = check.status.windows;
        status.limitState = status.windows.length ? "available" : "unreported";
      } else status.limitState = "error";
    }
    return status;
  }

  private release(tab: string): void {
    const old = this.bindings.get(tab);
    this.bindings.delete(tab);
    if (old?.source !== "codex-rollout") return;
    for (const other of this.bindings.values()) {
      if (other.source === old.source && other.id === old.id) return;
    }
    this.codex.forget(old.id);
  }

  forget(record: SessionRecord): void {
    this.release(record.id);
  }

  dispose(): void {
    this.disposed = true;
    this.views.clear();
    this.bindings.clear();
    this.codex.dispose();
  }
}
