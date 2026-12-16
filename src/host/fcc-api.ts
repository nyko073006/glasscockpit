import { execFile } from "node:child_process";
import { basename, isAbsolute } from "node:path";
import { requestUrl, type RequestUrlParam } from "obsidian";
import { FCC_PROBE_TIMEOUT_MS, FCC_STATUS_TIMEOUT_MS } from "../core/constants";
import {
  FCC_PROBE_TEXT, fccBaseUrl, fccTargets, parseFccStatus, validFccPort, validProbeResponse, type FccCheck,
} from "../core/fcc-status";

interface Response { status: number; json: unknown }
type Transport = (request: RequestUrlParam) => Promise<Response>;
type ProbeResult = "ok" | "authentication" | "unavailable" | "invalid-response";

const chatPath = "/v1/chat/completions";
const success = (status: number) => status >= 200 && status < 300;
const denied = (status: number) => status === 401 || status === 403;

// Obsidian wertet json erst beim Zugriff aus. Auch leere Antworten behalten ihren HTTP-Status.
function json(response: Response): unknown {
  try { return response.json; } catch { return null; }
}

function refused(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  return code === "ECONNREFUSED" || code === "ERR_CONNECTION_REFUSED" || message === "net::ERR_CONNECTION_REFUSED";
}

/** requestUrl hat kein Abbruchsignal. Nach Fristablauf weder Ergebnisse übernehmen noch Folgeanfragen starten. */
async function bounded<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: number | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => {
        controller.abort();
        reject(new Error());
      }, ms);
    });
    return await Promise.race([run(controller.signal), timeout]);
  } finally {
    window.clearTimeout(timer);
  }
}

/** Der Aufrufer löst den absoluten Programmpfad der geprüften Installation auf. */
export async function readFccProxyToken(fccCodexPath: string, env: NodeJS.ProcessEnv): Promise<string | null> {
  if (!isAbsolute(fccCodexPath) || basename(fccCodexPath) !== "fcc-codex") return null;
  try {
    return await new Promise<string | null>(resolve => {
      execFile(fccCodexPath, ["--print-proxy-auth-token"], {
        env, windowsHide: true, timeout: FCC_PROBE_TIMEOUT_MS, maxBuffer: 65536, encoding: "utf8",
      }, (error, stdout) => {
        const value = stdout.trim();
        resolve(error || !value || /[\r\n]/.test(value) ? null : value);
      });
    });
  } catch {
    return null;
  }
}

export class FccApi {
  private readonly transport: Transport;
  private readonly proxyToken: () => Promise<string | null>;

  constructor(transport: Transport = requestUrl, proxyToken: () => Promise<string | null> = async () => null) {
    this.transport = transport;
    this.proxyToken = proxyToken;
  }

  private get(port: number, path: "/admin/api/status" | "/admin/api/config"): Promise<Response> {
    return bounded(FCC_STATUS_TIMEOUT_MS, () => this.transport({ url: fccBaseUrl(port) + path, method: "GET", throw: false }));
  }

  async check(port: number): Promise<FccCheck> {
    if (!validFccPort(port)) return { kind: "unreachable" };
    try {
      const response = await this.get(port, "/admin/api/status");
      const status = success(response.status) && parseFccStatus(json(response), port);
      if (!status) return { kind: "foreign" };
      return status.state === "stopping" ? { kind: "stopping" } : { kind: "running", status };
    } catch (error) {
      return { kind: refused(error) ? "absent" : "unreachable" };
    }
  }

  async targets(port: number): Promise<string[] | null> {
    if (!validFccPort(port)) return null;
    try {
      const response = await this.get(port, "/admin/api/status");
      const raw = json(response);
      if (!success(response.status) || parseFccStatus(raw, port)?.state !== "running") return null;
      const config = await this.get(port, "/admin/api/config");
      return success(config.status) ? fccTargets(json(config), raw) : null;
    } catch {
      return null;
    }
  }

  async probe(port: number): Promise<ProbeResult> {
    if (!validFccPort(port)) return "unavailable";
    try {
      return await bounded<ProbeResult>(FCC_PROBE_TIMEOUT_MS, async signal => {
        const status = await this.get(port, "/admin/api/status");
        if (!success(status.status) || parseFccStatus(json(status), port)?.state !== "running") return "unavailable";

        // Bei abgeschalteter Proxy-Authentifizierung würde FCC jeden Bearer akzeptieren.
        const url = fccBaseUrl(port) + chatPath;
        const head = await this.transport({ url, method: "HEAD", throw: false });
        if (signal.aborted) return "unavailable";
        if (head.status !== 401) return success(head.status) || denied(head.status) ? "authentication" : "unavailable";
        const token = await this.proxyToken();
        if (signal.aborted || !token?.trim() || /[\r\n]/.test(token)) return "unavailable";
        const result = await this.transport({
          url, method: "POST", throw: false, contentType: "application/json",
          headers: { Authorization: "Bearer " + token },
          body: JSON.stringify({ model: "free", stream: false, messages: [{ role: "user", content: FCC_PROBE_TEXT }] }),
        });
        if (signal.aborted) return "unavailable";
        if (denied(result.status)) return "authentication";
        if (!success(result.status)) return "unavailable";
        return validProbeResponse(json(result)) ? "ok" : "invalid-response";
      });
    } catch {
      return "unavailable";
    }
  }
}
