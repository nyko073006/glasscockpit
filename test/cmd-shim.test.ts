import { join } from "node:path";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { Launcher } from "../src/host/launcher";
import { describe, expect, it, vi } from "vitest";
import { cmdBatchCommandLine, cmdOverflow, cmdShimCommandLine, escapeCmdArgument, escapeCmdCommand } from "../src/core/cmd-shim";

// Erwartungen von Hand nach dem Verfahren von cross-spawn (escapeArgument mit doubleEscape) gerechnet:
// Backslashes vor " und am Ende verdoppeln, " → \", in " einschließen, dann Metazeichen zweimal mit ^ versehen.
describe("escapeCmdArgument", () => {
  it("& wird in Anführungszeichen gesetzt und doppelt mit ^ geschützt", () => {
    expect(escapeCmdArgument("a&b")).toBe('^^^"a^^^&b^^^"');
  });
  it("%PATH% wird nicht expandiert: beide % mit ^", () => {
    expect(escapeCmdArgument("%PATH%")).toBe('^^^"^^^%PATH^^^%^^^"');
  });
  it("^ wird verdoppelt und dann nochmals", () => {
    expect(escapeCmdArgument("^")).toBe('^^^"^^^^^^^"');
  });
  it('Anführungszeichen im Text: \\" und beide Schichten ^', () => {
    expect(escapeCmdArgument('"x"')).toBe('^^^"\\^^^"x\\^^^"^^^"');
  });
  it("Backslash am Ende wird verdoppelt, Leerzeichen mit ^", () => {
    expect(escapeCmdArgument("C:\\Pfad mit Leer\\")).toBe('^^^"C:\\Pfad^^^ mit^^^ Leer\\\\^^^"');
  });
  it("Zeilenumbruch (\\n, \\r\\n, \\r) wird zu einem Leerzeichen", () => {
    const erwartet = '^^^"zeile1^^^ zeile2^^^"';
    expect(escapeCmdArgument("zeile1\nzeile2")).toBe(erwartet);
    expect(escapeCmdArgument("zeile1\r\nzeile2")).toBe(erwartet);
    expect(escapeCmdArgument("zeile1\rzeile2")).toBe(erwartet);
  });
  it("Klammern, !, |, ;, Komma, *, ? bekommen ^", () => {
    expect(escapeCmdArgument("(x)!")).toBe('^^^"^^^(x^^^)^^^!^^^"');
    expect(escapeCmdArgument("a|b;c,d*e?")).toBe('^^^"a^^^|b^^^;c^^^,d^^^*e^^^?^^^"');
  });
  it("Umlaute bleiben unverändert", () => {
    expect(escapeCmdArgument("Jürgen")).toBe('^^^"Jürgen^^^"');
  });
});

describe("escapeCmdCommand", () => {
  it("Leerzeichen im Pfad bekommt ^, keine Anführungszeichen, Umlaute bleiben", () => {
    expect(escapeCmdCommand("C:\\Users\\Jürgen Müller\\npm\\claude.cmd")).toBe("C:\\Users\\Jürgen^ Müller\\npm\\claude.cmd");
  });
  it("Metazeichen nur einmal: Klammern im Pfad", () => {
    expect(escapeCmdCommand("C:\\Program Files (x86)\\npm\\claude.cmd")).toBe("C:\\Program^ Files^ ^(x86^)\\npm\\claude.cmd");
  });
});

describe("cmdShimCommandLine", () => {
  const shim = "C:\\Users\\x\\AppData\\Roaming\\npm\\claude.cmd";
  const settings = "C:\\Users\\Jürgen Müller\\v\\.obsidian\\plugins\\glasscockpit\\.sessions\\id.settings.json";

  it("beginnt mit /d /s /c \" und endet mit \"", () => {
    const zeile = cmdShimCommandLine(shim, ["--settings", settings]);
    expect(zeile.startsWith('/d /s /c "')).toBe(true);
    expect(zeile.endsWith('"')).toBe(true);
  });
  it("Befehl einmal, jedes Argument doppelt escaped, durch Leerzeichen getrennt; der Pfad mit Leerzeichen und Umlaut bleibt ganz", () => {
    const zeile = cmdShimCommandLine(shim, ["--settings", settings]);
    expect(zeile).toBe(`/d /s /c "${shim} ${escapeCmdArgument("--settings")} ${escapeCmdArgument(settings)}"`);
    expect(zeile).toContain("Jürgen^^^ Müller");
  });
  it("ohne Argumente: nur der Befehl", () => {
    expect(cmdShimCommandLine(shim, [])).toBe(`/d /s /c "${shim}"`);
  });
  it("Startnachricht mit & und %PATH% erscheint nur in der geschützten Form", () => {
    const zeile = cmdShimCommandLine(shim, ["a&b %PATH%"]);
    expect(zeile).toBe(`/d /s /c "${shim} ^^^"a^^^&b^^^ ^^^%PATH^^^%^^^""`);
  });
});

describe("cmdBatchCommandLine", () => {
  it("übergibt an eine Batch-Datei Argumente mit Leerzeichen und leere Argumente in einfachen Quote-Paaren", () => {
    expect(cmdBatchCommandLine("C:\\Program Files\\Demo & Co\\demo.bat", ["a b", "", "a&b"])).toBe(
      '/d /e:on /v:off /s /c ""C:\\Program Files\\Demo & Co\\demo.bat" "a b" "" "a&b""',
    );
  });

  it.each(["%", "!", '"', "\n"])("verwirft mehrdeutige Batch-Argumente mit %j", (arg) => {
    expect(cmdBatchCommandLine("C:\\demo.bat", [arg])).toBeNull();
  });
});

it("quotiert den vollständigen Codex-Verweis vor der Längenprüfung des npm-Shims", async () => {
  const shim = "C:\\bin\\codex.cmd";
  const launcher = new Launcher(() => {}, undefined, undefined, {
    platform: "win32", env: () => ({ Path: "C:\\bin", CODEX_HOME: join(tmpdir(), crypto.randomUUID()) }), exists: path => path === shim,
  });
  const plan = (helpReference: string) => launcher.plan({
    kind: "codex", id: crypto.randomUUID(), name: "Tab", cwd: tmpdir(), createdAt: "",
  }, { startKind: "new", fresh: true, resumeConversations: true, fullscreen: false, effort: "aus",
    skipPermissions: false, helpReference });
  const ref = "C:\\Hilfe für A & B.txt";
  expect(await plan(ref)).toMatchObject({ ok: true, spawn: {
    args: cmdShimCommandLine(shim, ["-c", "developer_instructions=" + JSON.stringify(ref)]),
  } });
  expect(await plan("x".repeat(8192))).toMatchObject({ ok: true, helpOmitted: true,
    spawn: { args: cmdShimCommandLine(shim, []) } });
});

it("lässt bei 4700 Zeichen eigener Anweisungen nach dem Escaping nur die Codex-Erweiterung weg", async () => {
  const dir = await mkdtemp(join(tmpdir(), "codex-lang-"));
  const shim = "C:\\bin\\codex.cmd";
  try {
    await writeFile(join(dir, "config.toml"), 'developer_instructions = "' + "a b ".repeat(1175) + '"');
    const launcher = new Launcher(() => {}, undefined, undefined, {
      platform: "win32", env: () => ({ Path: "C:\\bin", CODEX_HOME: dir }), exists: path => path === shim,
    });
    const plan = await launcher.plan({
      kind: "codex", id: crypto.randomUUID(), name: "Tab", cwd: dir, createdAt: "",
    }, { startKind: "new", fresh: true, resumeConversations: true, fullscreen: false, effort: "aus",
      skipPermissions: false, helpReference: "Hilfe", prompt: "A & B" });
    expect(plan).toMatchObject({ ok: true, helpOmitted: true, spawn: { args: cmdShimCommandLine(shim, ["--", "A & B"]) } });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

it.each(["bat", "cmd"])("zählt bei .%s den cmd.exe-Pfad, Trenner und alle Schutzzeichen mit", ext => {
  const file = "C:\\Windows\\System32\\cmd.exe";
  const script = "C:\\Program Files\\codex." + ext;
  const format = ext === "bat" ? cmdBatchCommandLine : cmdShimCommandLine;
  const line = (n: number) => format(script, ["& " + "x".repeat(n)])!;
  const n = 8191 - file.length - 1 - line(0).length;
  expect(cmdOverflow(file, line(n))).toBeNull();
  expect(cmdOverflow(file, line(n + 1))).toBe(8192);
});

it("meldet fehlende Hilfe je Programmpfad und Plugin-Lauf erst nach erfolgreichem Start", async () => {
  const notice = vi.fn();
  let dir = "C:\\eins";
  const makeLauncher = () => new Launcher(() => {}, undefined, undefined, {
    platform: "win32", env: () => ({ Path: "C:\\eins;C:\\zwei", CODEX_HOME: join(tmpdir(), crypto.randomUUID()) }),
    exists: path => path === dir + "\\codex.bat", onHelpOmitted: notice,
  });
  const plan = async (launcher: Launcher) => {
    const result = await launcher.plan({
      kind: "codex", id: crypto.randomUUID(), name: "Tab", cwd: tmpdir(), createdAt: "",
    }, { startKind: "restore", fresh: false, resumeConversations: true, fullscreen: false, effort: "aus",
      skipPermissions: false, helpReference: "Hilfe" });
    expect(result).toMatchObject({ ok: true, helpOmitted: true });
    if (!result.ok) throw Error();
    return result;
  };
  const launcher = makeLauncher();
  await (await plan(launcher)).afterSpawn?.(false);
  const a = await plan(launcher), b = await plan(launcher);
  expect(notice).not.toHaveBeenCalled();
  await b.afterSpawn?.(true);
  await a.afterSpawn?.(true);
  expect(notice).toHaveBeenCalledOnce();
  dir = "C:\\zwei";
  await (await plan(launcher)).afterSpawn?.(true);
  expect(notice).toHaveBeenCalledTimes(2);
  await (await plan(makeLauncher())).afterSpawn?.(true);
  expect(notice).toHaveBeenCalledTimes(3);
});

it("startet codex.bat ohne die nicht darstellbare Hilfe, behält die Startnachricht und prüft sie weiter", async () => {
  const script = "C:\\bin\\codex.bat";
  const launcher = new Launcher(() => {}, undefined, undefined, {
    platform: "win32", env: () => ({ Path: "C:\\bin", CODEX_HOME: join(tmpdir(), crypto.randomUUID()) }), exists: path => path === script,
  });
  const plan = (prompt: string) => launcher.plan({
    kind: "codex", id: crypto.randomUUID(), name: "Tab", cwd: tmpdir(), createdAt: "",
  }, { startKind: "new", fresh: true, resumeConversations: true, fullscreen: false, effort: "aus",
    skipPermissions: false, helpReference: "Hilfe", prompt });
  expect(await plan("Hallo Welt")).toMatchObject({ ok: true, helpOmitted: true,
    spawn: { args: cmdBatchCommandLine(script, ["--", "Hallo Welt"]) } });
  expect(await plan("%PATH%")).toMatchObject({ ok: false });
  expect(await plan("x".repeat(8192))).toMatchObject({ ok: false });
});
