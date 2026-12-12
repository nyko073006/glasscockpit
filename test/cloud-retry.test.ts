import { describe, expect, it, vi } from "vitest";
import { parseFindOutcome, retryAfterCloudFailure, shouldDiagnose, type ScanResult } from "../src/core/cloud-retry";
import type { PullResult } from "../src/core/pull-state";

const first: PullResult = { ok: false, stderr: "fatal: erster Pull" };
const second: PullResult = { ok: false, stderr: "error: file x.pack is far too short" };
const found = (...paths: string[]): ScanResult => ({ ok: true, paths });
const failed: ScanResult = { ok: false, reason: "exit 1" };

function setup() {
  let clock = 0;
  return {
    scan: vi.fn(async (): Promise<ScanResult> => found()),
    download: vi.fn(async (_path: string) => true),
    pull: vi.fn(async (): Promise<PullResult> => ({ ok: true })),
    freeBytes: vi.fn(() => 400_000_000),
    sleep: vi.fn(async (ms: number) => { clock += ms; }),
    now: () => clock,
    advance: (ms: number) => { clock += ms; },
    warn: vi.fn(),
  };
}

describe("shouldDiagnose", () => {
  it("prüft nur gewöhnliche Pull-Fehler", () => {
    for (const result of [{ ok: true }, { ...first, notFound: true }, { ...first, timedOut: true }, { ...first, noVault: true }] as const) {
      expect(shouldDiagnose(result)).toBe(false);
    }
    expect(shouldDiagnose(first)).toBe(true);
  });
});

describe("parseFindOutcome", () => {
  it.each([
    ["a\0b c\0", ["a", "b c"]],
    ["a\nb\0u\u0308\0", ["a\nb", "u\u0308"]],
  ] as const)("trennt %j ausschließlich an Nullzeichen", (stdout, paths) => {
    expect(parseFindOutcome({ exitCode: 0, stdout, stderr: "" })).toEqual({ ok: true, paths });
  });
  it("akzeptiert ausschließlich Zugriffsfehler bei Exit 1", () => {
    expect(parseFindOutcome({ exitCode: 1, stdout: "a\0", stderr: "find: x: Permission denied\n" })).toEqual(found("a"));
  });
  it.each([
    ["find: /nix/: No such file or directory", "find: /nix/: No such file or directory"],
    ["find: x: Permission denied\nother error", "find: x: Permission denied"],
    ["\n", "exit 1"],
  ])("liefert den Grund für stderr %j", (stderr, reason) => {
    expect(parseFindOutcome({ exitCode: 1, stdout: "a\0", stderr })).toEqual({ ok: false, reason });
  });
  it("verwirft Teilausgaben bei Pufferüberlauf", () => {
    expect(parseFindOutcome({ exitCode: 0, stdout: "a\0", stderr: "", failed: "maxBuffer" }).ok).toBe(false);
  });
});

describe("retryAfterCloudFailure", () => {
  it.each(["Wurf", "Ablehnung"])("arbeitet nach %s eines Downloads alle acht Pfade ab", async art => {
    const deps = setup();
    const paths = [..."abcdefgh"];
    deps.scan.mockResolvedValueOnce(found(...paths));
    deps.download.mockImplementation(path => {
      if (path === "a") {
        const error = new Error("Download fehlgeschlagen");
        if (art === "Wurf") throw error;
        return Promise.reject(error);
      }
      return new Promise(resolve => setTimeout(() => resolve(true), 0));
    });
    await expect(retryAfterCloudFailure(first, 2000, deps)).resolves.toEqual({ ok: true });
    expect(deps.download.mock.calls.flat()).toEqual(paths);
    expect(deps.pull).toHaveBeenCalledTimes(1);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(deps.download).toHaveBeenCalledTimes(paths.length);
  });
  it.each(["erste Suche", "Warteschleife", "Schlusssuche"])("warnt bei Ausnahme in der Phase %s", async phase => {
    const deps = setup();
    deps.pull.mockResolvedValue(second);
    if (phase !== "erste Suche") deps.scan.mockResolvedValueOnce(found("a"));
    if (phase === "Schlusssuche") deps.scan.mockResolvedValueOnce(found());
    if (phase === "Warteschleife") deps.scan.mockRejectedValueOnce(new Error(phase));
    else deps.scan.mockImplementationOnce(() => { throw new Error(phase); });
    await expect(retryAfterCloudFailure(first, 2000, deps)).resolves.toBe(phase === "erste Suche" ? first : second);
    expect(deps.warn).toHaveBeenCalledExactlyOnceWith(phase);
    expect(deps.pull).toHaveBeenCalledTimes(phase === "erste Suche" ? 0 : 1);
  });
  it("behält bei gescheiterter Suche den ersten Fehler und warnt", async () => {
    const deps = setup();
    deps.scan.mockResolvedValue(failed);
    expect(await retryAfterCloudFailure(first, 2000, deps)).toBe(first);
    expect(deps.pull).not.toHaveBeenCalled();
    expect(deps.warn).toHaveBeenCalledExactlyOnceWith("exit 1");
  });
  it("behält bei null Pfaden den ersten Fehler ohne Download oder Pull", async () => {
    const deps = setup();
    expect(await retryAfterCloudFailure(first, 2000, deps)).toBe(first);
    expect(deps.scan).toHaveBeenCalledTimes(1);
    expect(deps.download).not.toHaveBeenCalled();
    expect(deps.pull).not.toHaveBeenCalled();
  });
  it("lädt zwei Pfade und wiederholt den Pull, wenn sie nach einer Runde weg sind", async () => {
    const deps = setup();
    deps.scan.mockResolvedValueOnce(found("a", "b"));
    deps.download.mockResolvedValueOnce(false);
    expect(await retryAfterCloudFailure(first, 2000, deps)).toEqual({ ok: true });
    expect(deps.pull).toHaveBeenCalledTimes(1);
    expect(deps.download.mock.calls).toEqual([["a"], ["b"]]);
    expect(deps.sleep).toHaveBeenCalledExactlyOnceWith(500);
    expect(deps.scan).toHaveBeenCalledTimes(2);
  });
  it("lädt sechs Pfade mit höchstens vier gleichzeitig offenen Downloads", async () => {
    const deps = setup();
    const paths = ["a", "b", "c", "d", "e", "f"];
    deps.scan.mockResolvedValueOnce(found(...paths));
    let active = 0;
    let peak = 0;
    deps.download.mockImplementation(async () => {
      peak = Math.max(peak, ++active);
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      active--;
      return true;
    });
    await retryAfterCloudFailure(first, 2000, deps);
    expect(peak).toBe(4);
    expect(deps.download.mock.calls.flat().sort()).toEqual(paths);
  });
  it("startet ab der Frist keine Downloads und keine Warteschleife mehr", async () => {
    const deps = setup();
    deps.scan.mockResolvedValueOnce(found(..."abcdefgh"));
    deps.download.mockImplementation(async () => { deps.advance(1000); return true; });
    await retryAfterCloudFailure(first, 2000, deps);
    expect(deps.download.mock.calls.flat()).toEqual(["a", "b"]);
    expect(deps.sleep).not.toHaveBeenCalled();
    expect(deps.pull).toHaveBeenCalledTimes(1);
  });
  it("begrenzt die Rundenzahl auch bei einem Uhrsprung rückwärts", async () => {
    const deps = setup();
    deps.scan.mockResolvedValue(found("a"));
    deps.sleep.mockImplementationOnce(async ms => { deps.advance(ms - 60_000); });
    const waitMs = 1200;
    await retryAfterCloudFailure(first, waitMs, deps);
    expect(deps.sleep.mock.calls.length).toBeLessThanOrEqual(Math.ceil(waitMs / 500));
    expect(deps.pull).toHaveBeenCalledTimes(1);
  });
  it("kürzt den letzten Schlaf um die Laufzeit der Suche", async () => {
    const deps = setup();
    deps.scan.mockResolvedValueOnce(found("a")).mockImplementation(async () => {
      deps.advance(450);
      return found("a");
    });
    await retryAfterCloudFailure(first, 1000, deps);
    expect(deps.sleep.mock.calls.flat()).toEqual([500, 50]);
  });
  it("nennt nach Ablauf von 2000 ms die abschließend gezählten Pfade und den freien Speicher", async () => {
    const deps = setup();
    deps.scan.mockResolvedValue(found("a", "b")).mockResolvedValueOnce(found("a", "b", "c"));
    deps.pull.mockResolvedValue(second);
    expect(await retryAfterCloudFailure(first, 2000, deps)).toEqual({ ...second, cloud: { count: 2, freeBytes: 400_000_000 } });
    expect(deps.sleep.mock.calls).toEqual([[500], [500], [500], [500]]);
    expect(deps.pull).toHaveBeenCalledTimes(1);
    expect(deps.scan).toHaveBeenCalledTimes(6);
  });
  it("wiederholt den Pull ohne Wartezeit, wenn alle Downloads scheitern", async () => {
    const deps = setup();
    deps.scan.mockResolvedValue(found("a", "b"));
    deps.download.mockResolvedValue(false);
    await retryAfterCloudFailure(first, 2000, deps);
    expect(deps.sleep).not.toHaveBeenCalled();
    expect(deps.pull).toHaveBeenCalledTimes(1);
  });
  it("warnt bei Suchfehler in der Warteschleife und wiederholt den Pull", async () => {
    const deps = setup();
    deps.scan.mockResolvedValueOnce(found("a")).mockResolvedValue(failed);
    await retryAfterCloudFailure(first, 2000, deps);
    expect(deps.sleep).toHaveBeenCalledTimes(1);
    expect(deps.warn).toHaveBeenCalledExactlyOnceWith("exit 1");
    expect(deps.pull).toHaveBeenCalledTimes(1);
  });
  it.each([found(), failed])("behält bei abschließender Suche ohne bestätigte Pfade den zweiten Git-Fehler", async last => {
    const deps = setup();
    deps.scan.mockResolvedValueOnce(found("a")).mockResolvedValueOnce(found()).mockResolvedValueOnce(last);
    deps.pull.mockResolvedValue(second);
    expect(await retryAfterCloudFailure(first, 2000, deps)).toBe(second);
    expect(deps.scan).toHaveBeenCalledTimes(3);
    expect(deps.freeBytes).not.toHaveBeenCalled();
    if (last.ok) expect(deps.warn).not.toHaveBeenCalled();
    else expect(deps.warn).toHaveBeenCalledExactlyOnceWith(last.reason);
  });
});
