import { homedir } from "node:os";
import type { ItemView } from "obsidian";
import { USAGE_SNAPSHOT_FILE } from "../core/constants";
import { texts, type Language } from "../core/i18n";
import { Observable } from "../core/observable";
import { expandHome } from "../core/settings";
import { dropDeadFiveHour, parseUsageSnapshot, type TokenCounter, type UsageSnapshot, usageView } from "../core/usage";
import { hostPlatform } from "./host-platform";
import { readSnapshotFile, type SnapshotRead } from "./usage-fs";

export interface UsageCardDeps {
  uiLanguage: () => Language;
  /** Der Zähler gehört dem Plugin; die Karte zeigt nur seinen Stand. */
  counter: TokenCounter;
}

/**
 * Karte „Usage“: Limits aus dem Schnappschuss der Statuszeile, Output-Tokens von heute vom Zähler des Plugins.
 * Die Karte rechnet und taktet nicht selbst: Sie meldet sich beim Zähler an, liest bei jeder Meldung den
 * Schnappschuss neu und stößt beim Öffnen einen Lauf an (der Zähler entscheidet, ob der letzte alt genug ist).
 * Kein Kindprozess, kein Netz, nur node:fs/promises.
 * `data` ist der gelesene Schnappschuss (null: kein lesbarer Stand); die Instrumente der Cockpit-Ansicht lesen ihn von hier.
 */
export class UsageCard {
  readonly data = new Observable<UsageSnapshot | null>(null);
  private readonly el: HTMLElement;
  private readonly deps: UsageCardDeps;
  private readonly snapshotPath: string;
  private snapshot: SnapshotRead | null = null;
  private unsubscribe: (() => void) | null = null;
  private generation = 0;

  constructor(_owner: ItemView, el: HTMLElement, deps: UsageCardDeps) {
    this.el = el;
    this.deps = deps;
    this.snapshotPath = expandHome(USAGE_SNAPSHOT_FILE, homedir(), hostPlatform());
  }

  start(): void {
    this.redraw();
    this.unsubscribe = this.deps.counter.subscribe(() => void this.refresh());
    void this.refresh();
    void this.deps.counter.requestRun();
  }

  stop(): void {
    this.generation++;
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private async refresh(): Promise<void> {
    const gen = this.generation;
    const snapshot = await readSnapshotFile(this.snapshotPath);
    if (gen !== this.generation) return;
    this.snapshot = snapshot;
    this.data.set(snapshot.kind === "ok" ? parseUsageSnapshot(snapshot.text) : null);
    this.redraw();
  }

  redraw(): void {
    const lang = this.deps.uiLanguage();
    const t = texts(lang);
    const number = (n: number) => n.toLocaleString(lang === "de" ? "de-DE" : "en-US");
    const el = this.el;
    el.empty();
    const head = el.createDiv({ cls: "cockpit-card-head cockpit-usage-head" });
    head.createSpan({ text: t["usage.title"], cls: "cockpit-card-title" });
    const date = head.createSpan({ cls: "cockpit-card-date" });
    const body = el.createDiv({ cls: "cockpit-card-body cockpit-usage" });

    const snap = this.snapshot;
    if (snap === null) {
      body.createDiv({ text: t["usage.loading"], cls: "cockpit-hint" });
    } else if (snap.kind === "missing") {
      body.createDiv({ text: t["usage.missing"], cls: "cockpit-hint" });
    } else if (snap.kind === "error") {
      body.createDiv({ text: t["usage.readFailed"](snap.message), cls: "cockpit-hint cockpit-usage-error" });
    } else {
      const parsed = parseUsageSnapshot(snap.text);
      if (parsed === null) {
        body.createDiv({ text: t["usage.readFailed"](t["usage.invalidJson"]), cls: "cockpit-hint cockpit-usage-error" });
      } else {
        const now = Date.now();
        // Nachtrag 44a: abgelaufenes 5h-Fenster ohne Nachfolger zeigt keine Zeile
        const view = usageView(dropDeadFiveHour(parsed, now).snapshot, now, t);
        date.setText(t["usage.updated"](view.ageText));
        if (view.rows.length === 0) body.createDiv({ text: t["usage.noLimits"], cls: "cockpit-hint" });
        for (const row of view.rows) {
          const line = body.createDiv({ cls: "cockpit-usage-row" });
          line.createSpan({ text: row.label, cls: "cockpit-usage-label" });
          const bar = line.createDiv({ cls: "cockpit-usage-bar" });
          const fill = bar.createDiv({ cls: "cockpit-usage-fill" });
          fill.style.width = `${row.percent ?? 0}%`;
          fill.toggleClass("cockpit-usage-high", (row.percent ?? 0) >= 90);
          line.createSpan({ text: row.text, cls: row.expired ? "cockpit-usage-text cockpit-hint" : "cockpit-usage-text" });
        }
      }
    }

    const tokens = this.deps.counter.state();
    const tokenLine = body.createDiv({ cls: "cockpit-usage-tokens" });
    if (tokens.kind === "loading") tokenLine.setText(t["usage.tokensLoading"]);
    else if (tokens.kind === "error") tokenLine.setText(t["usage.tokensFailed"](tokens.message));
    else {
      tokenLine.setText(t["usage.tokens"](number(tokens.count.tokens)));
      body.createDiv({ text: t["usage.skipped"](number(tokens.count.skipped), number(tokens.count.lines)), cls: "cockpit-hint cockpit-usage-skipped" });
    }
  }
}
