import { parseHandoffTransfers, type HandoffRecord } from "./handoff-transfer";
import { tabTitle } from "./claude-launch";
import { type Reason, texts } from "./i18n";
import type { Texts } from "./texts/en";
import { RECENT_SKILLS_MAX, SESSION_NAME_MAX, TODAY_DONE_MAX } from "./constants";
import { DEFAULT_SETTINGS, parseSettings, type CockpitSettings } from "./settings";
import { validFccPort } from "./fcc-status";
import { validCustomCommand } from "./programs";
import { PROVIDER_IDS, providerFor } from "./providers";

const KINDS = [...PROVIDER_IDS, "agent", "shell", "command"] as const;
export type SessionKind = (typeof KINDS)[number];

export function isClaudeLike(kind: SessionKind | null | undefined): boolean {
  return providerFor(kind)?.launch === "claude-cli";
}

export function hasSignals(kind: SessionKind | null | undefined): boolean {
  return providerFor(kind)?.signals !== undefined;
}

export function canResume(kind: SessionKind): boolean {
  return providerFor(kind)?.resume ?? false;
}

export function appearsInRadar(kind: SessionKind): boolean {
  return hasSignals(kind) || kind === "command";
}
export interface SessionRecord {
  id: string; name: string; kind: SessionKind; agentName?: string; cwd: string; createdAt: string; // ISO
  /** UUID der Claude-Unterhaltung; fehlt sie (Bestand), gilt id. Siehe claudeIdOf. */
  claudeSessionId?: string;
  codexSessionId?: string;
  commandName?: string;
  commandLine?: string;
}
export const SCHEMA_VERSION = 1;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

/**
 * Die ID, die Claude Code kennt (Startargumente, Transkript, Kurz-ID im Titel). Fehlt claudeSessionId oder ist sie
 * keine UUID, gilt die Cockpit-id: So bleibt jeder Bestandseintrag fortsetzbar. Die Cockpit-id bleibt Schlüssel
 * für Leaf-State, SessionManager und Benachrichtigung.
 */
export function claudeIdOf(record: SessionRecord): string {
  return isUuid(record.claudeSessionId) ? record.claudeSessionId : record.id;
}

export function conversationId(record: SessionRecord): string | null {
  switch (providerFor(record.kind)?.status) {
    case "fcc-files":
    case "claude-files": return claudeIdOf(record);
    case "codex-rollout": return isUuid(record.codexSessionId) ? record.codexSessionId : null;
    default: return null;
  }
}

export function sessionTabTitle(record: SessionRecord): string {
  if (record.kind === "command") return `${record.commandName} · ${record.name}`;
  const prefix = providerFor(record.kind)?.titlePrefix;
  if (prefix) return `${prefix} · ${record.name}`;
  return tabTitle(record.name, conversationId(record) ?? record.id);
}

/** Bereich der Cockpit-Ansicht (Abend 19e): Hauptbereich (auch ein ausgelöstes Fenster), linke oder rechte Seitenleiste. */
export type DashboardArea = "main" | "left" | "right";
/** dashboardAtUnload (Abend 19e): null = beim Entladen war keine Cockpit-Ansicht offen. */
export type DashboardMemo = { area: DashboardArea } | null;
/**
 * openAtUnload (Abend 19c): Sitzungs-ids mit offenem Terminal-Tab beim letzten Entladen des Plugins, nach dem Laden wieder leer.
 * dashboardAtUnload (Abend 19e): dasselbe für die Cockpit-Ansicht, mit ihrem Bereich.
 */
/** Abend 44, Karte „Heute“: abgehakte Briefing-Punkte eines Tages (`date` lokal JJJJ-MM-TT, `keys` die Schlüssel der Punkte). */
export interface BriefingDone { date: string; keys: string[] }
/** Eine in der Karte abgehakte Erinnerung: Kennung der App „Erinnerungen“ und ihr Name. */
export interface ReminderDone { id: string; name: string }
/** Abend 44: abgehakte Erinnerungen eines Tages (`date` lokal JJJJ-MM-TT). */
export interface RemindersDone { date: string; items: ReminderDone[] }
/** Nachtrag 44e: heute in der Karte abgehakte Aufgaben (`keys` = pointKey des Texts, Dopplungen erlaubt: Mehrfachmenge). */
export interface TasksDone { date: string; keys: string[] }
export interface CockpitData {
  schemaVersion: 1; sessions: SessionRecord[]; settings: CockpitSettings; recentSkills: string[]; openAtUnload: string[]; dashboardAtUnload: DashboardMemo;
  /** Erledigt-Stand der Karte „Heute“ (Abend 44); null = nichts gespeichert. */
  briefingDone: BriefingDone | null; remindersDone: RemindersDone | null; tasksDone: TasksDone | null;
  handoffTransfers?: HandoffRecord[];
  fccSetup?: { commit: string; port: number };
  fccConfirmedFolders?: string[];
  /** Abend 54: je Cockpit-Sitzung die Claude-ID, für die die automatische Übergabe schon ausgelöst wurde. */
  autoHandoffs?: Record<string, AutoHandoffFired>;
}
export interface AutoHandoffFired { claudeId: string; at: string }

export function emptyData(): CockpitData {
  return { schemaVersion: 1, sessions: [], settings: { ...DEFAULT_SETTINGS }, recentSkills: [], openAtUnload: [], dashboardAtUnload: null, briefingDone: null, remindersDone: null, tasksDone: null };
}

export interface ParseResult { data: CockpitData; reason: Reason | null }

const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

function validRecord(v: unknown): v is SessionRecord {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const r = v as Record<string, unknown>;
  return isText(r.id) && isText(r.name) && typeof r.kind === "string" && (KINDS as readonly string[]).includes(r.kind)
    && isText(r.cwd) && typeof r.createdAt === "string"
    && (r.agentName === undefined || typeof r.agentName === "string")
    && (r.kind !== "command" || validCustomCommand({ name: r.commandName, commandLine: r.commandLine }));
}

/** Zuletzt benutzte Skills: kein Array ergibt [], Nicht-Strings und Dopplungen fallen raus, höchstens RECENT_SKILLS_MAX. Nie ein Grund für die Kaputt-Notice. */
function parseRecents(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const n of v) if (isText(n) && !out.includes(n)) out.push(n);
  return out.slice(0, RECENT_SKILLS_MAX);
}

/** Merkzettel und Ordnerfreigaben: Nicht-Strings, Leeres und Dopplungen fallen raus. */
function parseStringList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const id of v) if (isText(id) && !out.includes(id)) out.push(id);
  return out;
}

const AREAS: readonly string[] = ["main", "left", "right"];

/** Merkzettel der Cockpit-Ansicht: alles außer { area: "main" | "left" | "right" } ergibt null. Nie ein Grund für die Kaputt-Notice. */
function parseDashboardMemo(v: unknown): DashboardMemo {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const area = (v as Record<string, unknown>).area;
  return typeof area === "string" && AREAS.includes(area) ? { area: area as DashboardArea } : null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const asObject = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/** Abgehakte Briefing-Punkte (Abend 44): kein Objekt, kein Tag in `date` oder `keys` kein Array ergibt null; Nicht-Strings, Leeres und Dopplungen fallen raus, höchstens TODAY_DONE_MAX. Nie ein Grund für die Kaputt-Notice. */
function parseBriefingDone(v: unknown): BriefingDone | null {
  const o = asObject(v);
  if (o === null || typeof o.date !== "string" || !DAY.test(o.date) || !Array.isArray(o.keys)) return null;
  const keys: string[] = [];
  for (const k of o.keys) if (isText(k) && !keys.includes(k)) keys.push(k);
  return { date: o.date, keys: keys.slice(0, TODAY_DONE_MAX) };
}

/** Abgehakte Aufgaben (Nachtrag 44e): wie parseBriefingDone, aber Dopplungen bleiben (Mehrfachmenge); leere Strings fallen raus, höchstens TODAY_DONE_MAX. */
function parseTasksDone(v: unknown): TasksDone | null {
  const o = asObject(v);
  if (o === null || typeof o.date !== "string" || !DAY.test(o.date) || !Array.isArray(o.keys)) return null;
  const keys: string[] = [];
  for (const k of o.keys) if (isText(k)) keys.push(k);
  return { date: o.date, keys: keys.slice(0, TODAY_DONE_MAX) };
}

/** Abgehakte Erinnerungen (Abend 44): wie parseBriefingDone; ein Eintrag braucht eine nicht leere `id` und einen Text als `name`, Dopplungen nach `id` fallen raus. */
function parseRemindersDone(v: unknown): RemindersDone | null {
  const o = asObject(v);
  if (o === null || typeof o.date !== "string" || !DAY.test(o.date) || !Array.isArray(o.items)) return null;
  const items: ReminderDone[] = [];
  for (const e of o.items) {
    const r = asObject(e);
    if (r === null || !isText(r.id) || typeof r.name !== "string" || items.some((i) => i.id === r.id)) continue;
    items.push({ id: r.id, name: r.name });
  }
  return { date: o.date, items: items.slice(0, TODAY_DONE_MAX) };
}

/** Ausgelöste automatische Übergaben (Abend 54): Einträge zu unbekannten Sitzungen und kaputte Werte fallen still weg. */
function parseAutoHandoffs(v: unknown, known: ReadonlySet<string>): Record<string, AutoHandoffFired> {
  const o = asObject(v);
  const out: Record<string, AutoHandoffFired> = {};
  if (o === null) return out;
  for (const [id, entry] of Object.entries(o)) {
    const e = asObject(entry);
    if (!known.has(id) || e === null || !isText(e.claudeId)) continue;
    out[id] = { claudeId: e.claudeId, at: typeof e.at === "string" ? e.at : "" };
  }
  return out;
}

/** Liest data.json. Nie werfen: kaputt heißt Vorgaben plus Grund. */
export function parseData(raw: unknown): ParseResult {
  if (raw === undefined || raw === null) return { data: emptyData(), reason: null };
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { data: emptyData(), reason: (t) => t["main.dataObject"] };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== SCHEMA_VERSION) {
    return { data: emptyData(), reason: (t) => t["main.dataSchema"](String(obj.schemaVersion)) };
  }
  const reasons: Reason[] = [];
  const sessions: SessionRecord[] = [];
  if (!Array.isArray(obj.sessions)) {
    reasons.push((t) => t["main.dataSessions"]);
  } else {
    const seen = new Set<string>();
    let dropped = 0;
    for (const entry of obj.sessions) {
      if (!validRecord(entry) || seen.has(entry.id)) { dropped++; continue; }
      seen.add(entry.id);
      // Fremde oder ungültige Gesprächs-IDs fallen still weg.
      const { claudeSessionId, codexSessionId, ...rest } = entry;
      const source = providerFor(entry.kind)?.status;
      sessions.push({
        ...rest,
        ...(isClaudeLike(entry.kind) && isUuid(claudeSessionId) ? { claudeSessionId } : {}),
        ...(source === "codex-rollout" && isUuid(codexSessionId) ? { codexSessionId } : {}),
      });
    }
    if (dropped > 0) reasons.push((t) => t["main.dataDropped"](dropped));
  }
  const { settings, invalid } = parseSettings(obj.settings);
  if (invalid.length > 0) reasons.push((t) => t["main.dataSettings"](invalid.join(", ")));
  const handoffTransfers = parseHandoffTransfers(obj.handoffTransfers);
  const setup = asObject(obj.fccSetup);
  const fccSetup = setup && isText(setup.commit) && typeof setup.port === "number" && validFccPort(setup.port)
    ? { commit: setup.commit, port: setup.port } : null;
  const fccConfirmedFolders = parseStringList(obj.fccConfirmedFolders).filter(path => path.startsWith("/") && !path.includes("\0"));
  const autoHandoffs = parseAutoHandoffs(obj.autoHandoffs, new Set(sessions.map((s) => s.id)));
  return {
    data: {
      schemaVersion: 1, sessions, settings, recentSkills: parseRecents(obj.recentSkills), openAtUnload: parseStringList(obj.openAtUnload),
      dashboardAtUnload: parseDashboardMemo(obj.dashboardAtUnload), briefingDone: parseBriefingDone(obj.briefingDone),
      remindersDone: parseRemindersDone(obj.remindersDone), tasksDone: parseTasksDone(obj.tasksDone),
      ...(fccSetup ? { fccSetup } : {}),
      ...(fccConfirmedFolders.length > 0 ? { fccConfirmedFolders } : {}),
      ...(handoffTransfers.length > 0 ? { handoffTransfers } : {}),
      ...(Object.keys(autoHandoffs).length > 0 ? { autoHandoffs } : {}),
    },
    reason: reasons.length > 0 ? (t) => reasons.map((reason) => reason(t)).join("; ") : null,
  };
}

export type Change = { ok: true; sessions: SessionRecord[] } | { ok: false; reason: string };

export function addSession(sessions: readonly SessionRecord[], record: SessionRecord, t: Texts = texts("de")): Change {
  if (sessions.some((s) => s.id === record.id)) return { ok: false, reason: t["main.alreadyExists"] };
  return { ok: true, sessions: [...sessions, record] };
}

export function renameSession(sessions: readonly SessionRecord[], id: string, name: string, t: Texts = texts("de")): Change {
  const reason = renameProblem(name, sessions.some(s => s.id === id));
  if (reason) return { ok: false, reason: reason(t) };
  return { ok: true, sessions: sessions.map((s) => (s.id === id ? { ...s, name: name.trim() } : s)) };
}

export function renameProblem(name: string, sessionExists: boolean): Reason | null {
  const trimmed = name.trim();
  if (trimmed === "") return t => t["main.nameEmpty"];
  if ([...trimmed].length > SESSION_NAME_MAX) return t => t["main.nameLong"](SESSION_NAME_MAX);
  return sessionExists ? null : t => t["main.sessionUnknown"];
}

export function setClaudeId(sessions: readonly SessionRecord[], id: string, claudeId: string, t: Texts = texts("de")): Change {
  if (!isUuid(claudeId)) return { ok: false, reason: t["main.invalidId"] };
  if (!sessions.some((s) => s.id === id)) return { ok: false, reason: t["main.sessionUnknown"] };
  return { ok: true, sessions: sessions.map((s) => (s.id === id ? { ...s, claudeSessionId: claudeId } : s)) };
}

export function removeSession(sessions: readonly SessionRecord[], id: string): SessionRecord[] {
  return sessions.filter((s) => s.id !== id);
}

export function pruneUnused(sessions: readonly SessionRecord[], referenced: Iterable<string>): SessionRecord[] {
  const keep = new Set(referenced);
  return sessions.filter((s) => keep.has(s.id));
}

export interface LoadInput {
  openAtUnload: readonly string[]; leavesAtLoad: readonly string[]; records: readonly string[]; reopenSetting: boolean;
  /** Merkzettel der Cockpit-Ansicht (Abend 19e). */
  dashboardAtUnload: DashboardMemo;
  /** War beim Laden (vor registerView) schon eine Cockpit-Ansicht offen? Dann ist es ein plugin:reload. */
  dashboardAtLoad: boolean;
}
export interface LoadPlan { reopen: string[]; prune: string[]; dashboard: DashboardArea | null }

/**
 * Was beim Laden mit den gespeicherten Einträgen passiert (Abend 19c, Cockpit-Ansicht seit 19e). Fehlen beim Laden alle Tabs, obwohl beim Entladen
 * welche offen waren, hat Obsidian sie geschlossen (Abschalten in den Einstellungen): diese wieder öffnen, in der Reihenfolge
 * des Merkzettels. Sonst wie bisher: Einträge ohne Tab löschen.
 */
export function planAfterLoad(input: LoadInput): LoadPlan {
  const known = new Set(input.records);
  const reopen = input.reopenSetting && input.leavesAtLoad.length === 0
    ? [...new Set(input.openAtUnload)].filter((id) => known.has(id))
    : [];
  const keep = new Set([...input.leavesAtLoad, ...reopen]);
  // Cockpit-Ansicht (Abend 19e): nur öffnen, wenn sie beim Laden fehlt (sonst plugin:reload) und die Einstellung an ist.
  const dashboard = input.reopenSetting && !input.dashboardAtLoad && input.dashboardAtUnload !== null ? input.dashboardAtUnload.area : null;
  return { reopen, prune: input.records.filter((id) => !keep.has(id)), dashboard };
}

/** Hinweis nach dem Wiederöffnen (Abend 19e): Sitzungen und/oder Cockpit-Ansicht. */
export function reopenNotice(sessions: number, dashboard: boolean, t: Texts = texts("de")): string {
  const sitzungen = `${sessions} ${sessions === 1 ? t["main.session"] : t["main.sessions"]}`;
  if (dashboard) return sessions > 0 ? t["main.reopenAll"](sitzungen) : t["main.reopenDashboard"];
  return t["main.reopen"](sitzungen);
}

/** "claude", sonst "claude 2", "claude 3" ...; Vergleich ohne Groß/Klein, Ausgabe klein. */
export function uniqueName(base: string, taken: readonly string[]): string {
  const name = base.trim() === "" ? "claude" : base.trim();
  const used = new Set(taken.map((t) => t.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  for (let n = 2; ; n++) {
    const candidate = `${name} ${n}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

/**
 * Liest den Rohtext der data.json, null heißt: Datei fehlt.
 * Eigener Parse, weil Obsidians loadData kaputtes JSON nur loggt und undefined liefert (wie fehlend).
 */
export function parseDataText(text: string | null): ParseResult {
  if (text === null) return parseData(undefined);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (fehler) {
    return { data: emptyData(), reason: (t) => t["main.dataUnreadable"](fehler instanceof Error ? fehler.message : String(fehler)) };
  }
  return parseData(raw);
}

export function limitReached(running: number, max: number): boolean {
  return running >= max;
}

/** Stempel für die Sicherung einer kaputten data.json (lokale Zeit). */
export function backupSuffix(now: Date): string {
  const z = (n: number) => String(n).padStart(2, "0");
  return `kaputt-${now.getFullYear()}-${z(now.getMonth() + 1)}-${z(now.getDate())}-${z(now.getHours())}${z(now.getMinutes())}${z(now.getSeconds())}`;
}
