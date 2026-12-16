import { spawn } from "node:child_process";
import { basename, isAbsolute } from "node:path";
import { FCC_START_POLL_MS, FCC_START_TIMEOUT_MS } from "../core/constants";
import { validFccPort, type FccCheck, type FccStatus } from "../core/fcc-status";
import { escalateKill, type KillHandle } from "../core/kill-escalation";
import type { Platform } from "../core/platform-path";
import type { TimerApi } from "../core/view-tracker";

export interface OwnedFccProcess {
  pid: number;
  alive(): boolean;
  stop(): Promise<void>;
  exited: Promise<void>;
}

export interface FccServerDeps {
  check(port: number): Promise<FccCheck>;
  spawn: (port: number) => Promise<OwnedFccProcess>;
  timers: TimerApi;
  now(): number;
}

const unavailable = () => new Error("unavailable");

/** Der Pin nimmt HOST und PORT aus der Umgebung. --auto-started schaltet nur die Konsolenausgabe ab. */
export async function spawnFccServer(platform: Platform, file: string | null, port: number, env: NodeJS.ProcessEnv): Promise<OwnedFccProcess> {
  if (platform !== "darwin" || !validFccPort(port) || !file || !isAbsolute(file) || basename(file) !== "fcc-server") {
    throw unavailable();
  }
  const child = spawn(file, ["--auto-started"], {
    shell: false, windowsHide: true, stdio: "ignore",
    env: { ...env, HOST: "127.0.0.1", PORT: String(port), FCC_OPEN_BROWSER: "false" },
  });
  let ended = false;
  let stopping: KillHandle | undefined;
  const exited = new Promise<void>(resolve => {
    child.once("exit", () => {
      ended = true;
      stopping?.processExited();
      resolve();
    });
  });
  // Ein Fehler beim Signalisieren ist kein Exit. Nur das exit-Ereignis bestätigt das Ende.
  await new Promise<void>((resolve, reject) => {
    child.on("error", () => reject(unavailable()));
    child.once("spawn", resolve);
  });
  if (child.pid === undefined) throw unavailable();
  const alive = () => !ended && child.exitCode === null && child.signalCode === null;
  return {
    pid: child.pid, alive, exited,
    async stop() {
      stopping ??= escalateKill({
        isAlive: alive,
        // Der Server erwartet zum geordneten Beenden SIGTERM, die PTY dagegen SIGHUP.
        send: signal => {
          try { child.kill(signal === "SIGHUP" ? "SIGTERM" : signal); }
          catch { /* Auch bei einem Signalfehler auf den tatsächlichen Exit warten. */ }
        },
        set: (callback, ms) => window.setTimeout(callback, ms),
        clear: timer => window.clearTimeout(timer as number),
      });
      await exited;
    },
  };
}

interface Reservation {
  pendingStarts: number;
}

interface PortState {
  port: number;
  owners: Map<string, Reservation>;
  pending?: Promise<FccStatus>;
  child?: OwnedFccProcess;
  stopping?: Promise<void>;
  closing?: Promise<void>;
}

export class FccServer {
  private readonly deps: FccServerDeps;
  private readonly ports = new Map<number, PortState>();
  private disposed = false;

  constructor(deps: FccServerDeps) {
    this.deps = deps;
  }

  private ownerPort(owner: string): PortState | undefined {
    for (const state of this.ports.values()) if (state.owners.has(owner)) return state;
    return undefined;
  }

  async acquire(owner: string, port: number, allowStart: boolean): Promise<FccStatus> {
    if (this.disposed || !validFccPort(port)) throw unavailable();
    const current = this.ownerPort(owner) ?? this.ports.get(port);
    // Ein neuer Start darf den auslaufenden Prozess nicht als externen Server übernehmen.
    const state: PortState = current && !current.closing ? current : { port, owners: new Map(), stopping: current?.closing };
    this.ports.set(state.port, state);
    const existing = state.owners.get(owner);
    const reservation = existing ?? { pendingStarts: 0 };
    // Eine Starterlaubnis gilt nur für die aktuelle Anfrage, auch wenn der Tab länger offen bleibt.
    if (allowStart) reservation.pendingStarts++;
    state.owners.set(owner, reservation);
    state.pending ??= this.ensure(state).finally(() => { state.pending = undefined; });
    try {
      const status = await state.pending;
      if (state.owners.get(owner) !== reservation) throw unavailable();
      return status;
    } catch {
      // Ein überholter Start darf keine spätere Reservierung derselben Kennung freigeben.
      if (!existing && state.owners.get(owner) === reservation) void this.release(owner);
      throw unavailable();
    } finally {
      if (allowStart) reservation.pendingStarts--;
    }
  }

  private async bounded<T>(work: Promise<T>): Promise<T> {
    const { timers } = this.deps;
    let timer: unknown;
    const timeout = new Promise<never>((_, reject) => {
      timer = timers.set(() => reject(unavailable()), FCC_START_TIMEOUT_MS);
    });
    try { return await Promise.race([work, timeout]); }
    finally { timers.clear(timer); }
  }

  private async ensure(state: PortState): Promise<FccStatus> {
    if (state.stopping) {
      await this.bounded(state.stopping);
      state.stopping = undefined;
    }
    if (!state.owners.size) throw unavailable();
    const result = await this.deps.check(state.port);
    if (result.kind === "running") return result.status;
    if (result.kind !== "absent" || state.child?.alive() ||
        ![...state.owners.values()].some(owner => owner.pendingStarts > 0)) throw unavailable();

    const child = await this.deps.spawn(state.port);
    state.child = child;
    void child.exited.then(() => {
      if (state.child === child) state.child = undefined;
    });
    try {
      return await this.ready(state, child);
    } catch {
      this.stopOwned(state);
      throw unavailable();
    }
  }

  private async ready(state: PortState, child: OwnedFccProcess): Promise<FccStatus> {
    const deadline = this.deps.now() + FCC_START_TIMEOUT_MS;
    const active = () => state.owners.size && state.child === child && child.alive() && this.deps.now() < deadline;
    // Auch eine kurz vor Fristende begonnene HTTP-Prüfung darf die Frist nicht verlängern.
    let pause: unknown;
    const poll = async () => {
      while (active()) {
        const result = await this.deps.check(state.port);
        if (!active()) break;
        if (result.kind === "running") return result.status;
        if (result.kind === "foreign" || result.kind === "stopping") break;
        await new Promise<void>(resolve => {
          pause = this.deps.timers.set(resolve, Math.min(FCC_START_POLL_MS, deadline - this.deps.now()));
        });
      }
      throw unavailable();
    };
    try {
      return await this.bounded(Promise.race([poll(), child.exited.then(() => { throw unavailable(); })]));
    } finally {
      if (pause !== undefined) this.deps.timers.clear(pause);
    }
  }

  async release(owner: string): Promise<void> {
    const state = this.ownerPort(owner);
    if (!state) return;
    state.owners.delete(owner);
    if (!state.owners.size) await this.close(state);
  }

  private stopOwned(state: PortState): void {
    const child = state.child;
    if (!child) return;
    // Auch nach einem fehlgeschlagenen Signal bleibt der Port bis zum bestätigten Exit gesperrt.
    state.child = undefined;
    state.stopping = child.exited;
    if (child.alive()) void child.stop().catch(() => undefined);
  }

  private close(state: PortState): Promise<void> {
    state.owners.clear();
    state.closing ??= (async () => {
      // Ein bereits bekanntes Kind sofort stoppen. Für einen verspäteten Spawn räumt ensure selbst auf.
      this.stopOwned(state);
      await state.pending?.catch(() => undefined);
      await state.stopping;
      if (this.ports.get(state.port) === state) this.ports.delete(state.port);
    })();
    // Nur der Aufrufer hat eine Frist. Folgestarts erben die tatsächliche Schließung.
    return this.bounded(state.closing).catch(() => undefined);
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    await Promise.all([...this.ports.values()].map(state => this.close(state)));
  }
}
