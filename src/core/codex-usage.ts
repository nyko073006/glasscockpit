import { validObservation, type LimitWindow, type ProviderStatus } from "./provider-status";

const object = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const count = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const label = (v: unknown) => typeof v === "string" && /^[A-Za-z0-9_.-]{1,128}$/.test(v) ? v : null;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function limit(value: unknown, observedAt: number): LimitWindow | null {
  if (!object(value)) return null;
  const { window_minutes: minutes, used_percent: percent, resets_at: resetsAt } = value;
  if (!count(minutes) || minutes === 0 || !count(resetsAt) || resetsAt === 0 ||
      typeof percent !== "number" || !Number.isFinite(percent) || percent < 0 || percent > 100) return null;
  return { minutes, percent, resetsAt, observedAt };
}

export function applyCodexEvent(previous: ProviderStatus, event: unknown): ProviderStatus {
  if (!object(event) || !object(event.payload)) return previous;
  const p = event.payload;
  if (event.type === "turn_context") {
    const model = label(p.model);
    return model ? { ...previous, model, effort: label(p.effort) } : previous;
  }
  if (event.type !== "event_msg" || p.type !== "token_count") return previous;
  if (typeof event.timestamp !== "string" || !ISO_TIME.test(event.timestamp)) return previous;
  const observedAt = Date.parse(event.timestamp) / 1000;
  if (!Number.isFinite(observedAt) || observedAt <= 0) return previous;

  // Kontext und Kontolimits können unabhängig voneinander eintreffen.
  const status = { ...previous };
  if (object(p.info) && object(p.info.last_token_usage)) {
    const tokens = p.info.last_token_usage.input_tokens;
    const size = p.info.model_context_window;
    if (count(tokens)) {
      status.tokens = tokens;
      status.contextPercent = count(size) && size > 0 ? tokens / size * 100 : null;
      status.observedAt = observedAt;
    }
  }
  if (object(p.rate_limits)) {
    const { primary, secondary, plan_type } = p.rate_limits;
    const raw = [primary, secondary];
    const windows = raw.map(w => limit(w, observedAt)).filter(w => w !== null);
    if (windows.length > 0) {
      // Ein defektes Teilfenster widerruft keinen Messwert. Bei einem vollständigen
      // Stand (auch mit nur einem Fenster) entfällt dagegen der gesamte alte Satz.
      if (windows.length < raw.filter(w => w != null).length) {
        windows.push(...previous.windows.filter(old => !windows.some(w => w.minutes === old.minutes)));
      }
      status.windows = windows;
      status.limitState = "available";
      status.planType = label(plan_type);
    }
  }
  return status;
}

/** Die Uhr der View verändert den eingelesenen Stand nicht. */
export function codexStatusAt(status: ProviderStatus, nowMs: number): ProviderStatus {
  const windows = status.windows.filter(w => w.resetsAt * 1000 > nowMs && validObservation(w.observedAt, nowMs));
  const result = { ...status, windows };
  if (!windows.length) result.limitState = "missing";
  if (!validObservation(status.observedAt, nowMs)) {
    result.tokens = result.contextPercent = result.observedAt = null;
  }
  return result;
}
