// Automatische Übergabe bei vollem Kontext (Abend 54, Task 4): Host-Teil. Die Entscheidung steht rein in
// src/core/auto-handoff.ts (autoDone); hier nur Entdoppeln, Lesen, Senden, Hinweise und die Schließ-Frist.
import { type AutoAction, type AutoRequest, type AutoState, DoneDedupe, autoDone } from "../core/auto-handoff";
import type { Texts } from "../core/texts/en";
import type { SessionFile } from "../core/session-file";
import type { SessionRecord } from "../core/session-model";
import { providerFor } from "../core/providers";
import type { ActivitySignal } from "../core/session-activity";
import type { CockpitSettings } from "../core/settings";
import { TRANSCRIPT_REFRESH_MAX_MS, VIEW_TYPE_TERMINAL } from "../core/constants";
import type { WorkspaceLeaf, WorkspaceSplit } from "obsidian";
import { InputState } from "../core/terminal-replies";

export interface AutoHandoffDeps {
  settings(): CockpitSettings;
  darwin: boolean;
  record(id: string): SessionRecord | null;
  claudeId(id: string): string;
  /** Wartet bis SESSION_FILE_WAIT_MS auf eine Sitzungsdatei mit written_at >= Fertig (Sekunden); sonst null. */
  readContext(claudeId: string, doneAtMs: number, sessionId: string): Promise<number | null>;
  /**
   * Transkript der Sitzung frisch lesen, sobald es nach dem Fertig (doneAtMs) geschrieben wurde, damit handoffBlock,
   * requests und questionOpen die gerade beendete Antwort kennen. Claude Code schreibt sie erst ~100 ms nach dem Fertig.
   */
  refreshTranscript(id: string, doneAtMs: number): Promise<void>;
  requests(id: string): AutoRequest[];
  handoffBlock(id: string): string | null;
  questionOpen(id: string): boolean;
  /** Letztes cockpit:-Signal der Sitzung; ausgelöst wird nur, wenn es nach dem Warten noch "done" ist. */
  lastSignal(id: string): ActivitySignal | undefined;
  fired(id: string): string | null;
  setFired(id: string, claudeId: string): void;
  sendQuiet(id: string, text: string): boolean;
  /** stopSession plus alle Leaves der Sitzung lösen. */
  closeSession(id: string): void;
  notice(text: string): void;
  texts(): Texts;
  now(): number;
  setTimer(fn: () => void, ms: number): number;
  clearTimer(handle: number): void;
}

export const SESSION_FILE_WAIT_MS = 10_000;
const SESSION_FILE_POLL_MS = 1_000;

/**
 * Kontextstand einer Claude-ID nach einem Fertig: liest im Abstand von 1 s, bis die Sitzungsdatei nicht älter als das
 * Fertig ist (written_at in Sekunden >= Fertig abgerundet auf Sekunden) oder SESSION_FILE_WAIT_MS um sind (dann null).
 * Lesefehler zählen als „noch nicht da“.
 */
export async function waitForContext(
  read: (ids: string[], nowMs: number) => Promise<Map<string, SessionFile>>,
  claudeId: string,
  doneAtMs: number,
  clock: { now(): number; sleep(ms: number): Promise<void> },
): Promise<number | null> {
  const doneSec = Math.floor(doneAtMs / 1000);
  for (;;) {
    let file: SessionFile | undefined;
    try {
      file = (await read([claudeId], clock.now())).get(claudeId.toLowerCase());
    } catch {
      file = undefined;
    }
    if (file && file.writtenAt >= doneSec) return file.contextTokens;
    if (clock.now() - doneAtMs >= SESSION_FILE_WAIT_MS) return null;
    await clock.sleep(SESSION_FILE_POLL_MS);
  }
}

/** Was openLeafBehind vom Workspace braucht (Obsidian: App.workspace). */
export interface BehindWorkspace {
  activeLeaf: WorkspaceLeaf | null;
  createLeafInParent(parent: WorkspaceSplit, index: number): WorkspaceLeaf;
  setActiveLeaf(leaf: WorkspaceLeaf, params: { focus?: boolean }): void;
}

/**
 * Neuer Tab direkt hinter `source`, ohne dass sich für den Nutzer etwas ändert. createLeafInParent ruft in Obsidian
 * (gemessen 1.15.1, app.js) selbst setActiveLeaf(neu) und wählt damit den neuen Tab in der Gruppe aus. Deshalb vorher
 * aktives Leaf und den sichtbaren Tab der Quellgruppe merken und gleich danach zurücksetzen: erst den sichtbaren Tab
 * (wählt ihn in seiner Gruppe aus), dann das aktive Leaf. Beides immer mit focus: false: focusLeaf ruft bei nicht
 * fokussiertem Dokument restore() und focus() auf dem Electron-Fenster und holte Obsidian nach vorn. Der DOM-Fokus
 * bleibt trotzdem, weil Verstecken und Zeigen im selben Task passieren (gemessen in Chromium). `children` und
 * `currentTab` stehen nicht in obsidian.d.ts, sind zur Laufzeit aber Tab-Liste und sichtbarer Index der Gruppe.
 * null, wenn der Quell-Tab nicht in seiner Gruppe steht.
 */
export async function openLeafBehind(ws: BehindWorkspace, source: WorkspaceLeaf, state: Record<string, unknown>): Promise<WorkspaceLeaf | null> {
  const group = source.parent;
  const children: unknown = Reflect.get(group, "children");
  const index = Array.isArray(children) ? children.indexOf(source) : -1;
  if (!Array.isArray(children) || index < 0) return null;
  const current: unknown = Reflect.get(group, "currentTab");
  const shown: unknown = typeof current === "number" ? children[current] : undefined;
  const before = ws.activeLeaf;
  const leaf = ws.createLeafInParent(group, index + 1);
  if (shown !== undefined && shown !== before && shown !== leaf) ws.setActiveLeaf(shown as WorkspaceLeaf, { focus: false });
  if (before !== null) ws.setActiveLeaf(before, { focus: false });
  await leaf.setViewState({ type: VIEW_TYPE_TERMINAL, state, active: false });
  await leaf.loadIfDeferred();
  return leaf;
}

/** Was detachKeepingFocus vom Workspace braucht. */
export interface DetachWorkspace {
  activeLeaf: WorkspaceLeaf | null;
  setActiveLeaf(leaf: WorkspaceLeaf, params: { focus?: boolean }): void;
}

/**
 * Leaves schließen, ohne dass Obsidian ein Ersatz-Leaf mit focus: true setzt (updateLayout nach detach des aktiven
 * Leafs; das holte bei nicht fokussiertem Fenster Obsidian nach vorn). Ist das aktive Leaf darunter, wird vorher still
 * ein anderes aktiv: der nächste Nachbar in seiner Gruppe (rechts zuerst, dort steht der Tab des neuen Chats), sonst
 * das erste Leaf aus `fallback`, das nicht mitgeschlossen wird. Gibt es keins, entscheidet Obsidian wie bisher.
 */
export function detachKeepingFocus(ws: DetachWorkspace, leaves: readonly WorkspaceLeaf[], fallback: readonly WorkspaceLeaf[]): void {
  const active = ws.activeLeaf;
  if (active !== null && leaves.includes(active)) {
    const open = (leaf: unknown): leaf is WorkspaceLeaf => leaf !== undefined && !leaves.includes(leaf as WorkspaceLeaf);
    const children: unknown = Reflect.get(active.parent, "children");
    const siblings: unknown[] = Array.isArray(children) ? children : [];
    const index = siblings.indexOf(active);
    let next: WorkspaceLeaf | undefined;
    for (let d = 1; index >= 0 && next === undefined && d < siblings.length; d++) {
      next = [siblings[index + d], siblings[index - d]].find(open);
    }
    next ??= fallback.find(open);
    if (next !== undefined) ws.setActiveLeaf(next, { focus: false });
  }
  for (const leaf of leaves) leaf.detach();
}

export class AutoHandoffHost {
  private readonly dedupe = new DoneDedupe();
  private readonly states = new Map<string, AutoState>();
  private readonly inputs = new Map<string, InputState>();
  /** Sitzungen mit laufender Auswertung: ein weiteres Fertig wird verworfen. */
  private readonly running = new Set<string>();
  private readonly closeTimers = new Map<string, number>();
  /** Weitergearbeitet nach dem Auto-Text (Tippen, Plugin-Sendung): beim Fristbeginn nicht schließen. */
  private readonly worked = new Set<string>();
  /** Revision aller Eingaben je Sitzung, auch bei ausgeschalteter Automatik. */
  private readonly inputSeq = new Map<string, number>();

  private readonly deps: AutoHandoffDeps;

  constructor(deps: AutoHandoffDeps) {
    this.deps = deps;
  }

  /** Je View gerufen; entdoppelt je Sitzung (zwei Tabs derselben Sitzung melden dasselbe Fertig). */
  done(id: string): void {
    if (!this.dedupe.accept(id, this.deps.now())) return;
    if (this.running.has(id)) return;
    const record = this.deps.record(id);
    if (!providerFor(record?.kind)?.autoHandoff || !this.deps.darwin) return;
    // Ausgeschaltet nichts lesen; eine schon ausgelöste Übergabe wird aber zu Ende verfolgt.
    if (!this.deps.settings().autoHandoff && !this.isAutoSource(id)) return;
    this.running.add(id);
    void this.evaluate(id).finally(() => this.running.delete(id));
  }

  /** Nur eine neu gestartete PTY beginnt leer. Ein weiterer Split behält denselben Entwurf. */
  startInput(id: string): void {
    if (this.inputs.delete(id)) this.inputChanged(id, false);
  }

  /** Gemeinsamer Sperrschlüssel aller Splits, gültig bis zum PTY-Wechsel. */
  inputBinding(id: string): object {
    return this.input(id);
  }

  inputClean(id: string): boolean {
    return this.input(id).clean();
  }

  inputRevision(id: string): number {
    return this.inputSeq.get(id) ?? 0;
  }

  userInput(id: string, data: string): void {
    if (!this.input(id).userInput(data)) return;
    this.inputChanged(id, false);
  }

  pluginInsert(id: string, automatic = false): void {
    this.input(id).pluginInsert();
    this.inputChanged(id, automatic);
  }

  pluginSend(id: string, automatic = false): void {
    this.input(id).pluginSend();
    this.inputChanged(id, automatic);
  }

  /** Vom Auto-Auslöser gestartet: Zustand sent oder closing. */
  isAutoSource(sourceId: string): boolean {
    const phase = this.states.get(sourceId)?.phase;
    return phase === "sent" || phase === "closing";
  }

  dispose(): void {
    for (const timer of this.closeTimers.values()) this.deps.clearTimer(timer);
    this.closeTimers.clear();
  }

  /** Nach dem Auto-Text weitergearbeitet: laufende Frist abbrechen, sonst für den Fristbeginn vormerken. */
  private inputChanged(id: string, automatic: boolean): void {
    this.inputSeq.set(id, this.inputRevision(id) + 1);
    if (automatic) return;
    const phase = this.states.get(id)?.phase;
    if (phase === "sent") {
      this.worked.add(id);
      return;
    }
    const timer = this.closeTimers.get(id);
    if (timer === undefined) return;
    this.deps.clearTimer(timer);
    this.closeTimers.delete(id);
    this.cancelClose(id);
  }

  private cancelClose(id: string): void {
    this.worked.delete(id);
    this.off(id);
    this.deps.notice(this.deps.texts()["handoff.auto.closeCancelled"](this.name(id)));
  }

  /** Keine Auto-Quelle mehr (nach Abbruch, Schließen, gescheitertem Senden). */
  private off(id: string): void {
    const state = this.states.get(id);
    if (state) this.states.set(id, { phase: "off", claudeId: state.claudeId });
  }

  private async evaluate(id: string): Promise<void> {
    const claudeId = this.deps.claudeId(id);
    const seq = this.inputRevision(id);
    // Einmal festhalten: readContext und Refresh messen ab demselben Fertig, auch wenn das Warten Zeit kostet.
    const doneAtMs = this.deps.now();
    const contextTokens = await this.deps.readContext(claudeId, doneAtMs, id);
    if (this.stale(id, claudeId)) return;
    await this.refresh(id, doneAtMs);
    if (this.stale(id, claudeId)) return;
    // Arbeitet Claude schon wieder (busy, Frage) oder kam seit dem Fertig echte Eingabe, ist die Zeile nicht mehr ruhig.
    const quiet = this.deps.lastSignal(id) === "done" && this.inputRevision(id) === seq;
    const settings = this.deps.settings();
    const result = autoDone(this.states.get(id), {
      nowMs: this.deps.now(),
      enabled: settings.autoHandoff,
      claudeId,
      firedFor: this.deps.fired(id),
      contextTokens,
      threshold: settings.contextHandoff,
      inputClean: quiet && this.inputClean(id),
      questionOpen: this.deps.questionOpen(id),
      handoffBlock: this.deps.handoffBlock(id),
      requests: this.deps.requests(id),
    });
    this.states.set(id, result.state);
    this.act(id, claudeId, result.action);
  }

  /** Während des Wartens kann die Sitzung weg sein oder per /clear eine neue Claude-ID haben: dann gilt dieses Fertig nicht mehr. */
  private stale(id: string, claudeId: string): boolean {
    return !this.deps.record(id) || this.deps.claudeId(id) !== claudeId;
  }

  /**
   * Transkript frisch lesen, sonst kennt der Keeper die gerade beendete Antwort (etwa einen Handoff-Block) evtl. noch nicht
   * und hält ihn beim nächsten Fertig für neu. Höchstens TRANSCRIPT_REFRESH_MAX_MS; Fehler oder Zeitüberschreitung: mit dem
   * alten Stand weiter (sonst bliebe die Sitzung in `running` hängen).
   */
  private async refresh(id: string, doneAtMs: number): Promise<void> {
    let timer: number | undefined;
    const limit = new Promise<void>((resolve) => { timer = this.deps.setTimer(resolve, TRANSCRIPT_REFRESH_MAX_MS); });
    try {
      await Promise.race([this.deps.refreshTranscript(id, doneAtMs), limit]);
    } catch {
      // geschluckt: Auswertung mit dem alten Stand
    } finally {
      if (timer !== undefined) this.deps.clearTimer(timer);
    }
  }

  private act(id: string, claudeId: string, action: AutoAction): void {
    const t = this.deps.texts();
    switch (action.kind) {
      case "none":
        return;
      case "trigger": {
        // Erst festhalten (data.json), dann senden: ein Neuladen dazwischen darf nicht zweimal auslösen.
        this.deps.setFired(id, claudeId);
        this.worked.delete(id);
        if (!this.deps.sendQuiet(id, this.deps.settings().autoHandoffText)) {
          this.off(id);
          this.deps.notice(t["handoff.auto.failed"](this.name(id), t["handoff.auto.reason.send-failed"]));
          return;
        }
        this.deps.notice(t["handoff.auto.started"](this.name(id)));
        return;
      }
      case "start-close": {
        const min = this.deps.settings().autoHandoffCloseMin;
        if (min === null) {
          // Nie schließen: nichts abzubrechen, aber eine spätere manuelle Übergabe ist keine automatische mehr.
          this.worked.delete(id);
          this.off(id);
          return;
        }
        if (this.worked.has(id)) {
          this.cancelClose(id);
          return;
        }
        if (min === 0) {
          this.close(id);
          return;
        }
        const old = this.closeTimers.get(id);
        if (old !== undefined) this.deps.clearTimer(old);
        this.closeTimers.set(id, this.deps.setTimer(() => {
          this.closeTimers.delete(id);
          this.close(id);
        }, min * 60_000));
        return;
      }
      case "failed": {
        this.worked.delete(id);
        const reason = action.reason === "no-entry" ? t["handoff.auto.reason.no-entry"] : t["handoff.auto.reason.unconfirmed"];
        this.deps.notice(t["handoff.auto.failed"](this.name(id), reason));
        return;
      }
    }
  }

  private close(id: string): void {
    this.off(id);
    this.deps.closeSession(id);
    this.inputs.delete(id);
  }

  private input(id: string): InputState {
    let state = this.inputs.get(id);
    if (!state) {
      state = new InputState();
      this.inputs.set(id, state);
    }
    return state;
  }

  private name(id: string): string {
    return this.deps.record(id)?.name ?? id;
  }
}
