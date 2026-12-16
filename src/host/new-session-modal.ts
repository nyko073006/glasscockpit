import { LocalizedSuggestModal } from "./localized-suggest-modal";
import type { DialogLanguage } from "./dialog-language";
import { type App, type FuzzyMatch, Notice, setIcon } from "obsidian";
import { existsSync, readdirSync, statSync } from "fs";
import { homedir } from "os";
import { hostPlatform } from "./host-platform";
import { type SessionProgram } from "../core/programs";
import { isFccKind, providerFor } from "../core/providers";
import { ChoiceModal } from "./file-viewer-modal";
import { type SessionChoice, handoffLabel, loadProjectDirs, parseExtraDirs, parseHiddenDirs, sessionChoices, vaultFirst } from "../core/new-session";

export interface NewSessionDeps extends DialogLanguage {
  vaultPath: () => string;
  programName?: string;
  projectsRoot: () => string;
  /** Nachtrag Abend 41: Einstellung „Ausgeblendete Ordner“ (Rohtext), bei jedem Öffnen frisch gelesen. */
  hiddenDirs: () => string;
  /** Einstellung „Weitere Projektordner“ (Rohtext), bei jedem Öffnen frisch gelesen. */
  extraDirs: () => string;
  /** Abend 19h: Einträge „Weiter: …“, beim Öffnen frisch gelesen. */
  handoffs: SessionChoice[];
  /** Nachtrag 40a: Leser „zuletzt benutzt“ oder undefined (Einstellung „Alphabetisch“); bei jedem Aufruf frisch, innerhalb eines Dialogs derselbe Leser. */
  lastUsed: () => ((cwd: string) => number) | undefined;
  choose: (choice: SessionChoice) => void;
  /** Nachtrag 43g: Handoff wegmachen (status: verworfen). true = geschrieben, dann verschwindet der Eintrag aus dem Dialog. */
  dismiss: (choice: SessionChoice) => Promise<boolean>;
}

/** „Neue Sitzung“: Vault, Home und jeder Ordner unter dem Projekte-Ordner, bei jedem Öffnen neu gelesen. */
export class NewSessionModal extends LocalizedSuggestModal<SessionChoice> {
  private readonly deps: NewSessionDeps;
  private warned = false; // getItems läuft bei jeder Eingabe, die Notice nur einmal je Modal
  /** Nachtrag 43g: Handoffs dieses Dialogs; weggemachte fallen hier raus, deps.handoffs bleibt unverändert. */
  private handoffs: SessionChoice[];

  constructor(app: App, deps: NewSessionDeps) {
    super(app, deps);
    this.deps = deps;
    this.handoffs = [...deps.handoffs];
  }

  protected placeholder(): string {
    return this.deps.programName ? this.t["dialog.programCwd"](this.deps.programName) : this.t["dialog.newSession"];
  }

  getItems(): SessionChoice[] {
    const home = homedir();
    const { root, dirs, error } = loadProjectDirs(this.deps.projectsRoot(), home, (r) =>
      readdirSync(r, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name),
      hostPlatform(),
    );
    if (error !== undefined) {
      console.warn(`Glasscockpit: Projekte-Ordner nicht lesbar (${root}), nur Vault und Home`, error);
      if (!this.warned) new Notice(this.t["dialog.projectsError"](root, error), 10000);
      this.warned = true;
    }
    const extra = parseExtraDirs(this.deps.extraDirs(), home, hostPlatform()).filter((d) => {
      try { return existsSync(d) && statSync(d).isDirectory(); } catch { return false; }
    });
    const choices = sessionChoices(this.deps.vaultPath(), home, root, dirs, this.deps.lastUsed(), parseHiddenDirs(this.deps.hiddenDirs()), hostPlatform(), extra);
    return [...this.handoffs, ...choices];
  }

  /** „claude (Vault)“ steht vor den Projekten, offene Handoffs („Weiter“) stehen davor: Enter ohne Eingabe nimmt den obersten Eintrag, bei offenen Handoffs also „Weiter“, sonst den Vault. */
  protected sameItem(a: SessionChoice, b: SessionChoice): boolean {
    if (a.catalog || b.catalog) return a.catalog === b.catalog;
    return a.cwd === b.cwd && a.handoff?.path === b.handoff?.path && a.baseName === b.baseName;
  }

  protected orderedSuggestions(query: string): FuzzyMatch<SessionChoice>[] {
    const r = vaultFirst(super.orderedSuggestions(query), this.deps.vaultPath(), (m) => m.item.cwd);
    const catalog = r.filter(match => match.item.catalog);
    if (catalog.length) {
      const rank = new Map(this.handoffs.map((choice, index) => [choice, index]));
      catalog.sort((a, b) => rank.get(a.item)! - rank.get(b.item)!);
    }
    // Erst nach der Suche begrenzen, damit ältere Handoffs erreichbar bleiben.
    return [...catalog.slice(0, 10), ...r.filter(m => m.item.handoff), ...r.filter(m => !m.item.catalog && !m.item.handoff)];
  }

  getItemText(item: SessionChoice): string {
    if (item.catalog) {
      const origins = item.catalog.origins.map(origin => origin.source === "vault" ? this.t["dialog.catalogVault"] :
        this.t["dialog.catalogWorktree"](origin.cwd.split(/[\\/]/).pop() || origin.cwd));
      return item.label + " · " + [...new Set(origins)].join(", ");
    }
    const h = item.handoff;
    if (h?.project !== undefined) return handoffLabel(h.project, h.task ?? "", h.repoMissing, this.t);
    const name = this.deps.programName;
    if (!name || item.handoff) return item.label;
    if (item.cwd === this.deps.vaultPath()) return this.t["dialog.programVault"](name);
    if (item.cwd === homedir()) return this.t["dialog.programHome"](name);
    return this.t["dialog.programFolder"](name, item.baseName);
  }

  /** Nachtrag 43g: „Weiter“-Einträge bekommen rechts ein x zum Wegmachen, mit Rückfrage. */
  protected drawSuggestion(match: FuzzyMatch<SessionChoice>, el: HTMLElement): void {
    this.drawDefaultSuggestion(match, el);
    const choice = match.item;
    if (!choice.handoff) return;
    el.addClass("cockpit-handoff-item");
    const button = el.createEl("button", { cls: "clickable-icon cockpit-handoff-dismiss", attr: { "aria-label": this.t["dialog.dismissHandoff"] } });
    setIcon(button, "x");
    // Klick und mousedown nicht an die Liste weitergeben, sonst startet der Eintrag die Sitzung.
    button.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); });
    button.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.confirmDismiss(choice);
    });
  }

  private confirmDismiss(choice: SessionChoice): void {
    new ChoiceModal(this.app, t => t["dialog.confirmDismiss"], t => t["dialog.dismissMessage"](this.getItemText(choice)), [
      { label: t => t["dialog.cancel"], action: () => this.inputEl.focus() },
      {
        label: t => t["dialog.dismiss"],
        warning: true,
        action: () => void this.deps.dismiss(choice).then((ok) => {
          if (ok) this.handoffs = this.handoffs.filter((h) => h.handoff?.path !== choice.handoff?.path);
          // Liste neu aufbauen, Eingabe behalten.
          this.inputEl.dispatchEvent(new Event("input"));
          this.inputEl.focus();
        }),
      },
    ], this.language).open();
  }

  onChooseItem(item: SessionChoice): void {
    this.deps.choose(item);
  }
}

export class ProgramModal extends LocalizedSuggestModal<SessionProgram> {
  private readonly programs: SessionProgram[];
  private readonly choose: (program: SessionProgram) => void;

  constructor(app: App, language: DialogLanguage, programs: SessionProgram[], choose: (program: SessionProgram) => void) {
    super(app, language);
    this.programs = programs;
    this.choose = choose;
  }

  protected drawSuggestion(match: FuzzyMatch<SessionProgram>, el: HTMLElement): void {
    this.drawDefaultSuggestion(match, el);
  }

  protected placeholder(): string {
    return this.t["dialog.program"];
  }

  getItems(): SessionProgram[] {
    return this.programs;
  }

  getItemText(item: SessionProgram): string {
    const provider = providerFor(item.kind);
    return isFccKind(item.kind) ? this.t["program.fcc"] : provider?.name ?? item.name;
  }

  onChooseItem(item: SessionProgram): void {
    this.choose(item);
  }
}
