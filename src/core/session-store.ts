import { contentSettings, resolveLanguage, texts, type Language, type Reason } from "./i18n";
import type { Texts } from "./texts/en";
import { asError } from "./as-error";
import { HandoffTransfer, type CommitHandoff, type HandoffRecord } from "./handoff-transfer";
import { SAVE_DEBOUNCE_MS, TODAY_DONE_MAX } from "./constants";
import { providerFor } from "./providers";
import {
  addSession, pruneUnused, removeSession, renameSession, setClaudeId, isUuid,
  type AutoHandoffFired, type BriefingDone, type Change, type CockpitData, type DashboardMemo, type ReminderDone, type RemindersDone, type SessionRecord, type TasksDone,
} from "./session-model";
import { pushRecent } from "./recents";
import { DEFAULT_SETTINGS, applyDependencies, dependencyReason, normalizeSetting, validateSetting, type CockpitSettings } from "./settings";
import type { TimerApi } from "./view-tracker";

/** Feste Prüfreihenfolge in updateSettings (Abend 30): die Schlüssel von DEFAULT_SETTINGS, unbekannte zuletzt. */
const SETTING_ORDER: readonly string[] = Object.keys(DEFAULT_SETTINGS);
const settingRank = (key: string): number => {
  const i = SETTING_ORDER.indexOf(key);
  return i === -1 ? SETTING_ORDER.length : i;
};

/** Hält Sitzungen und Einstellungen im Speicher und schreibt sie entprellt (nachlaufend) weg. */
export class SessionStore {
  private sessions: SessionRecord[];
  private current: CockpitSettings;
  private recents: string[];
  private openList: string[];
  private dashboardMemo: DashboardMemo;
  private briefingState: BriefingDone | null;
  private remindersState: RemindersDone | null;
  private tasksState: TasksDone | null;
  private handoffRecords: HandoffRecord[];
  private fccSetup: CockpitData["fccSetup"];
  private readonly fccFolders: Set<string>;
  private autoFired: Record<string, AutoHandoffFired>;
  private reservingTarget: string | null = null;
  readonly handoffs: HandoffTransfer;
  private readonly recentsListeners = new Set<() => void>();
  private readonly todayListeners = new Set<() => void>();
  private readonly changeListeners = new Set<(id: string | null) => void>();
  private readonly settingsListeners = new Set<(s: CockpitSettings) => void>();
  private timer: unknown = null;
  private dirty = false;
  private inflight: Promise<void> = Promise.resolve();
  private handoffBarrier: Promise<void> | null = null;

  private readonly hostLanguage: () => string;
  private readonly save: (data: CockpitData, confirmOnDisk: boolean) => Promise<void>;
  private readonly timers: TimerApi;
  private readonly delayMs: number;
  private readonly onSaveError?: (fehler: unknown) => void;

  constructor(
    initial: CockpitData,
    save: (data: CockpitData, confirmOnDisk: boolean) => Promise<void>,
    timers: TimerApi,
    delayMs: number = SAVE_DEBOUNCE_MS,
    onSaveError?: (fehler: unknown) => void,
    hostLanguage: () => string = () => "de",
  ) {
    this.handoffRecords = (initial.handoffTransfers ?? []).map((record) => ({ ...record }));
    this.fccSetup = initial.fccSetup;
    this.fccFolders = new Set(initial.fccConfirmedFolders);
    this.handoffs = new HandoffTransfer(
      () => this.handoffRecords, (transition) => this.commitHandoff(transition), (id) => this.get(id) !== null,
    );
    this.autoFired = Object.fromEntries(Object.entries(initial.autoHandoffs ?? {}).map(([id, e]) => [id, { ...e }]));
    this.hostLanguage = hostLanguage;
    this.save = save;
    this.timers = timers;
    this.delayMs = delayMs;
    this.onSaveError = onSaveError;
    this.sessions = [...initial.sessions];
    this.current = { ...initial.settings };
    this.recents = [...initial.recentSkills];
    this.openList = [...initial.openAtUnload];
    this.dashboardMemo = initial.dashboardAtUnload;
    this.briefingState = initial.briefingDone === null ? null : { date: initial.briefingDone.date, keys: [...initial.briefingDone.keys] };
    this.remindersState = initial.remindersDone === null ? null : { date: initial.remindersDone.date, items: initial.remindersDone.items.map((i) => ({ ...i })) };
    this.tasksState = initial.tasksDone === null ? null : { date: initial.tasksDone.date, keys: [...initial.tasksDone.keys] };
  }

  fccReady(commit: string, port: number): boolean {
    return this.fccSetup?.commit === commit && this.fccSetup.port === port;
  }
  markFccReady(commit: string, port: number): void {
    if (this.fccReady(commit, port)) return;
    this.fccSetup = { commit, port };
    this.schedule();
  }

  fccFolderConfirmed(path: string): boolean { return this.fccFolders.has(path); }
  confirmFccFolder(path: string): void {
    if (this.fccFolders.has(path)) return;
    this.fccFolders.add(path);
    this.schedule();
  }

  recentSkills(): string[] { return [...this.recents]; }
  /** Skill als zuletzt benutzt vermerken (nach vorn, ohne Dopplung), entprellt speichern, Listener melden. */
  useSkill(name: string): void {
    this.recents = pushRecent(this.recents, name);
    this.schedule();
    for (const cb of [...this.recentsListeners]) cb();
  }
  onRecentsChange(cb: () => void): () => void {
    this.recentsListeners.add(cb);
    return () => { this.recentsListeners.delete(cb); };
  }
  /** Abgehakte Briefing-Punkte von `today` (JJJJ-MM-TT, vom Host); ein Stand von einem anderen Tag gilt nicht. */
  briefingDone(today: string): string[] {
    return this.briefingState !== null && this.briefingState.date === today ? [...this.briefingState.keys] : [];
  }
  /**
   * Briefing-Punkt abhaken oder zurücknehmen. Ein Stand von einem anderen Tag wird verworfen. Gleicher Zielzustand
   * schreibt und meldet nichts (Doppelklick); sonst entprellt speichern und onTodayChange melden.
   */
  setBriefingDone(today: string, key: string, done: boolean): void {
    const keys = this.briefingDone(today);
    if (keys.includes(key) === done) return;
    if (done && keys.length >= TODAY_DONE_MAX) return;
    this.briefingState = { date: today, keys: done ? [...keys, key] : keys.filter((k) => k !== key) };
    this.todayChanged();
  }
  /** Abgehakte Erinnerungen von `today`; ein Stand von einem anderen Tag gilt nicht. */
  remindersDone(today: string): ReminderDone[] {
    return this.remindersState !== null && this.remindersState.date === today ? this.remindersState.items.map((i) => ({ ...i })) : [];
  }
  /** Wie setBriefingDone, verglichen und entfernt wird nach `id`. */
  setReminderDone(today: string, item: ReminderDone, done: boolean): void {
    const items = this.remindersDone(today);
    if (items.some((i) => i.id === item.id) === done) return;
    if (done && items.length >= TODAY_DONE_MAX) return;
    this.remindersState = { date: today, items: done ? [...items, { id: item.id, name: item.name }] : items.filter((i) => i.id !== item.id) };
    this.todayChanged();
  }
  /** Heute in der Karte abgehakte Aufgaben (pointKey, Dopplungen erlaubt) von `today`; ein Stand von einem anderen Tag gilt nicht. */
  tasksDone(today: string): string[] {
    return this.tasksState !== null && this.tasksState.date === today ? [...this.tasksState.keys] : [];
  }
  /**
   * Aufgabe abhaken (hängt einen Eintrag an, Obergrenze gilt) oder zurücknehmen (entfernt genau ein Vorkommen; keins da:
   * nichts schreiben, nichts melden). Mehrfachmenge: zwei gleichnamige Aufgaben ergeben zwei Einträge. Anderer Tag: Stand verworfen.
   */
  setTaskDone(today: string, key: string, done: boolean): void {
    const keys = this.tasksDone(today);
    if (done) {
      if (keys.length >= TODAY_DONE_MAX) return;
      keys.push(key);
    } else {
      const at = keys.indexOf(key);
      if (at < 0) return;
      keys.splice(at, 1);
    }
    this.tasksState = { date: today, keys };
    this.todayChanged();
  }
  onTodayChange(cb: () => void): () => void {
    this.todayListeners.add(cb);
    return () => { this.todayListeners.delete(cb); };
  }
  private todayChanged(): void {
    this.schedule();
    for (const cb of [...this.todayListeners]) cb();
  }
  /** Claude-ID, für die die automatische Übergabe dieser Sitzung schon ausgelöst wurde (Abend 54), sonst null. */
  autoHandoffFired(id: string): string | null { return this.autoFired[id]?.claudeId ?? null; }
  /** Vermerkt „ausgelöst“ dauerhaft. Unbekannte Sitzung oder gleicher Wert: nichts tun. Die Zeit kommt von außen (`nowMs`), `at` nur zur Nachvollziehbarkeit. */
  setAutoHandoffFired(id: string, claudeId: string, nowMs: number): void {
    if (this.get(id) === null || this.autoFired[id]?.claudeId === claudeId) return;
    this.autoFired = { ...this.autoFired, [id]: { claudeId, at: new Date(nowMs).toISOString() } };
    this.schedule();
  }
  openAtUnload(): string[] { return [...this.openList]; }
  /** Merkzettel der offenen Tabs (Abend 19c). Gleiche Liste: kein Speichern. */
  setOpenAtUnload(ids: readonly string[]): void {
    if (ids.length === this.openList.length && ids.every((id, i) => id === this.openList[i])) return;
    this.openList = [...ids];
    this.schedule();
  }
  dashboardAtUnload(): DashboardMemo { return this.dashboardMemo === null ? null : { ...this.dashboardMemo }; }
  /** Merkzettel der Cockpit-Ansicht (Abend 19e). Gleicher Wert: kein Speichern. */
  setDashboardAtUnload(memo: DashboardMemo): void {
    if ((memo === null ? null : memo.area) === (this.dashboardMemo === null ? null : this.dashboardMemo.area)) return;
    this.dashboardMemo = memo === null ? null : { ...memo };
    this.schedule();
  }
  all(): readonly SessionRecord[] { return this.sessions; }
  get(id: string): SessionRecord | null { return this.sessions.find((s) => s.id === id) ?? null; }
  names(): string[] { return this.sessions.map((s) => s.name); }
  language(): Language { return resolveLanguage(this.current.language, this.hostLanguage()); }
  settings(): CockpitSettings { return contentSettings(this.current, this.language()); }

  add(record: SessionRecord, t: Texts = texts("de")): Change {
    if (this.reservingTarget === record.id) return { ok: false, reason: t["main.alreadyExists"] };
    return this.apply(addSession(this.sessions, record, t), record.id);
  }
  rename(id: string, name: string, t: Texts = texts("de")): Change { return this.apply(renameSession(this.sessions, id, name, t), id); }

  /** Neue Claude-Unterhaltung für diesen Eintrag (Fortsetzen aus oder „frisch starten“); die Cockpit-id bleibt. */
  setClaudeSessionId(id: string, claudeId: string, t: Texts = texts("de")): Change { return this.apply(setClaudeId(this.sessions, id, claudeId, t), id); }

  setCodexSessionId(id: string, codexId: string | null): boolean {
    const record = this.get(id);
    if (!record || providerFor(record.kind)?.status !== "codex-rollout" || (codexId !== null && !isUuid(codexId))) return false;
    const { codexSessionId, ...rest } = record;
    if ((codexSessionId ?? null) === codexId) return true;
    const updated = codexId === null ? rest : { ...rest, codexSessionId: codexId };
    this.apply({ ok: true, sessions: this.sessions.map(s => s.id === id ? updated : s) }, id);
    return true;
  }

  remove(id: string): void {
    if (this.get(id) === null) return;
    this.dropAutoFired(id);
    this.apply({ ok: true, sessions: removeSession(this.sessions, id) }, id);
  }

  private dropAutoFired(id: string): void {
    if (!(id in this.autoFired)) return;
    const { [id]: _weg, ...rest } = this.autoFired;
    this.autoFired = rest;
  }

  prune(referenced: Iterable<string>): number {
    const kept = pruneUnused(this.sessions, referenced);
    const removed = this.sessions.length - kept.length;
    if (removed > 0) for (const s of this.sessions) if (!kept.includes(s)) this.dropAutoFired(s.id);
    if (removed > 0) this.apply({ ok: true, sessions: kept }, null);
    return removed;
  }

  updateSetting<K extends keyof CockpitSettings>(key: K, value: CockpitSettings[K]): { ok: true } | { ok: false; reason: Reason } {
    return this.updateSettings({ [key]: value });
  }

  /**
   * Mehrere Einstellungen in einem Zug (Kippschalter setzen zwei Felder): alles oder nichts, ein Speichern, ein Event.
   * Jedes Feld wird gegen den Zustand geprüft, in dem die übrigen Felder des Patches schon gelten; ist eines ungültig,
   * wird keines übernommen und nichts gemeldet. Ein leerer Patch ändert nichts und meldet nichts.
   * Geprüft wird in der Reihenfolge der Schlüssel von DEFAULT_SETTINGS, nicht in der des Patches: Sind mehrere Felder
   * ungültig, gewinnt in jeder Schreibweise dieselbe Begründung.
   */
  updateSettings(patch: Partial<CockpitSettings>): { ok: true } | { ok: false; reason: Reason } {
    const entries = (Object.entries(patch) as Array<[keyof CockpitSettings, CockpitSettings[keyof CockpitSettings]]>)
      .sort(([a], [b]) => settingRank(a) - settingRank(b));
    if (entries.length === 0) return { ok: true };
    for (const [key, value] of entries) {
      const reason = validateSetting(key, value);
      if (reason !== null) return { ok: false, reason };
    }
    const normalized = Object.fromEntries(entries.map(([key, value]) => [key, normalizeSetting(key, value)])) as Partial<CockpitSettings>;
    for (const [key, value] of entries) {
      const { [key]: _eigener, ...uebrige } = normalized;
      const reason = dependencyReason({ ...this.current, ...uebrige }, key, value);
      if (reason !== null) return { ok: false, reason };
    }
    this.current = applyDependencies({ ...this.current, ...normalized });
    this.schedule();
    for (const cb of [...this.settingsListeners]) cb(this.settings());
    return { ok: true };
  }

  onChange(cb: (id: string | null) => void): () => void {
    this.changeListeners.add(cb);
    return () => { this.changeListeners.delete(cb); };
  }

  onSettingsChange(cb: (s: CockpitSettings) => void): () => void {
    this.settingsListeners.add(cb);
    return () => { this.settingsListeners.delete(cb); };
  }

  /** Ausstehendes Speichern sofort; wartet auch auf ein bereits laufendes. */
  async flush(): Promise<void> {
    if (this.timer !== null) {
      this.timers.clear(this.timer);
      this.timer = null;
    }
    if (this.dirty) this.write();
    await (this.handoffBarrier ?? this.inflight);
  }

  private apply(change: Change, id: string | null): Change {
    if (!change.ok) return change;
    this.sessions = change.sessions;
    this.schedule();
    for (const cb of [...this.changeListeners]) cb(id);
    return change;
  }

  private schedule(): void {
    this.dirty = true;
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = this.timers.set(() => {
      this.timer = null;
      this.write();
    }, this.delayMs);
  }

  private write(): void {
    this.dirty = false;
    if (this.handoffBarrier !== null) {
      void this.behindHandoffBarrier(() => this.saveSnapshot(this.handoffRecords));
      return;
    }
    const result = this.saveSnapshot(this.handoffRecords);
    this.inflight = Promise.all([this.inflight, result]).then(() => undefined);
  }

  private commitHandoff: CommitHandoff = (transition) => this.behindHandoffBarrier(async () => {
    const result = transition(this.handoffRecords);
    if (!result.ok) return result;
    const transfer = { ...result.transfer };
    if (result.changed) {
      const records = [...this.handoffRecords];
      const index = records.findIndex((record) => record.requestId === transfer.requestId);
      if (index === -1) records.push(transfer);
      else records[index] = transfer;
      if (transfer.status === "reserved") this.reservingTarget = transfer.targetId;
      try {
        if (!await this.saveSnapshot(records, true)) return { ok: false, reason: "save-failed" };
        this.handoffRecords = records;
      } finally {
        this.reservingTarget = null;
      }
    }
    return { ...result, transfer: { ...transfer } };
  });

  // Vor einer Übergabe erst ältere Schreibvorgänge abwarten. Neuere beginnen dahinter
  // und nehmen den zuletzt bestätigten Stand mit. Ohne Barriere schreibt der Store wie bisher.
  private behindHandoffBarrier<T>(run: () => Promise<T>): Promise<T> {
    const result = (this.handoffBarrier ?? this.inflight).then(run);
    const settled = result.then(() => undefined, () => undefined);
    this.handoffBarrier = settled;
    void settled.then(() => { if (this.handoffBarrier === settled) this.handoffBarrier = null; });
    return result;
  }

  private async saveSnapshot(handoffTransfers: readonly HandoffRecord[], confirmOnDisk = false): Promise<boolean> {
    const data: CockpitData = { schemaVersion: 1, sessions: [...this.sessions], settings: { ...this.current }, recentSkills: [...this.recents], openAtUnload: [...this.openList], dashboardAtUnload: this.dashboardMemo === null ? null : { ...this.dashboardMemo },
      briefingDone: this.briefingState === null ? null : { date: this.briefingState.date, keys: [...this.briefingState.keys] },
      remindersDone: this.remindersState === null ? null : { date: this.remindersState.date, items: this.remindersState.items.map((i) => ({ ...i })) },
      tasksDone: this.tasksState === null ? null : { date: this.tasksState.date, keys: [...this.tasksState.keys] },
      ...(Object.keys(this.autoFired).length > 0 ? { autoHandoffs: Object.fromEntries(Object.entries(this.autoFired).map(([id, e]) => [id, { ...e }])) } : {}),
      ...(handoffTransfers.length > 0 ? { handoffTransfers: handoffTransfers.map((record) => ({ ...record })) } : {}),
      ...(this.fccSetup ? { fccSetup: { ...this.fccSetup } } : {}),
      ...(this.fccFolders.size > 0 ? { fccConfirmedFolders: [...this.fccFolders] } : {}),
    };
    let result: Promise<void>;
    try {
      result = this.save(data, confirmOnDisk);
    } catch (fehler) {
      result = Promise.reject(asError(fehler));
    }
    try {
      await result;
      return true;
    } catch (fehler) {
      this.onSaveError?.(fehler);
      return false;
    }
  }
}
