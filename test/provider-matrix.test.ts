import { basename, join } from "node:path";
import { expect, it, vi } from "vitest";
import { platform as host, uuidA, uuidB, viewRig } from "./helpers/provider-view";
import { FakeTimers } from "./helpers/fakes";
import { applyCodexEvent } from "../src/core/codex-usage";
import { FCC_COMMIT } from "../src/core/fcc-release";
import { texts } from "../src/core/i18n";
import type { Platform } from "../src/core/platform-path";
import { providerHelp } from "../src/core/provider-help";
import { emptyStatus } from "../src/core/provider-status";
import { providerFor, type ProviderId } from "../src/core/providers";
import { emptyData } from "../src/core/session-model";
import { SessionStore } from "../src/core/session-store";
import { CodexUsageReader } from "../src/host/codex-usage";
import { FccSession } from "../src/host/fcc-session";
import { Launcher } from "../src/host/launcher";
import { ProviderStatusSource } from "../src/host/provider-status";
import * as files from "../src/host/usage-fs";

vi.mock("../src/host/login-shell", () => ({ readLoginShell: async () => ({ ok: true, dirs: ["/bin"], lang: null }) }));

type MatrixScenario = "first-start" | "unknown-id" | "stale" | "missing-effort" | "missing-script" | "session-change";
const cases = [
  ["claude", "darwin", true, true, true],
  ["claude", "win32", true, true, false],
  ["codex", "darwin", true, true, true],
  ["codex", "win32", true, false, false],
  ["fcc-proxy", "darwin", true, true, true],
  ["fcc-proxy", "win32", false, false, false],
] as const satisfies readonly (readonly [ProviderId, Platform, boolean, boolean, boolean])[];

// Nur die Lesegrenzen ersetzen. Die Statusauswertung und der gesamte Renderpfad bleiben echt.
function injectMeasurements(scenario: MatrixScenario, access: (source: ProviderId, id?: string | null) => void) {
  const observed = Math.floor(Date.now() / 1000) - (scenario === "stale" ? 121 : 0);
  const effort = scenario === "missing-effort" ? undefined : "high";
  const tokens = (id: string) => id === uuidB ? 42000 : 150000;
  // Die Antwort für A erst nach der vollständigen Anzeige von B freigeben.
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const delay = (id: string) => scenario === "session-change" && id === uuidA ? gate : undefined;
  vi.spyOn(files, "readOptionalTextFile").mockImplementation(async path => {
    const id = basename(path, ".json");
    if (path === join("fcc", id + ".json")) access("fcc-proxy", id);
    else access("claude", path === join("claude", id + ".json") ? id : null);
    await delay(id);
    if (scenario === "missing-script") return { kind: "missing" };
    return { kind: "ok", text: JSON.stringify({
      session_id: id, written_at: observed, context_tokens: tokens(id), used_percentage: 75, model: "test", effort,
    }) };
  });
  vi.spyOn(files, "readSnapshotFile").mockImplementation(async path => {
    access("claude", path === "usage.json" ? undefined : null);
    return { kind: "ok", text: JSON.stringify({
      written_at: observed, rate_limits: { five_hour: { used_percentage: 31, resets_at: observed + 3600 } },
    }) };
  });
  vi.spyOn(CodexUsageReader.prototype, "read").mockImplementation(async id => {
    access("codex", id);
    if (!id) return emptyStatus(null);
    await delay(id);
    const turn = applyCodexEvent(emptyStatus(id), { type: "turn_context", payload: { model: "test", effort } });
    return applyCodexEvent(turn, {
      type: "event_msg", timestamp: new Date(observed * 1000).toISOString(),
      payload: {
        type: "token_count", info: { last_token_usage: { input_tokens: tokens(id) }, model_context_window: 200000 },
        rate_limits: { primary: { window_minutes: 300, used_percent: 67, resets_at: observed + 3600 } },
      },
    });
  });
  return release;
}

async function runMatrixCase(provider: ProviderId, platform: Platform, scenario: MatrixScenario) {
  host.value = platform;
  const r = await viewRig(provider);
  const store = new SessionStore(emptyData(), async () => {}, new FakeTimers());
  const port = store.settings().fccPort;
  store.markFccReady(FCC_COMMIT, port);
  const reads: string[] = [];
  let foreignReads = 0;
  let expectedId: string | null = uuidA;
  const access = (source: ProviderId, id?: string | null) => {
    reads.push(source);
    if (source !== provider || (id !== undefined && (!id || id !== expectedId))) foreignReads++;
  };
  const launcher = new Launcher(vi.fn(), undefined, undefined, {
    platform, env: () => ({ PATH: "C:\\bin" }), exists: () => { reads.push("binary"); return true; },
    fccReady: () => store.fccReady(FCC_COMMIT, port),
  });
  const running = { state: "running" as const, port, windows: [], targets: null, instanceId: crypto.randomUUID() };
  const api = {
    check: async () => { access("fcc-proxy"); return { kind: "running" as const, status: running }; },
    targets: async () => { access("fcc-proxy"); return ["NVIDIA", "OpenAI"]; },
  };
  const fcc = new FccSession({
    platform, store, available: () => launcher.providerAvailable("fcc-proxy"), api,
    server: { acquire: async () => { access("fcc-proxy"); return running; }, release: async () => {} },
    access: { confirm: async () => { access("fcc-proxy"); return true; } },
    proxyToken: async () => { access("fcc-proxy"); return crypto.randomUUID(); },
    outdated: async () => { access("fcc-proxy"); return false; }, notice: vi.fn(),
  });
  const source = new ProviderStatusSource({
    sessionDir: "claude", usagePath: "usage.json", codexRoot: "codex", record: () => r.record,
    fcc: { sessionDir: "fcc", port: id => fcc.port(id), api },
  });
  const release = injectMeasurements(scenario, access);
  try {
    const offered = await launcher.providerAvailable(provider);
    const start = provider === "fcc-proxy" ? await fcc.prepare(r.record) : null;
    const available = offered && (provider !== "fcc-proxy" || !!start);
    await start?.finish(available);
    if (scenario === "unknown-id") {
      delete r.record.claudeSessionId;
      delete r.record.codexSessionId;
      expectedId = null;
    }
    r.deps.handoffAvailable.mockReturnValue(true);
    r.deps.codexSignalsAvailable.mockReturnValue(true);
    r.read.mockImplementation(record => source.read(record, Date.now()));
    r.deps.providerStatus.retain.mockImplementation(() => vi.fn(source.retain(r.record)));
    if (available) {
      await r.connect();
      expect(r.read).toHaveBeenCalledOnce();
    } else {
      expect(start).toBeNull();
      expect(reads).toEqual([]);
      expect(r.read).not.toHaveBeenCalled();
    }
    const part = (name: string) => r.content.querySelector<HTMLButtonElement>(`[data-part="${name}"]`);
    if (available && scenario === "session-change") {
      expectedId = uuidB;
      if (provider === "codex") r.record.codexSessionId = uuidB;
      else r.record.claudeSessionId = uuidB;
      r.change();
      await r.read.mock.results[1].value;
      expect(part("context")?.textContent).toContain("42.000");
      release();
      expect(await r.read.mock.results[0].value).toEqual(emptyStatus(null));
      expect(part("context")?.textContent).toContain("42.000");
      expect(part("context")?.textContent).not.toContain("150.000");
    }
    const status = available ? await r.read.mock.results.at(-1)!.value : emptyStatus(null);
    const signals = part("signals");
    const handoff = part("handoff");
    const signalAvailable = !!signals && signals.getAttribute("aria-disabled") !== "true";
    const handoffAvailable = !!handoff && !handoff.disabled;
    if (available && !signalAvailable) expect(signals?.title).toContain("Windows");
    if (available && !handoffAvailable) expect(handoff?.title).toContain("Windows");
    if (available && scenario === "first-start") {
      r.deps.activity.lastSignal = () => "busy";
      r.settings.checkBeforeClear = false;
      Object.assign(r.deps, { autoHandoff: {
        inputBinding: () => r.handle, inputClean: () => true, inputRevision: () => 0, pluginInsert: vi.fn(),
      } });
      const reset = provider === "codex" ? "/new " : "/clear ";
      expect(await r.view.providerAction("reset")).toBe("inserted");
      expect(r.handle.write).toHaveBeenCalledExactlyOnceWith(reset);
      part("help")!.click();
      expect(r.deps.showHelp).toHaveBeenCalledExactlyOnceWith(r.record.id);
      const help = providerHelp({
        provider: providerFor(provider)!, ideEnabled: false, handoffEnabled: handoffAvailable,
        autoHandoffEnabled: false, footerEnabled: true, skipPermissions: false, exclusionEnabled: false,
        location: "other", targets: status.targets, signalsEnabled: signalAvailable, contextAvailable: status.tokens !== null,
      }, texts("de"));
      expect(help).toContain(reset.trim());
    }
    return {
      available, signalAvailable, handoffAvailable, tokens: status.tokens, effort: status.effort,
      warning: part("warning")?.dataset.level ?? "unknown", foreignReads,
      visibleActions: Array.from(r.content.querySelectorAll("button"), button => button.dataset.part),
      targetsText: part("badge")?.textContent ?? "", context: part("context")?.textContent,
      effortText: part("effort")?.textContent, limits: part("limits")?.textContent,
    };
  } finally {
    release();
    await r.view.onClose();
    source.dispose();
    await fcc.dispose();
    vi.restoreAllMocks();
    host.value = "darwin";
  }
}

it.each(cases)("%s auf %s respektiert die Plattform", async (id, os, available, signal, handoff) => {
  const r = await runMatrixCase(id, os, "first-start");
  expect(r.available).toBe(available);
  expect(r.signalAvailable).toBe(signal);
  expect(r.handoffAvailable).toBe(handoff);
  expect(r.foreignReads).toBe(0);
  expect(r.visibleActions).toEqual(available ? ["handoff", "reset", "help"] : []);
  expect(r.tokens).toBe(available ? 150000 : null);
  expect(r.effort).toBe(available ? "high" : null);
  if (available) {
    expect(r.limits).toContain({ claude: "31%", codex: "67%", "fcc-proxy": "vom Anbieter nicht gemeldet" }[id]);
  }
  expect(r.warning).toBe(available && id !== "codex" ? "warn" : "unknown");
});

it.each(cases)("verwendet bei %s auf %s keine fremden Messwerte", async (id, os, available) => {
  const unknown = await runMatrixCase(id, os, "unknown-id");
  expect(unknown.tokens).toBeNull();
  expect(unknown.foreignReads).toBe(0);
  if (available) expect(unknown.context).toContain("—");
  const stale = await runMatrixCase(id, os, "stale");
  expect(stale.warning).toBe("unknown");
  if (available) expect(stale.context).toContain(texts("de")["footer.stale"]);
  const noEffort = await runMatrixCase(id, os, "missing-effort");
  expect(noEffort.effort).toBeNull();
  if (available) {
    expect(noEffort.effortText).toBe("—");
    expect(noEffort.tokens).toBe(150000);
  }
  expect(stale.foreignReads + noEffort.foreignReads).toBe(0);
});

it.each(cases)("%s auf %s ohne Statusskript", async (id, os, available) => {
  const r = await runMatrixCase(id, os, "missing-script");
  expect(r.tokens).toBe(id === "codex" ? 150000 : null);
  expect(r.foreignReads).toBe(0);
  if (id === "codex") expect(r.limits).toContain("67%");
  if (available && id === "fcc-proxy") {
    expect(r.targetsText).toBe("FCC · NVIDIA, OpenAI");
    expect(r.limits).toContain("vom Anbieter nicht gemeldet");
  }
});

it.each(cases)("%s auf %s verwirft verspätete Messungen nach dem Wechsel", async (id, os, available) => {
  const r = await runMatrixCase(id, os, "session-change");
  expect(r.tokens).toBe(available ? 42000 : null);
  expect(r.foreignReads).toBe(0);
});
