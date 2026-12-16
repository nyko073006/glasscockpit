import { FCC_COMMIT } from "./fcc-release";
import type { SessionStore } from "./session-store";

export function fccSetupReady(store: Pick<SessionStore, "settings" | "fccReady">, expectedPort?: number): boolean {
  const port = store.settings().fccPort;
  return (expectedPort === undefined || port === expectedPort) && store.fccReady(FCC_COMMIT, port);
}

/** Erst eine erfolgreiche Modellprobe schließt die Einrichtung ab. */
export type FccSetupStep = "notice" | "uv" | "install" | "conflict" | "unreadable" | "server" | "admin" | "probe" | "ready";
export type FccSetupEvent = "accept" | "uv-missing" | "uv-found" | "installed" | "conflict" | "unreadable" | "recheck" | "server-ready" | "admin-opened" | "probe-ok" | "probe-failed";

const transitions: Record<FccSetupStep, Partial<Record<FccSetupEvent, FccSetupStep>>> = {
  notice: { accept: "uv" },
  uv: { "uv-found": "install" },
  install: { installed: "server", conflict: "conflict", unreadable: "unreadable", "uv-missing": "uv" },
  unreadable: { recheck: "install" },
  // Abweichende Installation: nur der Nutzer räumt sie auf, danach wird neu geprüft.
  conflict: { recheck: "install" },
  server: { "server-ready": "admin" },
  admin: { "admin-opened": "probe" },
  probe: { "probe-ok": "ready" },
  ready: {},
};

export function nextFccSetupStep(step: FccSetupStep, event: FccSetupEvent): FccSetupStep {
  return transitions[step][event] ?? step;
}
