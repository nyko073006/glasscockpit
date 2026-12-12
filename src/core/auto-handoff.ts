import { AUTO_HANDOFF_MIN_GROWTH } from "./constants";
import type { HandoffRecord } from "./handoff-transfer";

export const DONE_DEDUPE_MS = 2_000;
export interface AutoRequest { requestId: string; status: HandoffRecord["status"] }
export interface AutoDoneInput {
  nowMs: number;
  enabled: boolean;
  claudeId: string;
  firedFor: string | null;
  contextTokens: number | null;
  threshold: number;
  inputClean: boolean;
  questionOpen: boolean;
  handoffBlock: string | null;
  requests: readonly AutoRequest[];
}
export type AutoState =
  | { phase: "watch"; claudeId: string; baseline: number | null; knownRequests: string[]; blockAtStart: string | null }
  | { phase: "sent"; claudeId: string; knownRequests: string[]; requestId: string | null; donesSince: number }
  | { phase: "closing"; claudeId: string }
  | { phase: "off"; claudeId: string };
export type AutoAction =
  | { kind: "none" }
  | { kind: "trigger" }
  | { kind: "start-close"; requestId: string }
  | { kind: "failed"; reason: "no-entry" | "unconfirmed" };

const none: AutoAction = { kind: "none" };

/** Entscheidung bei einem Antwortende (Abend 54, Task 3). Reine Logik: Zustand rein, neuer Zustand und Aktion raus. */
export function autoDone(state: AutoState | undefined, input: AutoDoneInput): { state: AutoState; action: AutoAction } {
  const known = (): string[] => input.requests.map((r) => r.requestId);
  if (state === undefined || state.claudeId !== input.claudeId) {
    return {
      state: { phase: "watch", claudeId: input.claudeId, baseline: input.contextTokens, knownRequests: known(), blockAtStart: input.handoffBlock },
      action: none,
    };
  }
  switch (state.phase) {
    case "closing":
    case "off":
      return { state, action: none };
    case "watch": {
      const tokens = input.contextTokens;
      // Ohne Zahl (Sitzungsdatei zu alt) weiß niemand, ob die Schwelle erreicht war: nichts nachführen, sonst ginge eine
      // eigene Übergabe über der Schwelle im Schnappschuss unter und der Auto-Text käme zusätzlich.
      if (tokens === null) return { state, action: none };
      if (tokens < input.threshold) {
        // Unter der Schwelle nachführen: eine Übergabe vor dem Füllstand zählt nicht als „selbst übergeben“.
        const next: AutoState = { ...state, baseline: state.baseline ?? tokens, knownRequests: known(), blockAtStart: input.handoffBlock };
        return { state: next, action: none };
      }
      const own = input.requests.some((r) => !state.knownRequests.includes(r.requestId))
        || (input.handoffBlock !== null && input.handoffBlock !== state.blockAtStart);
      if (own) return { state: { phase: "off", claudeId: state.claudeId }, action: none };
      if (state.baseline === null) {
        return { state: { ...state, baseline: tokens }, action: none };
      }
      if (input.enabled && input.firedFor !== input.claudeId && tokens - state.baseline >= AUTO_HANDOFF_MIN_GROWTH && input.inputClean && !input.questionOpen) {
        return {
          state: { phase: "sent", claudeId: state.claudeId, knownRequests: state.knownRequests, requestId: null, donesSince: 0 },
          action: { kind: "trigger" },
        };
      }
      return { state, action: none };
    }
    case "sent": {
      const donesSince = state.donesSince + 1;
      // Ein zweites handoff_begin derselben Übergabe kann einen liegengebliebenen ersten Eintrag hinterlassen: bestätigte
      // Einträge zuerst, sonst der gemerkte, sonst der erste neue.
      const fresh = input.requests.filter((r) => !state.knownRequests.includes(r.requestId));
      const entry = fresh.find((r) => r.status === "confirmed")
        ?? fresh.find((r) => r.requestId === state.requestId)
        ?? fresh[0];
      if (entry === undefined) {
        return { state: { phase: "off", claudeId: state.claudeId }, action: { kind: "failed", reason: "no-entry" } };
      }
      if (entry.status === "confirmed") {
        return { state: { phase: "closing", claudeId: state.claudeId }, action: { kind: "start-close", requestId: entry.requestId } };
      }
      if (donesSince >= 2) {
        return { state: { phase: "off", claudeId: state.claudeId }, action: { kind: "failed", reason: "unconfirmed" } };
      }
      return { state: { ...state, requestId: entry.requestId, donesSince }, action: none };
    }
  }
}

/** Fertig-Signale derselben Sitzung innerhalb von DONE_DEDUPE_MS zählen einmal. */
export class DoneDedupe {
  private readonly last = new Map<string, number>();
  accept(sessionId: string, nowMs: number): boolean {
    const before = this.last.get(sessionId);
    if (before !== undefined && nowMs - before < DONE_DEDUPE_MS) return false;
    this.last.set(sessionId, nowMs);
    return true;
  }
}
