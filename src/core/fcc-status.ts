import type { LimitWindow } from "./provider-status";

export interface FccStatus {
  instanceId: string;
  port: number;
  state: "running" | "stopping";
  /** Die Statusroute liefert keine Empfänger. Das Feld ist immer null. Ziele je Start und Poll über FccApi.targets(port) lesen. */
  targets: string[] | null;
  windows: LimitWindow[];
}

export type FccCheck =
  | { kind: "running"; status: FccStatus }
  | { kind: "absent" | "foreign" | "stopping" | "unreachable" };

export const FCC_PROBE_TEXT = "Reply with exactly GLASSCOCKPIT_OK.";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function validFccPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

export function fccBaseUrl(port: number): string {
  if (!validFccPort(port)) throw new RangeError("fccPort");
  return `http://127.0.0.1:${port}`;
}

/** cli/commands.py prüft die Hülle. Die Instanzkennung stammt aus uuid4().hex. */
export function parseFccStatus(raw: unknown, port: number): FccStatus | null {
  if (!isRecord(raw) || !validFccPort(port) || raw.port !== port || typeof raw.host !== "string"
    || typeof raw.instance_id !== "string" || !/^[a-f0-9]{32}$/.test(raw.instance_id)
    || (raw.status !== "running" && raw.status !== "stopping")
    || !Array.isArray(raw.provider_status) || !isRecord(raw.cached_models)) return null;
  // Der Pin meldet hier weder die vollständige Weiterleitung noch Anbieter-Kontingente.
  return { instanceId: raw.instance_id, port, state: raw.status, targets: null, windows: [] };
}

// config/provider_catalog.py am geprüften Pin. Keine frei wählbaren Anzeigenamen oder URLs ausgeben.
const catalog = new Map<string, string>([
  ["nvidia_nim", "NVIDIA NIM"], ["open_router", "OpenRouter"], ["groq", "Groq"],
  ["cline_pass", "ClinePass"], ["openai", "OpenAI / ChatGPT"], ["openai_api", "OpenAI API"],
  ["anthropic", "Anthropic"], ["github_copilot", "GitHub Copilot"], ["xai", "xAI (Grok)"],
  ["alibaba_cloud", "Alibaba Cloud"], ["qwencloud", "QwenCloud Token Plan"],
  ["qwencloud_coding", "QwenCloud Coding Plan"], ["together", "Together AI"], ["deepinfra", "DeepInfra"],
  ["siliconflow", "SiliconFlow"], ["nebius", "Nebius Token Factory"], ["chutes", "Chutes"],
  ["featherless", "Featherless AI"], ["agnes", "Agnes AI"], ["zenmux", "ZenMux"], ["wandb", "W&B Inference"],
  ["azure_openai", "Azure OpenAI"], ["gemini", "Gemini"], ["vertex", "Google Vertex AI"],
  ["deepseek", "DeepSeek"], ["mistral", "Mistral"], ["mistral_codestral", "Mistral Codestral"],
  ["opencode_zen", "OpenCode Zen"], ["opencode_go", "OpenCode Go"], ["vercel", "Vercel AI Gateway"],
  ["bedrock", "Amazon Bedrock"], ["huggingface", "Hugging Face"], ["cohere", "Cohere"], ["wafer", "Wafer"],
  ["kimi", "Kimi"], ["kimi_code", "Kimi Code"], ["kilo", "Kilo.ai"], ["minimax", "MiniMax"],
  ["cerebras", "Cerebras"], ["sambanova", "SambaNova"], ["fireworks", "Fireworks"], ["novita", "Novita AI"],
  ["cloudflare", "Cloudflare"], ["zai", "Z.ai Coding Plan"], ["zai_api", "Z.ai API"],
  ["tokenrouter", "TokenRouter"], ["nararoute", "NaraRoute"], ["poolside", "Poolside AI"],
  ["llm7", "LLM7.io"], ["scaleway", "Scaleway"], ["lightning", "Lightning AI"],
  ["experiential", "Experiential Labs"], ["cheaperinference", "Cheaper Inference"],
  ["orcarouter", "OrcaRouter"], ["atlascloud", "Atlas Cloud"], ["xkiro", "xKiro"], ["opper", "Opper"],
  ["ollama_cloud", "Ollama Cloud"], ["lmstudio", "LM Studio"], ["llamacpp", "LLaMA.cpp"], ["ollama", "Ollama"],
]);

// Nur geprüfte Namen dürfen aus dem Status in Modellanweisungen gelangen.
const targetNames = new Set([...catalog.values(), "NVIDIA", "OpenAI"]);
export function knownFccTarget(name: string): boolean {
  return targetNames.has(name);
}

const tiers = ["MODEL", "MODEL_FABLE", "MODEL_OPUS", "MODEL_SONNET", "MODEL_HAIKU"];

// Nur zum Vergleich mit der Konfiguration. Diese Adressen werden nie aufgerufen.
const configurableBases = new Map<string, [string, string | null]>([
  ["lmstudio", ["LM_STUDIO_BASE_URL", "http://localhost:1234/v1"]],
  ["llamacpp", ["LLAMACPP_BASE_URL", "http://localhost:8080/v1"]],
  ["ollama", ["OLLAMA_BASE_URL", "http://localhost:11434"]],
  ["alibaba_cloud", ["ALIBABA_CLOUD_BASE_URL", "https://dashscope-intl.aliyuncs.com/compatible-mode/v1"]],
  ["bedrock", ["BEDROCK_BASE_URL", "https://bedrock-mantle.us-east-1.api.aws/v1"]],
  ["azure_openai", ["AZURE_OPENAI_BASE_URL", null]],
]);

function knownBase(id: string, fields: unknown[]): boolean {
  const base = configurableBases.get(id);
  if (!base) return true;
  const [key, expected] = base;
  const matches = fields.filter(field => isRecord(field) && field.key === key);
  return expected !== null && matches.length === 1 && isRecord(matches[0]) && matches[0].value === expected;
}

function modelRefs(fields: unknown[]): unknown[] | null {
  const models = new Map<string, unknown>();
  for (const field of fields) {
    if (!isRecord(field) || typeof field.key !== "string") return null;
    if (field.key !== "MODEL" && !field.key.startsWith("MODEL_")) continue;
    if (models.has(field.key) || (!tiers.includes(field.key) && field.key !== "MODEL_FALLBACKS")) return null;
    models.set(field.key, field.value);
  }
  const refs = tiers.map(key => models.get(key)).filter((ref, i) => i === 0 || ref !== null);
  const encoded = models.get("MODEL_FALLBACKS");
  if (encoded === null) return refs;
  if (typeof encoded !== "string") return null;
  try {
    const chain: unknown = JSON.parse(encoded);
    if (!Array.isArray(chain)) return null;
    for (const entry of chain) {
      if (!isRecord(entry)) return null;
      refs.push(entry.model);
    }
    return refs;
  } catch {
    return null;
  }
}

export function fccTargets(config: unknown, activeStatus?: unknown): string[] | null {
  if (!isRecord(config) || !Array.isArray(config.fields) || !Array.isArray(config.provider_status)) return null;
  const refs = modelRefs(config.fields);
  if (!refs) return null;
  // Bei ausstehendem Neustart können gespeicherte und aktive Einstellungen abweichen.
  if (activeStatus !== undefined && (!isRecord(activeStatus) || !Array.isArray(activeStatus.pending_fields)
    || activeStatus.pending_fields.length !== 0 || activeStatus.model !== refs[0] || typeof refs[0] !== "string"
    || activeStatus.provider !== refs[0].split("/", 1)[0])) return null;
  const providers = new Map<string, unknown>();
  for (const row of config.provider_status) {
    if (!isRecord(row) || typeof row.provider_id !== "string" || providers.has(row.provider_id)) return null;
    providers.set(row.provider_id, row.display_name);
  }
  const targets = new Set<string>();
  for (const ref of refs) {
    if (typeof ref !== "string") return null;
    const slash = ref.indexOf("/");
    if (slash < 1 || !ref.slice(slash + 1).trim()) return null;
    const id = ref.slice(0, slash);
    const name = catalog.get(id);
    if (!name || providers.get(id) !== name || !knownBase(id, config.fields)) return null;
    if (id === "nvidia_nim") targets.add("NVIDIA");
    else if (id === "openai" || id === "openai_api") targets.add("OpenAI");
    else targets.add(name);
  }
  return [...targets];
}

export function validProbeResponse(raw: unknown): boolean {
  if (!isRecord(raw) || raw.error != null || raw.object !== "chat.completion"
    || !Array.isArray(raw.choices) || raw.choices.length !== 1) return false;
  const choice: unknown = raw.choices[0];
  if (!isRecord(choice) || choice.error != null || choice.index !== 0 || choice.finish_reason !== "stop") return false;
  const message = choice.message;
  return isRecord(message) && message.error == null && message.role === "assistant"
    && typeof message.content === "string" && message.content.trim() === "GLASSCOCKPIT_OK"
    && !message.refusal && !message.tool_calls;
}
