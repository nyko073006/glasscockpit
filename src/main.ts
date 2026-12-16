import { handoffHash, HandoffDeliveryHost, type openHandoffChannel, openHandoffSession, type HandoffDelivery } from "./host/handoff-transfer";
import { CatalogRequests } from "./host/handoff-catalog";
import { catalogChoices, type CatalogFile, type CatalogItem } from "./core/handoff-catalog";
import { relativeInside } from "./core/platform-path";
import { ChoiceModal } from "./host/file-viewer-modal";
import { handoffCachedRepo, handoffWriteConfig, handoffWriteReason } from "./host/handoff-write";
import { CODEX_SIGNAL_POLL_MS, type CodexSignal } from "./core/codex-signal";
import type { CodexSignalFile } from "./host/codex-signal-file";
import { ProviderHelpSessions } from "./host/provider-help";
import { contextLevel } from "./core/provider-status";
import { ProviderStatusSource, statuslineNeedsUpdate, updateStatusline } from "./host/provider-status";
import { Notice, Plugin, type WorkspaceLeaf, parseYaml, setTooltip } from "obsidian";
import { existsSync } from "fs";
import { homedir } from "os";
import { RecentSessions } from "./core/active-session";
import { alertDue } from "./core/attention";
import { type StartKind } from "./core/claude-start";
import { planCockpitSplit, planNewSessionPlacement } from "./core/cockpit-split";
import type { CockpitFeedActions } from "./core/cockpit-feed";
import { STATUSLINE_FILE, FCC_SESSION_FILES_DIR, CODEX_SESSIONS_DIR, HANDOFF_RELOAD_DEBOUNCE_MS, HANDOFF_START_TIMEOUT_MS, PULL_TICK_MS, SESSION_FILES_DIR, TAB_SHADOW_CLASS, THRESHOLDS_FILE, TOKENS_TODAY_FILE, TRANSCRIPTS_DIR, USAGE_SNAPSHOT_FILE, USAGE_TICK_MS, VIEW_TYPE_DASHBOARD, VIEW_TYPE_TERMINAL } from "./core/constants";
import { discover, type LaunchEntry, type LaunchKind } from "./core/discovery";
import { isExcluded, type ExclusionPlan, type IgnoreFilter } from "./core/exclusion";
import { formatDiagnosis, formatLaunchInfo } from "./core/diagnose";
import { toggledSound, toggledTelegram, tokensToday } from "./core/feed-compose";
import { DayScan } from "./core/day-scan";
import { RepoScan } from "./core/repo-scan";
import { type SendStep, buildInsert, buildSend, buildSubmit, checkTarget } from "./core/send";
import { ThresholdsSync } from "./core/thresholds-sync";
import { SessionManager } from "./core/session-manager";
import { SessionActivity, radarInputs, type RadarInput } from "./core/session-activity";
import { StartSlots } from "./core/start-slots";
import { programChoices, type SessionProgram } from "./core/programs";
import { isFccKind, providerFor, supportsHandoff, type ProviderId } from "./core/providers";
import { isClaudeLike, appearsInRadar, type CockpitData, type DashboardArea, type DashboardMemo, type SessionKind, type SessionRecord, backupSuffix, claudeIdOf, conversationId, parseDataText, planAfterLoad, reopenNotice, uniqueName } from "./core/session-model";
import { repeatsQuestion } from "./core/attention";
import { readSessionId } from "./core/session-state";
import { SessionStore } from "./core/session-store";
import { expandHome } from "./core/settings";
import { isUnset } from "./core/unset";
import { closeAllBanners } from "./host/attention-alert";
import { openCockpitSettings } from "./host/open-settings";
import { readHandoffCheck } from "./host/handoff-check";
import type { HandoffCheck } from "./core/handoff-check";
import { HandoffKeeper } from "./core/transcript-poll";
import { TokenCounter, TranscriptScanner } from "./core/usage";
import { ViewTracker } from "./core/view-tracker";
import { stoppedLine } from "./core/shell";
import { DashboardView } from "./host/dashboard-view";
import { EffortModal } from "./host/effort-modal";
import { readOwnSessionFiles, readRadarFile } from "./host/feed-fs";
import { writeSessionSteps } from "./host/provider-actions";
import { AutoHandoffHost, detachKeepingFocus, openLeafBehind, waitForContext } from "./host/auto-handoff";
import { CockpitFeedSource, feedSettingsKey } from "./host/feed-source";
import { readExclusion } from "./host/exclusion-vault";
import { readOpenHandoffs, readCatalogFiles, settingPaths, effectiveHandoffRoots, catalogEnabled } from "./host/handoff-vault";
import { createDebounce } from "./core/debounce";
import { readFocus, readVaultState } from "./host/feed-vault";
import { listAllGitRepos, runGitDayLog, runGitIdentity, runGitStatus } from "./host/repo-status";
import { createTasksFile } from "./host/tasks-card";
import { nodeDiscoveryFs } from "./host/discovery-fs";
import { PullController } from "./host/git-pull";
import { RemindersController } from "./host/reminders";
import { IdeBridge } from "./host/ide-bridge";
import { Launcher, type SpawnPlan } from "./host/launcher";
import { fccSetupReady } from "./core/fcc-setup";
import { FccSession, type FccStart } from "./host/fcc-session";
import { FccApi, readFccProxyToken } from "./host/fcc-api";
import { FccAccess } from "./host/fcc-access";
import { FccServer, spawnFccServer } from "./host/fcc-server";
import { FccSetupModal, type FccSetupDeps } from "./host/fcc-setup-modal";
import { LaunchModal } from "./host/launch-modal";
import { CockpitSettingTab } from "./host/settings-tab";
import { type SessionChoice, handoffChoices, parseExtraDirs } from "./core/new-session";
import { awaitRunning, fillHandoffPrompt, isoDay, markDismissed, markTakenUp, touchesHandoffs } from "./core/handoffs";
import { ProgramModal, NewSessionModal } from "./host/new-session-modal";
import { createLastUsed } from "./host/last-used";
import { lastSegment, withPathDirs } from "./core/platform-path";
import { cleanupStaleDownloads } from "./host/native-download";
import { pluginDirOf } from "./host/native-download-fetch";
import { HANDOFF_RECOVERY_FILE, openPluginDataGeneration, PluginDataPersistence } from "./host/plugin-data";
import { SettingsFiles } from "./host/settings-files";
import { forceKillTree } from "./host/win-kill";
import type { KillSignal } from "./core/kill-escalation";
import { NativeLoader } from "./host/native-loader";
import { NodePtyFactory } from "./host/pty-factory";
import { TelegramNotifier } from "./host/telegram-notify";
import { TerminalView } from "./host/terminal-view";
import { openTerminalPath } from "./host/file-links";
import { FileViewerModal } from "./host/file-viewer-modal";
import { hostPlatform, hostTarget, obsidianLanguage, vaultBasePath } from "./host/host-platform";
import { resolveLanguage, texts, type Reason, type Language } from "./core/i18n";
import { openVaultFile } from "./host/vault-open";
import { readOptionalTextFile, transcriptFs, writeFileAtomic } from "./host/usage-fs";

/** `app.commands` steht nicht in der öffentlichen obsidian.d.ts, die Funktion gibt es seit Jahren (Hotkeys, Befehlspalette). */

// Nur Verkabelung: Logik gehört nach src/core, Zugriffe auf Obsidian und Node nach src/host.
export default class GlasscockpitPlugin extends Plugin {
  uiLanguage(): Language {
    return this.store?.language() ?? resolveLanguage("auto", obsidianLanguage());
  }

  private uiTexts() { return texts(this.uiLanguage()); }

  private readonly dialogLanguage = {
    texts: () => this.uiTexts(),
    onTextChange: (refresh: () => void) => {
      let language = this.uiLanguage();
      return this.store?.onSettingsChange(() => {
        const next = this.uiLanguage();
        if (next === language) return;
        language = next;
        refresh();
      }) ?? (() => {});
    },
  };

  /** Abend 40: der Lader von node-pty, gesetzt in onload vor der NodePtyFactory. Der Download liest ihn (isLoaded). */
  nativeLoader!: NativeLoader;
  private manager: SessionManager | null = null;
  private tracker: ViewTracker | null = null;
  private launcher: Launcher | null = null;
  private fccServer: FccServer | null = null;
  private fccSession: FccSession | null = null;
  private fccSetup: FccSetupDeps | null = null;
  private fccDialog: FccSetupModal | null = null;
  /** Abend 41: Settings-Datei je Claude-Sitzung (nur Windows; auf dem Mac ohne Ordner, tut nichts). */
  private settingsFiles: SettingsFiles | null = null;
  private ide: IdeBridge | null = null;
  /** Abend 33: zuletzt berechnete Ausschluss-Filter (für die IDE-Brücke); bei jedem Claude-Start erneuert. */
  private exclusionFilters: IgnoreFilter[] = [];
  private usageTimer: number | null = null;
  private store: SessionStore | null = null;
  private readonly lastAlertAt = new Map<string, number>();
  // Letztes cockpit:-Signal je Sitzung (busy, done, question) mit Zeit und „angesehen“ (Abend 18).
  private readonly activity = new SessionActivity();
  // Letzter Handoff-Block je Cockpit-Sitzung (Abend 19b): Schlüssel ist die Cockpit-id, nicht die Claude-ID, damit der Knopf /clear übersteht.
  // Nur im Speicher: weg beim Neuladen von Obsidian, nicht beim Beenden oder Neustart einer Sitzung (auch nach „frisch starten“ soll der Block noch zu haben sein).
  private readonly handoffs = new HandoffKeeper();
  /** Feed neu rechnen (gesetzt in onload); Tab-Wechsel und Claude-ID-Wechsel stoßen so die Übergabe-Lampe an. */
  private feedRefresh: (() => void) | null = null;
  private readonly recent = new RecentSessions();
  // Limit ohne Lücke: Plätze für Starts, die noch auf Login-Shell und Transkript-Suche warten.
  private readonly slots = new StartSlots();
  private providerHelp!: ProviderHelpSessions;
  private readonly codexSignals = new Map<string, CodexSignalFile>();
  private pollCodexIds?: () => void;
  // Wie die nächste Sitzung dieser id startet (new, restart, frisch); fehlt der Eintrag, ist es ein restore.
  private readonly pendingStart = new Map<string, { startKind: StartKind; fresh: boolean; prompt?: string; delivery?: HandoffDelivery }>();
  private readonly handoffChannels = new Map<string, Awaited<ReturnType<typeof openHandoffChannel>>>();
  private deliveryHost?: HandoffDeliveryHost;
  /** Automatische Übergabe bei vollem Kontext (Abend 54). */
  private autoHandoff?: AutoHandoffHost;

  async onload(): Promise<void> {
    // Abend 19c: Beim plugin:reload sind die Terminal-Tabs nach registerView kurz weg (gemessen 07.10.2026, Obsidian 1.14.4:
    // 0 Tabs im onLayoutReady-Rückruf, einen Takt später wieder alle). Vorher sind sie noch da, darum hier festhalten.
    const leavesBeforeRegister = this.terminalLeafIds();
    // Abend 19e: Mit der Cockpit-Ansicht ist es dasselbe. Wer sie erst nach registerView zählt, öffnet beim plugin:reload eine zweite.
    const dashboardBeforeRegister = this.app.workspace.getLeavesOfType(VIEW_TYPE_DASHBOARD).length > 0;
    // Selbst lesen statt loadData: Obsidian loggt kaputtes JSON nur und liefert undefined wie bei fehlender Datei.
    // Kaputt heißt Vorgaben; die Datei bleibt bis zur ersten Änderung liegen.
    const pfad = `${this.manifest.dir}/data.json`;
    const adapter = this.app.vault.adapter;
    const pluginDir = pluginDirOf(this.app, this.manifest);
    const recoveryPath = `${this.manifest.dir}/${HANDOFF_RECOVERY_FILE}`;
    const persistence = new PluginDataPersistence({
      readPrimary: () => adapter.read(pfad),
      savePrimary: (d) => this.saveData(d),
      readRecovery: async () => await adapter.exists(recoveryPath) ? adapter.read(recoveryPath) : null,
      writeRecoveryAtomic: (raw) => {
        if (pluginDir === null) throw new Error("PLUGIN_DATA_RECOVERY_PATH_UNKNOWN");
        return writeFileAtomic(`${pluginDir}/${HANDOFF_RECOVERY_FILE}`, raw);
      },
    });
    const pluginData = openPluginDataGeneration(this.app.vault, pfad);
    await pluginData.ready;
    if (!pluginData.current()) return;
    let data: CockpitData;
    let reason: Reason | null;
    let raw: string | null = null;
    let readSucceeded = true;
    try {
      raw = (await adapter.exists(pfad)) ? await adapter.read(pfad) : null;
      ({ data, reason } = parseDataText(raw));
    } catch (fehler) {
      readSucceeded = false;
      ({ data } = parseDataText(null));
      reason = (t) => t["main.dataUnreadable"](fehler instanceof Error ? fehler.message : String(fehler));
    }
    if (!pluginData.current()) return;
    data = await persistence.recover(data, raw, readSucceeded);
    if (!pluginData.current()) return;
    if (reason !== null) {
      const t = texts(resolveLanguage(data.settings.language, obsidianLanguage()));
      const message = reason(t);
      console.warn(`Glasscockpit: ${message}`);
      // Kaputte Datei sichern, bevor der erste Tab den Store beschreibt und sie überschreibt.
      let sicherung = "";
      try {
        if (await adapter.exists(pfad)) {
          const ziel = `${pfad}.${backupSuffix(new Date())}`;
          await adapter.copy(pfad, ziel);
          sicherung = t["main.backup"](ziel.slice(ziel.lastIndexOf("/") + 1));
        }
      } catch (fehler) {
        console.error("Glasscockpit: Sicherung der data.json fehlgeschlagen", fehler);
        sicherung = t["main.backupFailed"](fehler instanceof Error ? fehler.message : String(fehler));
      }
      new Notice(t["main.emptyList"](message, sicherung), 15000);
    }
    if (!pluginData.current()) return;
    const store = new SessionStore(
      data,
      (d, confirmOnDisk) => pluginData.write(() => persistence.save(d, confirmOnDisk)),
      { set: (callback, ms) => window.setTimeout(callback, ms), clear: (handle) => window.clearTimeout(handle as number) },
      undefined,
      (fehler) => {
        console.error("Glasscockpit: data.json nicht gespeichert", fehler);
        new Notice(this.uiTexts()["main.saveFailed"], 10000);
      },
      obsidianLanguage,
    );
    this.store = store;
    const home = homedir();

    // Schwellen eine Quelle (Abend 18, Festlegung 1): contextWarn und contextHandoff gehen atomar an das Statuszeilen-Skript,
    // beim Laden und bei jeder Änderung; Schreibfehler nur in die Konsole.
    const thresholdsPath = expandHome(THRESHOLDS_FILE, home, hostPlatform());
    const thresholds = new ThresholdsSync({
      read: () => readOptionalTextFile(thresholdsPath),
      write: (text) => writeFileAtomic(thresholdsPath, text),
      log: (m) => console.warn(m),
    });
    void thresholds.sync(store.settings());
    this.register(store.onSettingsChange((s) => void thresholds.sync(s)));

    // Tab-Schatten im hellen Theme (Nachtrag 41c): Body-Klasse nach der Einstellung, das CSS prüft selbst auf theme-light.
    // Nur das Hauptfenster; ein ausgelagertes Fenster hat einen eigenen body.
    const applyTabShadow = (s: { tabShadow: boolean }): void => { document.body.toggleClass(TAB_SHADOW_CLASS, s.tabShadow); };
    applyTabShadow(store.settings());
    this.register(store.onSettingsChange(applyTabShadow));
    this.register(() => document.body.removeClass(TAB_SHADOW_CLASS));

    this.nativeLoader = new NativeLoader(this.app, this.manifest, { texts: () => this.uiTexts() });
    // Abend 40: Reste früherer Downloads (.native-download-*) wegräumen. Ein Ordner, dessen .node noch geladen ist, bleibt liegen
    // und kommt beim nächsten Laden wieder dran; wirft nie.
    if (pluginDir) {
      void cleanupStaleDownloads(pluginDir).then((r) => {
        if (r.inBenutzung > 0) console.debug(`Glasscockpit: ${r.inBenutzung} alter Binärordner noch in Benutzung, Aufräumen beim nächsten Start`);
      });
    }
    const platform = hostPlatform();
    const proxyToken = async () => {
      const path = await launcher.programPath("fcc-codex");
      return path ? readFccProxyToken(path, await launcher.loginEnvironment()) : null;
    };
    const api = new FccApi(undefined, proxyToken);
    const statusPath = expandHome(STATUSLINE_FILE, home, platform);
    const statuslineWarningOn = () => store.settings().statuslineWarning;
    const outdated = () => statuslineNeedsUpdate(statusPath, statuslineWarningOn());
    const fccDir = expandHome(FCC_SESSION_FILES_DIR, home, platform);
    const handoffAvailable = (id: string) => {
      const record = store.get(id);
      const conversation = record && conversationId(record);
      return conversation !== null && this.handoffChannels.get(id)?.active(conversation.toLowerCase()) === true;
    };
    const help = new ProviderHelpSessions({
      settings: () => store.settings(), texts: () => this.uiTexts(), handoffAvailable,
      running: id => this.manager?.isRunning(id) === true, vault: () => vaultBasePath(this.app), home,
    });
    this.providerHelp = help;
    this.register(store.onSettingsChange(() => help.refreshAll()));
    this.register(store.onChange(id => { if (id) help.refresh(id); }));
    const providerStatus = new ProviderStatusSource({
      observed: (id, status, nowMs) => help.observe(id, status.targets, contextLevel(status, store.settings(), nowMs) !== "unknown"),
      outdated, fcc: { api, sessionDir: fccDir, port: id => this.fccSession?.port(id) },
      sessionDir: expandHome(SESSION_FILES_DIR, home, platform),
      usagePath: expandHome(USAGE_SNAPSHOT_FILE, home, platform),
      codexRoot: expandHome(CODEX_SESSIONS_DIR, home, platform),
      record: id => store.get(id),
    });
    this.register(() => providerStatus.dispose());
    // Abend 43: Unter Windows gewinnt die Schreibweise der Datei aus Obsidians Liste (IDE-Brücke und Terminal-Links); auf dem Mac bleibt alles beim Alten.
    const vaultPaths = platform === "win32" ? () => this.app.vault.getFiles().map((f) => f.path) : undefined;
    // Abend 41: Unter Windows liegt die Settings-Datei je Sitzung im Plugin-Ordner; auf dem Mac gibt es keinen Ordner, also nichts zu tun.
    const settingsFiles = new SettingsFiles(platform === "win32" ? pluginDir : null);
    settingsFiles.clear();
    this.settingsFiles = settingsFiles;
    const ptyFactory = new NodePtyFactory(this.nativeLoader, platform, () => this.uiTexts());
    // Eskalation SIGHUP, nach KILL_ESCALATION_MS SIGKILL. Der Timer gehört dem Fenster, nicht dem Plugin
    // (registerInterval): Er muss auch nach dem Entladen noch feuern. SIGKILL geht an die Prozessgruppe.
    // Unter Windows keine Signale: pty.kill() ohne Argument, nach der Frist taskkill /T /F auf den Baum.
    const manager = new SessionManager((spec) => ptyFactory.create(spec), undefined, {
      timers: { set: (callback, ms) => window.setTimeout(callback, ms), clear: (handle) => window.clearTimeout(handle as number) },
      ...(platform === "win32"
        ? { platform, forceKillTree: (pid: number) => forceKillTree(pid, process.env.SystemRoot) }
        : { signalGroup: (pid: number, signal: KillSignal) => process.kill(-pid, signal) }),
    });
    const tracker = new ViewTracker((id) => {
      const record = store.get(id);
      if (record) providerStatus.forget(record);
      this.activity.forget(id);
      void manager.kill(id);
      void this.fccSession?.release(id);
    }, {
      set: (callback, ms) => window.setTimeout(callback, ms),
      clear: (handle) => window.clearTimeout(handle as number),
    });
    const launcher = new Launcher(
      (reason) => new Notice(this.uiTexts()["main.pathFallback"](reason), 10000),
      // Freigabe erst nach dem Start des Servers für den tatsächlichen Anbieter prüfen.
      async provider => {
        await this.ide?.ready();
        return this.ide?.env(provider) ?? null;
      },
      undefined,
      { fccReady: () => hostTarget().platform === "darwin" && fccSetupReady(store),
        onHelpOmitted: () => { new Notice(this.uiTexts()["help.failed"]); },
        texts: () => this.uiTexts(), platform, env: () => process.env, codexSignalDir: pluginDir ?? undefined, settingsFiles, systemRoot: process.env.SystemRoot },
    );
    this.manager = manager;
    this.tracker = tracker;
    this.launcher = launcher;
    if (hostTarget().platform === "darwin") {
      const access = new FccAccess({
        store, home: homedir(), vaultBase: () => vaultBasePath(this.app),
        ask: ({ title, message, action }) => new Promise(resolve => {
          const modal = new ChoiceModal(this.app, title, message, [
            { label: t => t["dialog.cancel"], action: () => resolve(false) },
            { label: action, warning: true, action: () => resolve(true) },
          ], this.dialogLanguage);
          const close = modal.onClose.bind(modal);
          modal.onClose = () => {
            close();
            // ChoiceModal schließt vor der Knopfaktion. Escape und Schließen ohne Wahl brechen ab.
            queueMicrotask(() => resolve(false));
          };
          modal.open();
        }),
      });
      this.fccServer = new FccServer({
        check: port => api.check(port),
        spawn: async port => spawnFccServer(platform, await launcher.programPath("fcc-server"), port, await launcher.loginEnvironment()),
        timers: { set: (callback, ms) => window.setTimeout(callback, ms), clear: handle => window.clearTimeout(handle as number) },
        now: () => performance.now(),
      });
      this.fccSession = new FccSession({
        platform, store, server: this.fccServer, api, access, outdated,
        available: () => this.fccAvailable(),
        proxyToken,
        notice: reason => { new Notice(reason(this.uiTexts())); },
      });
    }
    this.deliveryHost = new HandoffDeliveryHost({
      transfers: store.handoffs, available: program => launcher.providerAvailable(program), uuid: () => crypto.randomUUID(),
      waitMs: 15_000, open: async (targetId, input) => {
        if (!store.get(targetId)) {
          const id = await this.createSession({ cwd: input.cwd, baseName: input.kind, kind: input.kind, reservedId: targetId, delivery: input,
            // Abend 54: nur die vom Auto-Auslöser gestartete Übergabe öffnet im Hintergrund, die manuelle bleibt vorn.
            background: this.autoHandoff?.isAutoSource(input.sourceId) ? input.sourceId : undefined });
          if (!id) throw Error();
        } else {
          const record = store.get(targetId);
          if (!record || record.cwd !== input.cwd || record.kind !== input.kind || manager.isRunning(targetId)) throw Error();
          if (manager.has(targetId)) await manager.kill(targetId);
          this.pendingStart.set(targetId, { startKind: "new", fresh: true, delivery: input });
          // Abend 54: Wiederholung einer automatischen Übergabe bleibt im Hintergrund.
          const auto = this.autoHandoff?.isAutoSource(input.sourceId) ?? false;
          const views = this.viewsOf(targetId);
          if (views.length) {
            if (!auto) await this.app.workspace.revealLeaf(views[0].leaf);
            // Manuell: Tab bekommt die Tastatur (connect fokussiert nur das aktive Leaf).
            if (!auto) this.app.workspace.setActiveLeaf(views[0].leaf, { focus: true });
            await views[0].reconnect();
          } else {
            const leaf = this.leafOfSession(targetId);
            if (leaf) {
              if (!auto) await this.app.workspace.revealLeaf(leaf);
              // Automatisch: verzögertes Leaf im Hintergrund laden, damit die View startet und verbindet; manuell: Tastatur.
              if (auto) await leaf.loadIfDeferred();
              else this.app.workspace.setActiveLeaf(leaf, { focus: true });
            } else if (!(auto && await this.openInBackground(targetId, input.sourceId))) {
              await this.openSession(targetId, this.newSessionTarget());
            }
          }
        }
      },
    });
    this.register(manager.onChange(() => {
      help.refreshAll();
      for (const [id, channel] of this.handoffChannels) if (!manager.isRunning(id)) {
        this.handoffChannels.delete(id);
        void channel.close();
      }
    }));
    this.register(() => {
      for (const channel of this.handoffChannels.values()) void channel.close();
      this.handoffChannels.clear();
    });
    // Login-Shell einmal im Hintergrund lesen, bis zum ersten Claude-Start ist sie meist fertig.
    launcher.start();

    // IDE-Brücke (Abend 16): Server und Editor-Anbindung nach der Einstellung ideBridge; Fehler nur in der Konsole.
    const ide = new IdeBridge(this, this.app, {
      ...this.dialogLanguage,
      settings: () => store.settings(),
      platform,
      vaultBase: () => {
        return vaultBasePath(this.app);
      },
      vaultPaths,
      // Abend 33: ausgeschlossene Notizen sieht Claude über die Brücke nicht; Einstellung und Filter werden bei jeder Meldung frisch gelesen.
      excluded: (p) => store.settings().claudeExclusion && isExcluded(this.exclusionFilters, p),
      ptyPid: (id) => manager.pidOf(id),
      home: homedir(),
      // Diff-Ansicht (Abend 17): Verbindung zu Sitzung über die pid; ein wartender Diff markiert die Sitzung als „Frage“.
      sessions: () => manager.ids().map(id => ({ id, pid: manager.pidOf(id), provider: providerFor(store.get(id)?.kind) })),
      attention: (id) => this.viewsOf(id)[0]?.signalAttention("question"),
    });
    this.ide = ide;
    ide.install();
    void ide.sync();
    this.register(store.onSettingsChange(() => void ide.sync()));
    this.register(manager.onChange(() => ide.sessionsChanged()));
    // Abend 33: Filter für die IDE-Brücke schon vor dem ersten Claude-Start und nach jedem Umschalten der Sperre.
    void this.exclusionFor(store.settings());
    this.register(store.onSettingsChange(() => void this.exclusionFor(store.settings())));

    const telegram = new TelegramNotifier({ texts: () => this.uiTexts(), settings: () => store.settings(), record: (id) => store.get(id), home: homedir(), platform });

    const bindCodex = (id: string, next: string | null) => {
      const previous = store.get(id);
      if (previous) providerStatus.forget(previous);
      store.setCodexSessionId(id, next);
    };
    const pollCodex = (closing = false) => {
      for (const [id, file] of this.codexSignals) {
        const exists = manager.has(id);
        const running = manager.isRunning(id);
        for (const signal of file.read()) {
          if (signal.kind === "session") bindCodex(id, signal.id);
          if (!closing && exists) this.receiveCodexSignal(id, signal, telegram);
        }
        if (closing || !running) {
          this.codexSignals.delete(id);
          file.close();
        }
      }
    };
    this.autoHandoff = new AutoHandoffHost({
      settings: () => store.settings(),
      darwin: platform === "darwin",
      record: (id) => store.get(id),
      claudeId: (id) => {
        const record = store.get(id);
        return record ? claudeIdOf(record) : id;
      },
      readContext: (claudeId, doneAtMs, sessionId) => waitForContext(
        (ids, now) => readOwnSessionFiles(isFccKind(store.get(sessionId)?.kind)
          ? fccDir : expandHome(SESSION_FILES_DIR, home, platform), ids, now),
        claudeId,
        doneAtMs,
        { now: () => Date.now(), sleep: (ms) => new Promise((resolve) => window.setTimeout(resolve, ms)) },
      ),
      // Ohne View passiert nichts; mehrere Tabs derselben Sitzung lesen je ihren eigenen Leser.
      refreshTranscript: async (id, doneAtMs) => {
        await Promise.all(this.viewsOf(id).map((view) => view.refreshTranscript(doneAtMs)));
      },
      requests: (id) => store.handoffs.all().filter((r) => r.sourceId === id).map((r) => ({ requestId: r.requestId, status: r.status })),
      handoffBlock: (id) => this.handoffs.current(id)?.block ?? null,
      questionOpen: (id) => this.activity.get(id)?.signal === "question",
      lastSignal: (id) => this.activity.get(id)?.signal,
      fired: (id) => store.autoHandoffFired(id),
      setFired: (id, claudeId) => store.setAutoHandoffFired(id, claudeId, Date.now()),
      sendQuiet: (id, text) => this.sendQuiet(id, text),
      closeSession: (id) => this.closeSession(id),
      notice: (text) => new Notice(text, 10000),
      texts: () => this.uiTexts(),
      now: () => Date.now(),
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (handle) => window.clearTimeout(handle),
    });
    this.pollCodexIds = () => pollCodex(true);
    this.register(manager.onChange(() => pollCodex()));
    this.registerInterval(window.setInterval(pollCodex, CODEX_SIGNAL_POLL_MS));
    this.registerView(
      VIEW_TYPE_TERMINAL,
      (leaf) =>
        new TerminalView(leaf, {
          ...this.dialogLanguage,
          manager,
          tracker,
          ptyFactory,
          plan: (id) => this.planFor(id),
          providerStatus,
          statuslineWarningOn,
          updateStatusline: () => {
            if (!statuslineWarningOn()) return;
            new ChoiceModal(this.app, t => t["footer.outdated"], t => t["footer.updateConfirm"], [
              { label: t => t["dialog.cancel"], action: () => {} },
              { label: t => t["footer.update"], warning: true, action: () => {
                if (!statuslineWarningOn()) return;
                void updateStatusline(statusPath).then(
                  updated => { if (updated) new Notice(this.uiTexts()["footer.updated"]); },
                  () => new Notice(this.uiTexts()["footer.updateFailed"]),
                );
              } },
            ], this.dialogLanguage).open();
          },
          codexSignalsAvailable: id => this.codexSignals.has(id),
          codexStarted: (id, plan) => {
            if (plan.clearCodexId) bindCodex(id, null);
            if (plan.codexSignals) this.codexSignals.set(id, plan.codexSignals);
          },
          vaultBase: () => {
            return vaultBasePath(this.app);
          },
          record: (id) => store.get(id),
          rename: (id, name) => store.rename(id, name, this.uiTexts()),
          onRecordChange: (cb) => store.onChange(cb),
          restart: (id) => void this.restartSession(id),
          stop: (id) => this.stopSession(id),
          openInSplit: (id) => void this.openSession(id),
          home: homedir(),
          settings: () => store.settings(),
          onSettingsChange: (cb) => store.onSettingsChange(cb),
          telegram: (sessionId, signal) => void telegram.notify(sessionId, signal),
          activity: {
            record: (sessionId, signal) => { this.activity.record(sessionId, signal, Date.now()); feedSource.changed(); },
            markSeen: (sessionId) => { this.activity.markSeen(sessionId); feedSource.changed(); },
            lastSignal: (sessionId) => this.activity.get(sessionId)?.signal,
          },
          adoptClaudeId: (sessionId, claudeId) => store.setClaudeSessionId(sessionId, claudeId, this.uiTexts()),
          handoffs: this.handoffs,
          handoffCheck: (sessionId) => this.handoffCheckFor(sessionId),
          handoffAvailable,
          showHelp: id => help.show(this.app, id),
          autoHandoff: this.autoHandoff,
          openPath: (target, refocus) => void openTerminalPath(target, {
            platform,
            vaultBase: () => {
              return vaultBasePath(this.app);
            },
            vaultPaths,
            openInVault: async (rel, t) => (await openVaultFile(this.app, rel, t.line === null ? null : { line: t.line, col: t.col })) !== null,
            openInModal: (t) => new FileViewerModal(this.app, t, { ...this.dialogLanguage, maxMb: store.settings().fileViewerMaxMb, autocomplete: store.settings().fileViewerAutocomplete, fontSize: store.settings().fileViewerFontSize, widthPct: store.settings().fileViewerWidthPct, heightPct: store.settings().fileViewerHeightPct, markdown: store.settings().fileViewerMarkdown, images: store.settings().fileViewerImages, imageMaxMb: store.settings().fileViewerImageMaxMb, mdCommands: store.settings().fileViewerMdCommands, mdColors: { text: store.settings().fileViewerMdText, code: store.settings().fileViewerMdCode, command: store.settings().fileViewerMdCommand, heading: store.settings().fileViewerMdHeading, link: store.settings().fileViewerMdLink, marker: store.settings().fileViewerMdMarker, frontmatter: store.settings().fileViewerMdFrontmatter }, home: homedir(), onClosed: refocus }).open(),
          }),
          alertGate: (sessionId) => {
            const now = Date.now();
            if (!alertDue(this.lastAlertAt.get(sessionId) ?? null, now, store.settings().alertGapMs)) return false;
            this.lastAlertAt.set(sessionId, now);
            return true;
          },
        }),
    );
    // Dashboard (Abend 9): Pull-Zustand und Takt gehören dem Plugin, eine Instanz für alle Dashboards.
    const pull = new PullController({
      vaultBase: () => {
        return vaultBasePath(this.app);
      },
      settings: () => store.settings(),
      pathDirs: () => launcher.pathDirs(),
      platform,
      now: () => Date.now(),
      // Repo-Ampel (Abend 18) im Takt des Pulls, kein zweiter Takt; der Pull läuft nur bei offenem Dashboard.
      afterPull: () => { void repoScan.run(); void dayScan.run(); void feedSource.refresh(); },
    });
    // Karte „Heute“ (Abend 44): Erinnerungen-Zustand und Takt gehören dem Plugin wie der Pull, eine Instanz für alle Dashboards.
    const reminders = new RemindersController({
      settings: () => store.settings(),
      onSettingsChange: (cb) => store.onSettingsChange(cb),
      platform,
      now: () => Date.now(),
    });
    this.register(() => reminders.dispose());
    // Ein Zähler für das ganze Plugin, ab dem Laden, unabhängig vom Dashboard. Schreibt die Tagessumme für die
    // Statuszeile (writeTokensFile, bei jedem Lauf frisch aus dem Store); Schreibfehler gehen nur in die Konsole.
    const scanner = new TranscriptScanner(transcriptFs(expandHome(TRANSCRIPTS_DIR, home, platform)));
    const tokensPath = expandHome(TOKENS_TODAY_FILE, home, platform);
    const counter = new TokenCounter({
      settings: () => store.settings(),
      platform,
      scan: (now) => scanner.scan(now, store.all()),
      write: (content) => writeFileAtomic(tokensPath, content),
      now: () => new Date(),
      log: (m) => console.warn(m),
    });
    this.usageTimer = window.setInterval(() => void counter.requestRun(), USAGE_TICK_MS);
    void counter.requestRun();

    // Cockpit füllen (Abend 18): Repo-Ampel (git status je Repo unter projectsRoot, ohne Netz, mit Zeitlimit) und die
    // Quelle des Feeds. Gelesen wird beim Öffnen, im Pull-Takt und im Zähler-Takt, nur bei offenem Dashboard.
    // Ein Projekte-Ordner für Repo-Ampel und Tageszählung (das Menü „Neue Sitzung“ löst ihn über loadProjectDirs mit derselben expandHome auf).
    const projectsRoot = (): string => expandHome(store.settings().projectsRoot, home, platform);
    const repoList = () => listAllGitRepos(projectsRoot(), parseExtraDirs(store.settings().extraProjectDirs, home, platform), platform);
    const repoScan = new RepoScan({
      list: repoList,
      status: async (dir) => runGitStatus(dir, withPathDirs(process.env, await launcher.pathDirs(), platform)),
      log: (m) => console.warn(m),
    });
    // LOC und Commits heute (Abend 19): eigener Scanner neben der Repo-Ampel, gleiche Repo-Liste, gleiches Zeitlimit, gleicher Takt.
    const dayScan = new DayScan({
      list: repoList,
      identity: async (dir) => runGitIdentity(dir, withPathDirs(process.env, await launcher.pathDirs(), platform)),
      dayLog: async (dir, since) => runGitDayLog(dir, since, withPathDirs(process.env, await launcher.pathDirs(), platform)),
      now: () => new Date(),
      log: (m) => console.warn(m),
    });
    const feedSource = new CockpitFeedSource({
      settings: () => store.settings(),
      now: () => Date.now(),
      radarInputs: () => this.radarInputs(),
      claudeControls: () => this.claudeControlsAvailable(),
      active: () => this.activeFeedSession(),
      ownClaudeIds: () => store.all().filter((r) => providerFor(r.kind)?.status === "claude-files").map((r) => claudeIdOf(r)),
      tokens: () => tokensToday(counter.state(), counter.asOf()),
      repos: () => repoScan.snapshot(),
      day: () => dayScan.snapshot(),
      readSessionFiles: (ids, now) => readOwnSessionFiles(expandHome(SESSION_FILES_DIR, home, platform), ids, now),
      readVault: (s, now) => readVaultState(this.app.vault, s, now),
      readFocus: (s, now) => readFocus(this.app.vault, s, now),
      readHandoffs: async (s) => {
        const r = await readOpenHandoffs(this.app.vault, s, parseYaml, homedir(), hostPlatform());
        for (const e of r.errors) console.warn(`Glasscockpit: ${e}`);
        return r.items;
      },
      handoffCheck: () => { const id = this.activeSessionId(); return id ? this.handoffCheckFor(id) : Promise.resolve(null); },
      readRadar: (path, now) => readRadarFile(path, now),
      home,
      platform,
      log: (m) => console.warn(m),
    });
    // Radar-Liste geändert (Einstellungsseite): sofort neu lesen, sonst bleiben die Lampen bis zum nächsten Takt alt.
    let feedKey = feedSettingsKey(store.settings());
    this.register(store.onSettingsChange((s) => {
      const key = feedSettingsKey(s);
      if (key === feedKey) return;
      feedKey = key;
      void feedSource.refresh();
    }));
    // Übergabe-Lampe (43j): neue aktive Sitzung (touchLeaf) oder neue Claude-ID (/clear, /resume) sofort neu rechnen, nicht erst im Takt.
    let lastFeedSession = this.activeSessionId();
    this.feedRefresh = () => {
      lastFeedSession = this.activeSessionId();
      feedSource.changed();
      void feedSource.refresh();
    };
    this.registerEvent(this.app.workspace.on("layout-change", () => {
      if (this.activeSessionId() !== lastFeedSession) this.feedRefresh?.();
    }));
    this.register(() => { this.feedRefresh = null; });
    this.register(store.onChange(() => this.feedRefresh?.()));
    this.register(repoScan.subscribe(() => feedSource.changed()));
    this.register(dayScan.subscribe(() => feedSource.changed()));
    this.register(counter.subscribe(() => { if (pull.hasDashboard()) void feedSource.refresh(); }));
    // Handoff-Dateien oder HUBs im Vault geändert: Feed entprellt neu lesen (Abend 19h).
    const handoffReload = createDebounce(() => void feedSource.refresh(), HANDOFF_RELOAD_DEBOUNCE_MS, { set: (fn, ms) => window.setTimeout(fn, ms), clear: (h) => window.clearTimeout(h as number) });
    this.register(() => handoffReload.cancel());
    const touches = (path: string): boolean => touchesHandoffs(path, store.settings());
    this.registerEvent(this.app.vault.on("create", (f) => { if (touches(f.path)) handoffReload(); }));
    this.registerEvent(this.app.vault.on("modify", (f) => { if (touches(f.path)) handoffReload(); }));
    this.registerEvent(this.app.vault.on("delete", (f) => { if (touches(f.path)) handoffReload(); }));
    this.registerEvent(this.app.vault.on("rename", (f, old) => { if (touches(f.path) || touches(old)) handoffReload(); }));

    this.registerView(
      VIEW_TYPE_DASHBOARD,
      (leaf) =>
        new DashboardView(leaf, {
          uiLanguage: () => this.uiLanguage(),
          settings: () => store.settings(),
          onSettingsChange: (cb) => store.onSettingsChange(cb),
          pull,
          counter,
          send: (text) => this.sendToActive(buildSend(text)),
          discoverSkills: async () => (await this.discoverAll()).skills,
          recentSkills: () => store.recentSkills(),
          onRecentsChange: (cb) => store.onRecentsChange(cb),
          runSkill: (name) => this.sendSkill(name),
          openUrl: (url) => { window.open(url, "_blank"); },
          onSessionsChange: (cb) => manager.onChange(cb),
          feed: () => feedSource.feed(),
          actions: this.feedActions(store),
          onFeedChange: (cb) => feedSource.subscribe(cb),
          feedOpened: () => void feedSource.refresh(),
          reminders,
          briefingDone: (today) => store.briefingDone(today),
          setBriefingDone: (today, key, done) => store.setBriefingDone(today, key, done),
          remindersDone: (today) => store.remindersDone(today),
          setReminderDone: (today, item, done) => store.setReminderDone(today, item, done),
          tasksDone: (today) => store.tasksDone(today),
          setTaskDone: (today, key, done) => store.setTaskDone(today, key, done),
          onTodayChange: (cb) => store.onTodayChange(cb),
        }),
    );
    this.register(() => {
      // Abend 19c/19e: Aufräumer laufen rückwärts. Dieser steht hinter dem letzten registerView, läuft also vor beiden
      // detachLeavesOfType beim Abschalten in den Einstellungen und sieht Sitzungs-Tabs und Cockpit-Ansicht noch;
      // onunload sieht keine mehr. Davor registriert sähe er die Cockpit-Ansicht nie.
      store.setOpenAtUnload(this.terminalLeafIds());
      store.setDashboardAtUnload(this.dashboardArea());
      pluginData.finish(store.flush());
    });
    // Der Takt läuft immer, pull.tick() und reminders.tick() tun nur etwas, solange ein Dashboard offen ist.
    this.registerInterval(window.setInterval(() => { pull.tick(); reminders.tick(); }, PULL_TICK_MS));

    const settingsTab = new CockpitSettingTab(this.app, this, store, platform);
    if (this.fccServer) {
      this.fccSetup = {
        ...this.dialogLanguage, installer: launcher.fccInstaller, api, server: this.fccServer, store,
        openAdmin: url => { window.open(url, "_blank"); },
        copy: text => navigator.clipboard.writeText(text),
        ready: () => settingsTab.update(),
      };
    }
    this.addSettingTab(settingsTab);

    const dashboardRibbon = this.addRibbonIcon("layout-dashboard", this.uiTexts()["main.dashboardRibbon"], () => {
      void this.openDashboard();
    });

    const commandTexts = texts(this.uiLanguage());
    this.addCommand({
      id: "open-dashboard",
      name: commandTexts["command.open-dashboard"],
      callback: () => {
        void this.openDashboard();
      },
    });

    const terminalRibbon = this.addRibbonIcon("square-terminal", this.uiTexts()["main.terminalRibbon"], () => {
      void this.openTerminal();
    });

    let ribbonLanguage = this.uiLanguage();
    this.register(store.onSettingsChange(() => {
      const language = this.uiLanguage();
      if (language === ribbonLanguage) return;
      ribbonLanguage = language;
      setTooltip(dashboardRibbon, texts(language)["main.dashboardRibbon"], { placement: "right" });
      setTooltip(terminalRibbon, texts(language)["main.terminalRibbon"], { placement: "right" });
    }));

    this.addCommand({
      id: "open-cockpit-split",
      name: commandTexts["command.open-cockpit-split"],
      callback: () => {
        void this.openCockpitSplit();
      },
    });

    this.addCommand({
      id: "open-terminal",
      name: commandTexts["command.open-terminal"],
      callback: () => {
        void this.openTerminal();
      },
    });

    this.addCommand({
      id: "create-tasks-file",
      name: commandTexts["command.create-tasks-file"],
      // Danach das Dashboard nach vorn, dort steht die Liste (Abnahme 05.10.2026).
      callback: async () => {
        if (await createTasksFile(this.app, store.settings().tasksFile, () => this.uiLanguage())) await this.openDashboard();
      },
    });

    this.addCommand({
      id: "new-session",
      name: commandTexts["command.new-session"],
      callback: () => {
        void this.openNewSessionModal(store);
      },
    });

    this.addCommand({
      id: "new-shell",
      name: commandTexts["command.new-shell"],
      callback: () => {
        void this.createSession({ cwd: homedir(), baseName: "Shell", kind: "shell" });
      },
    });

    this.addCommand({
      id: "new-claude-session",
      name: commandTexts["command.new-claude-session"],
      callback: () => {
        void this.createSession({ cwd: this.vaultPath(), baseName: "claude", kind: "claude" });
      },
    });

    this.addCommand({
      id: "new-claude-session-home",
      name: commandTexts["command.new-claude-session-home"],
      callback: () => {
        void this.createSession({ cwd: homedir(), baseName: "claude", kind: "claude" });
      },
    });

    this.addCommand({
      id: "new-codex-session",
      name: commandTexts["command.new-codex-session"],
      callback: () => { void this.openCodexSession(store); },
    });

    this.addCommand({
      id: "new-custom-session",
      name: commandTexts["command.new-custom-command-session"],
      checkCallback: (checking) => {
        if (store.settings().customCommands.length === 0) return false;
        if (!checking) void this.openNewSessionModal(store, undefined, true);
        return true;
      },
    });

    this.addCommand({
      id: "restart-fresh",
      name: commandTexts["command.restart-fresh"],
      checkCallback: (checking) => {
        const id = this.activeSessionId();
        if (!id || !isClaudeLike(store.get(id)?.kind)) return false;
        if (!checking) void this.restartSession(id, true);
        return true;
      },
    });

    this.addCommand({
      id: "copy-session-id",
      name: commandTexts["command.copy-session-id"],
      checkCallback: (checking) => {
        const record = store.get(this.activeSessionId() ?? "");
        const id = record && providerFor(record.kind)?.signals === "hook-file"
          ? conversationId(record)
          : this.app.workspace.getActiveViewOfType(TerminalView)?.claudeSessionId();
        if (!id) return false;
        if (!checking) void this.copySessionId(id);
        return true;
      },
    });

    this.addCommand({
      id: "copy-last-code-block",
      name: commandTexts["command.copy-last-code-block"],
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(TerminalView);
        if (!view?.claudeSessionId()) return false;
        if (!checking) {
          void view.copyLastCodeBlock().then((found) => {
            if (!found) new Notice(this.uiTexts()["main.noCode"]);
          });
        }
        return true;
      },
    });

    this.addCommand({
      id: "open-session-in-split",
      name: commandTexts["command.open-session-in-split"],
      checkCallback: (checking) => {
        const id = this.app.workspace.getActiveViewOfType(TerminalView)?.currentSessionId();
        if (!id) return false;
        if (!checking) void this.openSession(id);
        return true;
      },
    });

    this.addCommand({
      id: "write-test-output",
      name: commandTexts["command.write-test-output"],
      checkCallback: (checking) => {
        const view = this.findTerminalView();
        if (!view) return false;
        if (!checking) view.writeTestOutput();
        return true;
      },
    });

    this.addCommand({
      id: "diagnose-sessions",
      name: commandTexts["command.diagnose-sessions"],
      callback: () => {
        void this.showDiagnosis();
      },
    });

    this.addCommand({
      id: "mention-selection",
      name: commandTexts["command.mention-selection"],
      checkCallback: (checking) => this.checkClaudeAction(checking, () => this.mentionSelection()),
    });

    // Launcher (Abend 8): Ziel ist die zuletzt aktive Terminal-Sitzung, nicht das aktive Leaf (ein Klick ins Dashboard ändert das).
    this.registerEvent(this.app.workspace.on("active-leaf-change", (leaf) => this.touchLeaf(leaf)));

    this.addCommand({
      id: "next-effort",
      name: commandTexts["command.next-effort"],
      checkCallback: (checking) => this.checkClaudeAction(checking, () => {
        new EffortModal(this.app, store.settings().nextEffort, (step) => {
          const result = store.updateSetting("nextEffort", step);
          const t = this.uiTexts();
          new Notice(result.ok ? t["main.effort"](step === "aus" ? t["settings.nextEffort.opt.aus"] : step) : t["main.effortFailed"](result.reason(t)));
        }, this.dialogLanguage).open();
      }),
    });

    this.addCommand({
      id: "toggle-telegram",
      name: commandTexts["command.toggle-telegram"],
      callback: () => {
        const on = this.toggleTelegram(store);
        const t = this.uiTexts();
        new Notice(t["main.telegram"](on ? t["main.on"] : t["main.off"]));
      },
    });

    this.addCommand({
      id: "toggle-sound",
      name: commandTexts["command.toggle-sound"],
      callback: () => {
        const on = this.toggleSound(store);
        const t = this.uiTexts();
        new Notice(t["main.sound"](on ? t["main.on"] : t["main.off"]));
      },
    });

    this.addCommand({
      id: "launch-skill",
      name: commandTexts["command.launch-skill"],
      checkCallback: (checking) => this.checkClaudeAction(checking, () => { void this.openLauncher("skill"); }),
    });

    this.addCommand({
      id: "launch-agent",
      name: commandTexts["command.launch-agent"],
      checkCallback: (checking) => this.checkClaudeAction(checking, () => { void this.openLauncher("agent"); }),
    });

    this.addCommand({
      id: "insert-slash",
      name: commandTexts["command.insert-slash"],
      checkCallback: (checking) => this.checkClaudeAction(checking, () => { void this.openLauncher("command"); }),
    });

    // Eintrag ohne Tab wegräumen, oder nach dem Abschalten die Tabs und die Cockpit-Ansicht vom Merkzettel wieder öffnen (Abend 19c, 19e).
    this.app.workspace.onLayoutReady(() => {
      const records = store.all().map((r) => r.id);
      const leavesAtLoad = [...new Set([...leavesBeforeRegister, ...this.terminalLeafIds()])];
      const plan = planAfterLoad({
        openAtUnload: store.openAtUnload(),
        leavesAtLoad,
        records,
        reopenSetting: store.settings().reopenAfterDisable,
        dashboardAtUnload: store.dashboardAtUnload(),
        dashboardAtLoad: dashboardBeforeRegister || this.app.workspace.getLeavesOfType(VIEW_TYPE_DASHBOARD).length > 0,
      });
      const dropped = new Set(plan.prune);
      const n = store.prune(records.filter((id) => !dropped.has(id)
        || (platform === "win32" && isFccKind(store.get(id)?.kind))));
      if (n > 0) console.debug(`Glasscockpit: ${n} Sitzungseinträge ohne Tab entfernt`);
      // Sofort leeren: Ein späterer Neustart soll nichts doppelt öffnen.
      store.setOpenAtUnload([]);
      store.setDashboardAtUnload(null);
      if (plan.reopen.length > 0 || plan.dashboard !== null) void this.reopenLayout(plan.dashboard, plan.reopen);
      // Abend 19g: Alle Sitzungs-Tabs vom Start merken, nicht nur das aktive; sonst geht die erste neue Sitzung als Split auf.
      this.recent.seed(leavesAtLoad);
      this.touchLeaf(this.app.workspace.getActiveViewOfType(TerminalView)?.leaf ?? null);
    });

    new Notice(this.uiTexts()["main.loaded"]);
  }

  onunload(): void {
    // IDE-Brücke: Das Lockfile fällt sofort (synchron), der Server schließt danach.
    void this.ide?.stop();
    // Offene Banner schließen, sonst bleiben sie in der Mitteilungszentrale stehen.
    closeAllBanners();
    // Der Zähler-Takt gehört dem Plugin und endet mit ihm.
    if (this.usageTimer !== null) window.clearInterval(this.usageTimer);
    this.usageTimer = null;
    // PTY-Kinder sterben sonst erst mit dem Renderer. Die Leaves selbst bleiben.
    for (const view of this.terminalViews()) view.disposeFooter();
    this.pollCodexIds?.();
    // Die Schließ-Frist überdauert kein Neuladen.
    this.autoHandoff?.dispose();
    this.tracker?.dispose();
    void this.store?.flush();
    // Eskalation läuft über Fenster-Timer weiter, auch wenn das Plugin schon entladen ist.
    void this.manager?.killAll();
    void this.providerHelp?.dispose().catch(() => {});
    if (this.fccDialog?.active) this.fccDialog.close();
    this.fccDialog = null;
    this.fccSetup = null;
    void this.fccSession?.dispose();
    void this.fccServer?.dispose();
    this.settingsFiles?.clear();
  }

  private receiveCodexSignal(id: string, signal: CodexSignal, telegram: TelegramNotifier): void {
    const views = this.viewsOf(id);
    const active = this.app.workspace.getActiveViewOfType(TerminalView);
    const view = views.find(v => v === active) ?? views.find(v => v.contentEl.isShown()) ?? views[0];
    if (signal.kind === "idle" || signal.kind === "session") {
      this.activity.forget(id);
      this.feedRefresh?.();
      for (const split of views) split.codexAttention("idle");
    } else if (signal.signal === "busy") {
      this.activity.record(id, "busy", Date.now());
      for (const split of views) split.codexAttention("idle");
      this.feedRefresh?.();
    } else if (view) {
      view.codexAttention(signal.signal);
    } else if (!repeatsQuestion(this.activity.get(id)?.signal, signal.signal)) {
      this.activity.record(id, signal.signal, Date.now());
      this.feedRefresh?.();
      void telegram.notify(id, signal.signal);
    }
  }

  /** Das aktive Terminal, sonst das erste offene. */
  private findTerminalView(): TerminalView | null {
    const active = this.app.workspace.getActiveViewOfType(TerminalView);
    if (active) return active;
    return this.terminalViews()[0] ?? null;
  }

  /**
   * Rohdaten für das Sitzungsradar: je Claude-Sitzung im Manager (laufend oder beendet) Name, Ordner, PTY-Zustand,
   * letztes Signal. Shell-Sitzungen senden keine Signale und fehlen hier. Quelle ist der SessionManager, nicht die Views.
   */
  radarInputs(): RadarInput[] {
    const manager = this.manager;
    const store = this.store;
    if (!manager || !store) return [];
    const sessions = manager.ids().flatMap((id) => {
      const record = store.get(id);
      if (!record || !appearsInRadar(record.kind)) return [];
      const stats = manager.stats(id);
      return [{ id, name: record.name, cwd: record.cwd, running: stats?.running ?? false, exitCode: stats?.exitCode ?? null }];
    });
    return radarInputs(sessions, this.activity);
  }

  /** Übergabe-Check für Lampe und Rückfrage vor Clear oder Neu. */
  private async handoffCheckFor(sessionId: string): Promise<HandoffCheck | null> {
    const record = this.store?.get(sessionId);
    if (!record || !providerFor(record.kind) || !this.store) return null;
    const s = this.store.settings();
    const platform = hostPlatform();
    const env = withPathDirs(process.env, await (this.launcher?.pathDirs() ?? Promise.resolve([])), platform);
    return readHandoffCheck({
      current: this.handoffs.current(sessionId), claudeId: conversationId(record), cwd: record.cwd, prefix: s.handoffPrefix,
      home: homedir(), vaultBase: vaultBasePath(this.app), dailyDir: s.dailyDir, now: new Date(), env,
    });
  }

  /** Jüngste Sitzung aus RecentSessions für den Feed (Claude-ID ist der Schlüssel der Sitzungsdatei). */
  private activeFeedSession(): { id: string; name: string; claudeId: string } | null {
    const id = this.activeSessionId();
    const record = id ? this.store?.get(id) : null;
    return id && record && providerFor(record.kind)?.status === "claude-files" ? { id, name: record.name, claudeId: claudeIdOf(record) } : null;
  }

  /**
   * Klicks und Tasten der Cockpit-Flächen (Abend 18, Vertrag `CockpitFeedActions`). Keine eigene Sendelogik: /lint geht
   * über sendToActive wie die Skill-Tasten, der Tab-Wechsel über bringToFront der View wie der Banner-Klick.
   */
  private feedActions(store: SessionStore): CockpitFeedActions {
    return {
      focusSession: (id) => this.focusSession(id),
      openBriefing: () => void this.openBriefing(),
      openNote: (path) => void this.openNote(path),
      startLint: () => {
        const cmd = store.settings().lintCommand;
        if (!isUnset(cmd) && this.claudeControlsAvailable()) this.sendToActive(buildSend(cmd));
      },
      setEffort: (step) => {
        if (!this.claudeControlsAvailable()) return;
        const result = store.updateSetting("nextEffort", step);
        if (!result.ok) new Notice(this.uiTexts()["main.effortFailed"](result.reason(this.uiTexts())));
      },
      toggleTelegram: () => { this.toggleTelegram(store); },
      toggleSound: () => { this.toggleSound(store); },
      newSession: () => { void this.openNewSessionModal(store); },
      openSettings: () => openCockpitSettings(this.app, this.manifest.id),
    };
  }

  /** Abend 19h: Handoff-Pfade, die gerade aufgenommen werden (Schutz gegen doppeltes „Weiter“). */
  private readonly handoffsInFlight = new Set<string>();

  openFccSetup(): void {
    if (!this.fccSetup || this.fccDialog?.active) return;
    this.fccDialog = new FccSetupModal(this.app, this.fccSetup);
    this.fccDialog.open();
  }

  async fccAvailable(): Promise<boolean> {
    return this.launcher?.providerAvailable("fcc-proxy") ?? false;
  }

  /** Dialog „Wo soll claude starten?“: Command „Neue Sitzung“ und das Plus auf dem Knauf des Schalthebels (Feld newSession). */
  private async openNewSessionModal(store: SessionStore, program?: SessionProgram, onlyCustom = false): Promise<void> {
    if (!program) {
      const codexAvailable = !onlyCustom && (await this.launcher?.providerAvailable("codex") ?? false);
      const available = !onlyCustom && await this.fccAvailable();
      const { customCommands, defaultProgram, defaultBuiltinFcc } = store.settings();
      const programs = programChoices(customCommands, codexAvailable, defaultProgram, onlyCustom, { available, preferred: defaultBuiltinFcc });
      if (programs.length === 0) return;
      if (programs.length > 1 || onlyCustom || defaultBuiltinFcc) {
        new ProgramModal(this.app, this.dialogLanguage, programs, (selected) => {
          void this.openNewSessionModal(store, selected);
        }).open();
        return;
      }
      program = programs[0];
    }
    const selected = program;
    const provider = providerFor(selected.kind);
    const catalog = supportsHandoff(provider) ? provider.catalog : undefined;
    const programName = provider ? provider.titlePrefix ?? undefined : selected.name;
    const s = store.settings();
    let handoffs: SessionChoice[] = [];
    try {
      if (catalog === "vault") {
        const r = await readOpenHandoffs(this.app.vault, s, parseYaml, homedir(), hostPlatform());
        for (const e of r.errors) console.warn(`Glasscockpit: ${e}`);
        handoffs = handoffChoices(r.items, this.vaultPath(), s.handoffPrompt, (d) => existsSync(d), this.handoffsInFlight, hostPlatform());
      } else if (catalog === "worktrees" && catalogEnabled(s.handoffProjects, effectiveHandoffRoots(s, homedir(), hostPlatform())) && hostPlatform() !== "win32") {
        const { files, errors } = await this.catalogFiles(store);
        if (errors.length) new Notice(handoffWriteReason(errors[0], this.uiTexts()));
        handoffs = catalogChoices(files, parseYaml);
      }
    } catch (e) {
      if (catalog === "worktrees") new Notice(handoffWriteReason(e, this.uiTexts()));
      console.warn("Glasscockpit: Handoffs nicht lesbar, Menü ohne Weiter-Einträge", e);
    }
    new NewSessionModal(this.app, {
      ...this.dialogLanguage,
      vaultPath: () => this.vaultPath(),
      programName,
      projectsRoot: () => store.settings().projectsRoot,
      hiddenDirs: () => store.settings().hiddenProjectDirs,
      extraDirs: () => store.settings().extraProjectDirs,
      handoffs,
      // Eine Lesefunktion je geöffnetem Dialog (der Zwischenspeicher gilt nur für ihn), die Einstellung wird bei jedem Aufruf frisch gelesen.
      lastUsed: provider?.transcript ? (() => {
        let f: ((cwd: string) => number) | undefined;
        return () => store.settings().newSessionOrder === "recent" ? (f ??= createLastUsed()) : undefined;
      })() : () => undefined,
      choose: (choice) => {
        if (choice.catalog && provider) { this.chooseCatalogOrigin(store, choice.catalog, provider.id); return; }
        if (choice.handoff && supportsHandoff(provider)) { void this.takeUpHandoff(choice, choice.handoff, provider.id); return; }
        void this.createSession({
          cwd: choice.cwd,
          baseName: programName ? lastSegment(hostPlatform(), choice.cwd) || choice.baseName : choice.baseName,
          kind: selected.kind,
          ...(selected.kind === "command" ? { commandName: selected.name, commandLine: selected.commandLine } : {}),
        });
      },
      dismiss: (choice) => this.dismissHandoff(choice),
    }).open();
  }

  private async openCodexSession(store: SessionStore): Promise<void> {
    if (!(await this.launcher?.providerAvailable("codex"))) {
      new Notice(this.uiTexts()["main.codexNotFound"]);
      return;
    }
    await this.openNewSessionModal(store, { kind: "codex", name: "codex" });
  }

  /** Nachtrag 43g: Handoff aus dem Dialog wegmachen; der Zähler „<n> offen“ folgt über das modify-Ereignis. */
  private async dismissHandoff(choice: SessionChoice): Promise<boolean> {
    const path = choice.handoff?.path;
    if (!path) return false;
    if (this.handoffsInFlight.has(path)) { new Notice(this.uiTexts()["main.handoffInFlight"]); return false; }
    const file = this.app.vault.getFileByPath(path);
    if (!file) { new Notice(this.uiTexts()["main.handoffMissing"](path)); return false; }
    try {
      await this.app.vault.process(file, (data) => { const m = markDismissed(data, isoDay(new Date()), this.uiTexts()); if (!m.ok) throw new Error(m.reason); return m.content; });
      return true;
    } catch (e) {
      new Notice(this.uiTexts()["main.dismissFailed"](e instanceof Error ? e.message : String(e)));
      return false;
    }
  }

  /** Abend 19h: Sitzung mit Startnachricht starten; erst wenn sie läuft, den Handoff als aufgenommen markieren. */
  private async takeUpHandoff(choice: SessionChoice, h: NonNullable<SessionChoice["handoff"]>, provider: ProviderId): Promise<void> {
    if (this.handoffsInFlight.has(h.path)) { new Notice(this.uiTexts()["main.handoffAlreadyInFlight"]); return; }
    this.handoffsInFlight.add(h.path);
    try {
      const manager = this.manager;
      const template = this.store?.settings().handoffPrompt;
      const prompt = template !== undefined && h.task !== undefined
        ? fillHandoffPrompt(template, { datei: h.path, auftrag: h.task })
        : h.prompt;
      const id = await this.createSession({ cwd: choice.cwd, baseName: choice.baseName, kind: provider, prompt });
      if (!id || !manager) return;
      if (h.repoMissing) new Notice(this.uiTexts()["main.repoMissing"]);
      const started = await awaitRunning({
        onChange: (cb) => manager.onChange(cb), isRunning: () => manager.isRunning(id), timeoutMs: HANDOFF_START_TIMEOUT_MS,
        setTimer: (fn, ms) => window.setTimeout(fn, ms), clearTimer: (t) => window.clearTimeout(t as number),
      });
      if (!started) { new Notice(this.uiTexts()["main.startFailed"]); return; }
      const file = this.app.vault.getFileByPath(h.path);
      if (!file) { new Notice(this.uiTexts()["main.handoffMissing"](h.path)); return; }
      try {
        await this.app.vault.process(file, (data) => { const m = markTakenUp(data, isoDay(new Date()), this.uiTexts()); if (!m.ok) throw new Error(m.reason); return m.content; });
      } catch (e) {
        new Notice(this.uiTexts()["main.markFailed"](e instanceof Error ? e.message : String(e)));
      }
    } finally {
      this.handoffsInFlight.delete(h.path);
    }
  }

  /** Kippschalter: ist eine der beiden Telegram-Arten an, werden beide aus, sonst beide an. Gibt den neuen Zustand zurück. */
  private toggleTelegram(store: SessionStore): boolean {
    const on = toggledTelegram(store.settings());
    store.updateSettings({ telegramOnDone: on, telegramOnQuestion: on });
    return on;
  }

  /** Kippschalter: ist Ton oder macOS-Banner an, werden beide aus, sonst beide an. Gibt den neuen Zustand zurück. */
  private toggleSound(store: SessionStore): boolean {
    const on = toggledSound(store.settings());
    store.updateSettings({ alertSound: on, alertBanner: on });
    return on;
  }

  /** Tab der Cockpit-Sitzung nach vorn: wie der Banner-Klick (bringToFront); ein Hintergrund-Tab ohne geladene View per revealLeaf. */
  private focusSession(id: string): void {
    const view = this.viewsOf(id)[0];
    if (view) {
      view.bringToFront();
      return;
    }
    const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_TERMINAL).find((l) => readSessionId(l.getViewState().state) === id);
    if (!leaf) {
      new Notice(this.uiTexts()["main.noTab"]);
      return;
    }
    void this.app.workspace.revealLeaf(leaf);
    this.app.workspace.setActiveLeaf(leaf, { focus: true });
  }

  /** Kanzel: das Dashboard nach vorn, dort den Zoom (Cockpit) bzw. die aufgeklappte Karte (Liste) der Briefing-Karte. */
  private async openBriefing(): Promise<void> {
    await this.openDashboard();
    const view = this.app.workspace.getLeavesOfType(VIEW_TYPE_DASHBOARD)[0]?.view;
    if (view instanceof DashboardView) view.showBriefing();
  }

  /** Inbox-Notiz im Zoom der Vault-Lage: in einem neuen Tab öffnen (wie die IDE-Brücke Notizen öffnet). */
  private async openNote(path: string): Promise<void> {
    const file = this.app.vault.getFileByPath(path);
    if (!file) {
      new Notice(this.uiTexts()["main.noteMissing"](path));
      return;
    }
    await this.app.workspace.getLeaf("tab").openFile(file);
  }

  /** Sitzungs-ids aller Terminal-Tabs, aus dem gespeicherten State: Hintergrund-Tabs sind noch DeferredView. */
  private terminalLeafIds(): string[] {
    return this.app.workspace
      .getLeavesOfType(VIEW_TYPE_TERMINAL)
      .map((leaf) => readSessionId(leaf.getViewState().state))
      .filter((id): id is string => id !== null);
  }

  /**
   * Bereich der Cockpit-Ansicht (Abend 19e): Hauptbereich, linke oder rechte Seitenleiste. Ein ausgelöstes Fenster zählt als
   * Hauptbereich, weil Obsidian Gruppen beim Schließen auflöst und eine Split-Lage sich nicht nachbauen ließe.
   */
  private dashboardArea(): DashboardMemo {
    const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_DASHBOARD)[0];
    return leaf ? { area: this.areaOfLeaf(leaf) } : null;
  }

  private areaOfLeaf(leaf: WorkspaceLeaf): DashboardArea {
    const root = leaf.getRoot();
    if (root === this.app.workspace.leftSplit) return "left";
    if (root === this.app.workspace.rightSplit) return "right";
    return "main";
  }

  /**
   * Nach dem Abschalten (Abend 19c, 19e): erst die Cockpit-Ansicht im gemerkten Bereich, dann die Sitzungen. Die erste Sitzung
   * wie eine neue (Split rechts vom Cockpit im Hauptbereich), die übrigen als Tabs daneben. Startart restore.
   */
  private async reopenLayout(area: DashboardArea | null, ids: readonly string[]): Promise<void> {
    if (area !== null) await this.openDashboard(area);
    let group: WorkspaceLeaf | undefined;
    for (const id of ids) {
      await this.openSession(id, group ?? this.newSessionTarget());
      group = this.leafOfSession(id) ?? group;
    }
    new Notice(reopenNotice(ids.length, area !== null, this.uiTexts()));
  }

  private terminalViews(): TerminalView[] {
    return this.app.workspace
      .getLeavesOfType(VIEW_TYPE_TERMINAL)
      .map((leaf) => leaf.view)
      .filter((view): view is TerminalView => view instanceof TerminalView);
  }

  private viewsOf(id: string): TerminalView[] {
    return this.terminalViews().filter((view) => view.currentSessionId() === id);
  }

  /** Beenden: Views lösen und Hinweis schreiben, dann PTY weg. kill entfernt die Abonnenten, onExit käme nicht an. */
  private stopSession(id: string): void {
    for (const view of this.viewsOf(id)) view.detach(stoppedLine(this.uiTexts()));
    this.activity.forget(id);
    void this.manager?.kill(id);
    void this.fccSession?.release(id);
    const record = this.store?.get(id);
    if (record && isClaudeLike(record.kind)) this.settingsFiles?.remove(claudeIdOf(record));
  }

  /**
   * Automatische Übergabe (Abend 54): Sitzung beenden und jeden Tab der Sitzung schließen, auch verzögerte (über den
   * gespeicherten Zustand). Ist einer davon aktiv, wird vorher still ein Nachbar oder die jüngste andere Sitzung aktiv.
   */
  private closeSession(id: string): void {
    this.stopSession(id);
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_TERMINAL).filter((leaf) =>
      leaf.view instanceof TerminalView ? leaf.view.currentSessionId() === id : readSessionId(leaf.getViewState().state) === id);
    detachKeepingFocus(this.app.workspace, leaves, this.sessionCandidates().map((c) => c.leaf));
  }

  /**
   * Neu starten: Views lösen, PTY weg (SIGHUP, nötigenfalls SIGKILL; gewartet wird bis der Prozess weg ist, damit
   * --resume die Unterhaltung nicht noch belegt findet), dann nacheinander anhängen (die erste spawnt, die anderen
   * hängen sich an). fresh: neue Claude-ID, unabhängig von der Einstellung „Unterhaltung fortsetzen“.
   */
  private async restartSession(id: string, fresh = false): Promise<void> {
    const views = this.viewsOf(id);
    for (const view of views) view.detach("\r\n");
    if (views.length > 0) this.pendingStart.set(id, { startKind: "restart", fresh });
    this.activity.forget(id);
    await this.manager?.kill(id);
    await this.fccSession?.release(id);
    for (const view of views) await view.reconnect();
  }

  /** Vorhandenes Dashboard nach vorn, sonst neu im Bereich: Hauptbereich als Tab (Vorgabe), Seitenleisten über getLeftLeaf/getRightLeaf. */
  private async openDashboard(area: DashboardArea = "main"): Promise<void> {
    const ws = this.app.workspace;
    const leaf = ws.getLeavesOfType(VIEW_TYPE_DASHBOARD)[0]
      ?? (area === "left" ? ws.getLeftLeaf(false) : area === "right" ? ws.getRightLeaf(false) : ws.getLeaf("tab"));
    if (!leaf) return;
    if (leaf.view.getViewType() !== VIEW_TYPE_DASHBOARD) await leaf.setViewState({ type: VIEW_TYPE_DASHBOARD, active: true });
    await ws.revealLeaf(leaf);
  }

  /**
   * Cockpit-Ansicht: links das Dashboard (vorhandenes Leaf wird wiederverwendet), rechts die jüngste Terminal-Sitzung
   * (RecentSessions, nie das aktive Leaf: das ist hier das Dashboard), sonst eine neue Claude-Sitzung im Vault. Die
   * Entscheidung steht in planCockpitSplit, geteilt wird über Obsidian (getLeaf("split", "vertical") in openTerminal).
   */
  private async openCockpitSplit(): Promise<void> {
    const ws = this.app.workspace;
    const dashboardWasOpen = ws.getLeavesOfType(VIEW_TYPE_DASHBOARD).length > 0;
    await this.openDashboard();
    const dashboard = ws.getLeavesOfType(VIEW_TYPE_DASHBOARD)[0];
    if (!dashboard) return;
    // Alle Sitzungen (jüngste zuerst, RecentSessions): Die Entscheidung trifft planCockpitSplit (19e: keine bleibt in der Dashboard-Gruppe).
    const candidates = this.sessionCandidates();
    const leafOf = new Map(candidates.map((c) => [c.sessionId, c.leaf]));
    const plan = planCockpitSplit({
      dashboardOpen: dashboardWasOpen,
      candidates: candidates.map(({ sessionId, inDashboardGroup }) => ({ sessionId, inDashboardGroup })),
    });
    // Das Dashboard ist aktiv, damit der Split rechts daneben entsteht.
    ws.setActiveLeaf(dashboard, { focus: false });
    const terminal = plan.terminal;
    if (terminal.kind === "new-session") {
      await this.createSession({ cwd: this.vaultPath(), baseName: "claude", kind: "claude" });
      return;
    }
    // reuse: Die jüngste Sitzung außerhalb bleibt und kommt nach vorn; ihre Gruppe nimmt die umziehenden Tabs auf.
    const stay = terminal.kind === "reuse" ? leafOf.get(terminal.sessionId) : undefined;
    if (stay) await ws.revealLeaf(stay);
    let group: WorkspaceLeaf | undefined = stay;
    const moving = terminal.kind === "move" ? terminal.sessionIds : terminal.move;
    for (const id of moving) {
      // Umzug statt Doppel: erst die neue View (sie zählt schon im ViewTracker), dann den alten Tab zu; das Schließen beendet die Sitzung nicht.
      // Die erste landet im Split rechts (Dashboard aktiv), die übrigen als Tabs in dieser Gruppe.
      const moved = await this.openSession(id, group);
      group = group ?? moved;
      leafOf.get(id)?.detach();
    }
    // Vorn liegt die jüngste Sitzung: ihre Gruppe gewinnt am Ende die Anzeige.
    if (stay) await ws.revealLeaf(stay);
    else if (terminal.kind === "move") {
      const first = this.leafOfSession(terminal.sessionIds[0]);
      if (first) await ws.revealLeaf(first);
    }
  }

  /**
   * Terminal-View öffnen. Ohne intoGroupOf als vertikaler Split vom aktiven Leaf; mit intoGroupOf als weiterer Tab in
   * dessen Tab-Gruppe (getLeaf("tab") legt den Tab in der Gruppe des aktiven Leafs an, daher vorher aktiv setzen).
   */
  private async openTerminal(state?: Record<string, unknown>, intoGroupOf?: WorkspaceLeaf): Promise<WorkspaceLeaf> {
    if (intoGroupOf) this.app.workspace.setActiveLeaf(intoGroupOf, { focus: false });
    const leaf = intoGroupOf ? this.app.workspace.getLeaf("tab") : this.app.workspace.getLeaf("split", "vertical");
    await leaf.setViewState({ type: VIEW_TYPE_TERMINAL, state, active: true });
    await this.app.workspace.revealLeaf(leaf);
    return leaf;
  }

  /**
   * Abend 54: neue Sitzung als Tab direkt hinter dem Tab der Quellsitzung, ohne Fokuswechsel: nicht aktiv, nicht nach vorn,
   * kein newSessionTarget (setzte das Dashboard aktiv) und kein recent.touch. loadIfDeferred lädt die View, damit sie startet.
   * false, wenn der Quell-Tab nicht auffindbar ist.
   */
  private async openInBackground(sessionId: string, sourceId: string): Promise<boolean> {
    const source = this.leafOfSession(sourceId);
    if (!source) return false;
    return (await openLeafBehind(this.app.workspace, source, { sessionId })) !== null;
  }

  /** Neuer Eintrag im Store, dann ein Tab dazu. Die Cockpit-ID ist zugleich die Session-ID von Claude Code; null bei Abbruch. */
  private async createSession(choice: { cwd: string; baseName: string; kind: SessionKind; agentName?: string; prompt?: string; commandName?: string; commandLine?: string; reservedId?: string; delivery?: HandoffDelivery; background?: string }): Promise<string | null> {
    const store = this.store;
    if (!store) return null;
    const id = choice.reservedId ?? crypto.randomUUID();
    const record: SessionRecord = {
      id,
      name: uniqueName(choice.baseName, store.names()),
      kind: choice.kind,
      cwd: choice.cwd,
      createdAt: new Date().toISOString(),
      // Eigene Claude-ID im Eintrag; bei Neuanlage gleich der Cockpit-id.
      ...(isClaudeLike(choice.kind) ? { claudeSessionId: id } : {}),
      ...(choice.kind === "command" ? { commandName: choice.commandName, commandLine: choice.commandLine } : {}),
      ...(choice.agentName ? { agentName: choice.agentName } : {}),
    };
    const added = store.add(record, this.uiTexts());
    if (!added.ok) {
      new Notice(this.uiTexts()["main.addFailed"](added.reason));
      return null;
    }
    this.pendingStart.set(record.id, { startKind: "new", fresh: !!choice.delivery, delivery: choice.delivery, ...(choice.prompt ? { prompt: choice.prompt } : {}) });
    // Abend 54: Hintergrund-Tab direkt hinter dem Tab der Quellsitzung; ohne auffindbaren Tab wie bisher im Vordergrund.
    if (choice.background !== undefined && await this.openInBackground(record.id, choice.background)) {
      this.feedRefresh?.();
      return record.id;
    }
    // Vor dem Öffnen bestimmen: danach ist das aktive Leaf schon die neue View.
    const target = this.newSessionTarget();
    await this.openSession(record.id, target);
    // active-leaf-change kommt, bevor die neue View ihre ID kennt.
    this.recent.touch(record.id);
    this.feedRefresh?.();
    return record.id;
  }

  /** Plan für eine View: Eintrag aus dem Store, bei unbekannter ID ein neuer im Vault; Begrenzung der laufenden Sitzungen. */
  private async planFor(id: string): Promise<SpawnPlan> {
    const store = this.store;
    const manager = this.manager;
    const launcher = this.launcher;
    if (!store || !manager || !launcher) return { ok: false, message: this.uiTexts()["main.notLoaded"] };
    // Die Startart gilt für genau diesen Plan.
    const start = this.pendingStart.get(id) ?? { startKind: "restore" as StartKind, fresh: false };
    this.pendingStart.delete(id);
    if (!start.delivery && (this.deliveryHost?.ownsStart(id) || store.handoffs.all().some(r => r.status === "reserved" && r.targetId === id)))
      return { ok: false, message: this.uiTexts()["handoff.transfer.reserved"] };
    let record = store.get(id);
    if (!record) {
      record = {
        id,
        name: uniqueName("claude", store.names()),
        kind: "claude",
        cwd: this.vaultPath(),
        createdAt: new Date().toISOString(),
      };
      store.add(record, this.uiTexts());
      new Notice(this.uiTexts()["main.unknownSession"](id.slice(0, 8)));
    }
    // Platz synchron reservieren, vor dem ersten await: sonst bestehen zwei gleichzeitige Starts dieselbe Prüfung.
    const max = store.settings().maxSessions;
    const running = manager.ids().filter((i) => manager.isRunning(i)).length;
    const reservation = this.slots.reserve(running, max);
    if (!reservation.ok) {
      return { ok: false, message: this.uiTexts()["main.sessionLimit"](max) };
    }
    const provider = providerFor(record.kind);
    const isFcc = isFccKind(record.kind);
    const delivery = start.delivery;
    let fcc: FccStart | undefined;
    let help: Awaited<ReturnType<ProviderHelpSessions["prepare"]>> | undefined;
    let plan: SpawnPlan;
    let openedChannel: Awaited<ReturnType<typeof openHandoffChannel>> | undefined;
    const abort = async () => {
      if (openedChannel) void openedChannel.close();
      await Promise.all([help?.finish(false), fcc?.finish(false), delivery && this.deliveryHost?.unsent(id, delivery)]);
    };
    try {
      if (isFcc && !this.fccSession) {
        reservation.release();
        await abort();
        return { ok: false, message: this.uiTexts()["settings.fcc.windows"] };
      }
      const channel = openedChannel = hostPlatform() === "darwin" && supportsHandoff(providerFor(record.kind))
        ? await this.openTransferChannel(record, delivery).catch(error => {
          if (delivery) throw error;
          new Notice(this.uiTexts()["handoff.transfer.channel-unavailable"]);
          return undefined;
        }) : undefined;
      const handoffChannel = channel && { ...channel, instructions: this.uiTexts()["handoff.source.instructions"](record.kind) };
      const filters = {
        exclusion: isClaudeLike(record.kind) ? await this.exclusionFor(store.settings()) : undefined,
      };
      if (isFcc) {
        fcc = await this.fccSession?.prepare(record) ?? undefined;
        if (!fcc) {
          reservation.release();
          await abort();
          return { ok: false, message: this.uiTexts()["fcc.failed"] };
        }
      }
      const permissions = {
        skipPermissions: store.settings().skipPermissions, codexSkipPermissions: store.settings().codexSkipPermissions,
      };
      if (provider) {
        try {
          help = await this.providerHelp.prepare(id, record.cwd, {
            provider, targets: fcc?.targets ?? null, handoffEnabled: !!channel,
            skipPermissions: provider.launch === "codex-cli" ? permissions.codexSkipPermissions : permissions.skipPermissions,
            exclusionEnabled: !!filters.exclusion?.settings.permissions,
          });
        } catch {
          // Der Launcher meldet den fehlenden Verweis erst nach erfolgreichem Start.
        }
      }
      plan = await launcher.plan(record, { ...start, ...filters, ...permissions, fcc, windowsShell: store.settings().windowsShell,
        handoffChannel, handoffPrompt: delivery?.prompt, helpReference: help?.write ?? null,
        resumeConversations: store.settings().resumeConversations, fullscreen: store.settings().fixedPrompt,
        smoothScroll: store.settings().smoothScroll, effort: store.settings().nextEffort,
      });
      if (plan.ok && provider) {
        const original = plan;
        const sessionHelp = help;
        plan = { ...original, handoffPrivate: !!delivery,
          beforeSpawn: async () => {
            if (original.beforeSpawn && !await original.beforeSpawn()) return false;
            return !delivery || await this.deliveryHost!.authorize(id, delivery);
          },
          afterSpawn: async created => {
            try {
              if (!created) { await abort(); return; }
              if (fcc) {
                void fcc.finish(true);
                manager.handle(id)?.onExit(() => { void this.fccSession?.release(id); });
                if (original.adoptClaudeId) store.setClaudeSessionId(id, original.adoptClaudeId);
              }
              if (delivery) this.deliveryHost!.spawned(id, delivery);
              if (channel) {
                this.handoffChannels.set(id, channel);
                manager.handle(id)?.onExit(() => {
                  if (this.handoffChannels.get(id) === channel) this.handoffChannels.delete(id);
                  void channel.close();
                });
              }
              await sessionHelp?.finish(true, original.helpOmitted);
            } finally {
              await original.afterSpawn?.(created);
            }
          },
        };
      }
    } catch (fehler) {
      reservation.release();
      await abort();
      if (isFcc) return { ok: false, message: this.uiTexts()["fcc.failed"] };
      throw fehler;
    }
    if (!plan.ok) {
      reservation.release();
      await abort();
      return plan;
    }
    // Bei konkurrierenden FCC-Views übernimmt erst die erzeugte PTY die neue Gesprächs-ID.
    if (!fcc && plan.adoptClaudeId) store.setClaudeSessionId(record.id, plan.adoptClaudeId);
    const release = plan.release;
    return { ...plan, release: () => {
      reservation.release();
      release();
      void fcc?.finish(false);
    } };
  }

  private async transferConfig(store: SessionStore) {
    const settings = store.settings();
    const { hubsDir, handoffsDir, dailyDir, hubSuffix, handoffProjects, handoffHubRoots, handoffFallbackHub } = settings;
    const config = await handoffWriteConfig(this.app.vault, { hubsDir, handoffsDir, dailyDir, hubSuffix },
      { platform: hostPlatform(), vaultRoot: this.vaultPath() }, homedir(), undefined, settingPaths(handoffHubRoots));
    return { ...config, projects: settingPaths(handoffProjects), roots: effectiveHandoffRoots(settings, homedir(), hostPlatform()),
      fallbackHub: handoffFallbackHub };
  }

  private async catalogFiles(store: SessionStore, only?: CatalogFile) {
    return readCatalogFiles(this.app.vault, file => handoffCachedRepo(this.app.metadataCache, file),
      await this.transferConfig(store), parseYaml, only);
  }

  private chooseCatalogOrigin(store: SessionStore, item: CatalogItem, kind: ProviderId): void {
    const choose = (origin: CatalogFile) => void this.takeCatalog(store, item, origin, kind).catch(error =>
      new Notice(handoffWriteReason(error, this.uiTexts())));
    if (item.origins.length === 1) { choose(item.origins[0]); return; }
    new ChoiceModal(this.app, t => t["dialog.newSession"], () => item.title, item.origins.map(origin => ({
      label: t => origin.source === "vault" ? t["dialog.catalogVault"] + " · " + origin.path :
        t["dialog.catalogWorktree"](origin.cwd) + " · " + origin.name, action: () => choose(origin),
    })), this.dialogLanguage).open();
  }

  private readonly catalogRequests = new CatalogRequests();

  private async takeCatalog(store: SessionStore, item: CatalogItem, origin: CatalogFile, kind: ProviderId) {
    const status = await this.catalogRequests.take(origin, item.task, {
      language: this.uiLanguage(),
      records: () => store.handoffs.all(),
      current: async selected => (await this.catalogFiles(store, selected)).files,
      start: choice => this.startCatalogHandoff({ ...choice, kind }),
      mark: async selected => {
        const path = relativeInside(hostPlatform(), this.vaultPath(), selected.path);
        const file = path && this.app.vault.getFileByPath(path);
        if (!file) throw Error("handoff-binding-changed");
        await this.app.vault.process(file, data => {
          if (data !== selected.content || file.path !== path || this.app.vault.getFileByPath(path) !== file)
            throw Error("handoff-binding-changed");
          const marked = markTakenUp(data, isoDay(new Date()), this.uiTexts());
          if (!marked.ok) throw Error("handoff-binding-changed");
          return marked.content;
        });
      },
    });
    new Notice(this.uiTexts()[`handoff.transfer.${status}`]);
  }

  /** Task 6 liefert den gerade ausgewählten, explizit freigegebenen Katalogtreffer.
   * validate prüft dessen Projektzuordnung, aktuellen Inhalt und Zielordner erneut. */
  async startCatalogHandoff(choice: {
    language?: Language; kind?: ProviderId; path: string; cwd: string; task?: string; requestId: string;
    validate(): Promise<void>; taken(): Promise<void>;
  }) {
    const store = this.store;
    if (!store || !this.deliveryHost) throw Error();
    if (hostPlatform() === "win32") throw Error(this.uiTexts()["handoff.transfer.windows"]);
    await choice.validate();
    const sourceId = "catalog:" + handoffHash(choice.path);
    const t = texts(choice.language ?? this.uiLanguage());
    const task = choice.task?.trim() ? choice.task : t["handoff.transfer.summarize"];
    const previous = store.handoffs.get(choice.requestId);
    const begin = await store.handoffs.begin(sourceId, choice.requestId, previous?.startedDay ?? isoDay(new Date()));
    if (!begin.ok) throw Error();
    const kind = choice.kind ?? "codex";
    const ready = await store.handoffs.ready(choice.requestId, kind, choice.cwd, choice.path, task);
    if (!ready.ok) throw Error();
    return this.deliveryHost.deliver({ sourceId, requestId: choice.requestId, cwd: choice.cwd, kind,
      prompt: t["handoff.transfer.prompt"](choice.path, task, choice.requestId),
      validate: () => choice.validate(), taken: () => choice.taken() });
  }

  private openTransferChannel(record: SessionRecord, delivery?: HandoffDelivery) {
    const store = this.store!;
    const vault = this.app.vault;
    const root = this.vaultPath();
    return openHandoffSession({
      store, vault, root, parse: parseYaml, texts: () => this.uiTexts(), deliveries: this.deliveryHost!,
      config: () => this.transferConfig(store),
      cachedRepo: file => handoffCachedRepo(this.app.metadataCache, file),
      ptyPid: () => this.manager?.pidOf(record.id),
      sessionStarted: () => this.providerHelp.refresh(record.id),
      live: channel => this.manager?.isRunning(record.id) === true && this.handoffChannels.get(record.id) === channel,
    }, record, delivery);
  }

  /** Aktives Leaf ist ein Terminal mit Sitzung: merken. */
  private touchLeaf(leaf: WorkspaceLeaf | null): void {
    const view = leaf?.view;
    if (!(view instanceof TerminalView)) return;
    const id = view.currentSessionId();
    if (id) {
      this.recent.touch(id);
      this.feedRefresh?.();
    }
  }

  /** Aktive Sitzung: die jüngste, die noch einen Tab hat. */
  private activeSessionId(): string | null {
    return this.recent.current((id) => this.viewsOf(id).length > 0);
  }

  private claudeControlsAvailable(): boolean {
    const id = this.activeSessionId();
    return !id || isClaudeLike(this.store?.get(id)?.kind);
  }

  private checkClaudeAction(checking: boolean, action: () => void): boolean {
    if (!this.claudeControlsAvailable()) return false;
    if (!checking) action();
    return true;
  }

  /** Prüft, ob blind gesendet werden darf. Gibt die Sitzungs-ID zurück, sonst Notice und null. */
  private sendTarget(): string | null {
    const manager = this.manager;
    const store = this.store;
    if (!manager || !store) return null;
    const id = this.activeSessionId();
    const result = checkTarget({
      sessionId: id,
      kind: id ? (store.get(id)?.kind ?? null) : null,
      running: id ? manager.isRunning(id) : false,
    });
    if (result === "ok") return id;
    if (result === "no-session") {
      const notice = new Notice(this.uiTexts()["main.noSessionAction"], 10000);
      const button = notice.messageEl.createEl("button", { text: this.uiTexts()["main.openClaude"] });
      button.addEventListener("click", () => {
        notice.hide();
        void this.createSession({ cwd: this.vaultPath(), baseName: "claude", kind: "claude" });
      });
    } else if (result === "exited") {
      new Notice(this.uiTexts()["main.endedName"](id ? (store.get(id)?.name ?? id.slice(0, 8)) : ""));
    } else {
      new Notice(this.uiTexts()["main.activeNotClaude"]);
    }
    return null;
  }

  /** „Auswahl an Claude erwähnen“ (Abend 16): at_mentioned an die Verbindung der jüngsten Terminal-Sitzung (RecentSessions). */
  private mentionSelection(): void {
    const id = this.sendTarget();
    if (!id) return;
    const result = this.ide?.mention(id) ?? "off";
    if (result === "ok") {
      // Die Erwähnung steht danach in Claudes Eingabezeile: als Plugin-Einfügung melden, damit kein Auto-Text dahinter landet.
      this.autoHandoff?.pluginInsert(id);
      const leaf = this.viewsOf(id)[0]?.leaf;
      if (leaf) {
        void this.app.workspace.revealLeaf(leaf);
        this.app.workspace.setActiveLeaf(leaf, { focus: true });
      }
    } else if (result === "off") {
      new Notice(this.uiTexts()["main.ideOff"]);
    } else if (result === "no-selection") {
      new Notice(this.uiTexts()["main.noSelection"]);
    } else {
      new Notice(this.uiTexts()["main.ideDisconnected"]);
    }
  }

  /** Liste frisch von der Platte, dann Auswahl. Skills und Commands brauchen vorher ein sendefähiges Ziel. */
  private async openLauncher(kind: LaunchKind): Promise<void> {
    const store = this.store;
    if (!store) return;
    const needsTarget = kind !== "agent";
    let activeId: string | null = null;
    if (needsTarget) {
      activeId = this.sendTarget();
      if (!activeId) return;
    } else {
      activeId = this.activeSessionId();
    }
    const found = await this.discoverAll();
    const list = kind === "skill" ? found.skills : kind === "agent" ? found.agents : found.commands;
    if (list.length === 0) {
      const t = this.uiTexts();
      new Notice(t["main.noEntries"](t[`main.entry.${kind}`]));
      return;
    }
    new LaunchModal(this.app, kind, list, (entry) => this.chooseEntry(kind, entry), this.dialogLanguage).open();
  }

  /** Skills, Agents und Commands frisch von der Platte; Projekt = Ordner der aktiven Sitzung. */
  private async discoverAll(): Promise<Awaited<ReturnType<typeof discover>>> {
    const id = this.activeSessionId();
    return discover(
      nodeDiscoveryFs,
      { home: homedir(), vault: this.vaultPath(), project: id ? (this.store?.get(id)?.cwd ?? null) : null },
      (text) => parseYaml(text),
    );
  }

  private chooseEntry(kind: LaunchKind, entry: LaunchEntry): void {
    if (kind === "agent") {
      void this.createSession({ cwd: this.vaultPath(), baseName: entry.name, kind: "agent", agentName: entry.name });
      return;
    }
    // Ziel noch einmal prüfen: Zwischen Öffnen und Auswahl kann die Sitzung geendet sein.
    if (kind === "skill") this.sendSkill(entry.name);
    else this.sendToActive(buildInsert(`/${entry.name} `));
  }

  /** Skill starten (`/name` plus Enter). Die einzige Stelle, die „zuletzt benutzt“ fortschreibt: nur nach erfolgreichem Senden. */
  private sendSkill(name: string): void {
    if (this.sendToActive(buildSend(`/${name}`))) this.store?.useSkill(name);
  }

  /** Das eine Sende-Primitiv für Launcher und Dashboard: Ziel prüfen (sonst Notice), dann schreiben. true = Ziel ok und geschrieben. */
  private sendToActive(steps: SendStep[]): boolean {
    const id = this.sendTarget();
    if (!id) return false;
    return this.deliver(id, steps);
  }

  /** Schritte schreiben und den Tab nach vorn holen; meldet der automatischen Übergabe, ob abgeschickt oder nur eingefügt wurde. */
  private deliver(id: string, steps: SendStep[]): boolean {
    const wrote = this.writeSteps(id, steps);
    const leaf = this.viewsOf(id)[0]?.leaf;
    if (leaf) {
      void this.app.workspace.revealLeaf(leaf);
      this.app.workspace.setActiveLeaf(leaf, { focus: true });
    }
    return wrote;
  }

  /** Abend 54: Text absenden, ohne den Tab nach vorn zu holen oder den Fokus zu nehmen. Enter getrennt (buildSubmit), sonst schluckt Claude Code es bei langem Text. */
  private sendQuiet(id: string, text: string): boolean {
    return this.writeSteps(id, buildSubmit(text), true);
  }

  /** Auch allgemeine Sendungen behalten ihren ursprünglichen Griff bis zum letzten Schritt. */
  private writeSteps(id: string, steps: SendStep[], automatic = false): boolean {
    const handle = this.manager?.handle(id);
    if (!handle?.isCurrent() || !this.autoHandoff) {
      new Notice(this.uiTexts()["main.ended"]);
      return false;
    }
    return writeSessionSteps(id, handle, steps, this.autoHandoff,
      () => !automatic || this.activity.get(id)?.signal !== "question", automatic);
  }

  private vaultPath(): string {
    return vaultBasePath(this.app) ?? homedir();
  }

  /** Abend 33: Ausschluss für einen Sitzungsstart; merkt die Filter für die IDE-Brücke. Fehler halten keinen Start auf. */
  private async exclusionFor(s: { claudeExclusion: boolean; claudeExclusionSandbox: boolean }): Promise<ExclusionPlan> {
    let plan: ExclusionPlan;
    try {
      plan = await readExclusion(this.app.vault, this.vaultPath(), s, hostPlatform(), () => this.uiTexts());
    } catch (fehler) {
      plan = { settings: {}, notice: this.uiTexts()["main.exclusionFailed"](fehler instanceof Error ? fehler.message : String(fehler)), filters: [] };
    }
    this.exclusionFilters = plan.filters;
    return plan;
  }

  private async copySessionId(id: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(id);
      new Notice(this.uiTexts()["main.idCopied"](id));
    } catch (fehler) {
      console.error("Glasscockpit: Zwischenablage nicht beschrieben", fehler);
      new Notice(this.uiTexts()["main.idNotCopied"](id), 15000);
    }
  }

  /** Neuer Split mit dieser Sitzung. Die View holt sich ihren Plan über planFor. */
  private openSession(sessionId: string, intoGroupOf?: WorkspaceLeaf): Promise<WorkspaceLeaf> {
    return this.openTerminal({ sessionId }, intoGroupOf);
  }

  /** Leaf einer Sitzung: die geladene View, sonst ein Hintergrund-Tab über seinen gespeicherten Zustand. */
  private leafOfSession(id: string): WorkspaceLeaf | undefined {
    return (
      this.viewsOf(id)[0]?.leaf ??
      this.app.workspace.getLeavesOfType(VIEW_TYPE_TERMINAL).find((l) => readSessionId(l.getViewState().state) === id)
    );
  }

  /** Offene Sitzungen mit auffindbarem Leaf, jüngste zuerst; `inDashboardGroup` = Tab liegt in der Gruppe des Dashboards. */
  private sessionCandidates(): { sessionId: string; leaf: WorkspaceLeaf; inDashboardGroup: boolean }[] {
    const dashboard = this.app.workspace.getLeavesOfType(VIEW_TYPE_DASHBOARD)[0];
    const out: { sessionId: string; leaf: WorkspaceLeaf; inDashboardGroup: boolean }[] = [];
    // Abend 19g: Hintergrund-Tabs (noch ohne geladene View) zählen mit, leafOfSession findet sie über den gespeicherten Zustand.
    for (const id of this.recent.open((i) => this.leafOfSession(i) !== undefined)) {
      const leaf = this.leafOfSession(id);
      if (leaf) out.push({ sessionId: id, leaf, inDashboardGroup: dashboard !== undefined && leaf.parent === dashboard.parent });
    }
    return out;
  }

  /**
   * Neue Sitzungen (18f): Leaf der jüngsten offenen Sitzung außerhalb der Dashboard-Gruppe (neuer Tab in ihrer Gruppe),
   * sonst undefined: Split. Bei einem Split wird das Dashboard aktiv gesetzt, damit er rechts daneben entsteht.
   */
  private newSessionTarget(): WorkspaceLeaf | undefined {
    const candidates = this.sessionCandidates();
    const plan = planNewSessionPlacement({ candidates });
    if (plan.kind === "tab") return candidates.find((c) => c.sessionId === plan.sessionId)?.leaf;
    const dashboard = this.app.workspace.getLeavesOfType(VIEW_TYPE_DASHBOARD)[0];
    // Liegt das Cockpit in einer Seitenleiste, entstünde der Split dort drin: dann vom jüngsten Leaf des Hauptbereichs aus.
    if (dashboard) {
      const from = this.areaOfLeaf(dashboard) === "main" ? dashboard : this.app.workspace.getMostRecentLeaf(this.app.workspace.rootSplit);
      if (from) this.app.workspace.setActiveLeaf(from, { focus: false });
    }
    return undefined;
  }

  /** Bericht über Claude-Start und leere Pane: in die Konsole, die Zwischenablage und als Hinweis. */
  private async showDiagnosis(): Promise<void> {
    const launch = this.launcher ? formatLaunchInfo(await this.launcher.info(), this.uiTexts()) : this.uiTexts()["main.missingLauncher"];
    const text = `${launch}\n\n${formatDiagnosis(this.terminalViews().map((view) => view.diagnose()), this.uiTexts())}`;
    console.debug(`Glasscockpit, Diagnose:\n${text}`);
    let copied = "";
    try {
      await navigator.clipboard.writeText(text);
      copied = this.uiTexts()["main.clipboard"];
    } catch (fehler) {
      console.error("Glasscockpit: Zwischenablage nicht beschrieben", fehler);
    }
    new Notice(text + copied, 30000);
  }
}
