import { constants } from "node:fs";
import { lstat, open, readdir, type FileHandle } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { applyCodexEvent } from "../core/codex-usage";
import { CODEX_SEARCH_RETRY_MS } from "../core/constants";
import { emptyStatus, type ProviderStatus } from "../core/provider-status";
import { isUuid } from "../core/session-model";

interface Rollout {
  path: string;
  dev: number;
  ino: number;
  offset: number;
  fragments: Buffer[];
  status: ProviderStatus;
}

interface Entry {
  retryAt: number;
  file?: Rollout;
  pending?: Promise<ProviderStatus>;
}

/** Erst die vollständige Suche belegt die Eindeutigkeit. Verzeichnislinks auslassen. */
async function findRollout(root: string, id: string, active: () => boolean): Promise<string | null> {
  const dirs = [root];
  let match: string | null = null;
  while (dirs.length) {
    if (!active()) return null;
    const dir = dirs.pop()!;
    if (!(await lstat(dir)).isDirectory()) continue;
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) dirs.push(join(dir, entry.name));
      if (!entry.isFile() || !entry.name.startsWith("rollout-") ||
          !entry.name.endsWith(`-${id}.jsonl`)) continue;
      if (match) return null;
      match = join(dir, entry.name);
    }
  }
  return match;
}

/** Auch ein gemerkter Zwischenordner kann inzwischen ein Link sein. */
async function openRollout(root: string, path: string): Promise<FileHandle | null> {
  const dirs: string[] = [];
  for (let dir = dirname(path); dir !== root; dir = dirname(dir)) dirs.push(dir);
  dirs.push(root);
  for (const dir of dirs.reverse()) if (!(await lstat(dir)).isDirectory()) return null;
  if (!(await lstat(path)).isFile()) return null;
  return open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
}

const utf8 = new TextDecoder("utf-8", { fatal: true });

function consume(file: Rollout, bytes: Buffer): void {
  let start = 0;
  for (let end = bytes.indexOf(10); end !== -1; end = bytes.indexOf(10, start)) {
    const tail = bytes.subarray(start, end);
    const line = file.fragments.length ? Buffer.concat([...file.fragments, tail]) : tail;
    file.fragments = [];
    start = end + 1;
    let event: unknown;
    try {
      event = JSON.parse(utf8.decode(line));
    } catch {
      // Fehlerhafte JSONL-Zeile überspringen, ohne Inhalte zu protokollieren.
      continue;
    }
    file.status = applyCodexEvent(file.status, event);
  }
  // Nur die offene Zeile kopieren. Der Lesepuffer wird gleich wiederverwendet.
  if (start < bytes.length) file.fragments.push(Buffer.from(bytes.subarray(start)));
}

async function readChanges(
  handle: FileHandle, path: string, id: string, entry: Entry, active: () => boolean,
): Promise<ProviderStatus | null> {
  const stat = await handle.stat();
  if (!stat.isFile()) return null;
  const { dev, ino, size } = stat;
  let file = entry.file;
  if (!file || file.dev !== dev || file.ino !== ino || size < file.offset) {
    file = { path, dev, ino, offset: 0, fragments: [], status: emptyStatus(id) };
    entry.file = file;
  }
  if (file.offset === size) return file.status;
  const buffer = Buffer.allocUnsafe(Math.min(64 * 1024, size - file.offset));
  while (file.offset < size && active()) {
    const length = Math.min(buffer.length, size - file.offset);
    const { bytesRead } = await handle.read(buffer, 0, length, file.offset);
    if (!bytesRead) return null;
    consume(file, buffer.subarray(0, bytesRead));
    file.offset += bytesRead;
  }
  return file.status;
}

export class CodexUsageReader {
  private readonly root: string;
  private readonly entries = new Map<string, Entry>();
  private disposed = false;

  constructor(root: string) {
    this.root = resolve(root);
  }

  read(id: string | null): Promise<ProviderStatus> {
    if (this.disposed || !isUuid(id)) return Promise.resolve(emptyStatus(id));
    const entry: Entry = this.entries.get(id) ?? { retryAt: 0 };
    if (entry.pending) return entry.pending;
    if (Date.now() < entry.retryAt) return Promise.resolve(emptyStatus(id));
    this.entries.set(id, entry);
    entry.pending = this.update(id, entry).then(status => {
      entry.pending = undefined;
      return this.entries.get(id) === entry ? status : emptyStatus(id);
    });
    return entry.pending;
  }

  private async update(id: string, entry: Entry): Promise<ProviderStatus> {
    const active = () => this.entries.get(id) === entry;
    let handle: FileHandle | null = null;
    try {
      const path = entry.file?.path ?? await findRollout(this.root, id, active);
      if (path && active()) {
        handle = await openRollout(this.root, path);
        const status = handle && await readChanges(handle, path, id, entry, active);
        if (status) return status;
      }
    } catch {
      // Bei einem nicht mehr lesbaren Rollout keine alte Messung ausliefern.
    } finally {
      await handle?.close().catch(() => undefined);
    }
    entry.file = undefined;
    entry.retryAt = Date.now() + CODEX_SEARCH_RETRY_MS;
    return emptyStatus(id);
  }

  forget(id: string): void {
    this.entries.delete(id);
  }

  dispose(): void {
    this.disposed = true;
    this.entries.clear();
  }
}
