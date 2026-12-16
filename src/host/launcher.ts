import { texts, type Reason } from "../core/i18n";
import type { Texts } from "../core/texts/en";
import { accessSync, constants, statSync } from "fs";
import { homedir } from "os";
import { join } from "node:path";
import { codexHelpArgument } from "../core/provider-help";
import { readOptionalTextFile } from "./usage-fs";
import { buildArgs, buildEnv, buildTerminalEnv, findBinary, findFccProgram, notFoundMessage, tabTitle } from "../core/claude-launch";
import { type StartKind, planClaudeStart } from "../core/claude-start";
import { CLAUDE_BINARY, IDE_ENV_WAIT_MS, LOGIN_SHELL_TIMEOUT_MS, SHELL_FALLBACK } from "../core/constants";
import type { LaunchInfo } from "../core/diagnose";
import type { EffortStep } from "../core/effort";
import { fixedPaths, mergePath, windowsFixedPaths } from "../core/login-path";
import { type Platform, isAbsolutePath, joinPath, pathKey, splitPathList, system32Path } from "../core/platform-path";
import { smoothScrollStart } from "../core/smooth-wheel";
import { hookSettings, windowsSettings } from "../core/attention";
import { CMD_LINE_LIMIT, cmdBatchCommandLine, cmdOverflow, cmdShimCommandLine } from "../core/cmd-shim";
import type { SessionMeta } from "../core/session-manager";
import { type SessionRecord, claudeIdOf, conversationId, sessionTabTitle } from "../core/session-model";
import { type ShellSpawn, buildShellSpawn } from "../core/shell";
import type { FccStart } from "./fcc-session";
import { FccInstaller } from "./fcc-install";
import { readLoginShell } from "./login-shell";
import { splitCommandLine } from "../core/programs";
import { isFccKind, providerFor, supportsHandoff, type Provider, type ProviderId } from "../core/providers";
import type { SettingsFiles } from "./settings-files";
import { codexHookArgs, CODEX_SIGNAL_PATH, CODEX_SIGNAL_CWD } from "../core/codex-signal";
import { CodexSignalFile } from "./codex-signal-file";
import { HANDOFF_HOOK, HANDOFF_HOOK_ENV } from "./handoff-transfer";
import { transcriptExists } from "./transcript-reader";

/**
 * notice: graue Zeile für die Pane vor der Claude-Ausgabe. adoptClaudeId: neue Claude-ID, die der Eintrag
 * bekommen muss (der Aufrufer speichert sie). release: gibt den Limit-Platz frei, sobald gespawnt ist oder der Start scheitert.
 */
export type SpawnPlan =
  | { ok: true; helpOmitted?: boolean; ideEnabled?: boolean; beforeSpawn?: () => Promise<boolean>; afterSpawn?: (created: boolean) => Promise<void>; handoffPrivate?: boolean; spawn: ShellSpawn; meta: SessionMeta; notice: string | null; adoptClaudeId: string | null; codexSignals?: CodexSignalFile; clearCodexId?: boolean; release: () => void }
  | { ok: false; message: string };

/** Wie die Sitzung gestartet wird (Abend 11): Startart, erzwungen frisch, Einstellung „Unterhaltung fortsetzen“. */
export interface StartContext {
  fcc?: FccStart;
  startKind: StartKind;
  fresh: boolean;
  resumeConversations: boolean;
  /** Eingabezeile fest (Einstellung fixedPrompt, Abend 19f): Claude im Vollbild. */
  fullscreen: boolean;
  /** Effort der nächsten Claude-Sitzung (Einstellung nextEffort, bei jedem Start frisch); aus = kein Flag. */
  effort: EffortStep;
  /** Rechteabfragen überspringen (Einstellung skipPermissions, Abend 20): zum Startzeitpunkt gelesen. */
  skipPermissions: boolean;
  codexSkipPermissions?: boolean;
  /** Einstellung windowsShell (Abend 41, nur Shell-Tabs unter Windows); fehlt sie, gilt leer (automatisch). */
  windowsShell?: string;
  /** Startnachricht nur für diesen Start (Abend 19h). */
  prompt?: string;
  /** Exakter, einmalig autorisierter Auftrag für den reservierten Zieltab. */
  handoffPrompt?: string;
  /** null bedeutet, dass die Vorbereitung bereits vor der Programmwahl gescheitert ist. */
  helpReference?: null | string | ((ide: boolean, signals: boolean) => Promise<string>);
  handoffChannel?: { rpcPath: string; hookPath: string; instructions: string };
  /** Abend 33: Ausschluss für diese Sitzung (Regeln für --settings, graue Zeile); zum Startzeitpunkt berechnet, Shell-Tabs ignorieren ihn. */
  exclusion?: { settings: Record<string, unknown>; notice: string | null };
  /** Weich scrollen (Einstellung smoothScroll, Nachtrag 43f): Startzusätze für Claude; fehlt es, gilt aus. Shell-Tabs ignorieren es. */
  smoothScroll?: boolean;
}

/** Variablen der IDE-Brücke für Claude-Sitzungen; null, wenn sie aus ist oder nicht läuft. */
export type IdeEnvSource = (provider: Provider) => Record<string, string> | null | Promise<Record<string, string> | null>;

/** Plattform und Env, aus denen der Launcher PATH und Startumgebung bildet (Abend 41); Vorgabe darwin und process.env. */
export interface LauncherOptions {
  texts?: () => Texts;
  platform: Platform;
  env: () => Record<string, string | undefined>;
  /** Settings-Datei je Sitzung (nur Windows, Abend 41); fehlt sie, startet Claude dort nicht. */
  settingsFiles?: SettingsFiles;
  codexSignalDir?: string;
  fccReady?: () => boolean;
  onHelpOmitted?: () => void;
  /** %SystemRoot% für cmd.exe; fehlt er, gilt C:\Windows. Der Host liest ihn aus process.env, src/core nie. */
  systemRoot?: string;
  /** Ob ein Programm ausführbar vorhanden ist; Vorgabe: Dateisystem (Tests reichen einen Fake herein). */
  exists?: (path: string) => boolean;
}

interface LaunchEnv {
  dirs: string[];
  lang: string | null;
  origin: LaunchInfo["origin"];
  reason: Reason | null;
}

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Der Sitzungseintrag bestimmt Shell, eigenen Befehl oder Anbieter. Die Anbieter wählen die
 * Startstrategie, den PATH liefert die Login-Shell mit einer festen Liste als Rückfall.
 */
export class Launcher {
  readonly fccInstaller: FccInstaller;
  private readonly currentTexts: () => Texts;
  private readonly onFallback: (reason: string) => void;
  private readonly ideEnv: IdeEnvSource;
  private readonly ideWaitMs: number;
  private readonly options: LauncherOptions;
  private env: Promise<LaunchEnv> | null = null;
  private fccEnv?: Promise<LaunchEnv>;
  private readonly helpWarnings = new Set<string>();

  /** ideEnv: Variablen der IDE-Brücke für Claude-Sitzungen, null wenn sie aus ist oder nicht läuft (Shell bekommt sie nie). */
  constructor(
    onFallback: (reason: string) => void,
    ideEnv: IdeEnvSource = () => null,
    ideWaitMs: number = IDE_ENV_WAIT_MS,
    options: LauncherOptions,
  ) {
    this.currentTexts = options.texts ?? (() => texts("de"));
    this.onFallback = onFallback;
    this.ideEnv = ideEnv;
    this.ideWaitMs = ideWaitMs;
    this.options = options;
    this.fccInstaller = new FccInstaller({
      platform: options.platform, exists: options.exists ?? isExecutable,
      environment: () => this.loginEnvironment(true),
    });
  }

  /** Einmal beim Laden: Die Login-Shell läuft im Hintergrund, das Ergebnis bleibt im Speicher. */
  start(): void {
    this.env ??= this.readEnv();
  }

  async plan(record: SessionRecord, start: StartContext): Promise<SpawnPlan> {
    if (start.handoffPrompt !== undefined && this.options.platform === "win32") {
      return { ok: false, message: this.currentTexts()["handoff.transfer.windows"] };
    }
    let provider: Provider | null;
    switch (record.kind) {
      case "shell": return this.planShell(record, start);
      case "command": provider = null; break;
      default:
        provider = providerFor(record.kind);
        if (!provider) return { ok: false, message: this.currentTexts()["settings.program.invalid"] };
    }
    if (isFccKind(record.kind)) {
      if (this.options.platform !== "darwin") return { ok: false, message: this.currentTexts()["settings.fcc.windows"] };
      if (!start.fcc) return { ok: false, message: this.currentTexts()["fcc.notReady"] };
    } else if (start.fcc) return { ok: false, message: this.currentTexts()["fcc.proxy"] };
    if (!isDirectory(record.cwd)) return { ok: false, message: this.currentTexts()["main.launcher.noFolder"](record.cwd) };
    if (!supportsHandoff(provider)) start = { ...start, handoffChannel: undefined, handoffPrompt: undefined };
    return provider?.launch === "claude-cli"
      ? this.planClaude(record, start, provider)
      : this.planProgram(record, start, provider);
  }

  // Auch zwei gleichzeitig wiederhergestellte Tabs teilen die Meldung erst nach dem tatsächlichen Spawn.
  private helpResult(binary: string, helpOmitted: boolean) {
    if (!helpOmitted) return { helpOmitted };
    return {
      helpOmitted,
      afterSpawn: async (created: boolean) => {
        if (!created || this.helpWarnings.has(binary)) return;
        this.helpWarnings.add(binary);
        this.options.onHelpOmitted?.();
      },
    };
  }

  private async planShell(record: SessionRecord, start: StartContext): Promise<SpawnPlan> {
    const { platform } = this.options;
    const dirs = platform === "win32" ? (await this.environment()).dirs : [];
    const spawn = buildShellSpawn(this.options.env(), homedir(), platform, {
      shell: start.windowsShell ?? "", dirs, systemRoot: this.options.systemRoot, exists: this.options.exists ?? isExecutable,
    }, this.currentTexts());
    if ("error" in spawn) return { ok: false, message: spawn.error };
    return {
      ok: true, spawn, meta: { kind: "shell", title: tabTitle(record.name, record.id) },
      notice: null, adoptClaudeId: null, release: () => undefined,
    };
  }

  async programAvailable(program: string): Promise<boolean> {
    return (await this.programPath(program)) !== null;
  }

  async programPath(program: string): Promise<string | null> {
    if (this.options.platform === "darwin" && (program === "fcc-server" || program === "fcc-codex")) {
      const { PATH } = await this.loginEnvironment();
      return findFccProgram(program, splitPathList("darwin", PATH), this.options.exists ?? isExecutable);
    }
    return this.binary(program, await this.environment());
  }

  async providerAvailable(id: ProviderId): Promise<boolean> {
    const provider = providerFor(id);
    if (!provider) return false;
    if (isFccKind(id)) {
      if (this.options.platform !== "darwin" || !this.options.fccReady?.()) return false;
      return this.binary(provider.binary, await this.environment(), false) !== null && this.options.fccReady();
    }
    return this.programAvailable(provider.binary);
  }

  /** Die Einrichtung liest die Login-Shell erneut, ohne den PATH anderer Sitzungen zu verändern. */
  async loginEnvironment(refresh = false): Promise<Record<string, string>> {
    const { platform } = this.options;
    if (refresh && platform === "darwin") this.fccEnv = this.readEnv("fcc");
    const env = await (this.fccEnv ?? this.environment());
    const base = this.options.env();
    if (platform !== "darwin") return buildTerminalEnv(base, env.dirs, env.lang, platform);
    // ~/.local/bin und Homebrew sind schon in fixedPaths enthalten.
    const extra = [base.UV_INSTALL_DIR, base.UV_TOOL_BIN_DIR, base.XDG_BIN_HOME,
      base.XDG_DATA_HOME && joinPath(platform, base.XDG_DATA_HOME, "..", "bin")];
    const dirs = mergePath(env.dirs, extra.filter((p): p is string => !!p), [])
      .filter(dir => isAbsolutePath(platform, dir));
    return buildTerminalEnv(base, dirs, env.lang, platform);
  }

  private binary(program: string, env: LaunchEnv, includeScripts = true): string | null {
    return findBinary(program, env.dirs, this.options.exists ?? isExecutable, this.options.platform, includeScripts);
  }

  private async planProgram(record: SessionRecord, start: StartContext, provider: Provider | null): Promise<SpawnPlan> {
    const t = this.currentTexts();
    const words = provider ? [provider.binary] : splitCommandLine(record.commandLine ?? "");
    if (!words) return { ok: false, message: t["settings.program.invalid"] };
    const [program, ...args] = words;
    const current = conversationId(record);
    const resumeCodex = provider?.resume && start.startKind !== "new" && start.resumeConversations && !start.fresh;
    if (provider) {
      if (resumeCodex) {
        args.push("resume");
        if (current) args.push(current);
      }
      if (start.codexSkipPermissions) args.push("--dangerously-bypass-approvals-and-sandbox");
    }
    const env = await this.environment();
    const { platform, systemRoot } = this.options;
    const binary = this.binary(program, env);
    if (!binary) return { ok: false, message: notFoundMessage(program, env.dirs, platform, this.currentTexts()) };
    const terminalEnv = buildTerminalEnv(this.options.env(), env.dirs, env.lang, platform);
    delete terminalEnv[CODEX_SIGNAL_PATH];
    delete terminalEnv[CODEX_SIGNAL_CWD];
    const codexSignals = provider?.signals === "hook-file" && platform === "darwin" && this.options.codexSignalDir
      ? CodexSignalFile.create(this.options.codexSignalDir, record.cwd)
      : null;
    // Nur dieses Argumentpaar darf beim Rückfall entfallen. Hooks, MCP und Prompt bleiben erhalten.
    const helpIndex = args.length;
    let helpOmitted = !!provider && start.helpReference === null;
    if (provider && start.helpReference) {
      try {
        const reference = typeof start.helpReference === "string" ? start.helpReference
          : await start.helpReference(false, !!codexSignals);
        const home = terminalEnv.CODEX_HOME || join(homedir(), ".codex");
        const config = await readOptionalTextFile(join(home, "config.toml"));
        if (config.kind === "error") throw Error();
        args.push("-c", codexHelpArgument(config.kind === "ok" ? config.text : "", reference));
      } catch {
        helpOmitted = true;
      }
    }
    const channel = start.handoffChannel;
    delete terminalEnv[HANDOFF_HOOK_ENV];
    delete terminalEnv.GLASSCOCKPIT_HANDOFF_ROUTINE;
    if (codexSignals || channel) args.push(...codexHookArgs(channel ? HANDOFF_HOOK : undefined, start.handoffPrompt !== undefined));
    if (channel) {
      args.push("-c", 'mcp_servers.glasscockpit_handoff.command="/usr/bin/nc"', "-c",
        "mcp_servers.glasscockpit_handoff.args=" + JSON.stringify(["-U", channel.rpcPath]));
      terminalEnv[HANDOFF_HOOK_ENV] = channel.hookPath;
      terminalEnv.GLASSCOCKPIT_HANDOFF_ROUTINE = channel.instructions;
    }
    if (start.startKind === "new" && start.handoffPrompt !== undefined) args.push("--", start.handoffPrompt);
    else if (provider && start.startKind === "new" && start.prompt?.trim()) args.push("--", start.prompt);
    let file = binary;
    let spawnArgs: string | string[] = args;
    if (platform === "win32" && /\.(cmd|bat)$/i.test(binary)) {
      file = system32Path(systemRoot, "cmd.exe");
      const format = provider && /\.cmd$/i.test(binary) ? cmdShimCommandLine : cmdBatchCommandLine;
      let line = format(binary, args);
      if (provider && start.helpReference && !helpOmitted && (line === null || cmdOverflow(file, line))) {
        args.splice(helpIndex, 2);
        helpOmitted = true;
        line = format(binary, args);
      }
      if (line === null) return { ok: false, message: t["main.launcher.batchArguments"] };
      spawnArgs = line;
      const length = cmdOverflow(file, line);
      if (length) return { ok: false, message: t["main.launcher.cmdLength"](length, CMD_LINE_LIMIT) };
    } else if (platform === "win32" && /\.ps1$/i.test(binary)) {
      file = system32Path(systemRoot, "WindowsPowerShell", "v1.0", "powershell.exe");
      spawnArgs = ["-NoLogo", "-NoProfile", "-File", binary, ...args];
    }
    return {
      ok: true,
      ...this.helpResult(binary, helpOmitted),
      spawn: codexSignals
        ? { file, args, cwd: record.cwd, env: { ...terminalEnv, ...codexSignals.env } }
        : { file, args: spawnArgs, cwd: record.cwd, env: terminalEnv },
      ...(codexSignals ? { codexSignals } : {}),
      ...(!resumeCodex && current ? { clearCodexId: true } : {}),
      meta: { kind: record.kind, title: sessionTabTitle(record) },
      notice: null, adoptClaudeId: null, release: () => undefined,
    };
  }

  private async planClaude(record: SessionRecord, start: StartContext, provider: Provider): Promise<SpawnPlan> {
    const env = await this.environment();
    const { platform } = this.options;
    const binary = this.binary(provider.binary, env, false);
    if (!binary) return { ok: false, message: notFoundMessage(provider.binary, env.dirs, platform, this.currentTexts()) };
    // Ein zweites claude mit derselben --session-id bricht ab; die Entscheidung trifft planClaudeStart.
    const current = claudeIdOf(record);
    const decision = planClaudeStart({
      claudeId: current,
      transcriptExists: await transcriptExists(current),
      resumeConversations: provider.resume && start.resumeConversations,
      fresh: start.fresh,
      startKind: start.startKind,
      newId: () => crypto.randomUUID(),
    }, this.currentTexts());
    // Einmal berechnen, dann in --settings (beide Zweige) und in die Umgebung mischen.
    const smooth = smoothScrollStart(start.smoothScroll === true);
    // Unter Windows steht die Einstellung in einer Datei je Sitzung (--settings <datei>), auf dem Mac als JSON-Argument.
    const channel = start.handoffChannel;
    let settings: string;
    if (platform === "win32") {
      let path: string | null;
      try {
        path = this.options.settingsFiles?.write(decision.claudeId, windowsSettings({ ...start.exclusion?.settings, ...smooth.settings }, system32Path(this.options.systemRoot, "WindowsPowerShell", "v1.0", "powershell.exe"))) ?? null;
      } catch (fehler) {
        return { ok: false, message: this.currentTexts()["main.launcher.settingsFailed"](fehler instanceof Error ? fehler.message : String(fehler)) };
      }
      if (path === null) return { ok: false, message: this.currentTexts()["main.launcher.noVault"] };
      settings = path;
    } else {
      const events = start.handoffPrompt === undefined ? ["SessionStart"] : ["SessionStart", "UserPromptSubmit"];
      settings = hookSettings({ ...start.exclusion?.settings, ...smooth.settings },
        channel ? events.map(event => ({ event, command: HANDOFF_HOOK })) : []);
    }
    const ide = start.fcc && !start.fcc.ide ? null : await this.ideEnvWithin(provider);
    let reference: string | undefined;
    try {
      reference = typeof start.helpReference === "function"
        ? await start.helpReference(ide !== null, false) : start.helpReference ?? undefined;
    } catch {
      // Bei einem Dateifehler bleiben der Übergabekanal und die Startnachricht erhalten.
    }
    const argumentsFor = (reference?: string) => {
      const args = buildArgs({
        sessionId: decision.claudeId,
        resume: decision.resume,
        name: record.name,
        agentName: record.kind === "agent" ? record.agentName : undefined,
        settings,
        effort: start.effort,
        skipPermissions: start.skipPermissions,
        prompt: channel || reference || start.handoffPrompt !== undefined ? undefined : start.prompt,
      });
      const instructions = [channel?.instructions, reference].filter(Boolean).join("\n\n");
      if (instructions) args.push("--append-system-prompt", instructions);
      if (channel) {
        args.push("--mcp-config",
          JSON.stringify({ mcpServers: { glasscockpit_handoff: { command: "/usr/bin/nc", args: ["-U", channel.rpcPath] } } }));
      }
      if (start.startKind === "new" && start.handoffPrompt !== undefined) args.push("--", start.handoffPrompt);
      else if ((channel || reference) && start.prompt?.trim()) args.push("--", start.prompt);
      return args;
    };
    // Ein npm-Shim (claude.cmd) startet nur über cmd.exe, mit fertiger Befehlszeile; claude.exe bekommt das Array.
    const viaCmd = platform === "win32" && /\.cmd$/i.test(binary);
    const file = viaCmd ? system32Path(this.options.systemRoot, "cmd.exe") : binary;
    let spawnArgs = viaCmd ? cmdShimCommandLine(binary, argumentsFor(reference)) : argumentsFor(reference);
    if (typeof spawnArgs === "string") {
      if (reference && cmdOverflow(file, spawnArgs)) {
        reference = undefined;
        spawnArgs = cmdShimCommandLine(binary, argumentsFor());
      }
      const length = cmdOverflow(file, spawnArgs);
      if (length) {
        this.options.settingsFiles?.remove(decision.claudeId);
        return { ok: false, message: this.currentTexts()["main.launcher.cmdLength"](length, CMD_LINE_LIMIT) };
      }
    }
    let terminalEnv = buildEnv(this.options.env(), env.dirs, env.lang, { ...(ide ?? {}), ...smooth.env }, start.fullscreen, platform);
    delete terminalEnv[HANDOFF_HOOK_ENV];
    delete terminalEnv.GLASSCOCKPIT_HANDOFF_ROUTINE;
    if (channel) terminalEnv[HANDOFF_HOOK_ENV] = channel.hookPath;
    if (start.fcc) {
      try { terminalEnv = start.fcc.applyEnv(terminalEnv); }
      catch { return { ok: false, message: this.currentTexts()["fcc.proxy"] }; }
    }
    return {
      ok: true, ideEnabled: ide !== null,
      ...this.helpResult(binary, start.helpReference !== undefined && !reference),
      spawn: {
        file,
        args: spawnArgs,
        cwd: record.cwd,
        env: terminalEnv,
      },
      meta: { kind: record.kind, title: tabTitle(record.name, decision.claudeId), ...(start.smoothScroll === true ? { smoothScroll: true } : {}) },
      notice: [decision.notice, start.exclusion?.notice].filter((n): n is string => !!n).join("\n") || null,
      adoptClaudeId: decision.adoptId,
      release: () => {
        if (start.fcc) delete terminalEnv.ANTHROPIC_AUTH_TOKEN;
      },
    };
  }

  /** ideEnv höchstens ideWaitMs lang abwarten; bei Zeitüberschreitung oder Fehler null (Sitzung startet ohne die Variablen). */
  private async ideEnvWithin(provider: Provider): Promise<Record<string, string> | null> {
    let timer: number | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = window.setTimeout(() => resolve(null), this.ideWaitMs);
    });
    try {
      return await Promise.race([Promise.resolve().then(() => this.ideEnv(provider)), timeout]);
    } catch (fehler) {
      console.warn("Glasscockpit, IDE-Brücke: Variablen nicht gelesen", fehler);
      return null;
    } finally {
      window.clearTimeout(timer);
    }
  }

  /** PATH-Ordner der Login-Shell (oder der feste Rückfall), ohne neu zu lesen. */
  async pathDirs(): Promise<string[]> {
    return (await this.environment()).dirs;
  }

  async info(): Promise<LaunchInfo> {
    const env = await this.environment();
    return {
      binary: this.binary(CLAUDE_BINARY, env, false),
      origin: env.origin,
      reason: env.reason?.(this.currentTexts()) ?? null,
      dirs: env.dirs,
    };
  }

  private environment(): Promise<LaunchEnv> {
    this.start();
    return this.env as Promise<LaunchEnv>;
  }

  private async readEnv(purpose: "session" | "fcc" = "session"): Promise<LaunchEnv> {
    const { platform } = this.options;
    const env = this.options.env();
    if (platform === "win32") {
      // Kein Login-Shell-Aufruf: Obsidians PATH plus feste Liste ist unter Windows der Normalfall, also auch keine Meldung.
      const current = splitPathList(platform, env[pathKey(env, platform)] ?? "");
      return { dirs: mergePath([], windowsFixedPaths(env), current), lang: null, origin: "fest", reason: null };
    }
    const fixed = fixedPaths(homedir());
    const current = (env.PATH ?? "").split(":");
    const login = await readLoginShell(env.SHELL || SHELL_FALLBACK, LOGIN_SHELL_TIMEOUT_MS);
    if (login.ok) return { dirs: mergePath(login.dirs, fixed, current), lang: login.lang, origin: "login-shell", reason: null };
    if (purpose === "fcc" && this.env) {
      const dirs = await this.pathDirs();
      return { ...await this.env, dirs: mergePath(dirs, fixed, current) };
    }
    if (purpose === "session") this.onFallback(login.reason(this.currentTexts()));
    return { dirs: mergePath([], fixed, current), lang: null, origin: "fest", reason: login.reason };
  }
}
