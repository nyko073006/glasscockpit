import { randomUUID } from "node:crypto";
import type { RequestUrlParam } from "obsidian";
import { afterEach, expect, it, vi } from "vitest";
import { texts } from "../src/core/i18n";
import { FccApi, readFccProxyToken } from "../src/host/fcc-api";

vi.mock("obsidian", () => ({ requestUrl: vi.fn() }));
const run = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({ execFile: run }));
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

const running = {
  status: "running", host: "127.0.0.1", port: 8082, instance_id: "a".repeat(32),
  provider_status: [], cached_models: {}, pending_fields: [], model: "nvidia_nim/vendor/model", provider: "nvidia_nim",
};
const config = {
  fields: ["MODEL", "MODEL_FABLE", "MODEL_OPUS", "MODEL_SONNET", "MODEL_HAIKU", "MODEL_FALLBACKS"]
    .map(key => ({ key, value: key === "MODEL" ? "nvidia_nim/vendor/model" : null })),
  provider_status: [{ provider_id: "nvidia_nim", display_name: "NVIDIA NIM" }],
};
const reply = {
  object: "chat.completion",
  choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "GLASSCOCKPIT_OK" } }],
};
const root = "http://127.0.0.1:8082";
const chat = root + "/v1/chat/completions";
type Response = { status: number; json: unknown };
const response = (json: unknown, status = 200): Response => ({ status, json });
function rig(result = response(reply)) {
  const marker = randomUUID();
  const token = vi.fn<() => Promise<string | null>>().mockResolvedValue(marker);
  const transport = vi.fn<(request: RequestUrlParam) => Promise<Response>>(async request => {
    if (request.url === root + "/admin/api/status") return response(running);
    if (request.url === root + "/admin/api/config") return response(config);
    if (request.method === "HEAD") return response(null, 401);
    return result;
  });
  return { api: new FccApi(transport, token), transport, token, marker };
}

it("holt Status und Konfiguration frisch per GET ohne Authentifizierungsdaten", async () => {
  const { api, transport, token } = rig();
  expect(await api.check(8082)).toMatchObject({ kind: "running", status: { targets: null, windows: [] } });
  expect(await api.targets(8082)).toEqual(["NVIDIA"]);
  expect(transport.mock.calls.map(([r]) => r)).toEqual([
    { url: root + "/admin/api/status", method: "GET", throw: false },
    { url: root + "/admin/api/status", method: "GET", throw: false },
    { url: root + "/admin/api/config", method: "GET", throw: false },
  ]);
  transport.mockResolvedValueOnce(response({ ...running, pending_fields: ["PORT"] }));
  expect(await api.targets(8082)).toBeNull();
  transport.mockResolvedValueOnce(response({ ...running, model: "openai/other", provider: "openai" }));
  expect(await api.targets(8082)).toBeNull();
  transport.mockResolvedValueOnce(response(running)).mockResolvedValueOnce(response(config, 500));
  expect(await api.targets(8082)).toBeNull();
  expect(token).not.toHaveBeenCalled();
});

it("unterscheidet fremde und stoppende Dienste, Verbindungsablehnung und andere Fehler", async () => {
  const { api, transport } = rig();
  for (const bad of [response(running, 404), response({}), response(null), response({ ...running, port: 1 }),
    { status: 200, get json(): never { throw new SyntaxError(); } }]) {
    transport.mockResolvedValueOnce(bad);
    expect(await api.check(8082)).toEqual({ kind: "foreign" });
  }
  transport.mockResolvedValueOnce(response({ ...running, status: "stopping" }));
  expect(await api.check(8082)).toEqual({ kind: "stopping" });
  transport.mockRejectedValueOnce({ code: "ECONNREFUSED" });
  expect(await api.check(8082)).toEqual({ kind: "absent" });
  transport.mockRejectedValueOnce(new Error("net::ERR_CONNECTION_REFUSED"));
  expect(await api.check(8082)).toEqual({ kind: "absent" });
  transport.mockRejectedValueOnce(new Error("unbekannt ECONNREFUSED"));
  expect(await api.check(8082)).toEqual({ kind: "unreachable" });
});

it("verwendet nur ganze Ports von 1 bis 65535 auf Loopback", async () => {
  const { api, transport, token } = rig();
  for (const port of [0, -1, 8.5, 65536, NaN, Infinity, "8082@host" as unknown as number]) {
    expect(await api.check(port)).toEqual({ kind: "unreachable" });
    expect(await api.targets(port)).toBeNull();
    expect(await api.probe(port)).toBe("unavailable");
  }
  expect(transport).not.toHaveBeenCalled();
  expect(token).not.toHaveBeenCalled();
  for (const port of [1, 65535]) {
    transport.mockResolvedValueOnce(response({ ...running, port }));
    expect((await api.check(port)).kind).toBe("running");
    expect(transport.mock.lastCall?.[0].url).toBe(`http://127.0.0.1:${port}/admin/api/status`);
  }
});

it("sendet nur die feste Modellprobe und den flüchtigen Bearer an die geprüfte Route", async () => {
  const { api, transport, marker } = rig();
  expect(await api.probe(8082)).toBe("ok");
  expect(transport.mock.calls).toHaveLength(3);
  const [[status], [head], [post]] = transport.mock.calls;
  expect(status).toEqual({ method: "GET", url: root + "/admin/api/status", throw: false });
  expect(head).toEqual({ method: "HEAD", url: chat, throw: false });
  expect(post.headers?.Authorization === "Bearer " + marker).toBe(true);
  const { headers, ...rest } = post;
  expect(Object.keys(headers ?? {})).toEqual(["Authorization"]);
  expect(rest).toEqual({
    url: chat, method: "POST", contentType: "application/json", throw: false,
    body: JSON.stringify({ model: "free", stream: false, messages: [{ role: "user", content: "Reply with exactly GLASSCOCKPIT_OK." }] }),
  });
});

it.each([401, 403])("wertet HTTP %i der Admin-Statusroute als nicht verfügbar", async status => {
  const { api, transport, token } = rig();
  transport.mockResolvedValueOnce(response(null, status));
  expect(await api.probe(8082)).toBe("unavailable");
  expect(transport).toHaveBeenCalledExactlyOnceWith({ method: "GET", url: root + "/admin/api/status", throw: false });
  expect(token).not.toHaveBeenCalled();
});

it("sendet keinen Token an einen fremden, stoppenden oder offenen Dienst", async () => {
  const { api, token, transport } = rig();
  for (const bad of [{ status: "running" }, { ...running, status: "stopping" }]) {
    transport.mockResolvedValueOnce(response(bad));
    expect(await api.probe(8082)).toBe("unavailable");
  }
  transport.mockResolvedValueOnce(response(running)).mockResolvedValueOnce(response(null, 204));
  expect(await api.probe(8082)).toBe("authentication");
  expect(token).not.toHaveBeenCalled();
  expect(transport.mock.calls.some(([r]) => r.headers)).toBe(false);
});

it("fragt den Token pro Probe neu ab und stoppt bei fehlenden oder ungültigen Werten", async () => {
  const { api, token, transport, marker } = rig();
  for (const bad of [null, " ", marker + "\r\n" + marker]) {
    token.mockResolvedValueOnce(bad);
    expect(await api.probe(8082)).toBe("unavailable");
  }
  token.mockRejectedValueOnce(new Error(marker));
  expect(await api.probe(8082)).toBe("unavailable");
  expect(transport.mock.calls.some(([r]) => r.method === "POST")).toBe(false);
  expect(await api.probe(8082)).toBe("ok");
});

it("bezieht den Proxy-Token ausschließlich über das geprüfte Programm und den festen Schalter", async () => {
  const marker = randomUUID();
  const path = "/test/bin/fcc-codex";
  const env = { PATH: "/login/bin", LANG: "de_DE.UTF-8" };
  expect(await readFccProxyToken("fcc-codex", env)).toBeNull();
  expect(run).not.toHaveBeenCalled();
  run.mockImplementationOnce((_file, _args, _options, done) => {
    done(null, marker + "\n", "");
  });
  expect((await readFccProxyToken(path, env)) === marker).toBe(true);
  expect(run).toHaveBeenCalledWith(path, ["--print-proxy-auth-token"], expect.objectContaining({ windowsHide: true, env }), expect.any(Function));
  run.mockImplementationOnce(() => { throw new Error(marker); });
  expect(await readFccProxyToken(path, env)).toBeNull();
});

it.each([
  [401, "authentication"], [403, "authentication"], [200, "invalid-response"],
  [204, "invalid-response"], [429, "unavailable"], [500, "unavailable"],
] as const)("bereinigt HTTP %i ohne Übernahme von Fehlertexten", async (status, expected) => {
  const marker = randomUUID();
  const { api } = rig({ status, get json(): never { throw new Error(marker); } });
  expect(await api.probe(8082)).toBe(expected);
  expect(await rig(response({ status: "running", error: { message: marker } }, status)).api.probe(8082)).toBe(expected);
});

it("gibt bei Transportfehlern nur feste Codes und lokalisierte Texte weiter", async () => {
  const { api, marker, transport } = rig();
  transport.mockRejectedValue(new Error(marker));
  const results = [await api.check(8082), await api.targets(8082), await api.probe(8082)];
  expect(results).toEqual([{ kind: "unreachable" }, null, "unavailable"]);
  for (const lang of ["de", "en"] as const) {
    const t = texts(lang);
    for (const code of ["ok", "authentication", "unavailable", "invalid-response"] as const) {
      const text = t[`fcc.probe.${code}`];
      expect(typeof text).toBe("string");
      expect(text).not.toContain(marker);
    }
  }
});

it("begrenzt die Statusabfrage auf zwei Sekunden und verwirft die späte Antwort", async () => {
  vi.useFakeTimers();
  const { api, transport } = rig();
  let resolve!: (value: Response) => void;
  transport.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  const done = vi.fn();
  const result = api.check(8082).then(done);
  await vi.advanceTimersByTimeAsync(1999);
  expect(done).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(done).toHaveBeenCalledWith({ kind: "unreachable" });
  resolve(response(running));
  await result;
  expect(done).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});

it.each(["Token", "Antwort"])("begrenzt die gesamte Probe auf 30 Sekunden, auch bei später %s", async phase => {
  vi.useFakeTimers();
  const { api, transport, token, marker } = rig();
  let release!: () => void;
  const late = new Promise<void>(done => { release = done; });
  if (phase === "Token") token.mockReturnValueOnce(late.then(() => marker));
  else transport.mockResolvedValueOnce(response(running)).mockResolvedValueOnce(response(null, 401))
    .mockReturnValueOnce(late.then(() => response(reply)));
  const done = vi.fn();
  const result = api.probe(8082).then(done);
  await vi.advanceTimersByTimeAsync(29999);
  expect(done).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(done).toHaveBeenCalledWith("unavailable");
  release();
  await result;
  await vi.advanceTimersByTimeAsync(1);
  expect(done).toHaveBeenCalledTimes(1);
  expect(transport.mock.calls.filter(([r]) => r.method === "POST")).toHaveLength(phase === "Token" ? 0 : 1);
  expect(vi.getTimerCount()).toBe(0);
});
