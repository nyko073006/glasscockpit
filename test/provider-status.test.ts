import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { claudeStatus, contextLevel, emptyStatus } from "../src/core/provider-status";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import { parseUsageSnapshot } from "../src/core/usage";
import { readClaudeStatus } from "../src/host/provider-status";
import * as files from "../src/host/usage-fs";

const nowMs = 1_800_000_000_000;
const now = nowMs / 1000;
const id = "90ef2efe-1234-4abc-8def-0123456789ab";
const file = {
  sessionId: id, writtenAt: now, contextTokens: 150000,
  usedPercentage: 75, model: "Opus", effort: "xhigh",
};
const snapshot = JSON.stringify({
  written_at: now,
  rate_limits: {
    five_hour: { used_percentage: 0, resets_at: now + 3600 },
    seven_day: { used_percentage: 63, resets_at: now + 86400 },
  },
});
const usage = parseUsageSnapshot(snapshot);

describe("Claude-Status", () => {
  it("übernimmt nur den Kontext der eigenen Unterhaltung", () => {
    const status = claudeStatus(id, file, usage, nowMs);
    expect(status).toMatchObject({ tokens: 150000, contextPercent: 75, effort: "xhigh" });
    expect(status.windows.map(w => [w.minutes, w.percent])).toEqual([[300, 0], [10080, 63]]);
    expect(contextLevel(status, DEFAULT_SETTINGS, nowMs)).toBe("warn");
    expect(contextLevel({ ...status, tokens: 175000 }, DEFAULT_SETTINGS, nowMs)).toBe("handoff");
    expect(claudeStatus(null, file, usage, nowMs).tokens).toBeNull();
    expect(claudeStatus(id, { ...file, sessionId: "fremd" }, usage, nowMs).model).toBeNull();
    expect(contextLevel({ ...status, observedAt: now - 121 }, DEFAULT_SETTINGS, nowMs)).toBe("unknown");
  });

  it("lässt fehlende Messwerte leer und erkennt echte Nullwerte", () => {
    expect(claudeStatus(id, null, null, nowMs)).toEqual({
      conversationId: id, model: null, effort: null, tokens: null, contextPercent: null,
      observedAt: null, windows: [], planType: null, targets: null, limitState: "missing",
    });
    const status = claudeStatus(id, { ...file, contextTokens: 0, usedPercentage: 0, effort: undefined }, null, nowMs);
    expect(status).toMatchObject({ tokens: 0, contextPercent: 0, effort: null, observedAt: now });
    expect(contextLevel(status, DEFAULT_SETTINGS, nowMs)).toBe("normal");
  });

  it("beachtet die aktuellen Schwellen und die Zeitgrenzen auf die Millisekunde", () => {
    const settings = { contextWarn: 160000, contextHandoff: 180000 };
    const status = { ...emptyStatus(id), tokens: 175000, observedAt: now };
    const level = (offset: number) => contextLevel(status, settings, nowMs + offset);
    expect(level(120000)).toBe("warn");
    expect(level(120001)).toBe("unknown");
    expect(level(-60000)).toBe("warn");
    expect(level(-60001)).toBe("unknown");
    expect(contextLevel({ ...status, tokens: 159999 }, settings, nowMs)).toBe("normal");
    expect(contextLevel({ ...status, tokens: null }, settings, nowMs)).toBe("unknown");
    expect(contextLevel({ ...status, observedAt: null }, settings, nowMs)).toBe("unknown");
  });

  it("erhält den alten Zeitstempel ohne Warnung und verwirft ungültige Zukunftswerte", () => {
    const old = claudeStatus(id, { ...file, writtenAt: now - 121 }, usage, nowMs);
    expect(old).toMatchObject({ observedAt: now - 121, tokens: 150000, limitState: "available" });
    expect(contextLevel(old, DEFAULT_SETTINGS, nowMs)).toBe("unknown");
    expect(claudeStatus(id, { ...file, writtenAt: now + 61 }, usage, nowMs))
      .toEqual(claudeStatus(id, null, usage, nowMs));
  });

  it("liefert Kontolimits unabhängig von der Sitzung und nur bis zum Reset", () => {
    const status = claudeStatus(null, file, usage, nowMs);
    expect(status).toEqual({
      ...emptyStatus(null), limitState: "available",
      windows: [
        { minutes: 300, percent: 0, resetsAt: now + 3600, observedAt: null },
        { minutes: 10080, percent: 63, resetsAt: now + 86400, observedAt: null },
      ],
    });
    expect(claudeStatus(id, null, usage, nowMs + 3600_000).windows).toEqual([status.windows[1]]);
    expect(claudeStatus(id, null, usage, nowMs + 86400_000)).toEqual({
      ...emptyStatus(id), resetMinutes: [300, 10080],
    });
  });

  it("übernimmt die Beobachtungszeit der Woche nach Wegfall des 5h-Fensters", () => {
    const limits = { writtenAt: now, windows: {
      five_hour: { usedPercentage: 98, resetsAt: now - 90 },
      seven_day: { usedPercentage: 62.6, resetsAt: now + 86400, observedAt: now - 30 },
    } };
    expect(claudeStatus(id, null, limits, nowMs).windows).toEqual([
      { minutes: 10080, percent: 63, resetsAt: now + 86400, observedAt: now - 30 },
    ]);
  });
});

describe("readClaudeStatus", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  const session = JSON.stringify({
    session_id: id, written_at: now, context_tokens: 150000, used_percentage: 75, model: "Opus", effort: "xhigh",
  });

  it("liest nur die UUID-Datei und bei null keinerlei Usage", async () => {
    const read = vi.spyOn(files, "readOptionalTextFile").mockResolvedValue({ kind: "ok", text: session });
    const limits = vi.spyOn(files, "readSnapshotFile").mockResolvedValue({ kind: "ok", text: snapshot });
    const status = await readClaudeStatus(id, "sessions", null, nowMs);
    expect(read).toHaveBeenCalledExactlyOnceWith(join("sessions", id + ".json"));
    expect(limits).not.toHaveBeenCalled();
    expect(status).toMatchObject({ model: "Opus", effort: "xhigh", tokens: 150000, windows: [] });
  });

  it("ignoriert einen abweichenden Dateiinhalt und liest Limits auch ohne gültige UUID", async () => {
    const other = "11111111-2222-4333-8444-555555555555";
    const read = vi.spyOn(files, "readOptionalTextFile").mockResolvedValue({ kind: "ok", text: session });
    const limits = vi.spyOn(files, "readSnapshotFile").mockResolvedValue({ kind: "ok", text: snapshot });
    for (const key of [other, null, "../" + id]) {
      const status = await readClaudeStatus(key, "sessions", "usage.json", nowMs);
      expect(status).toMatchObject({ tokens: null, model: null, effort: null, limitState: "available" });
      expect(status.windows).toHaveLength(2);
    }
    expect(read).toHaveBeenCalledExactlyOnceWith(join("sessions", other + ".json"));
    expect(limits).toHaveBeenCalledWith("usage.json");
  });

  it("unterscheidet fehlende Dateien von Lesefehlern, die Sitzung bleibt unabhängig", async () => {
    const read = vi.spyOn(files, "readOptionalTextFile").mockResolvedValue({ kind: "missing" });
    const limits = vi.spyOn(files, "readSnapshotFile").mockResolvedValue({ kind: "missing" });
    expect(await readClaudeStatus(id, "sessions", "usage.json", nowMs)).toEqual(emptyStatus(id));
    read.mockResolvedValue({ kind: "ok", text: session });
    limits.mockResolvedValue({ kind: "error", message: "Lesefehler" });
    expect(await readClaudeStatus(id, "sessions", "usage.json", nowMs))
      .toMatchObject({ model: "Opus", windows: [], limitState: "error" });
  });
});

it("teilt einen laufenden Abruf derselben Sitzung zwischen Splits und verwirft ihn nach forget", async () => {
  const { ProviderStatusSource } = await import("../src/host/provider-status");
  const record = { id, kind: "claude" as const, name: "Tab", cwd: "/test", createdAt: "" };
  const read = vi.spyOn(files, "readOptionalTextFile").mockResolvedValue({ kind: "missing" });
  try {
    const source = new ProviderStatusSource({ sessionDir: "sessions", usagePath: null, codexRoot: "codex", record: () => record });
    const first = source.read(record, nowMs);
    const second = source.read(record, nowMs);
    expect(read).toHaveBeenCalledOnce();
    source.forget(record);
    expect(await first).toEqual(emptyStatus(null));
    expect(await second).toEqual(emptyStatus(null));
    expect(await source.read(record, nowMs)).toEqual(emptyStatus(id));
    expect(read).toHaveBeenCalledTimes(2);
    source.dispose();
  } finally { read.mockRestore(); }
});

it("entwertet erst beim letzten Split den alten Abruf auch beim Neuverbinden derselben UUID", async () => {
  const { ProviderStatusSource } = await import("../src/host/provider-status");
  const record = { id, kind: "claude" as const, name: "Tab", cwd: "/test", createdAt: "" };
  const read = vi.spyOn(files, "readOptionalTextFile").mockResolvedValue({ kind: "missing" });
  try {
    const source = new ProviderStatusSource({ sessionDir: "sessions", usagePath: null, codexRoot: "codex", record: () => record });
    const first = source.retain(record);
    const second = source.retain(record);
    const pending = source.read(record, nowMs);
    first();
    const split = source.read(record, nowMs);
    expect(read).toHaveBeenCalledOnce();
    second();
    const release = source.retain(record);
    const fresh = source.read(record, nowMs);
    expect(read).toHaveBeenCalledTimes(2);
    expect(await pending).toEqual(emptyStatus(null));
    expect(await split).toEqual(emptyStatus(null));
    expect(await fresh).toEqual(emptyStatus(id));
    release();
    source.dispose();
  } finally { read.mockRestore(); }
});
