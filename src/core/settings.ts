import { type CustomCommand, validCustomCommand } from "./programs";
import { expandHomePath, type Platform } from "./platform-path";
import { LANGUAGE_SETTINGS, type LanguageSetting, type Reason } from "./i18n";
import type { Texts } from "./texts/en";
import {
  DEFAULT_CLOUD_RETRY_WAIT_SEC, DEFAULT_BUILTIN_FCC, DEFAULT_FCC_PORT, DEFAULT_FCC_AUTO_SERVER, DEFAULT_FCC_IDE_BRIDGE,
  DEFAULT_CUSTOM_COMMANDS, DEFAULT_PROGRAM, DEFAULT_LANGUAGE, DEFAULT_ALERT_BANNER, DEFAULT_ALERT_GAP_MS, DEFAULT_BANNER_SECONDS, DEFAULT_HANDOFF_PREFIX, DEFAULT_BRIEFINGS_DIR, DEFAULT_CONTINUE_PROMPT, DEFAULT_PULL_INTERVAL_MIN, DEFAULT_ALERT_SOUND, DEFAULT_MARK_TAB, DEFAULT_MAX_SESSIONS,
  DEFAULT_NOTIFY_ON_DONE, DEFAULT_NOTIFY_ON_QUESTION, DEFAULT_PROJECTS_ROOT, DEFAULT_SOUND_FILE, DEFAULT_QUIET_WHILE_AGENTS, DEFAULT_QUIET_MAX_AGE_MIN, DEFAULT_SHOW_OPEN_TASKS,
  DEFAULT_SKILL_BUTTONS, DEFAULT_TASKS_FILE, DEFAULT_RESUME_CONVERSATIONS, DEFAULT_REOPEN_AFTER_DISABLE, DEFAULT_FONT_SIZE, DEFAULT_SCROLLBACK, DEFAULT_MIN_CONTRAST, DEFAULT_TAB_SHADOW,
  DEFAULT_TELEGRAM_CHAT_ID, DEFAULT_TELEGRAM_ENV_FILE, DEFAULT_TELEGRAM_IDLE_MIN, DEFAULT_TELEGRAM_ON_DONE, DEFAULT_TELEGRAM_ON_QUESTION,
  DEFAULT_USAGE_POLL_SEC, DEFAULT_WRITE_TOKENS_FILE, DEFAULT_RESEARCH_SEARCHES, DEFAULT_RESEARCH_MAX_AGE_MIN, DEFAULT_IDE_BRIDGE, DEFAULT_IDE_DIFF, DEFAULT_FILE_LINKS, DEFAULT_FILE_LINKS_CLAUDE_DIRS, DEFAULT_FILE_LINKS_SPACES, DEFAULT_CLEAR_LINK, DEFAULT_CHECK_BEFORE_CLEAR, DEFAULT_WEB_LINKS, DEFAULT_FILE_VIEWER_MAX_MB, DEFAULT_FILE_VIEWER_WIDTH_PCT, DEFAULT_FILE_VIEWER_HEIGHT_PCT, DEFAULT_FILE_VIEWER_FONT_SIZE, DEFAULT_FILE_VIEWER_AUTOCOMPLETE, DEFAULT_FILE_VIEWER_MARKDOWN, DEFAULT_FILE_VIEWER_IMAGES, DEFAULT_FILE_VIEWER_IMAGE_MAX_MB, DEFAULT_FILE_VIEWER_MD_COMMANDS, DEFAULT_PROVIDER_FOOTER, DEFAULT_STATUSLINE_WARNING, DEFAULT_FIXED_PROMPT, DEFAULT_SKIP_PERMISSIONS, DEFAULT_CODEX_SKIP_PERMISSIONS, DEFAULT_SMOOTH_SCROLL, DEFAULT_SCROLL_SPEED, DEFAULT_SCROLL_MAX_PER_FRAME,
  DEFAULT_CLAUDE_EXCLUSION, DEFAULT_CLAUDE_EXCLUSION_SANDBOX,
  DEFAULT_TODAY_BRIEFING, DEFAULT_TASKS_ADD_HEADING, DEFAULT_REMINDERS_ENABLED, DEFAULT_REMINDERS_LISTS, DEFAULT_REMINDERS_OVERDUE, DEFAULT_REMINDERS_INTERVAL_MIN,
  DASHBOARD_LAYOUTS, DEFAULT_DASHBOARD_LAYOUT, COCKPIT_CROPS, DEFAULT_COCKPIT_CROP, NEW_SESSION_ORDERS, DEFAULT_NEW_SESSION_ORDER, DEFAULT_HIDDEN_PROJECT_DIRS, DEFAULT_EXTRA_PROJECT_DIRS,
  DEFAULT_CONTEXT_WARN, DEFAULT_CONTEXT_HANDOFF, DEFAULT_CLEARABLE_MIN_CONTEXT_PCT, DEFAULT_CLEARABLE_MIN_PROMPTS, DEFAULT_TOKENS_DAY_MEDIAN, DEFAULT_TOKENS_DAY_P90, DEFAULT_FOCUS_HEADING, DEFAULT_INBOX_DIR,
  DEFAULT_HANDOFF_PROJECTS, DEFAULT_HANDOFF_HUB_ROOTS, DEFAULT_HANDOFF_ROOTS_ENABLED, DEFAULT_HANDOFF_PROJECT_ROOTS, DEFAULT_HANDOFF_FALLBACK_HUB, DEFAULT_HUBS_DIR, DEFAULT_HANDOFFS_DIR, DEFAULT_HUB_SUFFIX, DEFAULT_HANDOFF_PROMPT, DEFAULT_AUTO_HANDOFF, DEFAULT_AUTO_HANDOFF_CLOSE_MIN, DEFAULT_AUTO_HANDOFF_TEXT,
  DEFAULT_INDEX_FILE, DEFAULT_LINT_AFTER_DAYS, DEFAULT_DAILY_DIR, DEFAULT_NEXT_EFFORT, DEFAULT_LINT_COMMAND, RADAR_SLOTS, EFFORT_STEPS,
  windowsSoundFile,
} from "./constants";

export type DashboardLayout = (typeof DASHBOARD_LAYOUTS)[number];
export type CockpitCrop = (typeof COCKPIT_CROPS)[number];
export type NewSessionOrder = (typeof NEW_SESSION_ORDERS)[number];
export type { LanguageSetting } from "./i18n";

/** Ein Radar: Anzeigename und Pfad seiner state.json (leerer Pfad = nicht eingerichtet). */
export interface RadarEntry { name: string; stateFile: string }

export interface CockpitSettings {
  fccPort: number;
  fccAutoServer: boolean;
  customCommands: CustomCommand[]; defaultProgram: string; defaultBuiltinFcc: boolean;
  language: LanguageSetting; projectsRoot: string; newSessionOrder: NewSessionOrder; hiddenProjectDirs: string; extraProjectDirs: string; maxSessions: number; reopenAfterDisable: boolean; notifyOnDone: boolean; notifyOnQuestion: boolean;
  quietWhileAgents: boolean; quietMaxAgeMin: number; showOpenTasks: boolean;
  markTab: boolean; alertSound: boolean; alertBanner: boolean; soundFile: string; alertGapMs: number; bannerSeconds: number;
  briefingsDir: string; pullIntervalMin: number; cloudRetryWaitSec: number; continuePrompt: string;
  tasksFile: string; skillButtons: number; usagePollSec: number; writeTokensFile: boolean;
  resumeConversations: boolean; providerFooter: boolean; statuslineWarning: boolean; fixedPrompt: boolean; smoothScroll: boolean; scrollSpeed: number; scrollMaxPerFrame: number; skipPermissions: boolean; codexSkipPermissions: boolean; claudeExclusion: boolean; claudeExclusionSandbox: boolean; fontSize: number; scrollback: number; minimumContrast: number; tabShadow: boolean;
  ideBridge: boolean; fccIdeBridge: boolean; ideDiff: boolean; handoffPrefix: string;
  fileLinks: boolean; fileLinksClaudeDirs: boolean; fileLinksSpaces: boolean; clearLink: boolean; checkBeforeClear: boolean; webLinks: boolean; fileViewerMaxMb: number; fileViewerWidthPct: number; fileViewerHeightPct: number; fileViewerFontSize: number; fileViewerAutocomplete: boolean;
  fileViewerImages: boolean; fileViewerImageMaxMb: number; fileViewerMarkdown: boolean; fileViewerMdText: string; fileViewerMdCode: string; fileViewerMdCommand: string; fileViewerMdHeading: string;
  fileViewerMdLink: string; fileViewerMdMarker: string; fileViewerMdFrontmatter: string; fileViewerMdCommands: string;
  telegramOnDone: boolean; telegramOnQuestion: boolean; telegramEnvFile: string; telegramChatId: string; telegramIdleMin: number;
  researchSearches: string; researchMaxAgeMin: number;
  dashboardLayout: DashboardLayout;
  cockpitCrop: CockpitCrop;
  contextWarn: number; contextHandoff: number; clearableMinContextPct: number; clearableMinPrompts: number;
  tokensDayMedian: number; tokensDayP90: number;
  focusHeading: string;
  /** Abend 44, Karte „Heute“: Briefing-Punkte, Überschrift für neue Aufgaben, Erinnerungen (nur macOS). */
  todayBriefing: boolean; tasksAddHeading: string; remindersEnabled: boolean; remindersLists: string; remindersOverdue: boolean; remindersIntervalMin: number;
  inboxDir: string; indexFile: string; lintAfterDays: number; dailyDir: string;
  nextEffort: (typeof EFFORT_STEPS)[number]; radars: RadarEntry[]; lintCommand: string;
  handoffProjects: string; handoffRootsEnabled: boolean; handoffProjectRoots: string; handoffFallbackHub: string; handoffHubRoots: string; hubsDir: string; handoffsDir: string; hubSuffix: string; handoffPrompt: string;
  autoHandoff: boolean; autoHandoffCloseMin: number | null; autoHandoffText: string;
  /** Abend 41: Shell für Shell-Tabs unter Windows; leer = pwsh.exe, sonst Windows PowerShell. */
  windowsShell: string;
}

export const DEFAULT_SETTINGS: CockpitSettings = {
  language: DEFAULT_LANGUAGE,
  customCommands: DEFAULT_CUSTOM_COMMANDS,
  defaultProgram: DEFAULT_PROGRAM,
  defaultBuiltinFcc: DEFAULT_BUILTIN_FCC,
  projectsRoot: DEFAULT_PROJECTS_ROOT,
  newSessionOrder: DEFAULT_NEW_SESSION_ORDER,
  hiddenProjectDirs: DEFAULT_HIDDEN_PROJECT_DIRS,
  extraProjectDirs: DEFAULT_EXTRA_PROJECT_DIRS,
  maxSessions: DEFAULT_MAX_SESSIONS,
  fccPort: DEFAULT_FCC_PORT,
  fccAutoServer: DEFAULT_FCC_AUTO_SERVER,
  reopenAfterDisable: DEFAULT_REOPEN_AFTER_DISABLE,
  notifyOnDone: DEFAULT_NOTIFY_ON_DONE,
  notifyOnQuestion: DEFAULT_NOTIFY_ON_QUESTION,
  quietWhileAgents: DEFAULT_QUIET_WHILE_AGENTS,
  quietMaxAgeMin: DEFAULT_QUIET_MAX_AGE_MIN,
  showOpenTasks: DEFAULT_SHOW_OPEN_TASKS,
  markTab: DEFAULT_MARK_TAB,
  alertSound: DEFAULT_ALERT_SOUND,
  alertBanner: DEFAULT_ALERT_BANNER,
  soundFile: DEFAULT_SOUND_FILE,
  alertGapMs: DEFAULT_ALERT_GAP_MS,
  bannerSeconds: DEFAULT_BANNER_SECONDS,
  briefingsDir: DEFAULT_BRIEFINGS_DIR,
  pullIntervalMin: DEFAULT_PULL_INTERVAL_MIN,
  cloudRetryWaitSec: DEFAULT_CLOUD_RETRY_WAIT_SEC,
  continuePrompt: DEFAULT_CONTINUE_PROMPT,
  tasksFile: DEFAULT_TASKS_FILE,
  skillButtons: DEFAULT_SKILL_BUTTONS,
  usagePollSec: DEFAULT_USAGE_POLL_SEC,
  writeTokensFile: DEFAULT_WRITE_TOKENS_FILE,
  resumeConversations: DEFAULT_RESUME_CONVERSATIONS,
  providerFooter: DEFAULT_PROVIDER_FOOTER,
  statuslineWarning: DEFAULT_STATUSLINE_WARNING,
  fixedPrompt: DEFAULT_FIXED_PROMPT,
  smoothScroll: DEFAULT_SMOOTH_SCROLL,
  scrollSpeed: DEFAULT_SCROLL_SPEED,
  scrollMaxPerFrame: DEFAULT_SCROLL_MAX_PER_FRAME,
  skipPermissions: DEFAULT_SKIP_PERMISSIONS,
  codexSkipPermissions: DEFAULT_CODEX_SKIP_PERMISSIONS,
  claudeExclusion: DEFAULT_CLAUDE_EXCLUSION,
  claudeExclusionSandbox: DEFAULT_CLAUDE_EXCLUSION_SANDBOX,
  fontSize: DEFAULT_FONT_SIZE,
  scrollback: DEFAULT_SCROLLBACK,
  minimumContrast: DEFAULT_MIN_CONTRAST,
  tabShadow: DEFAULT_TAB_SHADOW,
  ideBridge: DEFAULT_IDE_BRIDGE,
  fccIdeBridge: DEFAULT_FCC_IDE_BRIDGE,
  ideDiff: DEFAULT_IDE_DIFF,
  fileLinks: DEFAULT_FILE_LINKS,
  fileLinksClaudeDirs: DEFAULT_FILE_LINKS_CLAUDE_DIRS,
  fileLinksSpaces: DEFAULT_FILE_LINKS_SPACES,
  clearLink: DEFAULT_CLEAR_LINK,
  checkBeforeClear: DEFAULT_CHECK_BEFORE_CLEAR,
  webLinks: DEFAULT_WEB_LINKS,
  fileViewerMaxMb: DEFAULT_FILE_VIEWER_MAX_MB,
  fileViewerWidthPct: DEFAULT_FILE_VIEWER_WIDTH_PCT,
  fileViewerHeightPct: DEFAULT_FILE_VIEWER_HEIGHT_PCT,
  fileViewerFontSize: DEFAULT_FILE_VIEWER_FONT_SIZE,
  fileViewerAutocomplete: DEFAULT_FILE_VIEWER_AUTOCOMPLETE,
  fileViewerImages: DEFAULT_FILE_VIEWER_IMAGES,
  fileViewerImageMaxMb: DEFAULT_FILE_VIEWER_IMAGE_MAX_MB,
  fileViewerMarkdown: DEFAULT_FILE_VIEWER_MARKDOWN,
  fileViewerMdText: "",
  fileViewerMdCode: "",
  fileViewerMdCommand: "",
  fileViewerMdHeading: "",
  fileViewerMdLink: "",
  fileViewerMdMarker: "",
  fileViewerMdFrontmatter: "",
  fileViewerMdCommands: DEFAULT_FILE_VIEWER_MD_COMMANDS,
  handoffPrefix: DEFAULT_HANDOFF_PREFIX,
  telegramOnDone: DEFAULT_TELEGRAM_ON_DONE,
  telegramOnQuestion: DEFAULT_TELEGRAM_ON_QUESTION,
  telegramEnvFile: DEFAULT_TELEGRAM_ENV_FILE,
  telegramChatId: DEFAULT_TELEGRAM_CHAT_ID,
  telegramIdleMin: DEFAULT_TELEGRAM_IDLE_MIN,
  researchSearches: DEFAULT_RESEARCH_SEARCHES,
  researchMaxAgeMin: DEFAULT_RESEARCH_MAX_AGE_MIN,
  dashboardLayout: DEFAULT_DASHBOARD_LAYOUT,
  cockpitCrop: DEFAULT_COCKPIT_CROP,
  contextWarn: DEFAULT_CONTEXT_WARN,
  contextHandoff: DEFAULT_CONTEXT_HANDOFF,
  clearableMinContextPct: DEFAULT_CLEARABLE_MIN_CONTEXT_PCT,
  clearableMinPrompts: DEFAULT_CLEARABLE_MIN_PROMPTS,
  tokensDayMedian: DEFAULT_TOKENS_DAY_MEDIAN,
  tokensDayP90: DEFAULT_TOKENS_DAY_P90,
  focusHeading: DEFAULT_FOCUS_HEADING,
  todayBriefing: DEFAULT_TODAY_BRIEFING,
  tasksAddHeading: DEFAULT_TASKS_ADD_HEADING,
  remindersEnabled: DEFAULT_REMINDERS_ENABLED,
  remindersLists: DEFAULT_REMINDERS_LISTS,
  remindersOverdue: DEFAULT_REMINDERS_OVERDUE,
  remindersIntervalMin: DEFAULT_REMINDERS_INTERVAL_MIN,
  inboxDir: DEFAULT_INBOX_DIR,
  indexFile: DEFAULT_INDEX_FILE,
  lintAfterDays: DEFAULT_LINT_AFTER_DAYS,
  dailyDir: DEFAULT_DAILY_DIR,
  nextEffort: DEFAULT_NEXT_EFFORT,
  radars: [],
  lintCommand: DEFAULT_LINT_COMMAND,
  handoffProjects: DEFAULT_HANDOFF_PROJECTS,
  handoffRootsEnabled: DEFAULT_HANDOFF_ROOTS_ENABLED,
  handoffProjectRoots: DEFAULT_HANDOFF_PROJECT_ROOTS,
  handoffFallbackHub: DEFAULT_HANDOFF_FALLBACK_HUB,
  handoffHubRoots: DEFAULT_HANDOFF_HUB_ROOTS,
  hubsDir: DEFAULT_HUBS_DIR,
  handoffsDir: DEFAULT_HANDOFFS_DIR,
  hubSuffix: DEFAULT_HUB_SUFFIX,
  handoffPrompt: DEFAULT_HANDOFF_PROMPT,
  autoHandoff: DEFAULT_AUTO_HANDOFF,
  autoHandoffCloseMin: DEFAULT_AUTO_HANDOFF_CLOSE_MIN,
  autoHandoffText: DEFAULT_AUTO_HANDOFF_TEXT,
  windowsShell: "",
};

export interface SettingsParse { settings: CockpitSettings; invalid: string[] }

type Check = (value: unknown) => Reason | null;

/** Feste Texte der Prüfgründe: der Schlüssel in der Texttabelle, aufgelöst erst bei der Anzeige. */
type FixedReason = "text" | "nonEmpty" | "mdEnd" | "flag" | "hexColor" | "oneLine" | "oneLineNonEmpty" | "noParent" | "noVaultRoot" | "chatId" | "list" | "radarEntry" | "folderName" | "noDash" | "needsBridge" | "needsExclusion" | "belowHandoff" | "aboveWarn" | "belowP90" | "aboveMedian";
const fixed = (id: FixedReason): Reason => (t) => t[`settings.reason.${id}`];
const REASON = {
  text: fixed("text"), nonEmpty: fixed("nonEmpty"), mdEnd: fixed("mdEnd"), flag: fixed("flag"), hexColor: fixed("hexColor"), oneLine: fixed("oneLine"),
  oneLineNonEmpty: fixed("oneLineNonEmpty"), noParent: fixed("noParent"), noVaultRoot: fixed("noVaultRoot"), chatId: fixed("chatId"), list: fixed("list"),
  radarEntry: fixed("radarEntry"), folderName: fixed("folderName"), noDash: fixed("noDash"), needsBridge: fixed("needsBridge"), needsExclusion: fixed("needsExclusion"),
  belowHandoff: fixed("belowHandoff"), aboveWarn: fixed("aboveWarn"), belowP90: fixed("belowP90"), aboveMedian: fixed("aboveMedian"),
} as const;

/** „a, b oder c“ aus den erlaubten Werten: alle außer dem letzten mit Komma, dann das Bindewort der Sprache. */
const choiceReason = (values: readonly string[]): Reason => (t) => t["settings.reason.choice"](values.slice(0, -1).join(", "), values[values.length - 1] ?? "");

/** Grenzen der ganzen Zahlen: die Seite prüft streng dagegen, beim Laden wird auf sie geklemmt. */
const RANGES = {
  maxSessions: [1, 50],
  alertGapMs: [0, 60000],
  bannerSeconds: [1, 60],
  quietMaxAgeMin: [1, 1440],
  pullIntervalMin: [0, 1440],
  cloudRetryWaitSec: [0, 300],
  skillButtons: [1, 30],
  usagePollSec: [10, 3600],
  fontSize: [8, 32],
  scrollback: [500, 100000],
  minimumContrast: [1, 21],
  scrollSpeed: [0.1, 5],
  scrollMaxPerFrame: [1, 20],
  telegramIdleMin: [0, 240],
  researchMaxAgeMin: [10, 1440],
  contextWarn: [1000, 1000000],
  contextHandoff: [1000, 1000000],
  clearableMinContextPct: [0, 100],
  clearableMinPrompts: [1, 50],
  tokensDayMedian: [1000, 100000000],
  tokensDayP90: [1000, 100000000],
  lintAfterDays: [1, 365],
  fileViewerMaxMb: [1, 50],
  fileViewerImageMaxMb: [1, 200],
  fileViewerWidthPct: [40, 100],
  fileViewerHeightPct: [40, 100],
  fileViewerFontSize: [8, 32],
  remindersIntervalMin: [0, 1440],
} as const satisfies Partial<Record<keyof CockpitSettings, readonly [number, number]>>;

type RangedKey = keyof typeof RANGES;

const intIn = (min: number, max: number): Check => (v) =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? null : (t) => t["settings.reason.intRange"](min, max);
/** Beliebige endliche Zahl im Bereich (Dezimalwerte erlaubt). */
const numIn = (min: number, max: number): Check => (v) =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? null : (t) => t["settings.reason.numRange"](min, max);
/** Schlüssel mit Dezimalwerten: Klemmen beim Laden gilt auch für nicht ganze Zahlen. */
const DECIMAL_KEYS: ReadonlyArray<string> = ["minimumContrast", "scrollSpeed"];
const nonEmpty: Check = (v) => (typeof v === "string" && v.trim() !== "" ? null : REASON.nonEmpty);
const flag: Check = (v) => (typeof v === "boolean" ? null : REASON.flag);

/** Vault-relativer Ordner: getrimmt, ohne führende und abschließende Schrägstriche. */
const stripSlashes = (v: string): string => v.trim().replace(/^\/+|\/+$/g, "").trim();

/** Leer (Vorgabe des Themes) oder eine Farbe wie #ff6b6b. */
const hexColor: Check = (v) => (typeof v === "string" && /^(#[0-9a-fA-F]{6})?$/.test(v) ? null : REASON.hexColor);

const text: Check = (v) => (typeof v === "string" ? null : REASON.text);
/** Eine Zeile Text, leer erlaubt. */
const oneLine: Check = (v) => (typeof v !== "string" ? REASON.text : /[\r\n]/.test(v) ? REASON.oneLine : null);

/** Segmente eines Vault-Pfads: `/` und `\` trennen, jedes Segment wird getrimmt (`a/ ../b` ist ein `..`). */
const segments = (path: string): string[] => path.split(/[\\/]/).map((p) => p.trim());

/** Grund, wenn ein Segment `..` oder `.` ist (`.` zeigt auf die Vault-Wurzel, git pull dort!), sonst null. */
function segmentProblem(path: string): Reason | null {
  const parts = segments(path);
  if (parts.includes("..")) return REASON.noParent;
  return parts.includes(".") ? REASON.noVaultRoot : null;
}

/** Vault-relativer Ordner: leer erlaubt (nicht eingerichtet), sonst kein `..` und kein `.`. */
const vaultDir: Check = (v) => {
  if (typeof v !== "string") return REASON.text;
  return segmentProblem(stripSlashes(v));
};

/** Vault-relative Markdown-Datei: leer erlaubt (nicht eingerichtet), sonst kein `..`/`.` und auf .md endend. */
const vaultMdFile: Check = (v) => {
  if (typeof v !== "string") return REASON.text;
  const path = stripSlashes(v);
  if (path === "") return null;
  return segmentProblem(path) ?? (path.endsWith(".md") ? null : REASON.mdEnd);
};

/** Ein gültiger Eintrag der Radar-Liste (Namen und Pfad Text, beide dürfen leer sein). */
const isRadarEntry = (e: unknown): e is RadarEntry =>
  typeof e === "object" && e !== null && !Array.isArray(e) && typeof (e as RadarEntry).name === "string" && typeof (e as RadarEntry).stateFile === "string";

const trimRadar = (e: RadarEntry): RadarEntry => ({ name: e.name.trim(), stateFile: e.stateFile.trim() });

const CHECKS: { [K in keyof CockpitSettings]: Check } = {
  language: (v) => ((LANGUAGE_SETTINGS as readonly unknown[]).includes(v) ? null : choiceReason(LANGUAGE_SETTINGS)),
  customCommands: (v) => {
    if (!Array.isArray(v) || !v.every(validCustomCommand)) return (t) => t["settings.program.invalid"];
    const names = v.map(({ name }) => name.trim().toLowerCase());
    return new Set(names).size === names.length ? null : (t) => t["settings.program.duplicate"];
  },
  defaultBuiltinFcc: flag,
  defaultProgram: (v) => typeof v === "string" && v.trim() !== "" ? null : REASON.nonEmpty,
  projectsRoot: text,
  newSessionOrder: (v) => ((NEW_SESSION_ORDERS as readonly unknown[]).includes(v) ? null : choiceReason(NEW_SESSION_ORDERS)),
  maxSessions: intIn(...RANGES.maxSessions),
  // Ein ungültiger Port darf beim Laden nicht auf einen anderen Dienst geklemmt werden.
  fccPort: intIn(1, 65535),
  fccAutoServer: flag,
  notifyOnDone: flag,
  notifyOnQuestion: flag,
  quietWhileAgents: flag,
  quietMaxAgeMin: intIn(...RANGES.quietMaxAgeMin),
  showOpenTasks: flag,
  markTab: flag,
  alertSound: flag,
  alertBanner: flag,
  soundFile: nonEmpty,
  alertGapMs: intIn(...RANGES.alertGapMs),
  bannerSeconds: intIn(...RANGES.bannerSeconds),
  briefingsDir: vaultDir,
  pullIntervalMin: intIn(...RANGES.pullIntervalMin),
  cloudRetryWaitSec: intIn(...RANGES.cloudRetryWaitSec),
  continuePrompt: nonEmpty,
  tasksFile: (v) => {
    if (typeof v !== "string" || stripSlashes(v) === "") return REASON.nonEmpty;
    const path = stripSlashes(v);
    return segmentProblem(path) ?? (path.endsWith(".md") ? null : REASON.mdEnd);
  },
  skillButtons: intIn(...RANGES.skillButtons),
  usagePollSec: intIn(...RANGES.usagePollSec),
  writeTokensFile: flag,
  resumeConversations: flag,
  providerFooter: flag,
  statuslineWarning: flag,
  fixedPrompt: flag,
  smoothScroll: flag,
  scrollSpeed: numIn(...RANGES.scrollSpeed),
  scrollMaxPerFrame: intIn(...RANGES.scrollMaxPerFrame),
  skipPermissions: flag,
  codexSkipPermissions: flag,
  claudeExclusion: flag,
  claudeExclusionSandbox: flag,
  reopenAfterDisable: flag,
  fontSize: intIn(...RANGES.fontSize),
  scrollback: intIn(...RANGES.scrollback),
  minimumContrast: numIn(...RANGES.minimumContrast),
  tabShadow: flag,
  ideBridge: flag,
  fccIdeBridge: flag,
  ideDiff: flag,
  fileLinks: flag,
  fileLinksClaudeDirs: flag,
  fileLinksSpaces: flag,
  clearLink: flag,
  checkBeforeClear: flag,
  webLinks: flag,
  fileViewerMaxMb: intIn(...RANGES.fileViewerMaxMb),
  fileViewerWidthPct: intIn(...RANGES.fileViewerWidthPct),
  fileViewerHeightPct: intIn(...RANGES.fileViewerHeightPct),
  fileViewerFontSize: intIn(...RANGES.fileViewerFontSize),
  fileViewerAutocomplete: flag,
  fileViewerImages: flag,
  fileViewerImageMaxMb: intIn(...RANGES.fileViewerImageMaxMb),
  fileViewerMarkdown: flag,
  fileViewerMdText: hexColor,
  fileViewerMdCode: hexColor,
  fileViewerMdCommand: hexColor,
  fileViewerMdHeading: hexColor,
  fileViewerMdLink: hexColor,
  fileViewerMdMarker: hexColor,
  fileViewerMdFrontmatter: hexColor,
  fileViewerMdCommands: text,
  // Leer erlaubt (Knopf aus); sonst jeder Text. Das Präfix wird nur am Anfang der ersten nichtleeren Zeile eines Blocks verglichen.
  handoffPrefix: (v) => (typeof v === "string" ? null : REASON.text),
  telegramOnDone: flag,
  telegramOnQuestion: flag,
  telegramEnvFile: nonEmpty,
  // Leer erlaubt (dann gilt allowFrom[0]); sonst nur Ziffern mit optionalem - vorn.
  telegramChatId: (v) => (typeof v === "string" && /^(-?\d+)?$/.test(v.trim()) ? null : REASON.chatId),
  telegramIdleMin: intIn(...RANGES.telegramIdleMin),
  // Nur „muss Text sein“, leer erlaubt: eine ungültige Zeile blockiert das Speichern nicht, die Karte meldet sie je Zeile.
  researchSearches: (v) => (typeof v === "string" ? null : REASON.text),
  researchMaxAgeMin: intIn(...RANGES.researchMaxAgeMin),
  dashboardLayout: (v) => ((DASHBOARD_LAYOUTS as readonly unknown[]).includes(v) ? null : choiceReason(DASHBOARD_LAYOUTS)),
  cockpitCrop: (v) => ((COCKPIT_CROPS as readonly unknown[]).includes(v) ? null : choiceReason(COCKPIT_CROPS)),
  contextWarn: intIn(...RANGES.contextWarn),
  contextHandoff: intIn(...RANGES.contextHandoff),
  clearableMinContextPct: intIn(...RANGES.clearableMinContextPct),
  clearableMinPrompts: intIn(...RANGES.clearableMinPrompts),
  tokensDayMedian: intIn(...RANGES.tokensDayMedian),
  tokensDayP90: intIn(...RANGES.tokensDayP90),
  focusHeading: (v) => (typeof v === "string" && v.trim() !== "" && !/[\r\n]/.test(v) ? null : REASON.oneLineNonEmpty),
  todayBriefing: flag,
  tasksAddHeading: oneLine,
  remindersEnabled: flag,
  remindersLists: oneLine,
  remindersOverdue: flag,
  remindersIntervalMin: intIn(...RANGES.remindersIntervalMin),
  inboxDir: vaultDir,
  indexFile: vaultMdFile,
  lintAfterDays: intIn(...RANGES.lintAfterDays),
  dailyDir: vaultDir,
  nextEffort: (v) => ((EFFORT_STEPS as readonly unknown[]).includes(v) ? null : (t) => t["settings.reason.effortStep"](EFFORT_STEPS.map((step) => step === "aus" ? t["settings.nextEffort.opt.aus"] : step).join(", "))),
  radars: (v) => {
    if (!Array.isArray(v)) return REASON.list;
    if (!v.every(isRadarEntry)) return REASON.radarEntry;
    return v.length > RADAR_SLOTS ? (t: Texts) => t["settings.reason.radarMax"](RADAR_SLOTS) : null;
  },
  // Beliebiger Text (Befehl oder Prompt), leer = Lint-Taste aus.
  lintCommand: text,
  handoffProjects: text,
  handoffRootsEnabled: flag,
  handoffProjectRoots: text,
  handoffFallbackHub: text,
  handoffHubRoots: text,
  hubsDir: vaultDir,
  handoffsDir: (v) => (typeof v !== "string" ? REASON.text : v.trim() === "" ? null : /[\\/]/.test(v) || v.trim() === "." || v.trim() === ".." ? REASON.folderName : null),
  hubSuffix: (v) => (typeof v === "string" && v.endsWith(".md") ? null : REASON.mdEnd),
  autoHandoff: flag,
  // Ganze Zahl 0 bis 1440 oder null (= nie schließen); bewusst nicht in RANGES, damit Ungültiges auf die Vorgabe fällt statt zu klemmen.
  autoHandoffCloseMin: (v) => (v === null || (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 1440) ? null : (t) => t["settings.reason.intRangeOrEmpty"](0, 1440)),
  autoHandoffText: nonEmpty,
  handoffPrompt: (v) => (typeof v !== "string" || v.trim() === "" ? REASON.nonEmpty : v.trimStart().startsWith("-") ? REASON.noDash : null),
  windowsShell: text,
  hiddenProjectDirs: text,
  extraProjectDirs: text,
};

const KEYS = Object.keys(CHECKS) as Array<keyof CockpitSettings>;

const TEXT_KEYS: ReadonlyArray<keyof CockpitSettings> = ["defaultProgram", "projectsRoot", "soundFile", "briefingsDir", "tasksFile", "telegramEnvFile", "telegramChatId", "remindersLists", "handoffPrefix", "lintCommand", "hubsDir", "handoffsDir", "windowsShell", "hiddenProjectDirs", "extraProjectDirs", "handoffProjectRoots", "handoffFallbackHub"];

/** Textwerte getrimmt, alles andere unverändert (nach bestandener Prüfung). */
export function normalizeSetting<K extends keyof CockpitSettings>(key: K, value: CockpitSettings[K]): CockpitSettings[K] {
  if ((key === "briefingsDir" || key === "tasksFile" || key === "inboxDir" || key === "indexFile" || key === "dailyDir" || key === "hubsDir") && typeof value === "string") return stripSlashes(value) as CockpitSettings[K];
  // Nur am Ende gekürzt: führende Leerzeilen bleiben, damit „Zeile N“ der Meldungen mit dem Feld übereinstimmt.
  if (key === "customCommands" && Array.isArray(value)) return (value as CustomCommand[]).map(({ name, commandLine }) => ({ name: name.trim(), commandLine: commandLine.trim() })) as CockpitSettings[K];
  if (key === "radars" && Array.isArray(value)) return (value as RadarEntry[]).map(trimRadar) as CockpitSettings[K];
  if (key === "researchSearches" && typeof value === "string") return value.trimEnd() as CockpitSettings[K];
  return TEXT_KEYS.includes(key) && typeof value === "string" ? (value.trim() as CockpitSettings[K]) : value;
}

export function validateSetting<K extends keyof CockpitSettings>(key: K, value: unknown): Reason | null {
  return CHECKS[key](value);
}

/**
 * Abhängigkeiten zwischen Einstellungen: Diffs laufen über die IDE-Brücke, ohne sie bleibt ideDiff aus. Die Schwellenpaare
 * müssen aufsteigen (Warnung unter Handoff, Median unter p90); ein Paar, das das nicht tut, fällt als Ganzes auf die Vorgaben.
 */
export function applyDependencies(s: CockpitSettings): CockpitSettings {
  let r = s.ideDiff && !s.ideBridge ? { ...s, ideDiff: false } : s;
  if (r.claudeExclusionSandbox && !r.claudeExclusion) r = { ...r, claudeExclusionSandbox: false };
  if (r.contextWarn >= r.contextHandoff) r = { ...r, contextWarn: DEFAULT_CONTEXT_WARN, contextHandoff: DEFAULT_CONTEXT_HANDOFF };
  if (r.tokensDayMedian >= r.tokensDayP90) r = { ...r, tokensDayMedian: DEFAULT_TOKENS_DAY_MEDIAN, tokensDayP90: DEFAULT_TOKENS_DAY_P90 };
  return r;
}

/** Grund, warum dieser Wert bei den übrigen Einstellungen nicht geht, sonst null. */
export function dependencyReason<K extends keyof CockpitSettings>(current: CockpitSettings, key: K, value: CockpitSettings[K]): Reason | null {
  if (key === "ideDiff" && value === true && !current.ideBridge) return REASON.needsBridge;
  if (key === "claudeExclusionSandbox" && value === true && !current.claudeExclusion) return REASON.needsExclusion;
  if (typeof value !== "number") return null;
  if (key === "contextWarn" && value >= current.contextHandoff) return REASON.belowHandoff;
  if (key === "contextHandoff" && value <= current.contextWarn) return REASON.aboveWarn;
  if (key === "tokensDayMedian" && value >= current.tokensDayP90) return REASON.belowP90;
  if (key === "tokensDayP90" && value <= current.tokensDayMedian) return REASON.aboveMedian;
  return null;
}

/** Vorgaben als neues Objekt, die Radar-Liste nicht mit DEFAULT_SETTINGS geteilt. */
function freshDefaults(): CockpitSettings {
  return { ...DEFAULT_SETTINGS, customCommands: [], radars: [] };
}

export function parseSettings(raw: unknown): SettingsParse {
  if (raw === undefined) return { settings: freshDefaults(), invalid: [] };
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { settings: freshDefaults(), invalid: ["settings"] };
  }
  const obj = raw as Record<string, unknown>;
  const settings: Record<string, unknown> = { ...freshDefaults() };
  const invalid: string[] = [];
  settings.radars = [];
  // 0.4.2 war nur deutsch: alte Einstellungsobjekte ohne Sprache behalten Deutsch.
  settings.language = "de";
  for (const key of KEYS) {
    if (!(key in obj) || obj[key] === undefined) continue;
    if (key === "radars") {
      const r = parseRadars(obj.radars);
      settings.radars = r.radars;
      if (r.dropped) invalid.push("radars");
      continue;
    }
    const range = (RANGES as Record<string, readonly [number, number]>)[key as RangedKey];
    const value = obj[key];
    // Ganze Zahl außerhalb der Grenzen: auf die Grenze klemmen statt verwerfen. Alles andere prüft validateSetting.
    if (range && typeof value === "number" && (Number.isInteger(value) || (DECIMAL_KEYS.includes(key) && Number.isFinite(value)))) {
      settings[key] = Math.min(range[1], Math.max(range[0], value));
    } else if (validateSetting(key, obj[key]) === null) settings[key] = normalizeSetting(key, obj[key] as never);
    else {
      invalid.push(key);
    }
  }
  return { settings: applyDependencies(settings as unknown as CockpitSettings), invalid };
}

/** Gültige Einträge getrimmt, höchstens RADAR_SLOTS; `dropped`: etwas war ungültig oder zu viel und fiel weg. */
function parseRadars(value: unknown): { radars: RadarEntry[]; dropped: boolean } {
  if (!Array.isArray(value)) return { radars: [], dropped: true };
  const valid = value.filter(isRadarEntry).map(trimRadar);
  return { radars: valid.slice(0, RADAR_SLOTS), dropped: valid.length !== value.length || valid.length > RADAR_SLOTS };
}

/**
 * Klangdatei, die wirklich gespielt wird: unter win32 gilt für leer, die Mac-Vorgabe und jeden Wert mit "/" oder "~/" am
 * Anfang (Mac-Pfad, ein Windows-Nutzer trägt keinen POSIX-Pfad ein) der Windows-Ton (Abend 43).
 */
export function effectiveSoundFile(platform: Platform, stored: string, systemRoot: string): string {
  if (platform !== "win32") return stored;
  const mac = stored === DEFAULT_SOUND_FILE || stored.startsWith("/") || stored.startsWith("~/");
  return stored === "" || mac ? windowsSoundFile(systemRoot) : stored;
}

/** Ob die Summen-Datei für die Statuszeile wirklich geschrieben wird: unter win32 nie (die Statuszeile gibt es dort nicht), der gespeicherte Wert bleibt (Abend 43). */
export function effectiveWriteStatusFile(platform: Platform, stored: boolean): boolean {
  return platform !== "win32" && stored;
}

/** "~" und "~/x" werden zu absoluten Pfaden (win32 auch "~\\x", mit Backslash); alles andere bleibt unverändert. Die einzige Kopie (Abend 42). */
export function expandHome(path: string, home: string, platform: Platform = "darwin"): string {
  return expandHomePath(platform, path, home);
}

/** Zahl aus einem Textfeld: leer (auch nur Leerzeichen) ergibt NaN, nicht 0; die Prüfung nennt dann den Grund. */
export function parseNumberInput(text: string): number {
  const t = text.trim();
  return t === "" ? NaN : Number(t);
}

/** Text unter dem Feld bei ungültiger Eingabe: Grund plus der Wert, der weiter gilt. */
export function invalidMessage(reason: Reason, current: unknown, t: Texts): string {
  return t["settings.reason.invalid"](reason(t), String(current));
}
