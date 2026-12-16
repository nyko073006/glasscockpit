import type { SessionKind } from "./session-model";

export type ProviderId = "claude" | "codex" | "fcc-proxy";

export interface Provider {
  id: ProviderId;
  name: string;
  badge: "orange" | "blue" | "green";
  binary: string;
  launch: "claude-cli" | "codex-cli";
  status: "claude-files" | "codex-rollout" | "fcc-files";
  signals: "osc" | "hook-file";
  reset: "/clear " | "/new ";
  resume: boolean;
  handoff: boolean;
  autoHandoff: boolean;
  contextWarning: boolean;
  ide: boolean;
  transcript: boolean;
  catalog: "vault" | "worktrees";
  titlePrefix: string | null;
}

const CLAUDE = {
  id: "claude", name: "Claude Code", badge: "orange", binary: "claude",
  launch: "claude-cli", status: "claude-files", signals: "osc", reset: "/clear ",
  resume: true, handoff: true, autoHandoff: true, contextWarning: true,
  ide: true, transcript: true, catalog: "vault", titlePrefix: null,
} as const;

const PROVIDERS = {
  claude: CLAUDE,
  codex: {
    id: "codex", name: "Codex", badge: "blue", binary: "codex",
    launch: "codex-cli", status: "codex-rollout", signals: "hook-file", reset: "/new ",
    resume: true, handoff: true, autoHandoff: false, contextWarning: false,
    ide: false, transcript: false, catalog: "worktrees", titlePrefix: "codex",
  },
  "fcc-proxy": {
    ...CLAUDE, id: "fcc-proxy", name: "FCC", badge: "green", status: "fcc-files", titlePrefix: "FCC",
  },
} satisfies { [Id in ProviderId]: Provider & { id: Id } };

export const PROVIDER_IDS: readonly ProviderId[] = Object.values(PROVIDERS).map(provider => provider.id);
const AGENT: Provider = { ...PROVIDERS.claude, handoff: false, autoHandoff: false };

export function isProviderId(value: unknown): value is ProviderId {
  return PROVIDER_IDS.some(id => id === value);
}

export function providerFor(kind: SessionKind | null | undefined): Provider | null {
  if (kind === "agent") return AGENT;
  return isProviderId(kind) ? PROVIDERS[kind] : null;
}

export function isFccKind(kind: SessionKind | null | undefined): boolean {
  return providerFor(kind)?.status === "fcc-files";
}

/** Gemeinsame Voraussetzung für Übergabekanal, Startauftrag und manuelle Anforderung. */
export function supportsHandoff(provider: Provider | null): provider is Provider & { handoff: true } {
  return provider?.handoff === true;
}
