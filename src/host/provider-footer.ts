import { isFccKind, type Provider } from "../core/providers";
import { limitDuration, type contextLevel, type ProviderStatus } from "../core/provider-status";
import type { Texts } from "../core/texts/en";
import type { ProviderAction } from "./provider-actions";

export interface FooterState {
  provider: Provider;
  status: ProviderStatus;
  nowMs: number;
  level: ReturnType<typeof contextLevel>;
  disabled: Partial<Record<"handoff" | "reset" | "signals" | "warning" | "help", string>>;
}

function meter(parent: HTMLElement, label: string, value: number): void {
  const progress = parent.ownerDocument.createElement("progress");
  progress.max = 100;
  progress.value = value;
  progress.setAttribute("aria-label", label);
  parent.append(progress, `${Math.round(value)}%`);
}

function renderLimits(el: HTMLElement, { status, nowMs, provider }: FooterState, t: Texts): void {
  const locale = t["dashboard.pull.locale"];
  const today = new Date(nowMs).toDateString();
  el.replaceChildren();
  el.title = [t["footer.limits"], status.planType].filter(Boolean).join(" · ");
  const addLabel = (label: string) => {
    const span = el.ownerDocument.createElement("span");
    span.textContent = label;
    el.append(span);
  };
  if (status.noFiveHour) addLabel(t["cockpit.noFiveHourLimit"]);
  for (const minutes of status.resetMinutes ?? []) addLabel(`${limitDuration(minutes, t)} ${t["cockpit.reset"]}`);
  for (const w of status.windows) {
    const label = limitDuration(w.minutes, t);
    const date = new Date(w.resetsAt * 1000);
    if (!Number.isFinite(date.getTime())) continue;
    if (date.getTime() <= nowMs) {
      addLabel(`${label} ${t["cockpit.reset"]}`);
      continue;
    }
    addLabel(label);
    meter(el, label, w.percent);
    const time = el.ownerDocument.createElement("time");
    time.dateTime = date.toISOString();
    time.textContent = date.toLocaleString(locale, {
      ...(date.toDateString() === today ? {} : { day: "2-digit", month: "2-digit", year: "numeric" }),
      hour: "2-digit", minute: "2-digit",
    });
    time.setAttribute("aria-label", `${t["footer.resetAt"]} ${time.textContent}`);
    el.append(time);
  }
  if (!el.hasChildNodes()) {
    const reason = status.limitState === "error" ? t[isFccKind(provider.id) ? "fcc.server" : "footer.limitError"]
      : status.limitState === "unreported" ? t["footer.missing"] : t["cockpit.noData"];
    el.textContent = reason;
    el.title += " · " + reason;
  }
}

function availability(el: HTMLElement, reason?: string): void {
  el.title = reason ?? "";
  if (reason) el.setAttribute("aria-disabled", "true");
  else el.removeAttribute("aria-disabled");
}

interface FooterActions {
  run(action: ProviderAction): void;
  help(): void;
  update?: () => void;
}

export class ProviderFooter {
  private readonly root: HTMLElement;
  private readonly actions: FooterActions;
  private readonly texts: () => Texts;
  private parts: ReturnType<ProviderFooter["mount"]> | null = null;
  private disposed = false;
  private readonly onClick = (event: MouseEvent): void => {
    const parts = this.parts;
    if (!parts) return;
    if (event.target === parts.help) return this.actions.help();
    if (parts.update && event.target === parts.update) this.actions.update?.();
    for (const action of ["handoff", "reset"] as const) {
      if (event.target === parts[action] && !parts[action].disabled) this.actions.run(action);
    }
  };

  constructor(root: HTMLElement, actions: FooterActions, texts: () => Texts) {
    this.root = root;
    this.actions = actions;
    this.texts = texts;
  }

  // Beim Aktualisieren bleiben die Knöpfe, der Tastaturfokus und die Scrollposition erhalten.
  private mount() {
    const part = <K extends "span" | "button">(tag: K, name: string) => {
      const el = this.root.ownerDocument.createElement(tag);
      el.dataset.part = name;
      this.root.append(el);
      return el;
    };
    const button = (action: ProviderAction | "help") => {
      const el = part("button", action);
      el.type = "button";
      return el;
    };
    this.root.addEventListener("click", this.onClick);
    return {
      update: null as HTMLButtonElement | null,
      badge: part("span", "badge"), model: part("span", "model"), effort: part("span", "effort"),
      context: part("span", "context"), limits: part("span", "limits"), signals: part("span", "signals"),
      warning: part("span", "warning"), handoff: button("handoff"), reset: button("reset"), help: button("help"),
    };
  }

  render(state: FooterState | null): void {
    if (this.disposed) return;
    if (!state) {
      this.root.removeEventListener("click", this.onClick);
      this.parts = null;
      this.root.replaceChildren();
      return;
    }
    const p = this.parts ??= this.mount();
    const { provider, status, level, disabled } = state;
    const t = this.texts();
    p.badge.dataset.badge = provider.badge;
    p.badge.textContent = provider.name;
    if (isFccKind(provider.id)) p.badge.append(" · " + (status.targets?.join(", ") || t["fcc.targetUnknown"]));
    if (status.outdatedScript) {
      if (!p.update) {
        p.update = this.root.ownerDocument.createElement("button");
        p.update.type = "button";
        p.update.dataset.part = "update";
        p.badge.after(p.update);
      }
      p.update.textContent = t["footer.outdated"] + " · " + t["footer.update"];
    } else {
      p.update?.remove();
      p.update = null;
    }
    p.model.textContent = status.model ?? "—";
    p.model.title = status.model ?? t["footer.missing"];
    p.effort.textContent = status.effort ?? "—";
    p.effort.title = status.effort ? t["cockpit.field.effort"] : t["footer.missing"];
    const context = t["cockpit.field.gaugeLeft"];
    p.context.textContent = context;
    if (status.contextPercent !== null) meter(p.context, context, status.contextPercent);
    else p.context.append(" —");
    if (status.tokens !== null) {
      const count = status.tokens.toLocaleString(t["dashboard.pull.locale"]);
      p.context.append(` (${count})`);
      if (level === "unknown") p.context.append(" · " + t["footer.stale"]);
      p.context.title = t["cockpit.currentTokens"](count);
    } else p.context.title = t["footer.noContext"];
    renderLimits(p.limits, state, t);
    p.signals.textContent = disabled.signals ? t["footer.signals"]
      : status.signal === "done" ? t["footer.done"]
      : status.signal ? t[`cockpit.lamp.${status.signal}`] : t["footer.signals"];
    p.signals.dataset.signal = disabled.signals ? "" : status.signal ?? "";
    p.warning.dataset.level = disabled.warning ? "unknown" : level;
    p.warning.textContent = disabled.warning || level === "unknown" ? t["footer.warning"] : t[`footer.${level}`];
    p.help.textContent = "?";
    p.help.title = disabled.help ?? t["help.title"];
    p.help.disabled = !!disabled.help;
    p.help.setAttribute("aria-label", t["help.title"]);
    p.handoff.textContent = t["cockpit.field.handoff"];
    p.reset.textContent = t[provider.reset === "/new " ? "footer.new" : "footer.clear"];
    for (const part of ["signals", "warning", "handoff", "reset"] as const) availability(p[part], disabled[part]);
    p.handoff.disabled = !!disabled.handoff;
    p.reset.disabled = !!disabled.reset;
  }

  dispose(): void {
    this.render(null);
    this.disposed = true;
  }
}
