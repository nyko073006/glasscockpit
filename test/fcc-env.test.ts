import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { ON_WINDOWS } from "./helpers/platform";
import { buildEnv } from "../src/core/claude-launch";
import { FCC_MARKER_KEY, fccProxyEnv } from "../src/core/fcc-env";
import { FCC_COMMIT, FCC_ENV_VERIFIED_COMMIT, FCC_REPOSITORY, fccInstallArgs } from "../src/core/fcc-release";

// Synthetische Eingabe, nie die echte Prozessumgebung. Der Proxy-Token entsteht nur zur Laufzeit.
const auth = randomUUID();
const URL_LOCAL = "http://127.0.0.1:8082";
const base: Record<string, string> = {
  PATH: "/usr/bin:/bin",
  TERM: "xterm-256color",
  HOME: "/Users/test",
  ANTHROPIC_MODEL: "geerbtes-modell",
  ANTHROPIC_BASE_URL: "http://example.invalid:9999",
  ANTHROPIC_API_KEY: randomUUID(),
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST: "1",
  NO_PROXY: "intern.example, localhost",
};

describe("FCC-Version und Proxy-Umgebung", () => {
  it("bindet Installation und geprüften Umgebungsvertrag an denselben Commit", () => {
    expect(FCC_REPOSITORY).toBe("https://github.com/Alishahryar1/free-claude-code.git");
    expect(FCC_COMMIT).toMatch(/^[a-f0-9]{40}$/);
    expect(FCC_ENV_VERIFIED_COMMIT).toBe(FCC_COMMIT);
    expect(fccInstallArgs()).toEqual([
      "tool", "install",
      `git+https://github.com/Alishahryar1/free-claude-code.git@${FCC_COMMIT}`,
    ]);
  });

  it("ersetzt geerbte Anbieterwerte und erhält die Terminalumgebung", () => {
    const env = fccProxyEnv(base, URL_LOCAL, auth);
    expect(env).not.toHaveProperty("ANTHROPIC_MODEL");
    expect(env).not.toHaveProperty("ANTHROPIC_API_KEY");
    expect(env).not.toHaveProperty("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC");
    expect(env).not.toHaveProperty("CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST");
    expect(env).toMatchObject({
      PATH: base.PATH, TERM: base.TERM, HOME: base.HOME,
      [FCC_MARKER_KEY]: "fcc",
      ANTHROPIC_BASE_URL: URL_LOCAL,
      CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY: "1",
      CLAUDE_CODE_AUTO_MODE_SERVER: "0",
      CLAUDE_CODE_DISABLE_ADVISOR_TOOL: "1",
      CLAUDE_CODE_AUTO_COMPACT_WINDOW: "190000",
      CLAUDE_ENABLE_STREAM_WATCHDOG: "0",
      CLAUDE_ENABLE_BYTE_WATCHDOG: "0",
      API_FORCE_IDLE_TIMEOUT: "0",
      API_TIMEOUT_MS: "2147483647",
      DISABLE_FEEDBACK_COMMAND: "1",
      DISABLE_ERROR_REPORTING: "1",
    });
    expect(env.ANTHROPIC_AUTH_TOKEN === auth).toBe(true);
    expect(() => fccProxyEnv(base, URL_LOCAL, "")).toThrow();
  });

  it("hält Loopback von Proxys fern und lässt die Eingabe unverändert", () => {
    const vorher = JSON.stringify(base);
    const env = fccProxyEnv(base, URL_LOCAL, auth);
    expect(JSON.stringify(base)).toBe(vorher);
    expect(env.NO_PROXY).toBe("intern.example,localhost,127.0.0.1,::1");
    expect(env.no_proxy).toBe(env.NO_PROXY);
  });

  it("nennt den Token in keiner Fehlermeldung", () => {
    let meldung = "";
    try { fccProxyEnv(base, "kein-url", auth); } catch (fehler) { meldung = String(fehler); }
    expect(meldung).not.toBe("");
    expect(meldung).not.toContain(auth);
    expect(() => fccProxyEnv(base, URL_LOCAL, "  ")).toThrow();
  });

  it("bereinigt die fertige Terminalumgebung und setzt den FCC-Marker zuletzt", () => {
    const env = fccProxyEnv(buildEnv(base, ["/usr/bin"]), URL_LOCAL, auth);
    expect(env.NO_PROXY).toContain("intern.example");
    for (const key of ["ANTHROPIC_MODEL", "ANTHROPIC_API_KEY", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"]) {
      expect(env).not.toHaveProperty(key);
    }
    expect(env[FCC_MARKER_KEY]).toBe("fcc");
    expect(env.TERM).toBe("xterm-256color");
  });
});

// Referenzprobe gegen die echte Python-Funktion am geprüften Commit. Nur mit GLASSCOCKPIT_FCC_REFERENCE_DIR (Checkout
// genau von FCC_COMMIT, sauberer Arbeitsbaum, vom Lead bereitgestellt); optional GLASSCOCKPIT_FCC_REFERENCE_PYTHON.
// Bei der Erstfreigabe und bei jedem Pin-Wechsel ausführen, bevor FCC_ENV_VERIFIED_COMMIT angehoben wird.
const REFERENCE_DIR = process.env.GLASSCOCKPIT_FCC_REFERENCE_DIR;
const PY = `
import json, sys
sys.path.insert(0, sys.argv[1] + "/src")
from free_claude_code.harnesses.claude import build_claude_proxy_env
cfg = json.load(sys.stdin)
print(json.dumps(build_claude_proxy_env(proxy_root_url=cfg["url"], auth_token=cfg["token"], base_env=cfg["base"])))
`;

function runPython(code: string, dir: string, input: string): string {
  return execFileSync(process.env.GLASSCOCKPIT_FCC_REFERENCE_PYTHON || "python3", ["-I", "-c", code, dir], {
    input, encoding: "utf8", env: { PATH: process.env.PATH },
  });
}

// Windows: Die FCC-Referenzprobe benötigt python3 und läuft auf macOS.
it.skipIf(ON_WINDOWS)("vererbt keine Elternvariable an die Python-Referenzprobe", () => {
  vi.stubEnv("GLASSCOCKPIT_TEST_PARENT", randomUUID());
  try {
    const out = runPython('import os; print("GLASSCOCKPIT_TEST_PARENT" in os.environ)', "", "");
    expect(out.trim()).toBe("False");
  } finally { vi.unstubAllEnvs(); }
});

describe.skipIf(!REFERENCE_DIR)("FCC-Proxy-Umgebung gegen die Python-Referenz", () => {
  const git = (...args: string[]) => execFileSync("git", ["-C", REFERENCE_DIR!, ...args], { encoding: "utf8" }).trim();

  it("stimmt mit build_claude_proxy_env am geprüften Commit überein", () => {
    const referenceCommit = git("rev-parse", "HEAD");
    expect(git("status", "--porcelain")).toBe("");
    expect(referenceCommit).toBe(FCC_COMMIT);
    const faelle: Array<{ base: Record<string, string>; url: string }> = [
      { base, url: URL_LOCAL },
      { base: { PATH: "/bin", no_proxy: "A.example, a.example", NO_PROXY: "" }, url: "http://localhost:9000" },
      { base: { PATH: "/bin", ANTHROPIC_X: "1", anthropic_y: "2" }, url: "http://[::1]:8082" },
    ];
    for (const fall of faelle) {
      const out = runPython(PY, REFERENCE_DIR!, JSON.stringify({ url: fall.url, token: auth, base: fall.base }));
      const referenceEnvironment = JSON.parse(out) as Record<string, string>;
      const { [FCC_MARKER_KEY]: marker, ...actualWithoutCockpitMarker } = fccProxyEnv(fall.base, fall.url, auth);
      expect(marker).toBe("fcc");
      expect(actualWithoutCockpitMarker).toEqual(referenceEnvironment);
    }
  });
});
