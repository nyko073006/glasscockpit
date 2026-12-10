import { type DialogLanguage, dialogTexts } from "./dialog-language";
import { ItemView, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import { buildDiffView, diffTabTitle, displayPath, hunkHeader } from "../core/diff-view-model";
import type { DiffRequest } from "../core/diff-sessions";
import { CSS_PREFIX, VIEW_TYPE_DIFF } from "../core/constants";
import type { Decision } from "../core/ide-diff";
import type { Platform } from "../core/platform-path";

// Diff-Ansicht (Abend 17): ein Tab je Diff mit Kopf (Pfad, Zusammenfassung, Annehmen/Ablehnen) und farbigem, zeilenweisem
// Diff. Alle Rechnung liegt in core (line-diff, diff-view-model); hier nur DOM. Die Ansicht schreibt nie eine Datei.

export interface DiffViewDeps extends DialogLanguage {
  /** Offene Anfrage zur Tab-id; null, wenn der Diff schon beendet ist (etwa ein nach dem Neustart wiederhergestellter Tab). */
  lookup: (id: string) => DiffRequest | null;
  decide: (id: string, decision: Decision) => void;
  /** Der Tab wurde geschlossen (auch durch uns nach einer Entscheidung: dann ist die id schon veraltet und es passiert nichts). */
  closed: (id: string) => void;
  vaultBase: () => string | null;
  /** Abend 42: Plattform der Pfade in der Anzeige (Titel, Kopfzeile). */
  platform: Platform;
}

const c = (name: string): string => `${CSS_PREFIX}${name}`;

export class DiffView extends ItemView {
  private id: string | null = null;
  private req: DiffRequest | null = null;
  private refreshLabels?: () => void;
  private readonly deps: DiffViewDeps;

  constructor(leaf: WorkspaceLeaf, deps: DiffViewDeps) {
    super(leaf);
    this.deps = deps;
    this.navigation = false;
    const stop = deps.onTextChange?.(() => this.refreshLabels?.());
    if (stop) this.register(stop);
  }

  getViewType(): string {
    return VIEW_TYPE_DIFF;
  }

  getDisplayText(): string {
    return this.req ? diffTabTitle(this.req.newFilePath, this.deps.platform) : "Diff";
  }

  getIcon(): string {
    return "git-compare";
  }

  getState(): Record<string, unknown> {
    return { id: this.id, tab: this.req?.tabName, client: this.req?.clientId };
  }

  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    await super.setState(state, result);
    const id = typeof (state as { id?: unknown } | null)?.id === "string" ? (state as { id: string }).id : null;
    this.id = id;
    this.refreshLabels = undefined;
    this.req = id === null ? null : this.deps.lookup(id);
    // Tab-Titel neu lesen; updateHeader ist nicht in der öffentlichen obsidian.d.ts, die Methode gibt es seit Jahren.
    (this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();
    if (this.req && id !== null) {
      this.render(this.req, id);
    } else {
      // Tab aus einer früheren Sitzung: Der Diff, auf den Claude wartete, gibt es nicht mehr.
      this.contentEl.empty();
      this.contentEl.createDiv({ cls: c("diff-gone"), text: dialogTexts(this.deps)["dialog.diffGone"] });
      window.setTimeout(() => this.leaf.detach(), 0);
    }
  }

  async onClose(): Promise<void> {
    // Schließen ohne Entscheidung heißt Ablehnen; nach einer Entscheidung ist die id schon veraltet.
    if (this.id !== null) this.deps.closed(this.id);
  }

  private render(req: DiffRequest, id: string): void {
    const t = dialogTexts(this.deps);
    const root = this.contentEl;
    root.empty();
    root.addClass(c("diff"));
    const model = buildDiffView(req.oldContents, req.newFileContents, 3, t);

    const head = root.createDiv({ cls: c("diff-head") });
    head.createDiv({ cls: c("diff-path"), text: displayPath(req.newFilePath, this.deps.vaultBase(), this.deps.platform) });
    const summary = head.createDiv({ cls: c("diff-summary"), text: model.summary });
    const buttons = head.createDiv({ cls: c("diff-buttons") });
    const reject = buttons.createEl("button", { text: t["dialog.reject"], cls: c("diff-reject") });
    reject.addEventListener("click", () => this.deps.decide(id, "rejected"));
    const accept = buttons.createEl("button", { text: t["dialog.accept"], cls: `mod-cta ${c("diff-accept")}` });
    accept.addEventListener("click", () => this.deps.decide(id, "accepted"));
    const oldPath = displayPath(req.oldFilePath, this.deps.vaultBase(), this.deps.platform);
    const old = req.oldFilePath !== req.newFilePath ? head.createDiv({ cls: c("diff-notes"), text: t["dialog.oldVersion"](oldPath) }) : null;
    const notes = model.notes.map(note => head.createDiv({ cls: c("diff-notes"), text: note }));

    const body = root.createDiv({ cls: c("diff-body") });
    const empty = model.hunks.length === 0 ? body.createDiv({ cls: c("diff-empty"), text: model.summary }) : null;
    const noEol: HTMLElement[] = [];
    for (const hunk of model.hunks) {
      body.createDiv({ cls: c("diff-hunk"), text: hunkHeader(hunk) });
      for (const line of hunk.lines) {
        const row = body.createDiv({ cls: `${c("diff-row")} ${c(`diff-${line.op}`)}` });
        row.createSpan({ cls: c("diff-no"), text: line.oldNo === null ? "" : String(line.oldNo) });
        row.createSpan({ cls: c("diff-no"), text: line.newNo === null ? "" : String(line.newNo) });
        row.createSpan({ cls: c("diff-sign"), text: line.op === "add" ? "+" : line.op === "del" ? "−" : " " });
        row.createSpan({ cls: c("diff-text"), text: line.text });
        if (line.noEol) noEol.push(body.createDiv({ cls: `${c("diff-row")} ${c("diff-noeol")}`, text: t["dialog.noEol"] }));
      }
    }
    this.refreshLabels = () => {
      const current = dialogTexts(this.deps);
      const translated = buildDiffView(req.oldContents, req.newFileContents, 3, current);
      summary.setText(translated.summary);
      empty?.setText(translated.summary);
      reject.setText(current["dialog.reject"]);
      accept.setText(current["dialog.accept"]);
      old?.setText(current["dialog.oldVersion"](oldPath));
      notes.forEach((el, i) => el.setText(translated.notes[i]));
      noEol.forEach(el => el.setText(current["dialog.noEol"]));
    };
  }
}
