import { expect, it } from "vitest";
import { applyCodexEvent } from "../src/core/codex-usage";
import { emptyStatus } from "../src/core/provider-status";

const id = "00335600-1111-2222-3333-0123456789ab";
const timestamp = new Date(1800000000000).toISOString();

function event(input: number, total: number, window = 258400) {
  const primary = { window_minutes: 10080, used_percent: 42, resets_at: 1800086400 };
  return {
    timestamp, type: "event_msg",
    payload: {
      type: "token_count",
      info: {
        last_token_usage: { input_tokens: input, total_tokens: input + 99 },
        total_token_usage: { total_tokens: total },
        model_context_window: window,
      },
      rate_limits: {
        plan_type: "plus", primary,
        secondary: { window_minutes: 300, used_percent: 0, resets_at: 1800003600 } as typeof primary | null,
      },
    },
  };
}

it("misst die letzte Eingabe und übernimmt die tatsächlichen Fenster", () => {
  const result = applyCodexEvent(emptyStatus(id), event(25840, 71667));
  expect(result.tokens).toBe(25840);
  expect(result.contextPercent).toBe(10);
  expect(result.contextPercent).not.toBeCloseTo(71667 / 258400 * 100);
  expect(result.planType).toBe("plus");
  expect(result.windows.map(w => [w.minutes, w.percent, w.resetsAt]))
    .toEqual([[10080, 42, 1800086400], [300, 0, 1800003600]]);
  expect(result).toMatchObject({ conversationId: id, observedAt: 1800000000, limitState: "available" });
  expect(result.windows.map(w => w.observedAt)).toEqual([1800000000, 1800000000]);
});

it("verträgt ein einzelnes Wochenfenster und fehlenden Kontext", () => {
  const e = event(25840, 71667, 0);
  e.payload.rate_limits.secondary = null;
  const result = applyCodexEvent(emptyStatus(id), e);
  expect(result.windows.map(w => w.minutes)).toEqual([10080]);
  expect(result.contextPercent).toBeNull();
  expect(result.tokens).toBe(25840);
});

it("Unvollständiges Ereignis übernimmt keine kumulierten Tokens", () => {
  const e = event(25840, 71667);
  const partial = { timestamp, type: e.type, payload: {
    type: "token_count", info: { total_token_usage: e.payload.info.total_token_usage },
    rate_limits: { primary: { used_percent: 87 } },
  } };
  expect(applyCodexEvent(emptyStatus(id), partial)).toEqual(emptyStatus(id));
  const previous = applyCodexEvent(emptyStatus(id), e);
  expect(applyCodexEvent(previous, partial)).toEqual(previous);
  expect(previous.tokens).toBe(25840);
  const next = event(0, 90000, 512000);
  next.payload.rate_limits.secondary = null;
  const result = applyCodexEvent(previous, next);
  expect(result).toMatchObject({ tokens: 0, contextPercent: 0 });
  expect(result.windows).toEqual([previous.windows[0]]);
  expect(previous.windows).toHaveLength(2);
});

it("prüft die Fenster einzeln und lässt bei defekten Messfeldern den letzten Stand stehen", () => {
  const e = event(1000, 71667, 8000);
  e.payload.rate_limits.primary.used_percent = NaN;
  const result = applyCodexEvent(emptyStatus(id), e);
  expect(result.windows.map(w => w.minutes)).toEqual([300]);
  expect(result.contextPercent).toBe(12.5);
  const next = event(-1, 90000);
  next.payload.rate_limits.secondary = null;
  next.payload.rate_limits.primary.window_minutes = 0;
  expect(applyCodexEvent(result, next)).toEqual(result);
  expect(applyCodexEvent(result, { ...e, timestamp: "ungültig" })).toEqual(result);
  expect(applyCodexEvent(result, { ...event(1, 2), timestamp: "1" })).toEqual(result);
});

it("hält Kontext- und Limitzeit getrennt und liest nur Messereignisse", () => {
  const e = event(25840, 71667);
  const previous = applyCodexEvent(emptyStatus(id), e);
  const later = new Date(1800000010000).toISOString();
  const result = applyCodexEvent(previous, { timestamp: later, type: e.type, payload: {
    type: "token_count", info: { last_token_usage: { input_tokens: 90 } }, rate_limits: null,
  } });
  expect(result).toEqual({ ...previous, tokens: 90, observedAt: 1800000010, contextPercent: null });
  expect(result.windows[0].observedAt).toBe(1800000000);
  for (const other of [null, [], { ...e, type: "response_item" }, { ...e, payload: { ...e.payload, type: "message" } }]) {
    expect(applyCodexEvent(result, other)).toEqual(result);
  }
});

it("übernimmt eigenständige Limits und erhält ein nur teilweise gemeldetes Fenster", () => {
  const e = event(25840, 71667);
  const previous = applyCodexEvent(emptyStatus(id), e);
  const update = { ...e, payload: { type: "token_count", info: null, rate_limits: {
    primary: { ...e.payload.rate_limits.primary, used_percent: 49 }, secondary: { used_percent: 10 },
  } } };
  const result = applyCodexEvent(previous, update);
  expect(result.windows.map(w => w.percent)).toEqual([49, 0]);
  expect(result.tokens).toBe(25840);
});

it("Neue Modellstufe ohne Effort löscht den alten Effort", () => {
  const turn = { timestamp, type: "turn_context", payload: { model: "test-1.0", effort: "high", extra: "ignorieren" } };
  const status = applyCodexEvent(emptyStatus(id), turn);
  expect(status).toEqual({ ...emptyStatus(id), model: "test-1.0", effort: "high" });
  expect(applyCodexEvent(status, { ...turn, payload: { model: "test-2", reasoning_effort: "low" } }))
    .toEqual({ ...emptyStatus(id), model: "test-2", effort: null });
  expect(applyCodexEvent(status, { ...turn, payload: { model: "test-2", effort: "x\ny" } }).effort).toBeNull();
  expect(applyCodexEvent(status, { ...turn, type: "message" })).toEqual(status);
});
