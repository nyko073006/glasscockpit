import type { CustomCommand } from "../core/programs";
import { type AbstractTextComponent, type App, Notice, type Plugin, PluginSettingTab, type Setting, type SettingDefinitionItem, type SettingGroupItem } from "obsidian";
import { homedir } from "os";
import { parseSearches } from "../core/research";
import { EFFORT_STEPS } from "../core/constants";
import { LANGUAGE_SETTINGS, texts, type LanguageSetting, type Reason } from "../core/i18n";
import type { Texts } from "../core/texts/en";
import { DEFAULT_SETTINGS, effectiveSoundFile, invalidMessage, parseNumberInput, type CockpitSettings } from "../core/settings";
import type { SessionStore } from "../core/session-store";
import { addRadar, canAddRadar, removeRadar, renameRadar, setRadarFile, radarFullHint, radarVisibleHint } from "../core/radar-list";
import { sendTelegram } from "./telegram-send";
import { downloadDoneText, nativeDownloadHint, nativeStatusText } from "../core/native-verify";
import { downloadNative, nativeInstalled, type DownloadStep } from "./native-download";
import { hostTarget } from "./host-platform";
import { modKeyName } from "../core/keymap";
import type { Platform } from "../core/platform-path";
import { pluginDirOf, realDownloadDeps } from "./native-download-fetch";
import type { NativeLoader } from "./native-loader";

/** Das Plugin, wie die Seite es braucht (Abend 40): dazu der Lader von node-pty, denn die Meldung nach dem Download hängt davon ab, ob er schon geladen ist. */
type SettingsPlugin = Plugin & {
  fccAvailable?(): Promise<boolean>;
  openFccSetup(): void;
  uiLanguage(): "de" | "en";
  nativeLoader: Pick<NativeLoader, "isLoaded">;
};

type BoolKey = { [K in keyof CockpitSettings]: CockpitSettings[K] extends boolean ? K : never }[keyof CockpitSettings];
type TextKey = { [K in keyof CockpitSettings]: CockpitSettings[K] extends string ? K : never }[keyof CockpitSettings];
type ChoiceKey = "defaultProgram" | "language" | "dashboardLayout" | "nextEffort" | "cockpitCrop" | "newSessionOrder";
/** Farbfelder des Markdown-Modus: Schlüssel und Platzhalter (die dunkle Vorgabe aus dem CSS); Namen stehen in der Texttabelle. */
const MD_COLOR_FIELDS = [
  ["fileViewerMdText", "#8fd18f"],
  ["fileViewerMdCode", "#f0a35e"],
  ["fileViewerMdCommand", "#ff6b6b"],
  ["fileViewerMdHeading", "#ffffff"],
  ["fileViewerMdLink", "#6cb6ff"],
  ["fileViewerMdMarker", "#9a9a9a"],
  ["fileViewerMdFrontmatter", "#9a9a9a"],
] as const;

type NumKey = { [K in keyof CockpitSettings]: CockpitSettings[K] extends number ? K : never }[keyof CockpitSettings];

// Einstellungsseite (seit Abend 34 deklarativ über getSettingDefinitions): Werte kommen aus store.settings(), geschrieben wird nur über
// store.updateSetting. Zwei Regeln, die Obsidians Aufbau (1.14.4, app.js) vorgibt:
// - getSettingDefinitions() läuft schon bei addSettingTab() und bei jedem update(), für den Suchindex und den Aufbau. Es darf nur lesen, was
//   früh feststeht (Zahl der Radare); Plugin-Ordner und Installationsstand erst in render.
// - Obsidian zeichnet eine Zeile bei update() im selben Setting neu und leert dabei nur die Bedienspalte. Alles, was render sonst am Setting
//   oder daneben hinterlässt (gesperrt, roter Grund, Fehlerliste), setzt render selbst zurück oder gibt eine Aufräumfunktion zurück.
export class CockpitSettingTab extends PluginSettingTab {
  private readonly store: SessionStore;
  private readonly plugin: SettingsPlugin;
  private readonly platform: Platform;
  private nativeBusy = false;
  private nativeStep: DownloadStep | null = null;
  private refreshNative?: () => void;

  /** platform: Plattform dieses Rechners (Abend 42); sie bestimmt die Taste in den Texten (Cmd oder Ctrl). */
  constructor(app: App, plugin: SettingsPlugin, store: SessionStore, platform: Platform) {
    super(app, plugin);
    this.plugin = plugin;
    this.store = store;
    this.platform = platform;
  }

  /** Texte der gewählten Sprache; bei jedem Aufruf frisch gelesen, nie zwischengespeichert (Sprachwechsel wirkt beim nächsten Zeichnen). */
  private texts(): Texts {
    return texts(this.plugin.uiLanguage());
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    // Cmd auf dem Mac, Ctrl unter Windows: Datei-Links (Klick, Speichern im Fenster) und Kopieren nach Markieren mit Shift.
    const mod = modKeyName(this.platform);
    const win = this.platform === "win32";
    const t = this.texts();
    const languageOptionTexts: Record<LanguageSetting, string> = {
      auto: t["settings.language.auto"],
      de: t["settings.language.de"],
      en: t["settings.language.en"],
    };
    return [
      this.choiceField(
        "language", t["settings.language.name"], t["settings.language.desc"],
        Object.fromEntries(LANGUAGE_SETTINGS.map((value) => [value, languageOptionTexts[value]])) as Record<LanguageSetting, string>,
      ),
      this.group(t["settings.group.sessions"], [
        this.choiceField("defaultProgram", t["settings.program.name"], t["settings.program.desc"], Object.fromEntries<string>([
          ["builtin:claude", t["program.claude"]], ["builtin:codex", t["program.codex"]],
          ...this.store.settings().customCommands.map(({ name }) => ["command:" + name, t["settings.program.entry"](name)] as const),
        ])),
        this.textField("projectsRoot", t["settings.projectsRoot.name"], t["settings.projectsRoot.desc"]),
        this.choiceField(
          "newSessionOrder", t["settings.newSessionOrder.name"],
          t["settings.newSessionOrder.desc"],
          { recent: t["settings.newSessionOrder.opt.recent"], alpha: t["settings.newSessionOrder.opt.alpha"] },
        ),
        this.textField("hiddenProjectDirs", t["settings.hiddenProjectDirs.name"], t["settings.hiddenProjectDirs.desc"]),
        this.textField("extraProjectDirs", t["settings.extraProjectDirs.name"], t["settings.extraProjectDirs.desc"]),
        ...(this.platform === "win32"
          ? [this.textField("windowsShell", t["settings.windowsShell.name"], t["settings.windowsShell.desc"])]
          : []),
        this.numberField("maxSessions", t["settings.maxSessions.name"], t["settings.maxSessions.desc"]),
        this.toggleField(
          "reopenAfterDisable", t["settings.reopenAfterDisable.name"],
          t["settings.reopenAfterDisable.desc"],
        ),
      ]),

      this.group(t["settings.group.fcc"], win ? [
        { name: "", render: setting => { setting.setDesc(this.texts()["settings.fcc.windows"]); } },
      ] : [
        this.numberField("fccPort", t["settings.fccPort.name"], t["settings.fccPort.desc"]),
        this.toggleField("fccAutoServer", t["settings.fccAutoServer.name"], t["settings.fccAutoServer.desc"]),
        {
          name: t["settings.fcc.setup"],
          desc: t["settings.fcc.setupDesc"],
          render: setting => {
            const current = this.texts();
            setting.setName(current["settings.fcc.setup"]).setDesc(current["settings.fcc.setupDesc"]);
            setting.addButton(b => b.setButtonText(current["settings.fcc.setup"]).onClick(() => this.plugin.openFccSetup()));
          },
        },
      ]),
      this.customCommandsGroup(),
      this.nativeGroup(),

      this.group(t["settings.group.terminal"], [
        this.toggleField(
          "resumeConversations", t["settings.resumeConversations.name"],
          t["settings.resumeConversations.desc"],
        ),
        this.toggleField(
          "providerFooter", t["settings.providerFooter.name"], t["settings.providerFooter.desc"],
        ),
        this.toggleField(
          "statuslineWarning", t["settings.statuslineWarning.name"], t["settings.statuslineWarning.desc"],
        ),
        this.toggleField(
          "fixedPrompt", t["settings.fixedPrompt.name"], t["settings.fixedPrompt.desc"](mod),
        ),
        this.toggleField(
          "smoothScroll", t["settings.smoothScroll.name"],
          t["settings.smoothScroll.desc"],
        ),
        this.numberField(
          "scrollSpeed", t["settings.scrollSpeed.name"],
          t["settings.scrollSpeed.desc"],
          "0.1",
        ),
        this.numberField(
          "scrollMaxPerFrame", t["settings.scrollMaxPerFrame.name"],
          t["settings.scrollMaxPerFrame.desc"],
        ),
        this.toggleField(
          "skipPermissions", t["settings.skipPermissions.name"],
          t["settings.skipPermissions.desc"],
        ),
        this.toggleField(
          "codexSkipPermissions", t["settings.codexSkipPermissions.name"],
          t["settings.codexSkipPermissions.desc"],
        ),
        this.toggleField(
          "claudeExclusion", t["settings.claudeExclusion.name"],
          t["settings.claudeExclusion.desc"],
          // Neu zeichnen: Der Schalter „Auch Shell-Befehle sperren (Sandbox)“ hängt an diesem.
          () => { this.update(); },
        ),
        this.toggleField(
          "claudeExclusionSandbox", t["settings.claudeExclusionSandbox.name"],
          t["settings.claudeExclusionSandbox.desc"]
            + (this.platform === "win32" ? t["settings.claudeExclusionSandbox.desc.win"] : ""),
          undefined,
          // Unter Windows gesperrt, der gespeicherte Wert bleibt (ein Vault kann zwischen Mac und Windows wandern).
          () => this.platform === "win32" || !this.store.settings().claudeExclusion,
        ),
        this.toggleField(
          "ideBridge", t["settings.ideBridge.name"],
          t["settings.ideBridge.desc"],
          // Neu zeichnen: FCC und Diffs hängen an diesem Schalter.
          () => { this.update(); },
        ),
        ...(win ? [] : [this.toggleField(
          "fccIdeBridge", t["settings.fccIdeBridge.name"], t["settings.fccIdeBridge.desc"],
          undefined, () => !this.store.settings().ideBridge,
        )]),
        this.toggleField(
          "ideDiff", t["settings.ideDiff.name"],
          t["settings.ideDiff.desc"],
          undefined,
          () => !this.store.settings().ideBridge,
        ),
        this.choiceField(
          "nextEffort", t["settings.nextEffort.name"], t["settings.nextEffort.desc"],
          Object.fromEntries(EFFORT_STEPS.map((step) => [step, step === "aus" ? t["settings.nextEffort.opt.aus"] : step])) as Record<CockpitSettings["nextEffort"], string>,
        ),
        this.numberField("fontSize", t["settings.fontSize.name"], t["settings.fontSize.desc"]),
        this.numberField("scrollback", t["settings.scrollback.name"], t["settings.scrollback.desc"]),
        this.numberField(
          "minimumContrast", t["settings.minimumContrast.name"],
          t["settings.minimumContrast.desc"],
          "0.5",
        ),
        this.toggleField(
          "tabShadow", t["settings.tabShadow.name"],
          t["settings.tabShadow.desc"],
        ),
        this.textField(
          "handoffPrefix", t["settings.handoffPrefix.name"],
          t["settings.handoffPrefix.desc"],
        ),
        this.toggleField(
          "fileLinks", t["settings.fileLinks.name"](mod),
          t["settings.fileLinks.desc"](mod),
        ),
        this.toggleField(
          "fileLinksClaudeDirs", t["settings.fileLinksClaudeDirs.name"],
          t["settings.fileLinksClaudeDirs.desc"],
        ),
        this.toggleField(
          "fileLinksSpaces", t["settings.fileLinksSpaces.name"],
          t["settings.fileLinksSpaces.desc"],
        ),
        this.toggleField(
          "clearLink", t["settings.clearLink.name"],
          t["settings.clearLink.desc"],
        ),
        this.toggleField(
          "checkBeforeClear", t["settings.checkBeforeClear.name"],
          t["settings.checkBeforeClear.desc"],
        ),
        this.toggleField(
          "webLinks", t["settings.webLinks.name"](mod),
          t["settings.webLinks.desc"](mod),
        ),
        this.numberField(
          "fileViewerMaxMb", t["settings.fileViewerMaxMb.name"],
          t["settings.fileViewerMaxMb.desc"],
        ),
        this.toggleField(
          "fileViewerImages", t["settings.fileViewerImages.name"],
          t["settings.fileViewerImages.desc"],
        ),
        this.numberField(
          "fileViewerImageMaxMb", t["settings.fileViewerImageMaxMb.name"],
          t["settings.fileViewerImageMaxMb.desc"],
        ),
        this.numberField(
          "fileViewerWidthPct", t["settings.fileViewerWidthPct.name"],
          t["settings.fileViewerWidthPct.desc"],
        ),
        this.numberField(
          "fileViewerHeightPct", t["settings.fileViewerHeightPct.name"],
          t["settings.fileViewerHeightPct.desc"],
        ),
        this.numberField(
          "fileViewerFontSize", t["settings.fileViewerFontSize.name"], t["settings.fileViewerFontSize.desc"](mod),
        ),
        this.toggleField(
          "fileViewerAutocomplete", t["settings.fileViewerAutocomplete.name"],
          t["settings.fileViewerAutocomplete.desc"],
        ),
        this.toggleField(
          "fileViewerMarkdown", t["settings.fileViewerMarkdown.name"],
          t["settings.fileViewerMarkdown.desc"],
        ),
        ...MD_COLOR_FIELDS.map(([key, placeholder]) =>
          this.textField(key, t[`settings.${key}.name`], t["settings.fileViewerMdColor.desc"], placeholder)),
        this.textField(
          "fileViewerMdCommands", t["settings.fileViewerMdCommands.name"],
          t["settings.fileViewerMdCommands.desc"],
        ),
      ]),

      this.group(t["settings.group.notification"], [
        this.toggleField("notifyOnDone", t["settings.notifyOnDone.name"]),
        this.toggleField("notifyOnQuestion", t["settings.notifyOnQuestion.name"]),
        this.toggleField(
          "quietWhileAgents", t["settings.quietWhileAgents.name"],
          t["settings.quietWhileAgents.desc"],
        ),
        this.numberField(
          "quietMaxAgeMin", t["settings.quietMaxAgeMin.name"],
          t["settings.quietMaxAgeMin.desc"],
        ),
        this.toggleField("showOpenTasks", t["settings.showOpenTasks.name"]),
        this.toggleField("markTab", t["settings.markTab.name"]),
        this.toggleField("alertSound", t["settings.alertSound.name"]),
        this.toggleField("alertBanner", win ? t["settings.alertBanner.name.win"] : t["settings.alertBanner.name"]),
        this.textField(
          "soundFile", t["settings.soundFile.name"],
          win ? t["settings.soundFile.desc.win"] : t["settings.soundFile.desc"],
          // Platzhalter nur unter Windows: der Ton, der bei leerem Feld läuft. SystemRoot liest der Host wie in terminal-view.
          win ? effectiveSoundFile(this.platform, "", process.env.SystemRoot ?? "") : undefined,
        ),
        this.numberField("alertGapMs", t["settings.alertGapMs.name"], t["settings.alertGapMs.desc"]),
        this.numberField("bannerSeconds", t["settings.bannerSeconds.name"],
          win ? t["settings.bannerSeconds.desc.win"] : t["settings.bannerSeconds.desc"],
        ),
      ]),

      this.group(t["settings.group.telegram"], [
        this.toggleField("telegramOnDone", t["settings.telegramOnDone.name"]),
        this.toggleField("telegramOnQuestion", t["settings.telegramOnQuestion.name"]),
        this.numberField("telegramIdleMin", t["settings.telegramIdleMin.name"], t["settings.telegramIdleMin.desc"]),
        this.textField("telegramEnvFile", t["settings.telegramEnvFile.name"], t["settings.telegramEnvFile.desc"]),
        this.textField("telegramChatId", t["settings.telegramChatId.name"], t["settings.telegramChatId.desc"]),
        this.testMessageRow(),
      ]),

      this.group(t["settings.group.dashboard"], [
        this.choiceField(
          "dashboardLayout", t["settings.dashboardLayout.name"], t["settings.dashboardLayout.desc"],
          { cockpit: t["settings.dashboardLayout.opt.cockpit"], list: t["settings.dashboardLayout.opt.list"] },
        ),
        this.choiceField(
          "cockpitCrop", t["settings.cockpitCrop.name"], t["settings.cockpitCrop.desc"],
          { crop: t["settings.cockpitCrop.opt.crop"], full: t["settings.cockpitCrop.opt.full"] },
        ),
        this.textField("briefingsDir", t["settings.briefingsDir.name"], t["settings.briefingsDir.desc"]),
        this.numberField("pullIntervalMin", t["settings.pullIntervalMin.name"], t["settings.pullIntervalMin.desc"]),
        this.numberField("cloudRetryWaitSec", t["settings.cloudRetryWaitSec.name"], t["settings.cloudRetryWaitSec.desc"]),
        this.textField("continuePrompt", t["settings.continuePrompt.name"], t["settings.continuePrompt.desc"]),
        this.textField("tasksFile", t["settings.tasksFile.name"], t["settings.tasksFile.desc"]),
        // Karte „Heute“ (Abend 44).
        this.textField("tasksAddHeading", t["settings.tasksAddHeading.name"], t["settings.tasksAddHeading.desc"]),
        this.toggleField("todayBriefing", t["settings.todayBriefing.name"], t["settings.todayBriefing.desc"]),
        this.toggleField(
          "remindersEnabled", t["settings.remindersEnabled.name"],
          t["settings.remindersEnabled.desc"]
            + (win ? t["settings.remindersEnabled.desc.win"] : t["settings.remindersEnabled.desc.mac"]),
          undefined,
          // Unter Windows gesperrt, der gespeicherte Wert bleibt (ein Vault kann zwischen Mac und Windows wandern).
          win ? () => true : undefined,
        ),
        this.textField("remindersLists", t["settings.remindersLists.name"], t["settings.remindersLists.desc"]),
        this.toggleField("remindersOverdue", t["settings.remindersOverdue.name"], t["settings.remindersOverdue.desc"]),
        this.numberField("remindersIntervalMin", t["settings.remindersIntervalMin.name"], t["settings.remindersIntervalMin.desc"]),
        this.numberField("skillButtons", t["settings.skillButtons.name"], t["settings.skillButtons.desc"]),
        this.numberField("usagePollSec", t["settings.usagePollSec.name"], t["settings.usagePollSec.desc"] + (win ? t["settings.usagePollSec.desc.win"] : "")),
        this.toggleField("writeTokensFile", t["settings.writeTokensFile.name"],
          t["settings.writeTokensFile.desc"]
            + (win ? t["settings.writeTokensFile.desc.win"] : ""),
          undefined,
          // Unter Windows gesperrt, der gespeicherte Wert bleibt (ein Vault kann zwischen Mac und Windows wandern).
          win ? () => true : undefined,
        ),
        this.numberField("contextWarn", t["settings.contextWarn.name"], t["settings.contextWarn.desc"]),
        this.numberField("contextHandoff", t["settings.contextHandoff.name"], t["settings.contextHandoff.desc"]),
        this.numberField("clearableMinContextPct", t["settings.clearableMinContextPct.name"], t["settings.clearableMinContextPct.desc"]),
        this.numberField("clearableMinPrompts", t["settings.clearableMinPrompts.name"], t["settings.clearableMinPrompts.desc"]),
        this.numberField("tokensDayMedian", t["settings.tokensDayMedian.name"], t["settings.tokensDayMedian.desc"]),
        this.numberField("tokensDayP90", t["settings.tokensDayP90.name"], t["settings.tokensDayP90.desc"]),
        this.textField("focusHeading", t["settings.focusHeading.name"], t["settings.focusHeading.desc"]),
        this.textField("inboxDir", t["settings.inboxDir.name"], t["settings.inboxDir.desc"]),
        this.textField("handoffProjects", t["settings.handoffProjects.name"], t["settings.handoffProjects.desc"]),
        this.toggleField("handoffRootsEnabled", t["settings.handoffRootsEnabled.name"], t["settings.handoffRootsEnabled.desc"]),
        this.textField("handoffProjectRoots", t["settings.handoffProjectRoots.name"], t["settings.handoffProjectRoots.desc"]),
        this.textField("handoffFallbackHub", t["settings.handoffFallbackHub.name"], t["settings.handoffFallbackHub.desc"]),
        this.textField("handoffHubRoots", t["settings.handoffHubRoots.name"], t["settings.handoffHubRoots.desc"]),
        this.textField("hubsDir", t["settings.hubsDir.name"], t["settings.hubsDir.desc"]),
        this.textField("handoffsDir", t["settings.handoffsDir.name"], t["settings.handoffsDir.desc"]),
        this.textField("hubSuffix", t["settings.hubSuffix.name"], t["settings.hubSuffix.desc"]),
        this.textField("handoffPrompt", t["settings.handoffPrompt.name"], t["settings.handoffPrompt.desc"]),
        this.toggleField("autoHandoff", t["settings.autoHandoff.name"], t["settings.autoHandoff.desc"]),
        this.optionalMinutesField("autoHandoffCloseMin", t["settings.autoHandoffCloseMin.name"], t["settings.autoHandoffCloseMin.desc"]),
        this.textField("autoHandoffText", t["settings.autoHandoffText.name"], t["settings.autoHandoffText.desc"]),
        this.textField("indexFile", t["settings.indexFile.name"], t["settings.indexFile.desc"]),
        this.numberField("lintAfterDays", t["settings.lintAfterDays.name"], t["settings.lintAfterDays.desc"]),
        this.textField("dailyDir", t["settings.dailyDir.name"], t["settings.dailyDir.desc"]),
        this.textField(
          "lintCommand", t["settings.lintCommand.name"],
          t["settings.lintCommand.desc"],
        ),
      ]),

      this.radarGroup(),

      this.group(t["settings.group.research"], [
        this.searchesField(),
        this.numberField("researchMaxAgeMin", t["settings.researchMaxAgeMin.name"], t["settings.researchMaxAgeMin.desc"]),
      ]),
    ];
  }

  private group(heading: string, items: SettingGroupItem[]): SettingDefinitionItem {
    return { type: "group", heading, items };
  }

  /** Status der node-pty-Binärdateien und der Knopf, der sie vom Release lädt (Abend 26). */
  private nativeGroup(): SettingDefinitionItem {
    const name = this.texts()["settings.native.name"];
    return this.group(this.texts()["settings.group.binaries"], [
      {
        name,
        render: (setting) => {
          const t = this.texts();
          // Erst hier lesen: getSettingDefinitions() läuft schon bei addSettingTab() für den Suchindex.
          const dir = pluginDirOf(this.app, this.plugin.manifest);
          const { platform: rawPlatform, arch } = hostTarget();
          const target = `${rawPlatform}-${arch}`;
          const platform = this.platform;
          const refreshStatus = () => {
            const current = this.texts();
            if (this.nativeStep) {
              setting.setDesc(current[`settings.native.step.${this.nativeStep}`]);
              return;
            }
            const status = dir === null ? current["settings.native.noFs"] : nativeStatusText(nativeInstalled(dir, rawPlatform, arch), target, current);
            setting.setDesc(`${status} ${nativeDownloadHint(platform, this.plugin.manifest.version, current)}`);
          };
          setting.setName(name);
          refreshStatus();
          let refresh: () => void;
          setting.addButton((b) => {
            refresh = () => {
              refreshStatus();
              b.setDisabled(dir === null || this.nativeBusy);
            };
            this.refreshNative = refresh;
            b.setButtonText(t["settings.native.button"])
              .setDisabled(dir === null || this.nativeBusy)
              .onClick(() => {
                void (async () => {
                  if (dir === null || this.nativeBusy) return;
                  this.nativeBusy = true;
                  b.setDisabled(true);
                  try {
                    const r = await downloadNative(
                      { pluginDir: dir, platform: rawPlatform, arch, version: this.plugin.manifest.version },
                      realDownloadDeps(platform, this.texts()),
                      (schritt: DownloadStep) => {
                        this.nativeStep = schritt;
                        this.refreshNative?.();
                      },
                      this.texts(),
                    );
                    // Sprache erst beim Ergebnis lesen: Sie kann sich während des Downloads geändert haben.
                    const current = this.texts();
                    new Notice(
                      r.ok ? downloadDoneText(r.files, platform, this.plugin.nativeLoader.isLoaded(), current) : current["settings.native.failed"](r.reason(current)),
                      r.ok ? 8000 : 15000,
                    );
                  } finally {
                    this.nativeStep = null;
                    this.nativeBusy = false;
                    this.refreshNative?.();
                  }
                })();
              });
          });
          return () => { if (this.refreshNative === refresh) this.refreshNative = undefined; };
        },
      },
    ]);
  }

  private testMessageRow(): SettingGroupItem {
    const t = this.texts();
    const name = t["settings.telegramTest.name"];
    const desc = t["settings.telegramTest.desc"];
    return {
      name,
      desc,
      render: (setting) => {
        setting
          .setName(name)
          .setDesc(desc)
          .addButton((b) =>
            b.setButtonText(this.texts()["settings.telegram.testButton"]).onClick(async () => {
              b.setDisabled(true);
              try {
                const r = await sendTelegram(this.texts()["dialog.telegramTest"], this.store.settings(), homedir(), this.platform, { texts: () => this.texts() });
                new Notice(r.ok ? this.texts()["settings.telegram.sent"] : this.texts()["settings.telegram.failed"](r.reason), 8000);
              } finally {
                b.setDisabled(false);
              }
            }),
          );
      },
    };
  }

  private customCommandsGroup(): SettingDefinitionItem {
    const t = this.texts();
    const commands = this.store.settings().customCommands;
    return this.group(t["settings.program.commands"], [
      ...commands.map((_, index) => this.commandRow(index)),
      this.commandRow(commands.length),
    ]);
  }

  private commandRow(index: number): SettingGroupItem {
    const t = this.texts();
    const previous = this.store.settings().customCommands[index];
    const name = previous ? t["settings.program.entry"](previous.name) : t["settings.program.add"];
    const desc = previous ? "" : t["settings.program.commandsDesc"];
    return {
      name,
      desc,
      render: (row) => {
        const draft: CustomCommand = { name: previous?.name ?? "", commandLine: previous?.commandLine ?? "" };
        row.setName(name).setDesc(desc);
        this.clearError(row);
        row.addText((field) => {
          field.setPlaceholder(t["settings.program.commandName"]).setValue(draft.name);
          field.inputEl.setAttribute("aria-label", t["settings.program.commandName"]);
          field.onChange((value) => { draft.name = value; });
        });
        row.addText((field) => {
          field.setPlaceholder(t["settings.program.commandLine"]).setValue(draft.commandLine);
          field.inputEl.setAttribute("aria-label", t["settings.program.commandLine"]);
          field.onChange((value) => { draft.commandLine = value; });
        });
        row.addButton((button) => button.setButtonText(t[previous ? "settings.program.save" : "settings.program.add"])
          .onClick(() => this.saveCustomCommand(row, index, draft)));
        if (previous) row.addButton((button) => button.setButtonText(t["settings.program.remove"])
          .onClick(() => this.saveCustomCommand(row, index)));
      },
    };
  }

  private saveCustomCommand(row: Setting, index: number, entry?: CustomCommand): void {
    const { customCommands, defaultProgram, defaultBuiltinFcc } = this.store.settings();
    const previous = customCommands[index];
    const next = [...customCommands];
    next.splice(index, 1, ...(entry ? [entry] : []));
    const result = this.store.updateSettings({
      customCommands: next,
      ...(!defaultBuiltinFcc && previous?.name === defaultProgram ? { defaultProgram: entry?.name ?? DEFAULT_SETTINGS.defaultProgram } : {}),
    });
    if (result.ok) this.update();
    else {
      row.setDesc(result.reason(this.texts()));
      row.descEl.addClass("cockpit-setting-error");
    }
  }

  /**
   * Radare als Liste: Name, Pfad zur state.json (~ erlaubt), Entfernen; darunter Hinzufügen (bei vollen Plätzen gesperrt).
   * Die Zahl der Zeilen steht beim Aufruf fest. Hinzufügen und Entfernen rufen update(), das diese Methode neu durchläuft.
   */
  private radarGroup(): SettingDefinitionItem {
    const count = this.store.settings().radars.length;
    const rows: SettingGroupItem[] = [];
    for (let i = 0; i < count; i++) rows.push(this.radarRow(i));
    return this.group(this.texts()["settings.group.radars"], [
      { name: "", render: (hint) => { hint.setDesc(radarVisibleHint(this.texts())); } },
      ...rows,
      this.radarAddRow(),
    ]);
  }

  private radarRow(i: number): SettingGroupItem {
    return {
      name: this.texts()["settings.radar.name"](i + 1),
      render: (row) => {
        const t = this.texts();
        const entry = this.store.settings().radars[i] ?? { name: "", stateFile: "" };
        row.setName(t["settings.radar.name"](i + 1));
        this.clearError(row);
        row.addText((field) => {
          field.setPlaceholder(t["settings.radar.namePlaceholder"](i + 1)).setValue(entry.name);
          field.inputEl.addEventListener("change", () => this.saveRadars(row, renameRadar(this.store.settings().radars, i, field.getValue())));
        });
        row.addText((field) => {
          field.setPlaceholder(t["settings.radar.pathPlaceholder"]).setValue(entry.stateFile);
          field.inputEl.addEventListener("change", () => this.saveRadars(row, setRadarFile(this.store.settings().radars, i, field.getValue())));
        });
        row.addButton((b) => b.setButtonText(t["settings.radar.remove"]).onClick(() => {
          this.saveRadars(row, removeRadar(this.store.settings().radars, i));
          this.update();
        }));
      },
    };
  }

  private radarAddRow(): SettingGroupItem {
    return {
      name: this.texts()["settings.radar.add"],
      render: (add) => {
        const t = this.texts();
        const full = !canAddRadar(this.store.settings().radars);
        add.setName(t["settings.radar.add"]);
        this.clearError(add);
        add.setDesc(full ? radarFullHint(t) : t["settings.radar.addDesc"]);
        add.addButton((b) => b.setButtonText(t["settings.radar.add"]).setDisabled(full).onClick(() => {
          this.saveRadars(add, addRadar(this.store.settings().radars));
          this.update();
        }));
      },
    };
  }

  private saveRadars(setting: Setting, next: CockpitSettings["radars"]): void {
    const result = this.store.updateSetting("radars", next);
    if (!result.ok) { const t = this.texts(); const reason = result.reason(t); new Notice(t["settings.radar.saveFailed"](reason)); }
    setting.descEl.toggleClass("cockpit-setting-error", !result.ok);
  }

  /** Obsidian zeichnet eine Zeile bei update() im selben Setting neu; der rote Grund der vorigen Eingabe bliebe an der Beschreibung hängen. */
  private clearError(setting: Setting): void {
    setting.descEl.toggleClass("cockpit-setting-error", false);
  }

  /** Mehrzeiliges Feld der Suchen: eine ungültige Zeile blockiert nichts, die gültigen gelten weiter. */
  private searchesField(): SettingGroupItem {
    const t = this.texts();
    const desc = t["settings.researchSearches.desc"];
    const name = t["settings.researchSearches.name"];
    return {
      name,
      desc,
      render: (setting) => {
        setting.setName(name).setDesc(desc);
        // Feld unter der Beschreibung in voller Breite: Im schmalen Feld fiel ein fehlender Zeilenumbruch nicht auf.
        setting.settingEl.addClass("cockpit-research-setting");
        // Fehlerliste als Kind der Zeile, nicht dahinter: Nach render setzt Obsidian die Kinder der Gruppe auf genau die Zeilen
        // (setChildrenInPlace) und würfe ein Element daneben sofort wieder raus. Beim Neuzeichnen leert Obsidian nur die Bedienspalte,
        // die Fehlerliste räumt darum die Rückgabe ab.
        const errors = setting.settingEl.createDiv({ cls: "cockpit-setting-error" });
        const showErrors = (text: string) => {
          errors.empty();
          for (const e of parseSearches(text, this.texts()).errors) errors.createDiv({ text: this.texts()["settings.searches.line"](e.line, e.reason) });
        };
        setting.addTextArea((area) => {
          const value = this.store.settings().researchSearches;
          area.inputEl.rows = 5;
          area.inputEl.addClass("cockpit-research-searches");
          area.setValue(value);
          showErrors(value);
          // Nur bei change (Verlassen des Feldes), nicht bei jedem Tastendruck.
          area.inputEl.addEventListener("change", () => {
            this.store.updateSetting("researchSearches", area.getValue());
            showErrors(this.store.settings().researchSearches);
          });
        });
        this.addReset(setting, "researchSearches");
        return () => errors.remove();
      },
    };
  }

  /** Knopf „Vorgabe“: setzt das Feld auf den Standardwert zurück und zeichnet die Seite neu. */
  private addReset<K extends keyof CockpitSettings>(setting: Setting, key: K): void {
    setting.addExtraButton((b) =>
      b.setIcon("rotate-ccw").setTooltip(this.texts()["settings.reset.tooltip"]).onClick(() => {
        // Ein Paar (Warn/Handoff, Median/p90) kann die Vorgabe ablehnen: Grund nennen statt still nichts zu tun.
        const result = key === "defaultProgram"
          ? this.store.updateSettings({ defaultProgram: DEFAULT_SETTINGS.defaultProgram, defaultBuiltinFcc: false })
          : this.store.updateSetting(key, DEFAULT_SETTINGS[key]);
        if (!result.ok) { const t = this.texts(); const reason = result.reason(t); new Notice(t["settings.reset.failed"](reason)); }
        this.update();
      }),
    );
  }

  /** `disabled` wird bei jedem Zeichnen ausgewertet und immer gesetzt, auch als false: Das Setting überlebt das Neuzeichnen. */
  private toggleField(key: BoolKey, name: string, desc?: string, onChanged?: () => void, disabled?: () => boolean): SettingGroupItem {
    return {
      name,
      desc,
      render: (setting) => {
        setting.setName(name);
        if (desc) setting.setDesc(desc);
        setting.addToggle((t) => t.setValue(this.store.settings()[key]).onChange((v) => { this.store.updateSetting(key, v); onChanged?.(); }));
        this.addReset(setting, key);
        if (disabled) setting.setDisabled(disabled());
      },
    };
  }

  private textField(key: TextKey, name: string, desc: string, placeholder?: string): SettingGroupItem {
    return {
      name,
      desc,
      render: (setting) => {
        setting.setName(name).setDesc(desc);
        this.clearError(setting);
        const configure = (t: AbstractTextComponent<HTMLInputElement | HTMLTextAreaElement>) => {
          if (placeholder) t.setPlaceholder(placeholder);
          t.setValue(this.store.settings()[key]);
          let invalid = false;
          // Nur bei change (Verlassen des Feldes), nicht bei jedem Tastendruck.
          t.inputEl.addEventListener("change", () => {
            const result = this.store.updateSetting(key, t.getValue());
            invalid = !result.ok;
            this.show(setting, desc, result, this.store.settings()[key]);
          });
          // Ungültige Eingabe bleibt nicht stehen: Das Feld zeigt wieder den Wert, der gilt.
          t.inputEl.addEventListener("blur", () => {
            if (invalid) t.setValue(String(this.store.settings()[key]));
          });
        };
        if (key === "continuePrompt" || key === "handoffPrompt" || key === "autoHandoffText") setting.addTextArea(configure);
        else setting.addText(configure);
        this.addReset(setting, key);
      },
    };
  }

  /** Auswahl aus festen Werten (Dropdown); der Wert wird sofort gespeichert. */
  private choiceField<K extends ChoiceKey>(key: K, name: string, desc: string, options: Record<CockpitSettings[K], string>): SettingGroupItem {
    return {
      name,
      desc,
      render: (setting) => {
        setting.setName(name).setDesc(desc);
        setting.addDropdown((d) => {
          for (const [v, label] of Object.entries(options)) d.addOption(v, label as string);
          if (key === "defaultProgram") {
            const { defaultProgram, defaultBuiltinFcc } = this.store.settings();
            const custom = "command:" + defaultProgram;
            const saved = Object.prototype.hasOwnProperty.call(options, custom) ? custom : "builtin:" + defaultProgram;
            d.setValue(!defaultBuiltinFcc && Object.prototype.hasOwnProperty.call(options, saved) ? saved : "builtin:claude");
            if (this.platform === "darwin") void this.plugin.fccAvailable?.().then(available => {
              if (!available) return;
              d.addOption("builtin:fcc-proxy", this.texts()["program.fcc"]);
              if (this.store.settings().defaultBuiltinFcc) d.setValue("builtin:fcc-proxy");
            });
            d.onChange(value => {
              const builtin = value === "builtin:fcc-proxy";
              this.store.updateSettings({ defaultProgram: builtin ? "fcc" : value.slice(value.indexOf(":") + 1), defaultBuiltinFcc: builtin });
            });
            return;
          }
          d.setValue(this.store.settings()[key]);
          d.onChange((v) => { this.store.updateSetting(key, v as CockpitSettings[K]); if (key === "language") this.update(); });
        });
        this.addReset(setting, key);
      },
    };
  }

  private numberField(key: NumKey, name: string, desc: string, step?: string): SettingGroupItem {
    return {
      name,
      desc,
      render: (setting) => {
        setting.setName(name).setDesc(desc);
        this.clearError(setting);
        setting.addText((t) => {
          t.inputEl.type = "number";
          if (step) t.inputEl.step = step;
          t.setValue(String(this.store.settings()[key]));
          let invalid = false;
          t.inputEl.addEventListener("change", () => {
            // Leer und Text ergeben NaN (nicht 0) und gehen an die Prüfung, die den Grund nennt.
            const result = this.store.updateSetting(key, parseNumberInput(t.getValue()));
            if (result.ok && key === "fccPort") this.update();
            invalid = !result.ok;
            this.show(setting, desc, result, this.store.settings()[key]);
          });
          t.inputEl.addEventListener("blur", () => {
            if (invalid) t.setValue(String(this.store.settings()[key]));
          });
        });
        this.addReset(setting, key);
      },
    };
  }

  /** Ganze Minuten oder leer (schreibt null); sonst wie ein Textfeld mit Prüfung beim Verlassen. */
  private optionalMinutesField(key: "autoHandoffCloseMin", name: string, desc: string): SettingGroupItem {
    return {
      name,
      desc,
      render: (setting) => {
        setting.setName(name).setDesc(desc);
        this.clearError(setting);
        const shown = () => { const v = this.store.settings()[key]; return v === null ? "" : String(v); };
        setting.addText((t) => {
          t.setValue(shown());
          let invalid = false;
          t.inputEl.addEventListener("change", () => {
            const raw = t.getValue().trim();
            // Leer heißt nie; alles andere geht als Zahl (Text ergibt NaN) an die Prüfung, die den Grund nennt.
            const result = this.store.updateSetting(key, raw === "" ? null : parseNumberInput(raw));
            invalid = !result.ok;
            this.show(setting, desc, result, shown());
          });
          t.inputEl.addEventListener("blur", () => {
            if (invalid) t.setValue(shown());
          });
        });
        this.addReset(setting, key);
      },
    };
  }

  /** Ungültig: roter Grund samt weiter geltendem Wert unter dem Feld; gültig: normale Beschreibung. */
  private show(setting: Setting, desc: string, result: { ok: true } | { ok: false; reason: Reason }, current: unknown): void {
    setting.descEl.toggleClass("cockpit-setting-error", !result.ok);
    setting.setDesc(result.ok ? desc : invalidMessage(result.reason, current, this.texts()));
  }
}
