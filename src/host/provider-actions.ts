import type { HandoffCheck } from "../core/handoff-check";
import { supportsHandoff, type Provider } from "../core/providers";
import type { SendStep } from "../core/send";
import type { SessionHandle } from "../core/session-manager";
import type { Texts } from "../core/texts/en";
import type { AutoHandoffHost } from "./auto-handoff";
import { guardedClearInsert } from "./clear-guard";

export type ProviderAction = "handoff" | "reset";
export type ProviderActionResult = "inserted" | "sent" | "blocked" | "cancelled";

export interface ProviderActionDeps {
  provider: Provider;
  /** Gemeinsamer Schlüssel aller Splits. Ohne Schlüssel gilt die Sperre je Deps-Objekt. */
  binding?: object;
  current(): boolean;
  clean(): boolean;
  revision(): number;
  questionOpen(): boolean;
  handoffAvailable(): boolean;
  checkEnabled(): boolean;
  check(): Promise<HandoffCheck | null>;
  confirm(gaps: string[]): Promise<boolean>;
  insert(text: string): void;
  submit(text: string): boolean;
  texts(): Texts;
  notify?(message: string): void;
}

const pending = new WeakSet<object>();

/** Verzögerte Schritte gelten nur für denselben Griff und die eigene letzte Einfügung. */
export function writeSessionSteps(
  id: string, handle: SessionHandle, steps: SendStep[],
  input: Pick<AutoHandoffHost, "inputRevision" | "pluginInsert" | "pluginSend">,
  current: () => boolean, automatic = false,
): boolean {
  let revision = input.inputRevision(id);
  let wrote = false;
  for (const step of steps) {
    const write = () => {
      if (!handle.isCurrent() || !current() || input.inputRevision(id) !== revision) return;
      handle.write(step.data);
      if (step.data.endsWith("\r")) input.pluginSend(id, automatic);
      else input.pluginInsert(id, automatic);
      revision = input.inputRevision(id);
      wrote = true;
    };
    if (step.delayMs <= 0) write();
    else if (wrote) window.setTimeout(write, step.delayMs);
  }
  return wrote;
}

export async function runProviderAction(action: ProviderAction, deps: ProviderActionDeps): Promise<ProviderActionResult> {
  const binding = deps.binding ?? deps;
  if (pending.has(binding)) return "blocked";
  pending.add(binding);
  try {
    return await perform(action, deps);
  } finally {
    pending.delete(binding);
  }
}

async function perform(action: ProviderAction, d: ProviderActionDeps): Promise<ProviderActionResult> {
  const revision = d.revision();
  const valid = () => {
    if (!d.current()) return false;
    if (d.questionOpen()) {
      d.notify?.(d.texts()["provider.questionBlocked"]);
      return false;
    }
    if (!d.clean()) {
      d.notify?.(d.texts()["provider.inputBlocked"]);
      return false;
    }
    return d.revision() === revision;
  };
  if (!valid()) return "blocked";
  if (action === "handoff") {
    if (!supportsHandoff(d.provider) || !d.handoffAvailable()) return "blocked";
    return d.submit(d.texts()["provider.requestHandoff"]) ? "sent" : "blocked";
  }

  let result: ProviderActionResult = "blocked";
  await guardedClearInsert({
    enabled: () => d.checkEnabled(),
    check: () => d.check(),
    confirm: async gaps => {
      if (!valid()) return false;
      const yes = await d.confirm(gaps);
      if (!yes && valid()) result = "cancelled";
      return yes;
    },
    insert: () => {
      if (!valid()) return;
      d.insert(d.provider.reset);
      result = "inserted";
    },
    log: message => console.warn(`[glasscockpit] ${message}`),
  });
  return result;
}
