import { STATUSLINE_VERSION } from "./constants";
import { contextLevel as gaugeLevel } from "./gauges";
import { isStale, type SessionFile } from "./session-file";
import type { ActivitySignal } from "./session-activity";
import type { CockpitSettings } from "./settings";
import type { Texts } from "./texts/en";
import { dropDeadFiveHour, OBS_SLACK_SEC, usageView, type UsageSnapshot } from "./usage";

/** Reset und Beobachtung in Unix-Sekunden. */
export interface LimitWindow {
  minutes: number;
  percent: number;
  resetsAt: number;
  observedAt: number | null;
}

export interface ProviderStatus {
  conversationId: string | null;
  model: string | null;
  effort: string | null;
  tokens: number | null;
  contextPercent: number | null;
  /** Zeitpunkt der Kontextmessung in Unix-Sekunden. */
  observedAt: number | null;
  windows: LimitWindow[];
  outdatedScript?: boolean;
  signal?: ActivitySignal;
  noFiveHour?: boolean;
  resetMinutes?: number[];
  planType: string | null;
  targets: string[] | null;
  limitState: "available" | "missing" | "unreported" | "error";
}

export function emptyStatus(id: string | null): ProviderStatus {
  return {
    conversationId: id, model: null, effort: null, tokens: null, contextPercent: null,
    observedAt: null, windows: [], planType: null, targets: null, limitState: "missing",
  };
}

const CONTEXT_MAX_AGE_MS = 120_000;

/** Wie im Statusskript sind bis zu 60 Sekunden Uhrabweichung zulässig. */
export function validObservation(at: number | null | undefined, nowMs: number): at is number {
  return at != null && at > 0 && at * 1000 <= nowMs + OBS_SLACK_SEC * 1000;
}

export function claudeStatus(
  id: string | null, session: SessionFile | null, usage: UsageSnapshot | null, nowMs: number,
): ProviderStatus {
  const status = emptyStatus(id);
  if (session && session.sessionId === id && validObservation(session.writtenAt, nowMs)) {
    status.model = session.model;
    status.effort = session.effort ?? null;
    status.tokens = session.contextTokens;
    status.contextPercent = session.usedPercentage;
    status.observedAt = session.writtenAt;
  }

  // Limits gehören zum Konto. Die Schreibzeit der Datei ist keine Fensterbeobachtung.
  if (usage) {
    const { snapshot, noFiveHour } = dropDeadFiveHour(usage, nowMs);
    if (noFiveHour) status.noFiveHour = true;
    for (const { key, percent } of usageView(snapshot, nowMs).rows) {
      const window = snapshot.windows[key];
      if (!window) continue;
      const minutes = key === "five_hour" ? 300 : 10080;
      if (percent === null) {
        (status.resetMinutes ??= []).push(minutes);
        continue;
      }
      status.windows.push({
        minutes,
        percent,
        resetsAt: window.resetsAt,
        observedAt: validObservation(window.observedAt, nowMs) ? window.observedAt : null,
      });
    }
    if (status.windows.length > 0) status.limitState = "available";
  }
  return status;
}

export function contextLevel(
  status: ProviderStatus, settings: Pick<CockpitSettings, "contextWarn" | "contextHandoff">, nowMs: number,
): "unknown" | "normal" | "warn" | "handoff" {
  const { tokens, observedAt } = status;
  if (tokens === null || !validObservation(observedAt, nowMs) || isStale(observedAt, nowMs, CONTEXT_MAX_AGE_MS)) {
    return "unknown";
  }
  switch (gaugeLevel(tokens, settings.contextWarn, settings.contextHandoff)) {
    case "green": return "normal";
    case "yellow": return "warn";
    case "red": return "handoff";
  }
}

export function limitDuration(minutes: number, t: Texts): string {
  if (minutes % 1440 === 0) return t["cockpit.daysShort"](String(minutes / 1440));
  return minutes % 60 === 0 ? t["footer.hours"](minutes / 60) : t["usage.minutes"](minutes);
}

/** Nur die Kennung oder die charakteristischen Kommentarzeilen vor Version 1 zählen. */
export function statuslineVersion(script: string): number | null {
  const match = /^GLASSCOCKPIT_STATUSLINE_VERSION=(\d+)[ \t]*\r?$/m.exec(script);
  if (match) return Number(match[1]);
  return /^# (?:Claude Code Statusline \(Glasscockpit[),]|Schnappschuss der Limits fuer die Usage-Karte im Glasscockpit\b)/m.test(script)
    ? 0 : null;
}

export function outdatedStatusline(script: string): boolean {
  const version = statuslineVersion(script);
  return version !== null && version < STATUSLINE_VERSION;
}
