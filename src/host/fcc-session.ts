import { fccIdeEnabled } from "../core/fcc-access";
import { fccProxyEnv } from "../core/fcc-env";
import { fccSetupReady } from "../core/fcc-setup";
import { fccBaseUrl } from "../core/fcc-status";
import { isFccKind } from "../core/providers";
import type { Platform } from "../core/platform-path";
import type { Reason } from "../core/i18n";
import type { SessionRecord } from "../core/session-model";
import type { SessionStore } from "../core/session-store";
import type { FccAccess } from "./fcc-access";
import type { FccApi } from "./fcc-api";
import type { FccServer } from "./fcc-server";

export interface FccStart {
  port: number;
  targets: string[] | null;
  ide: boolean;
  applyEnv(base: Record<string, string>): Record<string, string>;
  finish(created: boolean): Promise<void>;
}

interface FccSessionDeps {
  platform: Platform;
  store: Pick<SessionStore, "settings" | "fccReady">;
  available(): Promise<boolean>;
  server: Pick<FccServer, "acquire" | "release">;
  api: Pick<FccApi, "targets">;
  access: Pick<FccAccess, "confirm">;
  proxyToken(): Promise<string | null>;
  outdated(): Promise<boolean>;
  notice(reason: Reason): void;
}

export class FccSession {
  private readonly deps: FccSessionDeps;
  // Jede View reserviert getrennt. Nur der Versuch, der die PTY angelegt hat, bleibt Besitzer.
  private readonly owners = new Map<string, { id: string; port: number; active: boolean }>();
  private disposed = false;

  constructor(deps: FccSessionDeps) { this.deps = deps; }

  port(id: string): number | undefined {
    for (const owner of this.owners.values()) if (owner.id === id && owner.active) return owner.port;
    return undefined;
  }

  private async drop(owner: string): Promise<void> {
    const reservation = this.owners.get(owner);
    this.owners.delete(owner);
    if (reservation?.port) await this.deps.server.release(owner);
  }

  async prepare(record: SessionRecord): Promise<FccStart | null> {
    const { platform } = this.deps;
    const d = this.deps;
    if (this.disposed || !isFccKind(record.kind)) return null;
    if (platform !== "darwin") {
      d.notice(t => t["settings.fcc.windows"]);
      return null;
    }
    const owner = crypto.randomUUID();
    const reservation = { id: record.id, port: 0, active: false };
    this.owners.set(owner, reservation);
    let prepared = false;
    let failure: Reason = t => t["fcc.server"];
    try {
      const available = await this.deps.available();
      const { fccPort: port, fccAutoServer } = d.store.settings();
      if (!this.owners.has(owner)) return null;
      if (!available || !fccSetupReady(d.store, port)) {
        d.notice(t => t["fcc.notReady"]);
        return null;
      }
      reservation.port = port;
      const status = await d.server.acquire(owner, port, fccAutoServer);
      if (status.port !== port || status.state !== "running") throw Error();
      const targets = await d.api.targets(port);
      if (!this.owners.has(owner) || !await d.access.confirm(record.cwd, targets) || !this.owners.has(owner)) return null;
      const outdated = await d.outdated();
      if (this.disposed || !this.owners.has(owner)) return null;
      if (outdated) d.notice(t => t["fcc.outdated"]);
      failure = t => t["fcc.proxy"];
      let auth = await this.deps.proxyToken();
      if (!auth?.trim() || /[\r\n]/.test(auth)) throw Error();
      if (!this.owners.has(owner)) return null;
      const url = fccBaseUrl(port);
      let finished = false;
      const start: FccStart = {
        port, targets,
        get ide() { return fccIdeEnabled(d.store.settings()); },
        applyEnv: base => {
          if (!auth || !this.owners.has(owner) || !fccSetupReady(d.store, port)
            || (base.ANTHROPIC_BASE_URL && base.ANTHROPIC_BASE_URL !== url)
            || ["BEDROCK", "VERTEX", "FOUNDRY", "MANTLE"].some(name =>
              !["", "0", "false"].includes(base["CLAUDE_CODE_USE_" + name] ?? ""))) throw Error();
          const env = fccProxyEnv(base, url, auth);
          auth = null;
          return env;
        },
        finish: async created => {
          if (finished) return;
          finished = true;
          auth = null;
          if (created) reservation.active = true;
          else await this.drop(owner);
        },
      };
      prepared = true;
      return start;
    } catch {
      if (!this.disposed && this.owners.has(owner)) d.notice(failure);
      return null;
    } finally {
      if (!prepared) await this.drop(owner);
    }
  }

  async release(id: string): Promise<void> {
    await Promise.all([...this.owners].filter(([, r]) => r.id === id).map(([owner]) => this.drop(owner)));
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    await Promise.all([...this.owners.keys()].map(owner => this.drop(owner)));
  }
}
