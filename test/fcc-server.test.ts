import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KILL_ESCALATION_MS } from "../src/core/constants";
import { parseFccStatus, type FccCheck } from "../src/core/fcc-status";
import { FccServer, spawnFccServer, type OwnedFccProcess } from "../src/host/fcc-server";
import { ROOT } from "./helpers/files";
import { FakeTimers } from "./helpers/fakes";

const run = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({ spawn: run }));
afterEach(() => {
  run.mockReset();
});

function gate() {
  let open!: () => void;
  const wait = new Promise<void>(resolve => { open = resolve; });
  return { open, wait };
}

type State = FccCheck["kind"];
const settle = () => new Promise<void>(resolve => setImmediate(resolve));
function rig(initial: State, delay?: Promise<void>, clock = new FakeTimers()) {
  let ready = true;
  const states = new Map<number, State>();
  const children = new Map<number, { exit(): void }>();
  const check = vi.fn(async (port: number): Promise<FccCheck> => {
    const kind = states.get(port) ?? initial;
    if (kind !== "running") return { kind };
    return { kind, status: parseFccStatus({
      status: "running", host: "127.0.0.1", port, instance_id: "a".repeat(32),
      provider_status: [], cached_models: {},
    }, port)! };
  });
  const spawning = gate();
  const stop = vi.fn(async (_port: number, exit: () => void) => { exit(); });
  const spawn = vi.fn(async (port: number): Promise<OwnedFccProcess> => {
    spawning.open();
    if (delay) await delay;
    const end = gate();
    let alive = true;
    const exit = () => {
      alive = false;
      states.set(port, "absent");
      end.open();
    };
    children.set(port, { exit });
    if (ready) states.set(port, "running");
    return { pid: 45, alive: () => alive, stop: () => stop(port, exit), exited: end.wait };
  });
  const server = new FccServer({ check, spawn, timers: clock, now: () => clock.now });
  return {
    server, check, spawn, stop, clock, states, children, spawning: spawning.wait,
    stayAbsent() { ready = false; },
    calls(starts: number, stops: number) {
      expect(spawn).toHaveBeenCalledTimes(starts);
      expect(stop).toHaveBeenCalledTimes(stops);
    },
  };
}

describe("FCC-Verdrahtung in main.ts", () => {
  const main = readFileSync(join(ROOT, "src/main.ts"), "utf8").replace(/\s+/g, " ");

  function between(start: string, end: string): string {
    for (const anchor of [start, end]) expect(main.indexOf(anchor), anchor).toBeGreaterThanOrEqual(0);
    const from = main.indexOf(start), to = main.indexOf(end);
    expect(to).toBeGreaterThan(from);
    return main.slice(from, to);
  }

  it("bindet die FCC-Freigabe an macOS und die Einrichtung im Launcher", () => {
    const launcher = between("const launcher = new Launcher(", "this.launcher = launcher;");
    expect(launcher).toContain('fccReady: () => hostTarget().platform === "darwin" && fccSetupReady(store)');
  });

  it("zeigt die lokalisierte Meldung bei fehlendem Hilfeverweis im Launcher", () => {
    const launcher = between("const launcher = new Launcher(", "this.launcher = launcher;");
    expect(launcher).toContain('onHelpOmitted: () => { new Notice(this.uiTexts()["help.failed"]); }');
  });

  it("verknüpft die gemeinsame Verwaltung mit Ablauf, Beenden und Entladen im Plugin", () => {
    expect(main.match(/new FccServer\(/g)).toHaveLength(1);
    expect(between("new ViewTracker(", "const launcher = new Launcher(")).toContain("fccSession?.release(id)");
    expect(between("private stopSession(", "private closeSession(")).toContain("fccSession?.release(id)");
    expect(between("onunload(): void", "private receiveCodexSignal(")).toContain("fccServer?.dispose()");
  });

  it("liest den Kontext für automatische Übergaben aus dem Ordner der jeweiligen Sitzung", () => {
    expect(main).toContain("const fccDir = expandHome(FCC_SESSION_FILES_DIR, home, platform)");
    expect(between("new AutoHandoffHost(", "refreshTranscript:")).toContain(
      "readContext: (claudeId, doneAtMs, sessionId) => waitForContext( (ids, now) => readOwnSessionFiles(isFccKind(store.get(sessionId)?.kind) ? fccDir : expandHome(SESSION_FILES_DIR, home, platform), ids, now)",
    );
  });

  it("bewahrt FCC-Einträge unter Windows beim Aufräumen", () => {
    expect(between("const dropped = new Set(plan.prune)", "store.setOpenAtUnload([])")).toContain(
      'store.prune(records.filter((id) => !dropped.has(id) || (platform === "win32" && isFccKind(store.get(id)?.kind))))',
    );
  });

  it("übergibt dem Transkriptzähler bei jedem Lauf die aktuellen Sitzungseinträge", () => {
    const counter = between("new TokenCounter(", "this.usageTimer = window.setInterval(");
    expect(counter).toContain("scan: (now) => scanner.scan(now, store.all())");
  });

  it("filtert die Gesprächs-IDs des Dashboards auf Claude-Dateien", () => {
    expect(between("new CockpitFeedSource(", "tokens: () =>")).toContain(
      'ownClaudeIds: () => store.all().filter((r) => providerFor(r.kind)?.status === "claude-files").map((r) => claudeIdOf(r))',
    );
  });

  it("liefert dem Dashboard nur eine aktive Sitzung mit Claude-Dateien", () => {
    expect(main).toContain("active: () => this.activeFeedSession()");
    expect(between("private activeFeedSession(", "private feedActions(")).toContain(
      'return id && record && providerFor(record.kind)?.status === "claude-files" ? { id, name: record.name, claudeId: claudeIdOf(record) } : null',
    );
  });

  it("versorgt die Probe-API mit dem Proxy-Zugang aus der Login-Umgebung", () => {
    const probe = between("const proxyToken =", "const statusPath =");
    expect(probe).toContain('const path = await launcher.programPath("fcc-codex")');
    expect(probe).toContain("return path ? readFccProxyToken(path, await launcher.loginEnvironment()) : null");
    expect(probe).toContain("const api = new FccApi(undefined, proxyToken)");
  });

  it("verbindet den Assistenten mit Server, Installation, Probe und Einstellungsseite", () => {
    const setup = between("const settingsTab = new CockpitSettingTab(", "this.addSettingTab(settingsTab)");
    expect(setup).toContain("if (this.fccServer) { this.fccSetup = { ...this.dialogLanguage, installer: launcher.fccInstaller, api, server: this.fccServer, store,");
    expect(setup).toContain('openAdmin: url => { window.open(url, "_blank"); }');
    expect(setup).toContain("copy: text => navigator.clipboard.writeText(text)");
    expect(setup).toContain("ready: () => settingsTab.update()");
  });

  it("öffnet bei aktivem Assistenten keinen zweiten Dialog", () => {
    expect(between("openFccSetup(): void", "async fccAvailable(")).toContain(
      "if (!this.fccSetup || this.fccDialog?.active) return; this.fccDialog = new FccSetupModal(this.app, this.fccSetup); this.fccDialog.open()",
    );
  });
});

describe("FccServer", () => {
  it("führt drei Starts zusammen und stoppt erst nach dem letzten Nutzer", async () => {
    const r = rig("absent");
    const statuses = await Promise.all(["setup", "tab-a", "tab-b"].map(owner => r.server.acquire(owner, 8082, true)));
    expect(statuses.map(s => s.port)).toEqual([8082, 8082, 8082]);
    r.calls(1, 0);
    await r.server.release("setup");
    await r.server.release("tab-a");
    r.calls(1, 0);
    await r.server.release("tab-b");
    r.calls(1, 1);
    await r.server.dispose();
    r.calls(1, 1);
  });

  it.each([true, false])("übernimmt keinen bereits laufenden Prozess (Automatik %s)", async start => {
    const r = rig("running");
    await r.server.acquire("tab", 8082, start);
    await r.server.dispose();
    r.calls(0, 0);
  });

  it.each(["foreign", "stopping", "unreachable"] as const)("startet bei %s keinen zweiten Server", async state => {
    const r = rig(state);
    await expect(r.server.acquire("tab", 8082, true)).rejects.toThrow("unavailable");
    expect(r.check).toHaveBeenCalledWith(8082);
    r.calls(0, 0);
  });

  it("Automatik aus verwendet nur vorhandenen Server und lässt keine Reservierung zurück", async () => {
    const r = rig("absent");
    await expect(r.server.acquire("tab", 8082, false)).rejects.toThrow("unavailable");
    r.calls(0, 0);
    await r.server.acquire("setup", 8082, true);
    await r.server.release("setup");
    r.calls(1, 1);
  });

  it("verwendet nach Prozessende keine frühere Starterlaubnis für einen neuen Tab", async () => {
    const r = rig("absent");
    await r.server.acquire("a", 8082, true);
    r.children.get(8082)!.exit();
    await expect(r.server.acquire("b", 8082, false)).rejects.toThrow("unavailable");
    r.calls(1, 0);
    await r.server.acquire("c", 8082, true);
    await r.server.release("a");
    await r.server.release("c");
    r.calls(2, 1);
  });

  it("verwirft die einzige Starterlaubnis noch während der gemeinsamen Portprüfung", async () => {
    const r = rig("absent");
    const setup = expect(r.server.acquire("setup", 8082, true)).rejects.toThrow("unavailable");
    const tab = expect(r.server.acquire("tab", 8082, false)).rejects.toThrow("unavailable");
    await Promise.all([r.server.release("setup"), setup, tab]);
    r.calls(0, 0);
  });

  it("beendet den Server des abgebrochenen Assistenten ohne Tabs", async () => {
    const r = rig("absent");
    await r.server.acquire("setup", 8082, true);
    await r.server.release("setup");
    await r.server.release("setup");
    r.calls(1, 1);
  });

  it("eigener Prozess beendet sich vorzeitig und fremder Server übernimmt den Port", async () => {
    const r = rig("absent");
    await r.server.acquire("a", 8082, true);
    r.children.get(8082)!.exit();
    r.states.set(8082, "running");
    await r.server.acquire("b", 8082, true);
    await r.server.dispose();
    r.calls(1, 0);
  });

  it("verwirft eine Bereitschaftsmeldung nach Prozessende während des Starts", async () => {
    const r = rig("absent");
    r.stayAbsent();
    const start = expect(r.server.acquire("a", 8082, true)).rejects.toThrow("unavailable");
    await settle();
    r.children.get(8082)!.exit();
    r.states.set(8082, "running");
    r.clock.advance(250);
    await start;
    await r.server.acquire("b", 8082, true);
    await r.server.dispose();
    r.calls(1, 0);
  });

  it.each(["dispose", "release"] as const)("%s während des Starts wartet auch auf ein verspätetes Kind", async action => {
    const delayed = gate();
    const r = rig("absent", delayed.wait);
    const start = expect(r.server.acquire("setup", 8082, true)).rejects.toThrow("unavailable");
    await r.spawning;
    r.calls(1, 0);
    const done = vi.fn();
    const close = (action === "dispose" ? r.server.dispose() : r.server.release("setup")).then(done);
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    delayed.open();
    await Promise.all([start, close]);
    r.calls(1, 1);
    if (action === "dispose") {
      await expect(r.server.acquire("late", 8082, true)).rejects.toThrow("unavailable");
      r.calls(1, 1);
    }
  });

  it("streicht nur die abgebrochene Reservierung während eines gemeinsamen Starts", async () => {
    const r = rig("absent");
    const rejected = expect(r.server.acquire("setup", 8082, true)).rejects.toThrow("unavailable");
    const tab = r.server.acquire("tab", 8082, true);
    await Promise.all([r.server.release("setup"), rejected, tab]);
    r.calls(1, 0);
    await r.server.dispose();
    r.calls(1, 1);
  });

  it("verwechselt die erneute Reservierung derselben Kennung nicht mit ihrem abgebrochenen Start", async () => {
    const delayed = gate();
    const r = rig("absent", delayed.wait);
    const first = expect(r.server.acquire("tab", 8082, true)).rejects.toThrow("unavailable");
    await r.spawning;
    const close = r.server.release("tab");
    const next = r.server.acquire("tab", 8082, true);
    r.calls(1, 0);
    delayed.open();
    await Promise.all([first, close, next]);
    r.calls(2, 1);
    await r.server.release("tab");
    r.calls(2, 2);
  });

  it("startet bei einer vorübergehenden Verbindungsablehnung kein zweites lebendes Kind", async () => {
    const r = rig("absent");
    await r.server.acquire("tab", 8082, true);
    r.states.set(8082, "absent");
    await expect(r.server.acquire("setup", 8082, true)).rejects.toThrow("unavailable");
    r.calls(1, 0);
    await r.server.release("tab");
    r.calls(1, 1);
  });

  it("startet nach Freigabe während der ersten Prüfung gar nicht mehr", async () => {
    const r = rig("absent");
    const start = expect(r.server.acquire("a", 8082, true)).rejects.toThrow("unavailable");
    await Promise.all([start, r.server.release("a")]);
    r.calls(0, 0);
  });

  it("prüft alle 250 ms, räumt nach 15 Sekunden auf und erlaubt einen neuen Versuch", async () => {
    const r = rig("absent");
    r.stayAbsent();
    const start = expect(r.server.acquire("a", 8082, true)).rejects.toThrow("unavailable");
    for (let i = 0; i < 60; i++) {
      await settle();
      expect(r.check).toHaveBeenCalledTimes(i + 2);
      r.clock.advance(250);
    }
    await start;
    expect(r.clock.now).toBe(15_000);
    r.calls(1, 1);
    r.states.set(8082, "running");
    await r.server.acquire("b", 8082, true);
    await r.server.dispose();
    r.calls(1, 1);
  });

  it("wartet mit einem neuen Start am selben Port auf das tatsächliche Prozessende", async () => {
    const r = rig("absent");
    await r.server.acquire("a", 8082, true);
    r.stop.mockResolvedValueOnce(undefined);
    const done = vi.fn();
    const closing = r.server.release("a").then(done);
    const next = r.server.acquire("b", 8082, true);
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    r.calls(1, 1);
    r.children.get(8082)!.exit();
    await Promise.all([closing, next]);
    r.calls(2, 1);
    await r.server.dispose();
    r.calls(2, 2);
  });

  it("begrenzt das Warten auf den Vorgänger und sperrt den Port bis zum tatsächlichen Exit", async () => {
    const clock = new FakeTimers();
    const r = rig("absent", undefined, clock);
    await r.server.acquire("a", 8082, true);
    r.stop.mockResolvedValueOnce(undefined);
    const closed = vi.fn();
    void r.server.release("a").then(closed);
    const checks = r.check.mock.calls.length;
    for (const owner of ["b", "c"]) {
      const failed = vi.fn();
      void r.server.acquire(owner, 8082, true).catch(failed);
      clock.advance(14_999);
      await settle();
      expect(failed).not.toHaveBeenCalled();
      clock.advance(1);
      await settle();
      expect(failed).toHaveBeenCalledOnce();
      expect(closed).toHaveBeenCalledOnce();
      expect(r.check).toHaveBeenCalledTimes(checks);
      r.calls(1, 1);
    }
    r.children.get(8082)!.exit();
    await r.server.acquire("d", 8082, true);
    await r.server.dispose();
    r.calls(2, 2);
    expect(clock.pendingCount).toBe(0);
  });

  it("bindet Besitzer an den ursprünglichen Port und gibt beide Ports unabhängig frei", async () => {
    const r = rig("absent");
    await r.server.acquire("a", 8082, true);
    await r.server.acquire("b", 8083, true);
    expect((await r.server.acquire("a", 8083, true)).port).toBe(8082);
    await r.server.release("a");
    expect(r.stop.mock.calls[0][0]).toBe(8082);
    r.calls(2, 1);
    await r.server.dispose();
    r.calls(2, 2);
  });

  it("prüft ungültige Ports vor jedem Zugriff", async () => {
    const r = rig("absent");
    await expect(r.server.acquire("a", 0, true)).rejects.toThrow("unavailable");
    expect(r.check).not.toHaveBeenCalled();
    r.calls(0, 0);
  });

  it("beendet beim Entladen das Kind auch während einer hängenden Bereitschaftsprüfung", async () => {
    const r = rig("absent");
    const blocked = gate();
    const checking = gate();
    r.check.mockResolvedValueOnce({ kind: "absent" }).mockImplementationOnce(async () => {
      checking.open();
      await blocked.wait;
      return { kind: "absent" };
    });
    const start = expect(r.server.acquire("a", 8082, true)).rejects.toThrow("unavailable");
    await checking.wait;
    const shutdown = r.server.dispose();
    await Promise.resolve();
    const signals = r.stop.mock.calls.length;
    blocked.open();
    await Promise.all([start, shutdown]);
    expect(signals).toBe(1);
    r.calls(1, 1);
  });

  it("überschreitet auch mit hängender Statusabfrage die Startfrist nicht", async () => {
    const clock = new FakeTimers();
    const r = rig("absent", undefined, clock);
    r.check.mockResolvedValueOnce({ kind: "absent" }).mockImplementationOnce(() => new Promise(() => {}));
    const failed = vi.fn();
    void r.server.acquire("a", 8082, true).catch(failed);
    await settle();
    clock.advance(14_999);
    r.calls(1, 0);
    clock.advance(1);
    await settle();
    r.calls(1, 1);
    expect(failed).toHaveBeenCalledWith(new Error("unavailable"));
    expect(clock.pendingCount).toBe(0);
  });

  it("räumt einen gescheiterten Spawn auf und gibt keine internen Fehler aus", async () => {
    const r = rig("absent");
    r.spawn.mockRejectedValueOnce(new Error("intern"));
    await expect(r.server.acquire("a", 8082, true)).rejects.toThrow(/^unavailable$/);
    await r.server.acquire("b", 8082, true);
    await r.server.release("b");
    r.calls(2, 1);
  });
});

describe("Vordergrundprozess", () => {
  const file = "/Programme mit Leerzeichen/fcc-server";
  function child() {
    const fake = Object.assign(new EventEmitter(), { pid: 42, kill: vi.fn(() => true), exitCode: null, signalCode: null });
    run.mockReturnValue(fake);
    return fake;
  }

  it.each([true, false])("eskaliert SIGTERM nur ohne rechtzeitigen Exit (Exit vor Frist: %s)", async earlyExit => {
    vi.useFakeTimers();
    try {
      const fake = child();
      const start = spawnFccServer("darwin", file, 8082, {});
      fake.emit("spawn");
      const proc = await start;
      const done = vi.fn();
      const stopped = proc.stop().then(done);
      expect(fake.kill.mock.calls).toEqual([["SIGTERM"]]);
      // Node setzt killed bereits beim Senden, auch wenn der Prozess weiterlebt.
      Object.assign(fake, { killed: true });
      vi.advanceTimersByTime(KILL_ESCALATION_MS - 1);
      expect(fake.kill).toHaveBeenCalledOnce();
      if (earlyExit) {
        fake.emit("exit");
        await stopped;
        expect(vi.getTimerCount()).toBe(0);
      }
      vi.advanceTimersByTime(1);
      if (!earlyExit) {
        expect(fake.kill.mock.calls).toEqual([["SIGTERM"], ["SIGKILL"]]);
        await Promise.resolve();
        expect(done).not.toHaveBeenCalled();
        fake.emit("exit");
        await stopped;
      }
      vi.advanceTimersByTime(KILL_ESCALATION_MS);
      expect(fake.kill).toHaveBeenCalledTimes(earlyExit ? 1 : 2);
    } finally { vi.useRealTimers(); }
  });

  it("startet direkt auf Loopback und wartet beim Stoppen auf exit", async () => {
    const fake = child();
    const start = spawnFccServer("darwin", file, 8100, { PATH: "/login/bin", LANG: "de_DE.UTF-8" });
    fake.emit("spawn");
    const proc = await start;
    expect(run).toHaveBeenCalledTimes(1);
    const [executable, args, options] = run.mock.calls[0];
    expect([executable, args]).toEqual([file, ["--auto-started"]]);
    expect(options.env).toMatchObject({ PATH: "/login/bin", LANG: "de_DE.UTF-8" });
    expect(options.shell).toBe(false);
    expect(options.windowsHide).toBe(true);
    expect(options.stdio).toBe("ignore");
    expect([options.env.HOST, options.env.PORT, options.env.FCC_OPEN_BROWSER]).toEqual(["127.0.0.1", "8100", "false"]);
    expect(proc.pid).toBe(42);
    const done = vi.fn();
    const stopped = proc.stop().then(done);
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    expect(fake.kill).toHaveBeenCalledTimes(1);
    fake.emit("exit", 0, null);
    await Promise.all([stopped, proc.exited]);
    expect(proc.alive()).toBe(false);
    await proc.stop();
    expect(fake.kill).toHaveBeenCalledTimes(1);
  });

  it("sendet nach spontanem Exit kein Signal", async () => {
    const fake = child();
    const start = spawnFccServer("darwin", file, 8082, {});
    fake.emit("spawn");
    const proc = await start;
    fake.emit("exit", 1, null);
    await proc.stop();
    expect(run).toHaveBeenCalledTimes(1);
    expect(fake.kill).not.toHaveBeenCalled();
  });

  it("übersetzt einen asynchronen Startfehler ohne Prozessbesitz", async () => {
    const fake = child();
    const start = spawnFccServer("darwin", file, 8082, {});
    fake.emit("error", new Error("intern"));
    await expect(start).rejects.toThrow(/^unavailable$/);
    expect(run).toHaveBeenCalledTimes(1);
    expect(fake.kill).not.toHaveBeenCalled();
  });

  it("startet weder auf Windows noch mit relativer Datei oder ungültigem Port", async () => {
    await expect(spawnFccServer("win32", file, 8082, {})).rejects.toThrow("unavailable");
    await expect(spawnFccServer("darwin", "fcc-server", 8082, {})).rejects.toThrow("unavailable");
    await expect(spawnFccServer("darwin", file, 65536, {})).rejects.toThrow("unavailable");
    expect(run).not.toHaveBeenCalled();
  });
});
