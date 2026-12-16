import { execFile } from "node:child_process";
import { statSync } from "node:fs";
import { findFccProgram } from "../core/claude-launch";
import { fccInstallArgs, fccInstallState, type FccInstallState } from "../core/fcc-release";
import { splitPathList, type Platform } from "../core/platform-path";

/** Nur Kopiertext für den Dialog. https://docs.astral.sh/uv/getting-started/installation/ */
export const UV_INSTALL_MACOS = "curl -LsSf https://astral.sh/uv/install.sh | sh";

export type { FccInstallState };
type InstallResult = Exclude<FccInstallState, "absent"> | "missing-uv" | "failed" | "unsupported";

interface UvTransport {
  run(file: string, args: readonly string[]): Promise<number>;
  list(file: string): Promise<string | null>;
}

type InstallerDeps = {
  platform: Platform;
  exists(path: string): boolean;
} & ((UvTransport & { dirs(): Promise<string[]> }) | { environment(): Promise<Record<string, string>> });

function uvTransport(env: Record<string, string>, signal?: AbortSignal): UvTransport {
  // Der Prozessadapter selbst kennt nur diese beiden festen Aufrufe.
  const invoke = (file: string, operation: "list" | "install") => new Promise<string | null>(resolve => {
    const listing = operation === "list";
    const args = listing
      ? ["tool", "list", "--show-paths", "--show-version-specifiers", "--offline", "--color", "never"]
      : fccInstallArgs();
    execFile(file, args, {
      env, shell: false, windowsHide: true, encoding: "utf8", timeout: listing ? 10000 : 0, signal,
    }, (error, stdout, stderr) => {
      // uv kann beschädigte Installationen trotz Exit 0 mit einer Warnung überspringen.
      if (error || (listing && stderr.trim() && stderr.trim() !== "No tools installed")) resolve(null);
      else resolve(listing ? stdout : "");
    });
  });
  return {
    list: file => invoke(file, "list"),
    run: async file => (await invoke(file, "install")) === null ? 1 : 0,
  };
}

interface ResolvedUv {
  file: string;
  transport: UvTransport;
  binary(name: string): string | null;
}

// Die Liste nennt auch nach einem Austausch den alten Installationspfad.
// stat folgt den von uv angelegten Symlinks und erkennt auch Hardlinks.
function sameFile(path: string, entrypoint: string): boolean {
  const file = statSync(path, { bigint: true });
  const target = statSync(entrypoint, { bigint: true });
  return file.isFile() && file.dev === target.dev && file.ino === target.ino;
}

export class FccInstaller {
  private readonly deps: InstallerDeps;
  private pending?: { result: Promise<InstallResult>; controller: AbortController; users: number };

  constructor(deps: InstallerDeps) {
    this.deps = deps;
  }

  private async resolve(signal?: AbortSignal): Promise<ResolvedUv | null> {
    const deps = this.deps;
    if (deps.platform !== "darwin") return null;
    let dirs: string[];
    let transport: UvTransport;
    if ("environment" in deps) {
      const env = await deps.environment();
      dirs = splitPathList(deps.platform, env.PATH);
      transport = uvTransport(env, signal);
    } else {
      dirs = await deps.dirs();
      transport = deps;
    }
    const binary = (name: string) => findFccProgram(name, dirs, path => deps.exists(path));
    const file = binary("uv");
    return file ? { file, transport, binary } : null;
  }

  async findUv(): Promise<string | null> {
    try { return (await this.resolve())?.file ?? null; }
    catch { return null; }
  }

  private async state(uv: ResolvedUv): Promise<FccInstallState> {
    let output: string | null;
    try { output = await uv.transport.list(uv.file); }
    catch { output = null; }
    if (output === null) return "unreadable";
    let server: string | null, codex: string | null;
    try {
      server = uv.binary("fcc-server");
      codex = uv.binary("fcc-codex");
    } catch {
      // Ohne verlässliche Pfade ist auch bei leerer Liste keine Neuinstallation sicher.
      return fccInstallState(output, null, null, sameFile) === "unreadable" ? "unreadable" : "conflict";
    }
    return fccInstallState(output, server, codex, sameFile);
  }

  /** Eine abweichende vorhandene Installation ("conflict") wird nie automatisch ersetzt. */
  async installState(): Promise<FccInstallState> {
    try {
      const uv = await this.resolve();
      return uv ? this.state(uv) : "absent";
    } catch { return "unreadable"; }
  }

  /** Ein Launcher teilt diesen Vorgang über alle geöffneten Einrichtungsdialoge. */
  async install(signal?: AbortSignal): Promise<InstallResult> {
    if (signal?.aborted) return "failed";
    if (!this.pending) {
      const controller = new AbortController();
      const result = this.installOnce(controller.signal).finally(() => { this.pending = undefined; });
      this.pending = { result, controller, users: 0 };
    }
    const pending = this.pending;
    pending.users++;
    // Ein einzelner Dialog darf den Lauf der übrigen Dialoge nicht abbrechen.
    const cancel = () => { if (--pending.users === 0) pending.controller.abort(); };
    signal?.addEventListener("abort", cancel, { once: true });
    try { return await pending.result; }
    finally { signal?.removeEventListener("abort", cancel); }
  }

  private async installOnce(signal: AbortSignal): Promise<InstallResult> {
    if (this.deps.platform !== "darwin") return "unsupported";
    try {
      const uv = await this.resolve(signal);
      if (!uv) return "missing-uv";
      if (signal.aborted) return "failed";
      const state = await this.state(uv);
      if (signal.aborted) return "failed";
      if (state !== "absent") return state;
      if (await uv.transport.run(uv.file, fccInstallArgs()) !== 0 || signal.aborted) return "failed";
      const verified = await this.state(uv);
      return verified === "absent" ? "failed" : verified;
    } catch { return "failed"; }
  }
}
