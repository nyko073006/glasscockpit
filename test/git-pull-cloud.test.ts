import { join } from "node:path";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import * as cloudRetry from "../src/core/cloud-retry";
import type { CloudRetryDeps } from "../src/core/cloud-retry";
import type { PullResult } from "../src/core/pull-state";
import { PullController, type PullDeps, type runGitPull } from "../src/host/git-pull";

type Prozessfehler = { code: string | number | null; killed?: boolean; signal?: string };
const { execFile, statfsSync } = vi.hoisted(() => ({
  execFile: vi.fn<(datei: string, args: string[], optionen: object,
    fertig: (fehler: Prozessfehler | null, stdout: string, stderr: string) => void) => void>(),
  statfsSync: vi.fn(),
}));
vi.mock("fs", () => ({ existsSync: (path: string) => path.endsWith(".git"), statfsSync }));
vi.mock("child_process", () => ({ execFile }));

afterEach(() => {
  vi.restoreAllMocks();
  execFile.mockReset();
  statfsSync.mockReset();
});

const fehler: PullResult = { ok: false, stderr: "fatal: pull failed" };

function basis(platform: PullDeps["platform"] = "darwin", cloudRetryWaitSec = 30) {
  return {
    platform,
    vaultBase: () => "/vault",
    settings: () => ({ briefingsDir: "Briefings", pullIntervalMin: 5, cloudRetryWaitSec }),
    pathDirs: async () => ["/login/bin"],
    now: () => 1234,
  };
}

function aufbau(platform: PullDeps["platform"] = "darwin", cloudRetryWaitSec = 30) {
  const pull = vi.fn<typeof runGitPull>().mockResolvedValue(fehler);
  const scan = vi.fn<CloudRetryDeps["scan"]>().mockResolvedValue({ ok: true, paths: [] });
  const download = vi.fn<CloudRetryDeps["download"]>().mockResolvedValue(true);
  const exists = vi.fn((_path: string) => true);
  const afterPull = vi.fn();
  const controller = new PullController({
    ...basis(platform, cloudRetryWaitSec),
    pull, afterPull,
    cloud: { exists, scan, download, now: () => 0, sleep: async () => {} },
  });
  return { controller, pull, scan, download, exists, afterPull };
}

// Am Übergang zum Kern die vom Controller verdrahteten Host-Funktionen abgreifen.
async function hostFunktionen() {
  const retry = vi.spyOn(cloudRetry, "retryAfterCloudFailure").mockResolvedValue(fehler);
  const controller = new PullController({ ...basis(), pull: async () => fehler, cloud: { exists: () => true } });
  await controller.pullNow();
  expect(retry).toHaveBeenCalledTimes(1);
  return retry.mock.calls[0][2];
}

describe("Cloud-Werkzeuge des Hosts", () => {
  const dir = join("/vault", "Briefings");
  const pfad = dir + "/mit Abstand.md";

  it("hält die Werkzeugprüfung im Host und den Pull außerhalb der Cloud-Optionen", async () => {
    const host = await hostFunktionen();
    expect(host).not.toHaveProperty("exists");
    expectTypeOf<Extract<keyof NonNullable<PullDeps["cloud"]>, "pull">>().toBeNever();
  });

  it("sucht nullgetrennte Platzhalter mit den find-Argumenten und Prozessgrenzen", async () => {
    const host = await hostFunktionen();
    execFile.mockImplementation((_datei, _args, _optionen, fertig) => fertig(null, pfad + "\0", ""));
    await expect(host.scan()).resolves.toEqual({ ok: true, paths: [pfad] });
    expect(execFile).toHaveBeenCalledExactlyOnceWith("/usr/bin/find", [dir + "/", "-flags", "+dataless", "-print0"],
      { timeout: 10000, maxBuffer: 4 * 1024 * 1024, encoding: "utf8", windowsHide: true }, expect.any(Function));
  });

  it("übergibt brctl den Downloadpfad und das Zeitlimit", async () => {
    const host = await hostFunktionen();
    execFile.mockImplementation((_datei, _args, _optionen, fertig) => fertig(null, "", ""));
    await expect(host.download(pfad)).resolves.toBe(true);
    expect(execFile).toHaveBeenCalledExactlyOnceWith("/usr/bin/brctl", ["download", pfad],
      { timeout: 10000, windowsHide: true }, expect.any(Function));
  });

  it.each([
    [{ code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" }, "maxBuffer"],
    [{ killed: true, signal: "SIGTERM", code: null }, "timeout"],
    [{ code: null, signal: "SIGKILL" }, "timeout"],
    [{ code: "ENOENT" }, "spawn"],
  ] as const)("ordnet den find-Fehler %j als %s ein", async (fehler, grund) => {
    const host = await hostFunktionen();
    execFile.mockImplementation((_datei, _args, _optionen, fertig) => fertig(fehler, "", ""));
    await expect(host.scan()).resolves.toEqual({ ok: false, reason: grund });
  });

  it("meldet einen fehlgeschlagenen brctl-Download als false", async () => {
    const host = await hostFunktionen();
    execFile.mockImplementation((_datei, _args, _optionen, fertig) => fertig({ code: 1 }, "", ""));
    await expect(host.download(pfad)).resolves.toBe(false);
  });

  it("erhält den numerischen Exit-Code und den Fehlertext von find", async () => {
    const host = await hostFunktionen();
    const parser = vi.spyOn(cloudRetry, "parseFindOutcome");
    const stderr = "find: konnte Ordner nicht lesen\n";
    execFile.mockImplementation((_datei, _args, _optionen, fertig) => fertig({ code: 1 }, "", stderr));
    await expect(host.scan()).resolves.toEqual({ ok: false, reason: stderr.trimEnd() });
    expect(parser).toHaveBeenCalledExactlyOnceWith({ exitCode: 1, stdout: "", stderr });
  });

  it("fängt synchrone Startfehler beider Werkzeuge ab", async () => {
    const host = await hostFunktionen();
    execFile.mockImplementation(() => { throw new Error("Start gescheitert"); });
    await expect(host.scan()).resolves.toEqual({ ok: false, reason: "spawn" });
    await expect(host.download(pfad)).resolves.toBe(false);
  });

  it("übergibt die Schlafdauer in Millisekunden an den Timer", async () => {
    const host = await hostFunktionen();
    const timer = vi.spyOn(window, "setTimeout");
    await host.sleep(17);
    expect(timer).toHaveBeenCalledExactlyOnceWith(expect.any(Function), 17);
  });

  it("berechnet die verfügbaren Bytes aus den für den Benutzer freien Blöcken", async () => {
    const host = await hostFunktionen();
    statfsSync.mockReturnValue({ bavail: 3, bfree: 11, bsize: 4096 });
    expect(host.freeBytes()).toBe(12288);
    expect(statfsSync).toHaveBeenCalledExactlyOnceWith(dir);
  });

  it("liefert null, wenn statfsSync wirft", async () => {
    const host = await hostFunktionen();
    statfsSync.mockImplementation(() => { throw new Error("Kein Zugriff"); });
    expect(host.freeBytes()).toBeNull();
  });
});

describe("Cloud-Nachladen im PullController", () => {
  it("übergibt 30 Sekunden als 30000 Millisekunden an den Kern", async () => {
    const retry = vi.spyOn(cloudRetry, "retryAfterCloudFailure").mockResolvedValue(fehler);
    const { controller } = aufbau("darwin", 30);
    await controller.pullNow();
    expect(retry).toHaveBeenCalledExactlyOnceWith(fehler, 30000, expect.any(Object));
  });

  it.each([
    ["win32", 30],
    ["darwin", 0],
  ] as const)("überspringt die Suche bei Plattform %s und Wartezeit %i", async (platform, sec) => {
    const { controller, pull, scan, exists } = aufbau(platform, sec);
    await controller.pullNow();
    expect(pull).toHaveBeenCalledTimes(1);
    expect(exists).not.toHaveBeenCalled();
    expect(scan).not.toHaveBeenCalled();
    expect(controller.state.snapshot().error).toBe(fehler.stderr);
  });

  it.each(["/usr/bin/find", "/usr/bin/brctl"])("überspringt die Suche, wenn %s fehlt", async (pfad) => {
    const { controller, pull, scan, exists } = aufbau();
    exists.mockImplementation(path => path !== pfad);
    await controller.pullNow();
    expect(exists).toHaveBeenCalledWith(pfad);
    expect(scan).not.toHaveBeenCalled();
    expect(pull).toHaveBeenCalledTimes(1);
    expect(controller.state.snapshot().error).toBe(fehler.stderr);
  });

  it("lädt den Platzhalter nach und beendet den zweiten Pull mit ok", async () => {
    const { controller, pull, scan, download, afterPull } = aufbau();
    scan.mockResolvedValueOnce({ ok: true, paths: ["/vault/Briefings/mit Abstand.md"] });
    pull.mockResolvedValueOnce(fehler).mockResolvedValueOnce({ ok: true });
    await controller.pullNow();
    expect(controller.state.snapshot()).toEqual({ status: "ok", at: 1234, error: null });
    expect(scan).toHaveBeenCalledTimes(2);
    expect(download).toHaveBeenCalledWith("/vault/Briefings/mit Abstand.md");
    expect(pull).toHaveBeenCalledTimes(2);
    const [[dir, env], [zweitesDir, zweiteEnv]] = pull.mock.calls;
    expect(env.PATH.split(":")).toContain("/login/bin");
    expect(zweiteEnv.PATH.split(":")).toContain("/login/bin");
    expect(zweitesDir).toBe(dir);
    expect(zweiteEnv === env).toBe(true);
    expect(afterPull).toHaveBeenCalledTimes(1);
  });

  it.each(["notFound", "timedOut"] as const)("überspringt die Suche bei Git-Fehler %s", async (grund) => {
    const { controller, pull, scan, exists } = aufbau();
    pull.mockResolvedValue({ ok: false, stderr: "", [grund]: true });
    await controller.pullNow();
    expect(scan).not.toHaveBeenCalled();
    expect(exists).not.toHaveBeenCalled();
    expect(pull).toHaveBeenCalledTimes(1);
    expect(controller.state.snapshot().status).toBe("error");
  });

  it("überspringt die Suche nach erfolgreichem Pull", async () => {
    const { controller, pull, scan, exists } = aufbau();
    pull.mockResolvedValue({ ok: true });
    await controller.pullNow();
    expect(controller.state.snapshot().status).toBe("ok");
    expect(pull).toHaveBeenCalledTimes(1);
    expect(exists).not.toHaveBeenCalled();
    expect(scan).not.toHaveBeenCalled();
  });
});
