import type { PullResult } from "./pull-state";

export interface ExecOutcome {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  failed?: "timeout" | "maxBuffer" | "spawn";
}
export type ScanResult = { ok: true; paths: string[] } | { ok: false; reason: string };

export function parseFindOutcome(o: ExecOutcome): ScanResult {
  if (o.failed !== undefined) return { ok: false, reason: o.failed };
  if (o.exitCode !== 0) {
    const lines = o.stderr.split(/\r?\n/).filter(line => line.trim() !== "");
    if (lines.length === 0 || !lines.every(line => line.endsWith(": Permission denied"))) {
      return { ok: false, reason: lines[0] ?? `exit ${o.exitCode}` };
    }
  }
  return { ok: true, paths: o.stdout.split("\0").filter(path => path !== "") };
}

export interface CloudRetryDeps {
  scan: () => Promise<ScanResult>;
  download: (path: string) => Promise<boolean>;
  pull: () => Promise<PullResult>;
  freeBytes: () => number | null;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  warn: (msg: string) => void;
}

export const CLOUD_POLL_MS = 500;
export const CLOUD_PARALLEL = 4;

export function shouldDiagnose(r: PullResult): boolean {
  return !r.ok && !r.notFound && !r.timedOut && !r.noVault;
}

export async function retryAfterCloudFailure(first: PullResult, waitMs: number, deps: CloudRetryDeps): Promise<PullResult> {
  async function scan(): Promise<ScanResult> {
    let result: ScanResult;
    try {
      result = await deps.scan();
    } catch (error) {
      result = { ok: false, reason: error instanceof Error ? error.message : String(error) };
    }
    if (!result.ok) deps.warn(result.reason);
    return result;
  }

  const initial = await scan();
  if (!initial.ok || initial.paths.length === 0) return first;

  const deadline = deps.now() + waitMs;
  const pending = initial.paths.values();
  let downloadAccepted = false;
  async function downloadNextPaths(): Promise<void> {
    for (const path of pending) {
      if (deps.now() >= deadline) return;
      try {
        if (await deps.download(path)) downloadAccepted = true;
      } catch {
        // Ein fehlgeschlagener Download lässt die übrigen Pfade weiterlaufen.
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(initial.paths.length, CLOUD_PARALLEL) }, downloadNextPaths));

  if (downloadAccepted) {
    const maxRounds = Math.ceil(waitMs / CLOUD_POLL_MS);
    for (let round = 0; round < maxRounds; round++) {
      const remainingMs = deadline - deps.now();
      if (remainingMs <= 0) break;
      await deps.sleep(Math.min(CLOUD_POLL_MS, remainingMs));
      const remaining = await scan();
      if (!remaining.ok || remaining.paths.length === 0) break;
    }
  }

  const second = await deps.pull();
  if (second.ok) return second;
  const last = await scan();
  if (!last.ok || last.paths.length === 0) return second;
  return { ...second, cloud: { count: last.paths.length, freeBytes: deps.freeBytes() } };
}
