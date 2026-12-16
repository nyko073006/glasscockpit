/**
 * Nachbau von `build_claude_proxy_env` (free_claude_code/harnesses/claude.py) samt `client_environment` und
 * `with_local_proxy_bypass` (harnesses/environment.py) am Commit FCC_ENV_VERIFIED_COMMIT (fcc-release.ts). Gegen die echte Python-Funktion geprüft
 * (Referenzprobe in test/fcc-env.test.ts). Reine Logik: kein Zugriff auf die Prozessumgebung, `base` bleibt unverändert.
 * Der Proxy-Token erscheint nur im Ergebnis, nie in einer Fehlermeldung.
 */
export const FCC_MARKER_KEY = "GLASSCOCKPIT_PROVIDER";
const REMOVE_PREFIX = "ANTHROPIC_";
const REMOVE_KEYS = new Set(["CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST"]);
const LOOPBACK_HOSTS = ["127.0.0.1", "localhost", "::1"];
const NO_PROXY_KEYS = ["NO_PROXY", "no_proxy"];

function claudeProxyValues(proxyRootUrl: string, authToken: string): Record<string, string> {
  return {
    ANTHROPIC_BASE_URL: proxyRootUrl,
    ANTHROPIC_AUTH_TOKEN: authToken,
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
  };
}

function hostOf(proxyRootUrl: string): string {
  let host = "";
  try {
    host = new URL(proxyRootUrl).hostname;
  } catch {
    throw new Error("Proxy root URL is not a valid URL.");
  }
  host = host.replace(/^\[|\]$/g, "");
  if (host === "") throw new Error("Proxy root URL needs a host.");
  return host;
}

function withLocalProxyBypass(env: Record<string, string>, proxyRootUrl: string): Record<string, string> {
  const host = hostOf(proxyRootUrl);
  const entries: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string): void => {
    const entry = raw.trim();
    const key = entry.toLowerCase();
    if (entry === "" || seen.has(key)) return;
    entries.push(entry);
    seen.add(key);
  };
  for (const key of NO_PROXY_KEYS) for (const raw of (env[key] ?? "").split(",")) add(raw);
  for (const local of [...LOOPBACK_HOSTS, host]) add(local);
  const value = entries.join(",");
  for (const key of NO_PROXY_KEYS) env[key] = value;
  return env;
}

export function fccProxyEnv(base: Readonly<Record<string, string>>, proxyRootUrl: string, authToken: string): Record<string, string> {
  if (authToken.trim() === "") throw new Error("Proxy auth token is missing.");
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(base)) {
    if (REMOVE_KEYS.has(key) || key.startsWith(REMOVE_PREFIX)) continue;
    env[key] = value;
  }
  Object.assign(env, claudeProxyValues(proxyRootUrl, authToken));
  withLocalProxyBypass(env, proxyRootUrl);
  // Eigener Marker erst nach dem FCC-Abgleich; die Referenzprobe vergleicht ohne ihn.
  env[FCC_MARKER_KEY] = "fcc";
  return env;
}
