import { appendFile, mkdir, mkdtemp, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CODEX_SEARCH_RETRY_MS } from "../src/core/constants";
import * as parser from "../src/core/codex-usage";
import { emptyStatus } from "../src/core/provider-status";
import type { SessionRecord } from "../src/core/session-model";
import { CodexUsageReader } from "../src/host/codex-usage";
import { ProviderStatusSource } from "../src/host/provider-status";
import { ON_WINDOWS } from "./helpers/platform";

const a = "00335600-1111-2222-3333-0123456789ab";
const b = "00335600-1111-2222-3333-0123456789ac";
const now = 1800000000000;
const timestamp = new Date(now).toISOString();
function event(input: number, total: number) {
  return {
    timestamp, type: "event_msg", payload: {
      type: "token_count",
      info: {
        last_token_usage: { input_tokens: input, total_tokens: input + 99 },
        total_token_usage: { total_tokens: total }, model_context_window: 258400,
      },
      rate_limits: { primary: { window_minutes: 10080, used_percent: input / 1000, resets_at: 1800086400 }, secondary: null },
    },
  };
}

const line = (e: unknown) => JSON.stringify(e) + "\n";
let root: string, dir: string, pathA: string, pathB: string, reader: CodexUsageReader;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "codex-usage-"));
  dir = join(root, "2026", "12", "15");
  await mkdir(dir, { recursive: true });
  pathA = join(dir, `rollout-2026-12-15T12-00-00-${a}.jsonl`);
  pathB = join(dir, `rollout-2026-12-15T12-00-00-${b}.jsonl`);
  await writeFile(pathA, line(event(25840, 71667)));
  await writeFile(pathB, line(event(51680, 90000)));
  reader = new CodexUsageReader(root);
});
afterEach(async () => {
  vi.restoreAllMocks();
  reader.dispose();
  await rm(root, { recursive: true, force: true });
});

it("verwechselt zwei Tabs desselben Ordners nicht", async () => {
  expect((await reader.read(null)).tokens).toBeNull();
  expect((await reader.read(a)).tokens).toBe(25840);
  expect((await reader.read(b)).tokens).toBe(51680);
  reader.forget(a);
  expect((await reader.read(b)).conversationId).toBe(b);
  expect((await reader.read("keine-uuid")).windows).toEqual([]);
});

it("übernimmt erst vollständige Zeilen und erkennt Dateiaustausch", async () => {
  const bytes = Buffer.from(line({ ...event(51680, 90000), extra: "ä" }));
  const split = bytes.indexOf("ä") + 1;
  const firstPart = bytes.subarray(0, split), secondPart = bytes.subarray(split);
  const replacement = join(root, "ersatz");
  await writeFile(replacement, line({ ...event(12920, 80000), extra: "x".repeat(bytes.length * 3) }));
  expect((await reader.read(a)).tokens).toBe(25840);
  await appendFile(pathA, firstPart);
  expect((await reader.read(a)).tokens).toBe(25840);
  await appendFile(pathA, secondPart);
  expect((await reader.read(a)).tokens).toBe(51680);
  await rename(replacement, pathA);
  expect((await reader.read(a)).tokens).toBe(12920);
  await writeFile(pathA, "{}\n");
  expect(await reader.read(a)).toEqual(emptyStatus(a));
});

it("liest nach der ersten Messung nur angehängte Bytes und behält keine alten Fragmente nach Kürzung", async () => {
  const parse = vi.spyOn(parser, "applyCodexEvent");
  await appendFile(pathA, "defekt\n" + line(event(1, 5)).slice(0, -1));
  expect((await reader.read(a)).tokens).toBe(25840);
  await appendFile(pathA, "\n");
  expect((await reader.read(a)).tokens).toBe(1);
  expect(parse).toHaveBeenCalledTimes(2);
  await appendFile(pathA, "{");
  await reader.read(a);
  await writeFile(pathA, line(event(7, 9)));
  expect((await reader.read(a)).tokens).toBe(7);
});

it("liefert bei zwei passenden Dateien keine Zuordnung", async () => {
  await writeFile(join(root, `rollout-zweit-${a}.jsonl`), line(event(10, 90)));
  expect(await reader.read(a)).toEqual(emptyStatus(a));
});

it("sucht nach Fehltreffern erst nach 15 Sekunden erneut und verlangt exakte Dateinamen", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  await rename(pathA, join(dir, `rollout-x${a}.jsonl`));
  await writeFile(pathA + ".alt", line(event(4, 8)));
  expect(await reader.read(a)).toEqual(emptyStatus(a));
  await writeFile(pathA, line(event(7, 8)));
  clock.mockReturnValue(now + 14999);
  expect(await reader.read(a)).toEqual(emptyStatus(a));
  clock.mockReturnValue(now + CODEX_SEARCH_RETRY_MS);
  expect((await reader.read(a)).tokens).toBe(7);
});

it.skipIf(ON_WINDOWS)("folgt weder Datei- noch Verzeichnislinks, auch bei bekanntem Pfad", async () => {
  expect((await reader.read(b)).tokens).toBe(51680);
  expect((await reader.read(a)).tokens).toBe(25840);
  await rm(pathA);
  await symlink(pathB, pathA);
  expect(await reader.read(a)).toEqual(emptyStatus(a));
  await rename(dir, join(root, "original"));
  await symlink(join(root, "original"), dir);
  expect(await reader.read(b)).toEqual(emptyStatus(b));
  const linked = new CodexUsageReader(dir);
  expect(await linked.read(b)).toEqual(emptyStatus(b));
  linked.dispose();
  reader.forget(b);
  expect((await reader.read(b)).tokens).toBe(51680);
});

it("bündelt gleichzeitige Abrufe und entwertet laufende Generationen", async () => {
  const first = reader.read(a);
  expect(reader.read(a)).toBe(first);
  reader.forget(a);
  const second = reader.read(a);
  expect(await first).toEqual(emptyStatus(a));
  expect((await second).tokens).toBe(25840);
  const last = reader.read(b);
  reader.dispose();
  expect(await last).toEqual(emptyStatus(b));
  expect(await reader.read(a)).toEqual(emptyStatus(a));
});

it("trennt Codex-, Claude- und Shell-Status und blendet abgelaufene Limits aus", async () => {
  const record: SessionRecord = { id: b, name: "Tab", cwd: dir, kind: "codex", codexSessionId: a, createdAt: timestamp };
  const source = new ProviderStatusSource({ sessionDir: dir, usagePath: null, codexRoot: root, record: () => record });
  await writeFile(join(dir, b + ".json"), JSON.stringify({
    session_id: b, written_at: now / 1000, context_tokens: 321, used_percentage: 3, model: "Test",
  }));
  expect((await source.read(record, now)).windows.map(w => w.percent)).toEqual([25.84]);
  expect((await source.read(record, now - 60001)).tokens).toBeNull();
  expect((await source.read(record, now - 60000)).tokens).toBe(25840);
  expect((await source.read(record, now + 86400000)).windows).toEqual([]);
  record.kind = "claude";
  expect((await source.read(record, now)).tokens).toBe(321);
  record.kind = "shell";
  expect(await source.read(record, now)).toEqual(emptyStatus(null));
  source.dispose();
});
