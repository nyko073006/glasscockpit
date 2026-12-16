import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, readlink, rm, symlink, writeFile } from "node:fs/promises";
import { ON_WINDOWS } from "./helpers/platform";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { FCC_COMMIT } from "../src/core/fcc-release";
import { FCC_MARKER_KEY } from "../src/core/fcc-env";
import { texts } from "../src/core/i18n";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import { FccSession } from "../src/host/fcc-session";
import { Launcher, type StartContext } from "../src/host/launcher";
import { outdatedStatusline } from "../src/core/provider-status";
import { ProviderStatusSource, statuslineNeedsUpdate, updateStatusline } from "../src/host/provider-status";
import * as files from "../src/host/usage-fs";

vi.mock("../src/host/login-shell", () => ({ readLoginShell: async () => ({ ok: true, dirs: ["/bin"], lang: "de_DE.UTF-8" }) }));
const transcript = vi.hoisted(() => vi.fn(async () => false));
vi.mock("../src/host/transcript-reader", () => ({ transcriptExists: transcript }));

const record = { id: randomUUID(), cwd: ".", name: "Test", kind: "fcc-proxy" as const, createdAt: "" };
const start: StartContext = { startKind: "new", fresh: false, fullscreen: false, effort: "aus", resumeConversations: true, skipPermissions: false };
const running = (port: number) => ({ state: "running" as const, port, windows: [], targets: null, instanceId: randomUUID() });

function rig(platform: "darwin" | "win32" = "darwin", statusPath?: string) {
  const settings = { ...DEFAULT_SETTINGS };
  const owners = new Set<string>();
  const acquire = vi.fn(async (owner: string, port: number, _allow: boolean) => { owners.add(owner); return running(port); });
  const release = vi.fn(async (owner: string) => { owners.delete(owner); });
  const confirm = vi.fn(async () => true);
  const auth = randomUUID();
  const proxyToken = vi.fn(async (): Promise<string | null> => auth);
  const targets = vi.fn(async () => ["NVIDIA"]);
  const notices: string[] = [];
  const outdated = vi.fn(async () => statusPath ? statuslineNeedsUpdate(statusPath, settings.statuslineWarning) : true);
  const fccReady = vi.fn((commit: string) => commit === FCC_COMMIT);
  const session = new FccSession({
    platform, store: { settings: () => settings, fccReady }, available: async () => true,
    server: { acquire, release }, api: { targets }, access: { confirm }, proxyToken,
    outdated,
    notice: reason => notices.push(reason(texts("de"))),
  });
  return { session, acquire, release, owners, confirm, targets, proxyToken, auth, settings, notices, fccReady, outdated };
}

it("sperrt Windows, fehlende Einrichtung und Abbruch vor dem PTY-Start", async () => {
  const unready = rig();
  unready.fccReady.mockReturnValue(false);
  for (const r of [rig("win32"), unready]) {
    expect(await r.session.prepare(record)).toBeNull();
    expect(r.acquire).not.toHaveBeenCalled();
  }
  const r = rig();
  r.confirm.mockResolvedValue(false);
  expect(await r.session.prepare(record)).toBeNull();
  expect(r.confirm).toHaveBeenCalledWith(".", ["NVIDIA"]);
  expect(r.proxyToken).not.toHaveBeenCalled();
  expect(r.owners.size).toBe(0);
});

it("startet nur vorbereitetes Claude mit FCC, ohne IDE oder Zugang in den Metadaten", async () => {
  const r = rig();
  const ide = vi.fn(() => ({ TEST_IDE: "1" }));
  const launcher = new Launcher(() => {}, ide, undefined, { platform: "darwin", exists: p => p === "/bin/claude",
    env: () => ({ ANTHROPIC_API_KEY: randomUUID(), ANTHROPIC_MODEL: "alt", NO_PROXY: "intern" }) });
  expect((await launcher.plan(record, start)).ok).toBe(false);
  const fcc = await r.session.prepare(record);
  expect(fcc).not.toBeNull();
  const plan = await launcher.plan(record, { ...start, fcc: fcc! });
  expect(plan.ok).toBe(true);
  if (!plan.ok) throw Error();
  expect(plan.spawn.file).toBe("/bin/claude");
  expect(ide).not.toHaveBeenCalled();
  expect(plan.spawn.env[FCC_MARKER_KEY]).toBe("fcc");
  expect(plan.spawn.env.ANTHROPIC_BASE_URL).toBe("http://127.0.0.1:8082");
  expect(plan.spawn.env.ANTHROPIC_AUTH_TOKEN === r.auth).toBe(true);
  expect(plan.spawn.env.NO_PROXY).toContain("intern");
  expect(plan.spawn.env.ANTHROPIC_API_KEY).toBeUndefined();
  expect(plan.spawn.env.ANTHROPIC_MODEL).toBeUndefined();
  expect(JSON.stringify([record, plan.meta, plan.spawn.args, r.notices]).includes(r.auth)).toBe(false);
  expect(r.notices.join(" ")).toMatch(/Limits.*verfälsch/);
  plan.release();
  expect(plan.spawn.env.ANTHROPIC_AUTH_TOKEN).toBeUndefined();
  await fcc!.finish(false);
  expect(r.owners.size).toBe(0);
});

it("trennt gleichzeitige Views und liest Port und Startfreigabe bei jedem Start neu", async () => {
  const r = rig();
  const [a, b] = await Promise.all([r.session.prepare(record), r.session.prepare(record)]);
  expect(a && b).toBeTruthy();
  await a!.finish(true);
  await b!.finish(false);
  await a!.finish(false);
  expect(r.owners.size).toBe(1);
  await r.session.release(record.id);
  expect(r.owners.size).toBe(0);
  r.settings.fccPort++;
  r.settings.fccAutoServer = false;
  const c = await r.session.prepare(record);
  expect(c?.port).toBe(8083);
  expect(r.acquire).toHaveBeenLastCalledWith(expect.any(String), 8083, false);
  await r.session.dispose();
  expect(r.owners.size).toBe(0);
});

it("meldet keinen verspäteten Serverfehler nach dem Schließen des Tabs", async () => {
  const r = rig();
  r.acquire.mockImplementationOnce(async () => {
    await r.session.release(record.id);
    throw Error();
  });
  expect(await r.session.prepare(record)).toBeNull();
  expect(r.release).toHaveBeenCalledOnce();
  expect(r.notices).toEqual([]);
  expect(r.targets).not.toHaveBeenCalled();
});

it("unterdrückt auch einen verspäteten Hinweis nach Freigabe des Tabs", async () => {
  const r = rig();
  r.outdated.mockImplementationOnce(async () => {
    await r.session.release(record.id);
    return true;
  });
  expect(await r.session.prepare(record)).toBeNull();
  expect(r.notices).toEqual([]);
  expect(r.proxyToken).not.toHaveBeenCalled();
});

it("verwirft fehlende Authentifizierung und falsche Serverports ohne Rohfehler", async () => {
  const r = rig();
  r.proxyToken.mockResolvedValueOnce(null).mockRejectedValueOnce(Error(r.auth));
  for (let i = 0; i < 2; i++) expect(await r.session.prepare(record)).toBeNull();
  r.acquire.mockResolvedValueOnce(running(8090));
  expect(await r.session.prepare(record)).toBeNull();
  expect(r.owners.size).toBe(0);
  expect(r.notices.length).toBeGreaterThan(0);
  expect(r.notices.join(" ").includes(r.auth)).toBe(false);
});

it("liest FCC getrennt und prüft beim nächsten Poll erneut Empfänger und Server", async () => {
  const read = vi.spyOn(files, "readOptionalTextFile").mockResolvedValue({ kind: "missing" });
  const usage = vi.spyOn(files, "readSnapshotFile").mockResolvedValue({ kind: "missing" });
  const targets = vi.fn().mockResolvedValueOnce(["NVIDIA"]).mockResolvedValueOnce(["NVIDIA", "OpenAI"]);
  const check = vi.fn().mockResolvedValue({ kind: "running", status: running(8082) });
  const source = new ProviderStatusSource({ sessionDir: "claude", usagePath: "usage", codexRoot: "codex", record: () => record,
    fcc: { sessionDir: "fcc", port: () => 8082, api: { check, targets } } });
  try {
    expect(await source.read(record, 0)).toMatchObject({ targets: ["NVIDIA"], limitState: "unreported" });
    expect(read).toHaveBeenCalledExactlyOnceWith(join("fcc", record.id + ".json"));
    expect(usage).not.toHaveBeenCalled();
    expect((await source.read(record, 1)).targets).toEqual(["NVIDIA", "OpenAI"]);
    check.mockResolvedValue({ kind: "absent" });
    expect(await source.read(record, 2)).toMatchObject({ targets: null, limitState: "error" });
  } finally { source.dispose(); vi.restoreAllMocks(); }
});

const oldScript = "# Claude Code Statusline (Glasscockpit, Abend 13)\n";
it("warnt beim FCC-Start nur für das alte eigene Skript und bei aktivierter Warnung", async () => {
  const dir = await mkdtemp(join(tmpdir(), "status-start-"));
  const path = join(dir, "statusline-command.sh");
  const r = rig("darwin", path);
  try {
    for (const [script, enabled, warn] of [
      [null, true, false], ["# Fremd", true, false], [oldScript, false, false],
      [oldScript, true, true], ["GLASSCOCKPIT_STATUSLINE_VERSION=1", true, false],
    ] as const) {
      if (script) await writeFile(path, script);
      r.settings.statuslineWarning = enabled;
      const prepared = await r.session.prepare(record);
      expect(prepared).not.toBeNull();
      expect(r.notices.splice(0)).toEqual(warn ? [texts("de")["fcc.outdated"]] : []);
      await prepared!.finish(false);
    }
  } finally { await r.session.dispose(); await rm(dir, { recursive: true, force: true }); }
});

it("erkennt alte Glasscockpit-Skripte, lässt fremde Skripte und neue Versionen in Ruhe", async () => {
  for (const other of ["", "# Alt", "# Alternative zu Glasscockpit", "echo usage.json"]) {
    expect(outdatedStatusline(other)).toBe(false);
  }
  expect(outdatedStatusline(oldScript)).toBe(true);
  expect(outdatedStatusline(await readFile("test/fixtures/statusline-vor-abend-13.sh", "utf8"))).toBe(true);
  for (const n of [0, 1, 2]) expect(outdatedStatusline("GLASSCOCKPIT_STATUSLINE_VERSION=" + n)).toBe(n < 1);
});

it.skipIf(ON_WINDOWS)("liest ein verlinktes Statusskript und aktualisiert ausschließlich das erkannte Ziel", async () => {
  const dir = await mkdtemp(join(tmpdir(), "status-link-"));
  const path = join(dir, "statusline-command.sh");
  const target = join(dir, "ziel");
  const script = await readFile("statusline/statusline-command.sh", "utf8");
  try {
    await symlink("ziel", path);
    expect(await statuslineNeedsUpdate(path)).toBe(false);
    await expect(updateStatusline(path, script)).resolves.toBe(false);
    await writeFile(target, "# Eigenes Skript");
    expect(await statuslineNeedsUpdate(path)).toBe(false);
    await updateStatusline(path, script);
    expect(await readFile(target, "utf8")).toBe("# Eigenes Skript");
    await writeFile(target, oldScript);
    expect(await statuslineNeedsUpdate(path)).toBe(true);
    await expect(updateStatusline(path, "# Fremd")).rejects.toThrow();
    await updateStatusline(path, script);
    expect(await readlink(path)).toBe("ziel");
    expect(await readFile(target, "utf8")).toBe(script);
    expect((await readdir(dir)).filter(n => n.endsWith(".bak"))).toHaveLength(1);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

it("aktualisiert nur ein vorhandenes altes Skript, mit Sicherung und ohne Downgrade", async () => {
  const dir = await mkdtemp(join(tmpdir(), "status-"));
  const path = join(dir, "statusline-command.sh");
  const script = await readFile("statusline/statusline-command.sh", "utf8");
  try {
    expect(await statuslineNeedsUpdate(path)).toBe(false);
    await writeFile(path, oldScript);
    expect(await statuslineNeedsUpdate(path, false)).toBe(false);
    expect(await statuslineNeedsUpdate(path)).toBe(true);
    await updateStatusline(path, script);
    expect(await readFile(path, "utf8")).toBe(script);
    const backup = (await readdir(dir)).find(name => name.endsWith(".bak"))!;
    expect(await readFile(join(dir, backup), "utf8")).toBe(oldScript);
    expect(await statuslineNeedsUpdate(path)).toBe(false);
    const newer = "GLASSCOCKPIT_STATUSLINE_VERSION=99";
    await writeFile(path, newer);
    await updateStatusline(path, script);
    expect(await readFile(path, "utf8")).toBe(newer);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

it("prüft die Freigabe nach der asynchronen Programmsuche erneut", async () => {
  let ready = true;
  const launcher = new Launcher(() => {}, undefined, undefined, {
    platform: "darwin", exists: () => true, env: () => ({}), fccReady: () => ready,
  });
  const pending = launcher.providerAvailable("fcc-proxy");
  ready = false;
  expect(await pending).toBe(false);
});

it("bietet FCC nur auf dem Mac mit Claude und aktuellem Nachweis an", async () => {
  for (const platform of ["darwin", "win32"] as const) {
    for (const ready of [true, false]) for (const installed of [true, false]) {
      const launcher = new Launcher(() => {}, undefined, undefined, {
        platform, exists: () => installed, env: () => ({}), fccReady: () => ready,
      });
      expect(await launcher.providerAvailable("fcc-proxy")).toBe(platform === "darwin" && ready && installed);
    }
  }
});

it("nutzt bei Wiederherstellung und Neustart Claudes Transkript und die wirksame IDE-Freigabe", async () => {
  const r = rig();
  const ide = vi.fn(() => ({ TEST_IDE: "1" }));
  const launcher = new Launcher(() => {}, ide, undefined, { platform: "darwin", exists: () => true, env: () => ({}) });
  expect(await launcher.loginEnvironment()).toMatchObject({ PATH: expect.stringMatching(/^\/bin:/), LANG: "de_DE.UTF-8" });
  r.settings.ideBridge = r.settings.fccIdeBridge = true;
  for (const startKind of ["restore", "restart"] as const) {
    const fcc = await r.session.prepare(record);
    transcript.mockResolvedValueOnce(true);
    const plan = await launcher.plan(record, { ...start, startKind, fcc: fcc! });
    if (!plan.ok) throw Error();
    expect(plan.spawn.args.slice(0, 2)).toEqual(["--resume", record.id]);
    expect(plan.spawn.env.TEST_IDE).toBe("1");
    expect(plan.meta.kind).toBe("fcc-proxy");
    await fcc!.finish(true);
    plan.release();
    await r.session.release(record.id);
  }
  expect(ide).toHaveBeenCalledTimes(2);
});

it("bricht einen widersprüchlichen Proxy lokalisiert ab und gibt den Besitzer frei", async () => {
  const r = rig();
  const launcher = new Launcher(() => {}, undefined, undefined, {
    platform: "darwin", exists: () => true, env: () => ({ ANTHROPIC_BASE_URL: "https://example.invalid" }),
  });
  const fcc = await r.session.prepare(record);
  const plan = await launcher.plan(record, { ...start, fcc: fcc! });
  expect(plan).toEqual({ ok: false, message: texts("de")["fcc.proxy"] });
  await fcc!.finish(false);
  expect(r.owners.size).toBe(0);
});

it.each(["BEDROCK", "VERTEX", "FOUNDRY", "MANTLE"].flatMap(name => ["1", "true"].map(value => [name, value])))(
  "bricht bei CLAUDE_CODE_USE_%s=%s lokalisiert ab und gibt den Besitzer frei", async (name, value) => {
    const r = rig();
    const launcher = new Launcher(() => {}, undefined, undefined, {
      platform: "darwin", exists: () => true, env: () => ({ ["CLAUDE_CODE_USE_" + name]: value }),
    });
    const fcc = await r.session.prepare(record);
    const plan = await launcher.plan(record, { ...start, fcc: fcc! });
    expect(plan).toEqual({ ok: false, message: texts("de")["fcc.proxy"] });
    await fcc!.finish(false);
    expect(r.owners.size).toBe(0);
  });

it.each(["BEDROCK", "VERTEX", "FOUNDRY", "MANTLE"].flatMap(name => ["0", "false"].map(value => [name, value])))(
  "startet trotz CLAUDE_CODE_USE_%s=%s", async (name, value) => {
    const r = rig();
    const launcher = new Launcher(() => {}, undefined, undefined, {
      platform: "darwin", exists: () => true, env: () => ({ ["CLAUDE_CODE_USE_" + name]: value }),
    });
    const fcc = await r.session.prepare(record);
    const plan = await launcher.plan(record, { ...start, fcc: fcc! });
    expect(plan).toMatchObject({ ok: true });
    await fcc!.finish(true);
    expect(r.owners.size).toBe(1);
  });

it("gibt einen abgebrochenen Start auch während der Ordnerfrage frei", async () => {
  const r = rig();
  r.confirm.mockImplementation(async () => {
    await r.session.release(record.id);
    return true;
  });
  expect(await r.session.prepare(record)).toBeNull();
  expect(r.proxyToken).not.toHaveBeenCalled();
  expect(r.owners.size).toBe(0);
  expect(r.release).toHaveBeenCalledOnce();
});

it.each(["fcc", "FCC"])("startet den eigenen Befehl %s unverändert ohne FCC", async name => {
  const launcher = new Launcher(() => {}, undefined, undefined, { platform: "darwin", exists: () => true, env: () => ({}) });
  const plan = await launcher.plan({ ...record, kind: "command", commandName: name, commandLine: 'demo "a b" --test' }, start);
  expect(plan).toMatchObject({ ok: true, spawn: { file: "/bin/demo", args: ["a b", "--test"] } });
  if (plan.ok) expect(plan.spawn.env).not.toHaveProperty(FCC_MARKER_KEY);
});
