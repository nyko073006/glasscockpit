import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { FCC_COMMIT } from "../src/core/fcc-release";
import { FCC_PROBE_TEXT, fccBaseUrl, fccTargets, parseFccStatus, validProbeResponse } from "../src/core/fcc-status";
import { claudeStatus } from "../src/core/provider-status";

const status = {
  instance_id: "a".repeat(32), status: "running",
  host: "127.0.0.1", port: 8082, provider_status: [], cached_models: {},
};

it("bildet die FCC-Adresse nur für gültige Ports auf Loopback", () => {
  expect(fccBaseUrl(8123)).toBe("http://127.0.0.1:8123");
  for (const port of [0, 1.5, 65536, NaN]) expect(() => fccBaseUrl(port)).toThrow();
});

it("bindet die geprüften API-Formen an den FCC-Pin", () => {
  expect(FCC_COMMIT).toBe("276b602ff85522d0fb6560f0db8dd2867fcf0385");
});

it("erkennt den laufenden FCC-Server am vollständigen Status", () => {
  expect(parseFccStatus(status, 8082)).toEqual({
    instanceId: "a".repeat(32), state: "running", port: 8082, targets: null, windows: [],
  });
  expect(parseFccStatus({ ...status, status: "stopping" }, 8082)?.state).toBe("stopping");
  for (const bad of [
    { port: 8083 }, { port: "8082" }, { instance_id: "kurz" }, { instance_id: "x".repeat(32) },
    { status: "ok" }, { host: 1 }, { provider_status: {} }, { cached_models: [] }, { cached_models: null },
  ]) expect(parseFccStatus({ ...status, ...bad }, 8082)).toBeNull();
  expect(parseFccStatus({ status: "running" }, 8082)).toBeNull();
  expect(parseFccStatus({ ...status, port: 65536 }, 65536)).toBeNull();
});

it("übernimmt weder Admin-Daten noch lokale Drosselung oder fremde Kontofenster", () => {
  const marker = randomUUID();
  const raw = {
    ...status, provider: "nvidia_nim", model: marker, provider_status: [{ base_url: marker }],
    cached_models: { openai: [marker] }, startup: { details: marker },
    fields: ["PROVIDER_RATE_LIMIT", "PROVIDER_RATE_WINDOW", "PROVIDER_MAX_CONCURRENCY"]
      .map(key => ({ key, value: "10" })),
    rate_limits: { five_hour: { used_percentage: 0, resets_at: 3600 } },
  };
  const parsed = parseFccStatus(raw, 8082);
  expect(parsed).toMatchObject({ targets: null, windows: [] });
  expect(JSON.stringify(parsed)).not.toContain(marker);
  // Ein explizit gemeldetes Fenster bleibt im gemeinsamen Messmodell von fehlenden FCC-Daten unterscheidbar.
  const reported = claudeStatus(null, null, {
    writtenAt: 1000, windows: { five_hour: { usedPercentage: 0, resetsAt: 3600 } },
  }, 1000000);
  expect(reported.windows).toMatchObject([{ percent: 0, minutes: 300 }]);
});

const providers = [
  { provider_id: "nvidia_nim", display_name: "NVIDIA NIM" },
  { provider_id: "openai_api", display_name: "OpenAI API" },
  { provider_id: "openai", display_name: "OpenAI / ChatGPT" },
  { provider_id: "groq", display_name: "Groq" },
];
const fields = [
  { key: "MODEL", value: "nvidia_nim/vendor/base" },
  { key: "MODEL_FABLE", value: null },
  { key: "MODEL_OPUS", value: "nvidia_nim/vendor/large" },
  { key: "MODEL_SONNET", value: null },
  { key: "MODEL_HAIKU", value: null },
  { key: "MODEL_FALLBACKS", value: null },
];
const allNvidia = { fields, provider_status: providers };
function change(key: string, value: unknown) {
  return { ...allNvidia, fields: fields.map(f => f.key === key ? { key, value } : f) };
}
const fallback = (model: string) => ({ model, reasoning: "inherit", api_key_number: 1 });
const mixedWithFallback = change("MODEL_FALLBACKS", JSON.stringify([
  fallback("nvidia_nim/vendor/small"), fallback("openai_api/secondary"),
]));
const unresolvedFallback = {
  ...mixedWithFallback, provider_status: providers.filter(p => p.provider_id !== "openai_api"),
};

it("berücksichtigt Modellstufen und Ausweichwege", () => {
  expect(fccTargets(allNvidia)).toEqual(["NVIDIA"]);
  expect(fccTargets(mixedWithFallback)).toEqual(["NVIDIA", "OpenAI"]);
  expect(fccTargets(unresolvedFallback)).toBeNull();
  expect(fccTargets({})).toBeNull();
});

it("wertet alle Stufen in FCC-Reihenfolge aus und entdoppelt Empfänger", () => {
  const models = ["nvidia_nim/a", "groq/b", "openai/c", "nvidia_nim/d", "openai_api/e", null];
  expect(fccTargets({ ...allNvidia, fields: fields.map(({ key }, i) => ({ key, value: models[i] })).reverse() }))
    .toEqual(["NVIDIA", "Groq", "OpenAI"]);
  for (const { key } of fields) {
    expect(fccTargets({ ...allNvidia, fields: fields.filter(f => f.key !== key) })).toBeNull();
    if (key !== "MODEL_FALLBACKS") expect(fccTargets(change(key, "groq/test"))).toContain("Groq");
  }
});

it("verwirft widersprüchliche, freie oder unvollständige Zielangaben insgesamt", () => {
  const marker = randomUUID();
  for (const invalid of ["[", "{}", "null", "[{}]", '["openai/x"]', [{ model: "openai/x" }],
    JSON.stringify([fallback("openai/x"), fallback("unbekannt/y")])]) {
    expect(fccTargets(change("MODEL_FALLBACKS", invalid))).toBeNull();
  }
  for (const invalid of [null, 10, "", "nvidia_nim/", "keinPräfix", "constructor/x", "custom_" + "a".repeat(32) + "/y"]) {
    expect(fccTargets(change("MODEL", invalid))).toBeNull();
  }
  expect(fccTargets({ ...allNvidia, fields: [...fields, fields[0]] })).toBeNull();
  expect(fccTargets({ ...allNvidia, provider_status: [{ provider_id: "nvidia_nim", display_name: marker }] })).toBeNull();
  expect(fccTargets({ ...allNvidia, provider_status: [...providers, providers[0]] })).toBeNull();
});

it("belegt bei austauschbarer Basisadresse nur das am Pin vorgegebene Ziel", () => {
  const local = change("MODEL_FALLBACKS", JSON.stringify([fallback("ollama/local")]));
  const provider_status = [...providers, { provider_id: "ollama", display_name: "Ollama" }];
  const field = { key: "OLLAMA_BASE_URL", value: "http://localhost:11434" };
  const config = { ...local, provider_status };
  expect(fccTargets({ ...config, fields: [...local.fields, field] })).toEqual(["NVIDIA", "Ollama"]);
  expect(fccTargets(config)).toBeNull();
  const override = { ...field, value: "https://example.invalid/" + randomUUID() };
  expect(fccTargets({ ...config, fields: [...local.fields, override] })).toBeNull();
});

const message = { role: "assistant", content: "GLASSCOCKPIT_OK" };
const choice = { index: 0, finish_reason: "stop", message };
const reply = { object: "chat.completion", choices: [choice] };

it("akzeptiert error: null auf allen drei Ebenen der Modellantwort", () => {
  expect(validProbeResponse({ ...reply, error: null, choices: [
    { ...choice, error: null, message: { ...message, error: null } },
  ] })).toBe(true);
});

it.each(["GLASSCOCKPIT_OK\n", " GLASSCOCKPIT_OK", "\tGLASSCOCKPIT_OK\r\n"])("akzeptiert Randabstände im Prüftext %j", content => {
  expect(validProbeResponse({ ...reply, choices: [{ ...choice, message: { ...message, content } }] })).toBe(true);
});

it("akzeptiert ausschließlich eine abgeschlossene Modellantwort mit dem exakten Prüftext", () => {
  expect(FCC_PROBE_TEXT).toBe("Reply with exactly GLASSCOCKPIT_OK.");
  expect(validProbeResponse(reply)).toBe(true);
  for (const invalid of [
    { status: "running" }, { configured: true }, { error: { message: FCC_PROBE_TEXT } },
    { ...reply, error: { message: FCC_PROBE_TEXT } }, { ...reply, object: "chat.completion.chunk" },
    { ...reply, choices: [] }, { ...reply, choices: [choice, choice] },
    { ...reply, choices: [{ ...choice, finish_reason: null }] },
    { ...reply, choices: [{ ...choice, error: { message: FCC_PROBE_TEXT } }] },
    { ...reply, choices: [{ ...choice, message: { ...message, error: { message: FCC_PROBE_TEXT } } }] },
    { ...reply, choices: [{ ...choice, message: { ...message, refusal: FCC_PROBE_TEXT } }] },
    { ...reply, choices: [{ ...choice, message: { ...message, role: "user" } }] },
    ...["", null, 1, FCC_PROBE_TEXT, "GLASSCOCKPIT_OK.", "GLASSCOCKPIT_OK\nZusatz"].map(content =>
      ({ ...reply, choices: [{ ...choice, message: { ...message, content } }] })),
  ]) expect(validProbeResponse(invalid)).toBe(false);
});
