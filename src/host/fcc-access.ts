import { realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { fccIdeEnabled, fccWarnings } from "../core/fcc-access";
import type { Reason } from "../core/i18n";
import type { SessionStore } from "../core/session-store";

export interface FccQuestion {
  title: Reason;
  message: Reason;
  action: Reason;
}

interface FccAccessDeps {
  store: Pick<SessionStore, "fccFolderConfirmed" | "confirmFccFolder" | "settings">;
  vaultBase: () => string | null;
  home: string;
  realpath?: (path: string) => Promise<string>;
  ask: (question: FccQuestion) => Promise<boolean>;
}

export class FccAccess {
  private readonly deps: FccAccessDeps;
  private readonly pending = new Map<string, Promise<boolean>>();

  constructor(deps: FccAccessDeps) {
    this.deps = deps;
  }

  /** Die Empfänger kommen für jeden Start frisch aus FccApi.targets(port). */
  async confirm(cwd: string, targets: readonly string[] | null): Promise<boolean> {
    const { store, home, vaultBase, ask } = this.deps;
    const { path, vaultPath, homePath, resolved } = await resolveStartFolder(cwd, vaultBase(), home, this.deps.realpath);
    const { folder, unknownTarget } = fccWarnings(
      path, vaultPath, homePath, resolved && store.fccFolderConfirmed(path), targets,
    );
    if (!folder && !unknownTarget) return true;
    const recipients = targets?.join(", ");
    const message: Reason = t => [
      t["fcc.access.folder"](path),
      ...(!resolved ? [t["fcc.access.unresolved"]] : []),
      recipients ? t["fcc.access.targets"](recipients) : t["fcc.access.unknown"],
      t[fccIdeEnabled(store.settings()) ? "fcc.access.ideOn" : "fcc.access.ideOff"],
    ].join("\n\n");

    if (folder) {
      // Nur gleichlautende Ordnerfragen teilen. Die zweite Zustimmung gehört immer zum einzelnen Start.
      const key = JSON.stringify([path, resolved, recipients]);
      let decision = this.pending.get(key);
      if (!decision) {
        decision = ask({
          title: t => t[folder === "vault" ? "fcc.access.vault" : "fcc.access.home"],
          message, action: t => t["fcc.access.allow"],
        }).finally(() => this.pending.delete(key));
        this.pending.set(key, decision);
      }
      if (!await decision) return false;
    }
    if (unknownTarget && !await ask({
      title: t => t["fcc.targetUnknown"], message, action: t => t["fcc.access.once"],
    })) return false;
    if (folder && resolved) store.confirmFccFolder(path);
    return true;
  }
}

/** Hilfe und FCC vergleichen dieselben Pfade, auch bei einseitigen realpath-Fehlern. */
export async function resolveStartFolder(
  cwd: string, vault: string | null, home: string, canonical: (path: string) => Promise<string> = realpath,
) {
  const folder = async (path: string) => {
    const absolute = resolve(path);
    try {
      return { path: await canonical(path), absolute, resolved: true };
    } catch {
      return { path: absolute, absolute, resolved: false };
    }
  };
  const [dir, vaultDir, homeDir] = await Promise.all([folder(cwd), vault ? folder(vault) : null, folder(home)]);
  const root = (other: typeof dir) =>
    (!dir.resolved || !other.resolved) && dir.absolute === other.absolute ? dir.path : other.path;
  const vaultPath = vaultDir && root(vaultDir);
  const homePath = root(homeDir);
  const resolved = dir.resolved && (dir.path !== vaultPath || vaultDir?.resolved === true)
    && (dir.path !== homePath || homeDir.resolved);
  return { path: dir.path, vaultPath, homePath, resolved };
}
