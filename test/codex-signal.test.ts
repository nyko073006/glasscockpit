import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { emptyStatus } from "../src/core/provider-status";
import type { SessionRecord } from "../src/core/session-model";
import { CodexUsageReader } from "../src/host/codex-usage";
import { ProviderStatusSource } from "../src/host/provider-status";
import { codexHookArgs, CODEX_SIGNAL_PATH } from "../src/core/codex-signal";
import { CodexSignalFile } from "../src/host/codex-signal-file";
import { ON_WINDOWS } from "./helpers/platform";

const ID = "00335600-1111-2222-3333-0123456789ab";
const NEXT = "00335600-1111-2222-3333-0123456789ac";

function withFiles(run: (first: CodexSignalFile, second: CodexSignalFile) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "cockpit 'ä-"));
  const file = CodexSignalFile.create(dir, dir);
  const other = CodexSignalFile.create(dir, dir);
  try {
    expect(file).not.toBeNull();
    expect(other).not.toBeNull();
    if (file && other) run(file, other);
  } finally {
    file?.close();
    other?.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

function hook(event: string, file: CodexSignalFile, id = ID, extra = {}): void {
  const arg = codexHookArgs().find(arg => arg.startsWith(`hooks.${event}=`));
  const quoted = arg?.match(/command=("(?:[^"\\]|\\.)*")/s)?.[1];
  if (!quoted) throw new Error("Hook-Befehl fehlt");
  const result = spawnSync("/bin/sh", ["-c", JSON.parse(quoted)], {
    input: JSON.stringify({
      hook_event_name: event, session_id: id, cwd: file.env.GLASSCOCKPIT_CODEX_CWD,
      transcript_path: `/probe/rollout-${id}.jsonl`, source: "startup", ...extra,
    }),
    encoding: "utf8", env: file.env,
  });
  expect(result.status, result.stderr).toBe(0);
  expect(result.stderr).toBe("");
  expect(result.stdout).toBe("");
}

describe.skipIf(ON_WINDOWS)("Codex-Signaldatei", () => {
  it("isoliert PTYs, wechselt die UUID und lässt verspätete Aktivität der alten Sitzung aus", () => {
    withFiles((first, second) => {
      hook("Stop", first);
      hook("SessionStart", first);
      hook("SessionStart", second, NEXT, { source: "resume" });
      hook("UserPromptSubmit", first);
      hook("Stop", first);
      hook("SessionStart", first, NEXT);
      hook("Stop", first, ID);
      hook("PermissionRequest", first, NEXT);
      expect(first.read()).toEqual([
        { kind: "session", id: ID }, { kind: "activity", signal: "busy" }, { kind: "activity", signal: "done" },
        { kind: "session", id: NEXT }, { kind: "activity", signal: "question" },
      ]);
      expect(second.read()).toEqual([{ kind: "session", id: NEXT }]);
      expect(first.read()).toEqual([]);
    });
  });

  it("filtert interne oder fremde Starts und meldet Rückfragen erst beim passenden Werkzeug", () => {
    withFiles(file => {
      hook("SessionStart", file, NEXT, { transcript_path: null });
      hook("SessionStart", file, NEXT, { source: "compact" });
      hook("SessionStart", file, NEXT, { cwd: "/fremd" });
      hook("SessionStart", file, NEXT, { transcript_path: `/probe/rollout-${ID}.jsonl` });
      hook("SessionStart", file);
      hook("PreToolUse", file, ID, { tool_name: "Bash" });
      hook("PreToolUse", file, ID, { tool_name: "request_user_input", tool_use_id: "call_1", tool_input: { content: "synthetisch" } });
      hook("PostToolUse", file, ID, { tool_name: "request_user_input", tool_use_id: "call_1" });
      hook("Interrupt", file);
      expect(file.read()).toEqual([
        { kind: "session", id: ID }, { kind: "activity", signal: "question" },
        { kind: "activity", signal: "busy" }, { kind: "idle" },
      ]);
    });
  });

  it("lässt eine offene Frage bei einem fremden Werkzeugende stehen", () => {
    withFiles(file => {
      hook("SessionStart", file);
      hook("PermissionRequest", file, ID, { tool_name: "Bash", tool_input: { command: "true" } });
      hook("PreToolUse", file, ID, { tool_name: "request_user_input", tool_use_id: "call_1" });
      hook("PostToolUse", file, ID, { tool_name: "Bash", tool_input: { command: "false" } });
      hook("PostToolUse", file, ID, { tool_name: "request_user_input", tool_use_id: "call_1" });
      expect(file.read()).toEqual([{ kind: "session", id: ID }, { kind: "activity", signal: "question" }]);
      hook("PostToolUse", file, ID, { tool_name: "Bash", tool_input: { command: "true" } });
      expect(file.read()).toEqual([{ kind: "activity", signal: "busy" }]);
    });
  });

  it("wartet auf vollständige Zeilen und löscht die eigene Datei beim Schließen", () => {
    withFiles(file => {
      const path = file.env[CODEX_SIGNAL_PATH];
      appendFileSync(path, `${ID}\tcockpit:session:${ID}`);
      expect(file.read()).toEqual([]);
      appendFileSync(path, `\n${"x".repeat(9000)}\n${ID}\tcockpit:done\n`);
      expect(file.read()).toEqual([{ kind: "session", id: ID }]);
      expect(file.read()).toEqual([{ kind: "activity", signal: "done" }]);
      file.close();
      expect(existsSync(path)).toBe(false);
      expect(file.read()).toEqual([]);
    });
  });
});

it("verwirft verspätete Messungen nach SessionStart, /new und Entfernen der UUID je Tab", async () => {
  const tab = (id: string, codexSessionId?: string): SessionRecord =>
    ({ id, kind: "codex", name: id, cwd: "gleich", createdAt: "", codexSessionId });
  const first = tab("eins", ID), other = tab("zwei", NEXT);
  let current = first;
  const source = new ProviderStatusSource({
    sessionDir: "", usagePath: null, codexRoot: "",
    record: id => id === first.id ? current : other,
  });
  const read = vi.spyOn(CodexUsageReader.prototype, "read").mockImplementation(async id =>
    ({ ...emptyStatus(id), observedAt: 1, tokens: id === ID ? 25840 : 51680 }));
  try {
    const pending = source.read(first, 0);
    const parallel = source.read(other, 0);
    source.forget(first);
    current = tab("eins", NEXT);
    expect((await source.read(current, 0)).tokens).toBe(51680);
    expect((await pending).tokens).toBeNull();
    expect((await parallel).tokens).toBe(51680);
    read.mockResolvedValueOnce({ ...emptyStatus(ID), observedAt: 1, tokens: 25840 });
    expect((await source.read(current, 0)).tokens).toBeNull();
    expect((await source.read(first, 0)).tokens).toBeNull();
    const beforeResume = source.read(current, 0);
    source.forget(current);
    expect((await source.read(current, 0)).tokens).toBe(51680);
    expect((await beforeResume).tokens).toBeNull();
    const beforeClear = source.read(current, 0);
    current = tab("eins");
    expect((await beforeClear).tokens).toBeNull();
    expect(await source.read(current, 0)).toEqual(emptyStatus(null));
    const last = source.read(other, 0);
    source.dispose();
    expect((await last).tokens).toBeNull();
  } finally {
    read.mockRestore();
    source.dispose();
  }
});
