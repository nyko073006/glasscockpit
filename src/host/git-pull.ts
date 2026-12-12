import { execFile } from "child_process";
import { existsSync, statfsSync } from "fs";
import { join } from "path";
import {
  CLOUD_BRCTL, CLOUD_DOWNLOAD_TIMEOUT_MS, CLOUD_FIND, CLOUD_SCAN_MAX_BUFFER, CLOUD_SCAN_TIMEOUT_MS, GIT_PULL_TIMEOUT_MS,
} from "../core/constants";
import { type CloudRetryDeps, type ExecOutcome, parseFindOutcome, retryAfterCloudFailure, shouldDiagnose } from "../core/cloud-retry";
import { type Platform, withPathDirs } from "../core/platform-path";
import { isUnset } from "../core/unset";
import { type PullResult, PullState, pullDue, pullResultFromExec } from "../core/pull-state";

/** `git pull --ff-only` im Ordner. Wirft nie, alles kommt als Ergebnis. Kein Passwort-Prompt (hinge bis zum Timeout). */
export function runGitPull(dir: string, env: Record<string, string>): Promise<PullResult> {
  return new Promise((resolve) => {
    try {
      execFile(
        "git",
        ["pull", "--ff-only"],
        { cwd: dir, timeout: GIT_PULL_TIMEOUT_MS, env: { ...env, GIT_TERMINAL_PROMPT: "0" }, windowsHide: true },
        (err, _stdout, stderr) => resolve(pullResultFromExec(err, String(stderr ?? ""))),
      );
    } catch (fehler) {
      resolve({ ok: false, stderr: fehler instanceof Error ? fehler.message : String(fehler) });
    }
  });
}

function scanCloudFiles(dir: string): ReturnType<CloudRetryDeps["scan"]> {
  return new Promise<ExecOutcome>((resolve) => {
    try {
      execFile(
        CLOUD_FIND, [dir + "/", "-flags", "+dataless", "-print0"],
        { timeout: CLOUD_SCAN_TIMEOUT_MS, maxBuffer: CLOUD_SCAN_MAX_BUFFER, windowsHide: true, encoding: "utf8" },
        (err, stdout, stderr) => {
          const outcome: ExecOutcome = { stdout, stderr, exitCode: 0 };
          if (err) {
            outcome.exitCode = typeof err.code === "number" ? err.code : null;
            if (err.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") outcome.failed = "maxBuffer";
            else if (err.killed || err.signal) outcome.failed = "timeout";
            else if (outcome.exitCode === null) outcome.failed = "spawn";
          }
          resolve(outcome);
        },
      );
    } catch {
      resolve({ stdout: "", stderr: "", exitCode: null, failed: "spawn" });
    }
  }).then(parseFindOutcome);
}

function downloadCloudFile(path: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      execFile(CLOUD_BRCTL, ["download", path], { timeout: CLOUD_DOWNLOAD_TIMEOUT_MS, windowsHide: true },
        (err) => resolve(!err));
    } catch {
      resolve(false);
    }
  });
}

function freeBytes(dir: string): number | null {
  try {
    const { bavail, bsize } = statfsSync(dir);
    return bavail * bsize;
  } catch {
    return null;
  }
}

export interface PullDeps {
  /** Vault-Basispfad, null wenn nicht ermittelbar. */
  vaultBase: () => string | null;
  /** Wirksame Einstellungen, bei jeder Nutzung frisch. */
  settings: () => { briefingsDir: string; pullIntervalMin: number; cloudRetryWaitSec: number };
  /** PATH-Ordner der Login-Shell (vom Launcher, nicht neu gelesen). */
  pathDirs: () => Promise<string[]>;
  /** Plattform für den PATH der Git-Aufrufe (Abend 41, ab Abend 43 Pflicht). */
  platform: Platform;
  now: () => number;
  pull?: typeof runGitPull;
  cloud?: Partial<Omit<CloudRetryDeps, "pull">> & { exists?: (p: string) => boolean };
  /** Nach jedem Pull-Lauf (Knopf, Öffnen, Takt), auch wenn der Pull ausfällt: hier hängt die Repo-Ampel (Abend 18), kein zweiter Takt. */
  afterPull?: () => void;
}

/**
 * Pull-Zustand und Takt, eine Instanz im Plugin für alle Dashboards. Pull beim Öffnen, im Takt (nur bei
 * mindestens einem offenen Dashboard) und per Knopf. Löst kein Neuladen aus: das kommt über die Vault-Events.
 */
export class PullController {
  readonly state = new PullState();
  private readonly deps: PullDeps;
  private open = 0;
  private lastAttempt: number | null = null;

  constructor(deps: PullDeps) {
    this.deps = deps;
  }

  dashboardOpened(): void {
    this.open++;
    void this.pullNow();
  }

  dashboardClosed(): void {
    this.open = Math.max(0, this.open - 1);
  }

  /** Ist mindestens ein Dashboard offen? Wer nur dann arbeiten soll (Feed-Aktualisierung), fragt hier. */
  hasDashboard(): boolean {
    return this.open > 0;
  }

  /** Vom Plugin-Timer aufgerufen; die Einstellung wird hier frisch gelesen. */
  tick(): void {
    if (this.open === 0) return;
    if (pullDue(this.lastAttempt, this.deps.now(), this.deps.settings().pullIntervalMin)) void this.pullNow();
  }

  async pullNow(): Promise<void> {
    if (!this.state.tryStart(this.deps.now())) return;
    this.lastAttempt = this.deps.now();
    try {
      const base = this.deps.vaultBase();
      if (base === null) {
        this.state.finish({ ok: false, stderr: "", noVault: true }, this.deps.now());
        return;
      }
      const briefingsDir = this.deps.settings().briefingsDir;
      // Nicht eingerichtet: join(base, "") wäre der Vault selbst, der würde gepullt.
      if (isUnset(briefingsDir)) {
        this.state.setUnset(this.deps.now());
        return;
      }
      const dir = join(base, briefingsDir);
      // .git ist im Klon ein Ordner, in Worktrees und Submodulen eine Datei: beides zählt.
      if (!existsSync(join(dir, ".git"))) {
        this.state.setNoRepo(this.deps.now());
        return;
      }
      const dirs = await this.deps.pathDirs();
      const env = withPathDirs(process.env, dirs, this.deps.platform);
      const run = this.deps.pull ?? runGitPull;
      const pull = () => run(dir, env);
      let result = await pull();
      if (shouldDiagnose(result) && this.deps.platform === "darwin") {
        const sec = this.deps.settings().cloudRetryWaitSec;
        const { exists = existsSync, ...cloud } = this.deps.cloud ?? {};
        if (sec > 0 && exists(CLOUD_FIND) && exists(CLOUD_BRCTL)) {
          result = await retryAfterCloudFailure(result, sec * 1000, {
            scan: () => scanCloudFiles(dir),
            download: downloadCloudFile,
            freeBytes: () => freeBytes(dir),
            sleep: (ms) => new Promise(resolve => window.setTimeout(resolve, ms)),
            now: () => performance.now(),
            warn: (msg) => console.warn(`Glasscockpit: ${msg}`),
            ...cloud,
            pull,
          });
        }
      }
      this.state.finish(result, this.deps.now());
    } catch (fehler) {
      this.state.finish({ ok: false, stderr: fehler instanceof Error ? fehler.message : String(fehler) }, this.deps.now());
    } finally {
      try {
        this.deps.afterPull?.();
      } catch (fehler) {
        console.warn("Glasscockpit: Nachlauf des Pulls gescheitert", fehler);
      }
    }
  }
}
