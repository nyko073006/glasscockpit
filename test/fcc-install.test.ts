import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FCC_COMMIT, fccInstallArgs, fccInstallState } from "../src/core/fcc-release";
import { FccInstaller, UV_INSTALL_MACOS } from "../src/host/fcc-install";
import { Launcher } from "../src/host/launcher";

const login = vi.hoisted(() => vi.fn());
const execFile = vi.hoisted(() => vi.fn());
vi.mock("../src/host/login-shell", () => ({ readLoginShell: login }));
vi.mock("node:child_process", () => ({ execFile }));
// Keine persönlichen oder systemweiten Installationen in der Dateisystemprobe suchen.
vi.mock("../src/core/login-path", async importOriginal => ({
  ...await importOriginal<typeof import("../src/core/login-path")>(), fixedPaths: () => [],
}));

let dir: string;
let uvPath: string;
const source = `git+https://github.com/Alishahryar1/free-claude-code.git@${FCC_COMMIT}`;
const files = ["fcc-server", "fcc-codex"];
// uv 0.13.15, tool list --show-paths --show-version-specifiers
function listing(origin = source): string {
  return [
    `free-claude-code v1.0.0 [required:  ${origin}] (${dir}/tools/free-claude-code)`,
    ...files.map(name => `- ${name} (${join(dir, name)})`),
  ].join("\n") + "\n";
}

function linkPrograms() {
  const bin = join(dir, "tools", "free-claude-code", "bin");
  mkdirSync(bin, { recursive: true });
  for (const name of files) {
    writeFileSync(join(bin, name), "", { mode: 0o755 });
    symlinkSync(join(bin, name), join(dir, name));
  }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "fcc test "));
  uvPath = join(dir, "uv");
  writeFileSync(uvPath, "", { mode: 0o755 });
  login.mockReset().mockResolvedValue({ ok: true, dirs: [dir], lang: "de_DE.UTF-8" });
  execFile.mockReset();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function rig(platform: "darwin" | "win32" = "darwin") {
  const dirs = vi.fn(async () => [dir]);
  const binaries = new Set([uvPath]);
  const exists = (path: string) => binaries.has(path);
  const list = vi.fn(async (_file: string): Promise<string | null> => "");
  function installed() {
    linkPrograms();
    for (const name of files) binaries.add(join(dir, name));
    list.mockResolvedValue(listing());
  }
  const run = vi.fn(async (_file: string, _args: readonly string[]) => { installed(); return 0; });
  const installer = new FccInstaller({ platform, dirs, exists, run, list });
  return { installer, dirs, binaries, list, run, installed };
}

it("installiert auch bei Doppelklick genau einmal und prüft danach mit demselben uv", async () => {
  const { installer, run, list, dirs } = rig();
  expect(await Promise.all([installer.install(), installer.install()])).toEqual(["installed", "installed"]);
  expect(run).toHaveBeenCalledExactlyOnceWith(uvPath, ["tool", "install", source]);
  expect(list.mock.calls).toEqual([[uvPath], [uvPath]]);
  expect(dirs).toHaveBeenCalledTimes(1);
});

it("meldet auch einen erst bei der Nachprüfung erkannten Konflikt an den Assistenten", async () => {
  const { installer, run, list } = rig();
  list.mockResolvedValueOnce("").mockResolvedValueOnce(listing("fremd"));
  expect(await installer.install()).toBe("conflict");
  expect(run).toHaveBeenCalledOnce();
});

it("prüft neue absolute Login-Pfade und gibt den offiziellen Befehl nur zum Kopieren aus", async () => {
  const { installer, run, list, dirs, binaries } = rig();
  binaries.add("relativ/uv");
  dirs.mockResolvedValueOnce(["relativ", ""]);
  expect(await installer.install()).toBe("missing-uv");
  expect(await installer.findUv()).toBe(uvPath);
  expect(run).not.toHaveBeenCalled();
  expect(list).not.toHaveBeenCalled();
  expect(UV_INSTALL_MACOS).toBe("curl -LsSf https://astral.sh/uv/install.sh | sh");
});

it("startet unter Windows auch bei vorhandenem uv nichts", async () => {
  const { installer, run, list, dirs } = rig("win32");
  expect(await installer.findUv()).toBeNull();
  expect(await installer.installState()).toBe("absent");
  expect(await installer.install()).toBe("unsupported");
  expect(dirs).not.toHaveBeenCalled();
  expect(list).not.toHaveBeenCalled();
  expect(run).not.toHaveBeenCalled();
});

it("übernimmt einen gepinnten Stand ohne Installation und beachtet Paketgrenzen", async () => {
  const { installer, installed, list, run } = rig();
  installed();
  list.mockResolvedValue("anderes v1.0 (/tools/anderes)\n- anderes (/bin/anderes)\n" + listing());
  expect(await installer.installState()).toBe("installed");
  expect(await installer.install()).toBe("installed");
  expect(run).not.toHaveBeenCalled();
});

it("akzeptiert eigene Befehle namens fcc oder FCC nicht als Nachweis", async () => {
  const { installer, binaries, list, run } = rig();
  for (const name of ["fcc", "FCC"]) binaries.add(join(dir, name));
  list.mockResolvedValue(`fcc v1.0 [required:  ${source}] (/tools/fcc)\n- fcc (${dir}/fcc)\n`);
  expect(await installer.installState()).toBe("absent");
  expect(run).not.toHaveBeenCalled();
});

it("überschreibt weder abweichende Pakete noch fremde oder fehlende Programme", async () => {
  const { installer, installed, list, binaries, run } = rig();
  installed();
  for (const output of [
    listing(source.slice(0, -1)), listing(source + "a"), listing(source.replace("Alishahryar1", "fremd")),
    listing().replace(` [required:  ${source}]`, ""), listing().replace("- fcc-codex", "anderes v1.0 (/tools/anderes)\n- fcc-codex"),
    listing().replace(`(${dir}/fcc-server)`, "(/anders/fcc-server)"), listing() + listing(), "",
  ]) {
    list.mockResolvedValue(output);
    expect(await installer.installState()).toBe("conflict");
    expect(await installer.install()).toBe("conflict");
  }
  list.mockResolvedValue(listing());
  binaries.delete(join(dir, "fcc-codex"));
  expect(await installer.installState()).toBe("conflict");
  expect(await installer.install()).toBe("conflict");
  expect(run).not.toHaveBeenCalled();
});

it("erkennt die echte uv-Ausgabeform eines lokalen Ordners als Konflikt, ohne uv zu starten", async () => {
  const { installer, installed, list, run } = rig();
  installed();
  list.mockResolvedValue(listing("file:///Users/jemand/free-claude-code"));
  expect(await installer.installState()).toBe("conflict");
  expect(await installer.install()).toBe("conflict");
  expect(run).not.toHaveBeenCalled();
});

it("löst die FCC-Programme für Installer und Launcher mit derselben Funktion auf", async () => {
  const { installer, installed } = rig();
  installed();
  const app = launcher();
  login.mockResolvedValue({ ok: true, dirs: ["relativ", dir], lang: null });
  expect(await installer.installState()).toBe("installed");
  expect(await app.programPath("fcc-server")).toBe(join(dir, "fcc-server"));
  expect(await app.programPath("fcc-codex")).toBe(join(dir, "fcc-codex"));
  for (const file of ["host/fcc-install.ts", "host/launcher.ts"]) {
    const code = readFileSync(join(__dirname, "..", "src", file), "utf8");
    expect(code).toContain("findFccProgram(");
  }
  expect(readFileSync(join(__dirname, "..", "src/host/fcc-install.ts"), "utf8")).not.toMatch(/\bfindBinary\(/);
});

it.each([null, "unlesbar", "- fcc-server", "- fremd (/bin/fremd)", "anderes v1.0 (/tools/anderes)\nunlesbar"])(
  "ordnet fehlende oder beschädigte uv-Ausgaben als unlesbar ein (Fall %#)", output => {
    expect(fccInstallState(output, join(dir, "fcc-server"), join(dir, "fcc-codex"), () => true)).toBe("unreadable");
  });

it("wertet einen fehlenden Einstiegspunkt bei lesbarer uv-Liste als Konflikt", async () => {
  const { installer, binaries, list, run } = rig();
  for (const name of files) binaries.add(join(dir, name));
  list.mockResolvedValue(listing());
  expect(await installer.installState()).toBe("conflict");
  expect(await installer.install()).toBe("conflict");
  expect(run).not.toHaveBeenCalled();
});

it("trennt Fehler der Programmsuche von Fehlern beim Lesen der uv-Liste", async () => {
  const list = vi.fn(async (): Promise<string | null> => listing());
  const installer = new FccInstaller({
    platform: "darwin", dirs: async () => [dir], list, run: vi.fn(),
    exists: path => { if (path === uvPath) return true; throw Error(); },
  });
  expect(await installer.installState()).toBe("conflict");
  list.mockResolvedValueOnce("");
  expect(await installer.installState()).toBe("conflict");
  list.mockResolvedValueOnce("unlesbar");
  expect(await installer.installState()).toBe("unreadable");
  list.mockRejectedValueOnce(Error());
  expect(await installer.installState()).toBe("unreadable");
});

it("liest nach einer sameFile-Ausnahme bis zum Ende der Liste weiter", () => {
  const sameFile = vi.fn(() => { throw Error(); });
  const state = (output: string) => fccInstallState(output, join(dir, "fcc-server"), join(dir, "fcc-codex"), sameFile);
  expect(state(listing())).toBe("conflict");
  expect(sameFile).toHaveBeenCalledOnce();
  expect(state(listing() + "unlesbar")).toBe("unreadable");
});

it("meldet auch bei anderer Quelle einen späteren Parsefehler als unlesbare Liste", () => {
  expect(fccInstallState(listing("fremd") + "unlesbar", null, null, () => false)).toBe("unreadable");
});

it("bricht schon vor der Installation bei nicht lesbarer Liste ab", async () => {
  const { installer, list, run } = rig();
  for (const output of [null, "unlesbar", "- fcc-server"]) {
    list.mockResolvedValue(output);
    expect(await installer.installState()).toBe("unreadable");
    expect(await installer.install()).toBe("unreadable");
  }
  expect(run).not.toHaveBeenCalled();
});

it("meldet Prozessfehler und fehlenden Nachweis ohne Ausgaben und lässt einen neuen Versuch zu", async () => {
  const { installer, run } = rig();
  run.mockResolvedValueOnce(1).mockRejectedValueOnce(new Error("stdout und stderr")).mockResolvedValueOnce(0);
  for (let i = 0; i < 3; i++) expect(await installer.install()).toBe("failed");
  expect(await installer.install()).toBe("installed");
  expect(run).toHaveBeenCalledTimes(4);
});

function launcher(base: Record<string, string> = {}) {
  return new Launcher(vi.fn(), undefined, undefined, { platform: "darwin", env: () => base });
}

it("findet frisch eingerichtetes uv auch außerhalb des alten PATH und prüft die Ausführbarkeit", async () => {
  const app = launcher({ XDG_BIN_HOME: dir });
  login.mockResolvedValue({ ok: true, dirs: [], lang: null });
  chmodSync(uvPath, 0o644);
  expect(await app.fccInstaller.findUv()).toBeNull();
  chmodSync(uvPath, 0o755);
  expect(await app.fccInstaller.findUv()).toBe(uvPath);
  const first = join(dir, "anderes");
  mkdirSync(join(first, "uv"), { recursive: true });
  login.mockResolvedValue({ ok: true, dirs: [first, dir], lang: null });
  expect(await app.fccInstaller.findUv()).toBe(uvPath);
  expect(execFile).not.toHaveBeenCalled();
});

it("verwendet nach der erneuten Prüfung für uv und Server dieselbe Login-Umgebung", async () => {
  const app = launcher({ PATH: "/alt" });
  login.mockResolvedValueOnce({ ok: true, dirs: ["/alt"], lang: "alt" });
  await app.pathDirs();
  let present = false;
  execFile.mockImplementation((_file, args, _options, done) => {
    if (args[1] === "install") {
      present = true;
      linkPrograms();
    }
    done(null, present ? listing() : "", "");
  });
  expect(await app.fccInstaller.install()).toBe("installed");
  expect(await app.programPath("fcc-server")).toBe(join(dir, "fcc-server"));
  const env = await app.loginEnvironment();
  expect(env.PATH.split(":")[0]).toBe(dir);
  expect(env.LANG).toBe("de_DE.UTF-8");
  expect(await app.pathDirs()).toEqual(["/alt"]);
  const check = ["tool", "list", "--show-paths", "--show-version-specifiers", "--offline", "--color", "never"];
  expect(execFile.mock.calls.map(call => call[1])).toEqual([check, fccInstallArgs(), check]);
  expect(execFile.mock.calls.map(call => call[2].timeout)).toEqual([10000, 0, 10000]);
  for (const [file, , options] of execFile.mock.calls) {
    expect(file).toBe(uvPath);
    expect(options).toMatchObject({ env, windowsHide: true, shell: false });
  }
});

it("nutzt bei gescheiterter neuer Login-Abfrage die bekannten Pfade ohne rohe Fehlermeldung", async () => {
  const notice = vi.fn();
  const app = new Launcher(notice, undefined, undefined, { platform: "darwin", env: () => ({}) });
  await app.pathDirs();
  login.mockResolvedValueOnce({ ok: false, reason: () => "roher Prozessfehler" });
  expect(await app.fccInstaller.findUv()).toBe(uvPath);
  expect(login).toHaveBeenCalledTimes(2);
  expect((await app.loginEnvironment()).LANG).toBe("de_DE.UTF-8");
  expect(notice).not.toHaveBeenCalled();
});

it("weist ein am gemeldeten Ort ausgetauschtes Programm zurück", async () => {
  const { installer, installed, run } = rig();
  installed();
  const server = join(dir, "fcc-server");
  unlinkSync(server);
  writeFileSync(server, "", { mode: 0o755 });
  expect(await installer.installState()).toBe("conflict");
  expect(await installer.install()).toBe("conflict");
  expect(run).not.toHaveBeenCalled();
});

it("sperrt bei einer fremden stderr-Zeile trotz Exit 0 jede Installation", async () => {
  execFile.mockImplementation((_file, _args, _options, done) => done(null, "", "No tools installed\nfremde Zeile"));
  const { fccInstaller } = launcher();
  expect(await fccInstaller.installState()).toBe("unreadable");
  expect(await fccInstaller.install()).toBe("unreadable");
  expect(execFile.mock.calls.map(call => call[1][1])).toEqual(["list", "list"]);
});

it("bricht den gemeinsamen uv-Lauf erst beim letzten Abbruch ab", async () => {
  const { fccInstaller } = launcher();
  const a = new AbortController();
  const b = new AbortController();
  execFile.mockImplementationOnce((_file, _args, _options, done) => done(null, "", ""))
    .mockImplementationOnce((_file, _args, options, done) => {
      options.signal?.addEventListener("abort", () => done(Error(), "", ""));
    });
  const results = [fccInstaller.install(a.signal), fccInstaller.install(b.signal)];
  await new Promise(resolve => setImmediate(resolve));
  expect(execFile).toHaveBeenCalledTimes(2);
  const signal = execFile.mock.calls[1][2].signal;
  a.abort();
  expect(signal?.aborted).toBe(false);
  b.abort();
  expect(signal.aborted).toBe(true);
  expect(await Promise.all(results)).toEqual(["failed", "failed"]);
  expect(execFile).toHaveBeenCalledTimes(2);
});

it("behandelt die leere Werkzeugliste und gibt bei Installationsfehlern keine Prozessausgaben weiter", async () => {
  execFile.mockImplementationOnce((_file, _args, _options, done) => done(null, "", "No tools installed\n"))
    .mockImplementationOnce((_file, _args, _options, done) => done(new Error("Fehler"), "stdout", "stderr"));
  expect(await launcher().fccInstaller.install()).toBe("failed");
  expect(execFile).toHaveBeenCalledTimes(2);
  expect(execFile.mock.calls[1][1]).toEqual(fccInstallArgs());
});
