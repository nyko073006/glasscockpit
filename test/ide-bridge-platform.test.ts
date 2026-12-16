import { beforeEach, describe, expect, it, vi } from "vitest";

// Abend 42, Task 6: Unter Windows gibt es kein ps. parentPid startet dort keinen Prozess und liefert null; auf dem Mac ruft es ps
// und trägt windowsHide: true.
const { execFileSync } = vi.hoisted(() => ({ execFileSync: vi.fn() }));
vi.mock("node:child_process", () => ({ execFileSync }));
vi.mock("obsidian", () => ({ ItemView: class {}, MarkdownView: class {}, FileView: class {}, FileSystemAdapter: class {}, Modal: class {}, Notice: class {} }));
vi.mock("@codemirror/view", () => ({ EditorView: { updateListener: { of: () => ({}) } } }));
vi.mock("../src/host/ide-diff-fs", () => ({ readOldFile: async () => "alt" }));

import { IdeBridge, parentPid, type IdeBridgeDeps } from "../src/host/ide-bridge";
import { IdeServer } from "../src/host/ide-server";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import { SessionManager } from "../src/core/session-manager";
import { FakePty, spec } from "./helpers/fakes";

beforeEach(() => { execFileSync.mockReset(); });

it.each([true, false])("verwirft bei manager.onChange nur ungebundene Suchergebnisse (Treffer: %s)", found => {
  const manager = new SessionManager(s => Object.assign(new FakePty(s), { pid: s.id === "a" ? 10 : 20 }));
  manager.spawn(spec("a"));
  const bridge = new IdeBridge({} as never, {} as never, {
    settings: () => DEFAULT_SETTINGS, platform: "darwin", home: "/home", vaultBase: () => null,
    sessions: () => manager.ids().map(id => ({ id, pid: manager.pidOf(id), provider: { id: "claude", ide: true } })),
    ptyPid: id => manager.pidOf(id), attention: vi.fn(),
  });
  manager.onChange(() => bridge.sessionsChanged());
  const client = { id: 1, pid: 20 };
  execFileSync.mockReturnValue(found ? "10" : "0");
  expect(bridge["allowClient"]({ id: 1, pid: null })).toBe(false);
  expect(bridge["allowClient"](client)).toBe(found);
  expect(bridge["allowClient"](client)).toBe(found);
  expect(execFileSync).toHaveBeenCalledTimes(1);
  expect(bridge["allowClient"]({ id: 2, pid: 30 })).toBe(found);
  expect(execFileSync).toHaveBeenCalledTimes(2);
  execFileSync.mockImplementation(() => { throw Error(); });
  manager.spawn(spec("b"));
  expect(bridge["allowClient"]({ id: 2, pid: 30 })).toBe(found);
  if (found) expect(execFileSync).toHaveBeenCalledTimes(2);
  else expect(execFileSync.mock.calls.length).toBeGreaterThan(2);
  // Nur ein noch ungebundener Client darf den neuen direkten PID-Treffer b übernehmen.
  expect(bridge["allowClient"](client)).toBe(true);
  expect(bridge["bindings"].get(client.id)?.session).toBe(found ? "a" : "b");
});

it("bindet eine Verbindung an genau eine laufende PTY und schließt bei Widerruf nur FCC-Diffs", async () => {
  const settings = { ...DEFAULT_SETTINGS, ideDiff: true, fccIdeBridge: true };
  const sessions: ReturnType<IdeBridgeDeps["sessions"]> = [
    { id: "c", pid: 10, provider: { id: "claude", ide: true } },
    { id: "f", pid: 20, provider: { id: "fcc-proxy", ide: true } },
  ];
  const bridge = new IdeBridge({} as never, {} as never, {
    settings: () => settings, platform: "darwin", home: "/home", vaultBase: () => "/vault",
    sessions: () => sessions, ptyPid: id => sessions.find(s => s.id === id)?.pid, attention: vi.fn(),
  });
  const start = vi.spyOn(IdeServer.prototype, "start").mockResolvedValue(1);
  try {
    await bridge.sync();
    const server = bridge["server"]!;
    vi.spyOn(server, "port", "get").mockReturnValue(1234);
    const claude = { id: 1, pid: 10 }, fcc = { id: 2, pid: 20 };
    vi.spyOn(server, "clients").mockReturnValue([claude, fcc]);
    const allowed = server["deps"].allowClient;
    expect(allowed({ id: 3, pid: null })).toBe(false);
    expect(allowed(claude)).toBe(true);
    expect(allowed(fcc)).toBe(true);
    expect(bridge.env(sessions[1].provider!)).not.toBeNull();
    const show = vi.spyOn(bridge["tabs"], "show").mockImplementation(() => {});
    const hide = vi.spyOn(bridge["tabs"], "hide").mockImplementation(() => {});
    const diff = bridge["diff"];
    const args = { oldFilePath: "/a", newFilePath: "/a", newFileContents: "neu", tabName: "gleich" };
    const normal = diff.handlers().openDiff(args, claude.id);
    const proxy = diff.handlers().openDiff(args, fcc.id);
    await vi.waitFor(() => expect(diff.pending).toBe(2));
    settings.fccIdeBridge = false;
    await bridge.sync();
    expect(diff.pending).toBe(1);
    expect((await proxy).content[0].text).toBe("DIFF_REJECTED");
    expect(hide.mock.calls).toEqual([[show.mock.calls[1][1]]]);
    expect(diff.decide(show.mock.calls[0][1], "accepted")).toBe(true);
    expect((await normal).content[0].text).toBe("FILE_SAVED");
    expect(allowed(fcc)).toBe(false);
    expect(bridge.env(sessions[1].provider!)).toBeNull();
    expect(bridge.env(sessions[0].provider!)).not.toBeNull();
    const mention = vi.spyOn(bridge["editor"], "mention");
    expect(bridge.mention("f")).toBe("no-client");
    expect(mention).not.toHaveBeenCalled();
    expect(allowed(claude)).toBe(true);
    settings.fccIdeBridge = true;
    sessions[1].pid = 30;
    sessions[0].pid = 20;
    expect(allowed(fcc)).toBe(false);
    expect(allowed({ id: 4, pid: 20 })).toBe(true);
  } finally {
    await bridge.stop();
    start.mockRestore();
  }
});

it.each(["darwin", "win32"] as const)("behandelt eine unbekannte PID auf %s gemäß Plattformgrenze", async platform => {
  const bridge = new IdeBridge({} as never, {} as never, {
    settings: () => DEFAULT_SETTINGS, platform, home: "/home", vaultBase: () => null,
    sessions: () => [{ id: "c", pid: 10, provider: { id: "claude", ide: true } }],
    ptyPid: () => 10, attention: vi.fn(),
  });
  const start = vi.spyOn(IdeServer.prototype, "start").mockResolvedValue(1);
  try {
    await bridge.sync();
    const allowed = bridge["server"]!["deps"].allowClient;
    expect(allowed({ id: 1, pid: 99 })).toBe(platform === "win32");
    expect(allowed({ id: 2, pid: 10 })).toBe(true);
    if (platform === "win32") expect(execFileSync).not.toHaveBeenCalled();
  } finally {
    await bridge.stop();
    start.mockRestore();
  }
});

describe("parentPid (IDE-Brücke)", () => {
  it("win32: startet keinen Prozess und liefert null", () => {
    execFileSync.mockReturnValue("1234\n");
    expect(parentPid(4242, "win32")).toBeNull();
    expect(execFileSync).not.toHaveBeenCalled();
  });
  it("darwin: ruft ps mit windowsHide: true und liest die Eltern-pid", () => {
    execFileSync.mockReturnValue("1234\n");
    expect(parentPid(4242, "darwin")).toBe(1234);
    expect(execFileSync).toHaveBeenCalledTimes(1);
    expect(execFileSync).toHaveBeenCalledWith("ps", ["-o", "ppid=", "-p", "4242"], { encoding: "utf8", timeout: 1000, windowsHide: true });
  });
  it("darwin: scheitert ps oder liefert es Unsinn, ist die Antwort null", () => {
    execFileSync.mockImplementation(() => {
      throw new Error("ps fehlt");
    });
    expect(parentPid(4242, "darwin")).toBeNull();
    execFileSync.mockReset();
    execFileSync.mockReturnValue("0\n");
    expect(parentPid(4242, "darwin")).toBeNull();
  });
});
