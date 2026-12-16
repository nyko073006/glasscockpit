import { readFileSync } from "node:fs";
import { join } from "node:path";
import { transformSync } from "esbuild";
import { expect, it } from "vitest";
import { texts } from "../src/core/i18n";
import { PROVIDER_IDS, isFccKind, isProviderId, providerFor } from "../src/core/providers";
import { HandoffProjectError } from "../src/host/handoff-project";
import { ROOT } from "./helpers/files";

it("entscheidet in den Verbrauchern nicht mehr nach dem Programmnamen", () => {
  for (const file of [
    "src/main.ts", "src/host/launcher.ts", "src/host/terminal-view.ts",
    "src/host/handoff-transfer.ts", "src/host/handoff-project.ts",
    "src/host/handoff-write.ts", "src/host/auto-handoff.ts",
    "src/host/new-session-modal.ts", "src/core/session-model.ts",
    "src/core/session-store.ts",
  ]) {
    const source = readFileSync(join(ROOT, file), "utf8");
    const { code } = transformSync(source, { loader: "ts", legalComments: "none" });
    expect(code, file).not.toMatch(
      /(?:\bkind|\bsourceKind|\btargetKind)\s*[!=]==?\s*["'](?:claude|codex|fcc-proxy)["']|case\s+["'](?:claude|codex|fcc-proxy)["']/,
    );
  }
});

it("erkennt nur die eingebaute FCC-Sitzungsart", () => {
  expect(isFccKind("fcc-proxy")).toBe(true);
  for (const kind of ["agent", "claude", "codex", "command", "shell", null, undefined] as const) {
    expect(isFccKind(kind)).toBe(false);
  }
});

it("beschreibt alle drei Programme vollständig", () => {
  expect(PROVIDER_IDS).toEqual(["claude", "codex", "fcc-proxy"]);
  expect(providerFor("fcc-proxy")).toMatchObject({
    id: "fcc-proxy", name: "FCC", badge: "green", binary: "claude",
    launch: "claude-cli", status: "fcc-files", signals: "osc",
    reset: "/clear ", transcript: true, resume: true,
    handoff: true, autoHandoff: true,
  });
  expect(providerFor("claude")).toMatchObject({
    id: "claude", name: "Claude Code", binary: "claude", badge: "orange",
    launch: "claude-cli", status: "claude-files", signals: "osc",
    reset: "/clear ", handoff: true, autoHandoff: true,
    ide: true, transcript: true, catalog: "vault",
    resume: true, contextWarning: true, titlePrefix: null,
  });
  expect(providerFor("codex")).toMatchObject({
    id: "codex", name: "Codex", binary: "codex", badge: "blue",
    launch: "codex-cli", status: "codex-rollout", signals: "hook-file",
    reset: "/new ", handoff: true, autoHandoff: false,
    ide: false, transcript: false, catalog: "worktrees",
    resume: true, contextWarning: false, titlePrefix: "codex",
  });
});

it.each(["de", "en"] as const)("nennt bei einem ungeeigneten Übergabeprogramm alle drei Alternativen (%s)", language => {
  const reason = new HandoffProjectError("unsupported-program").reason(texts(language));
  for (const name of ["Claude Code", "Codex", "FCC"]) expect(reason).toContain(name);
});

it("erhält Agent, Shell und eigene Befehle", () => {
  expect(providerFor("agent")).toMatchObject({
    id: "claude", handoff: false, autoHandoff: false, transcript: true,
    launch: "claude-cli", signals: "osc", resume: true,
  });
  expect(providerFor("shell")).toBeNull();
  expect(providerFor("command")).toBeNull();
  expect(providerFor(undefined)).toBeNull();
  expect(providerFor(null)).toBeNull();
  expect(isProviderId("agent")).toBe(false);
  expect(isProviderId("constructor")).toBe(false);
});

it("erkennt nur die exakten Anbieterkennungen", () => {
  expect(isProviderId("claude")).toBe(true);
  expect(isProviderId("codex")).toBe(true);
  for (const value of ["Codex", "shell", "command", "__proto__", null, ["claude"]]) {
    expect(isProviderId(value)).toBe(false);
  }
});
