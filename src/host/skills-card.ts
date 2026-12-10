import { type ItemView, Notice } from "obsidian";
import { texts, type Language } from "../core/i18n";
import type { LaunchEntry } from "../core/discovery";
import { filterSkills, rankSkills } from "../core/recents";
import type { CockpitSettings } from "../core/settings";

export interface SkillsCardDeps {
  uiLanguage: () => Language;
  settings: () => CockpitSettings;
  onSettingsChange: (cb: (s: CockpitSettings) => void) => () => void;
  /** Skills frisch von der Platte (Quelle wie der Launcher). */
  discover: () => Promise<LaunchEntry[]>;
  recentSkills: () => string[];
  onRecentsChange: (cb: () => void) => () => void;
  /** `/name` plus Enter an die zuletzt aktive Claude-Sitzung; Prüfung, Notice und „zuletzt benutzt“ macht das Plugin. */
  run: (name: string) => void;
}

/** Karte „Skills“: Knöpfe der zuletzt benutzten und übrigen Skills, darüber eine Suche. */
export class SkillsCard {
  private readonly owner: ItemView;
  private readonly el: HTMLElement;
  private readonly deps: SkillsCardDeps;
  private skills: LaunchEntry[] = [];
  private loaded = false;
  private query = "";
  private generation = 0;
  private titleEl: HTMLElement | null = null;
  private searchEl: HTMLInputElement | null = null;
  private refreshEl: HTMLElement | null = null;
  private resultsEl: HTMLElement | null = null;
  private running = false;

  constructor(owner: ItemView, el: HTMLElement, deps: SkillsCardDeps) {
    this.owner = owner;
    this.el = el;
    this.deps = deps;
  }

  start(): void {
    this.running = true;
    const el = this.el;
    el.empty();
    const head = el.createDiv({ cls: "cockpit-card-head cockpit-skills-head" });
    this.titleEl = head.createSpan({ cls: "cockpit-card-title" });
    const search = head.createEl("input", { type: "search", cls: "cockpit-skill-search" });
    this.searchEl = search;
    search.value = this.query;
    search.addEventListener("input", () => {
      this.query = search.value;
      this.renderResults();
    });
    search.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        search.value = "";
        this.query = "";
        this.renderResults();
      } else if (e.key === "Enter") {
        const first = filterSkills(rankSkills(this.skills, this.deps.recentSkills(), this.deps.uiLanguage()), this.query)[0];
        if (first && this.query.trim() !== "") this.deps.run(first.name);
      }
    });
    const refresh = head.createEl("button", { text: "↻", cls: "cockpit-skill-refresh" });
    this.refreshEl = refresh;
    refresh.addEventListener("click", () => void this.load());
    this.resultsEl = el.createDiv({ cls: "cockpit-card-body cockpit-skill-results" });
    // Neue Reihenfolge nach Benutzung und andere Knopfzahl: nur neu ordnen, nicht neu lesen.
    this.owner.register(this.deps.onRecentsChange(() => this.renderResults()));
    this.owner.register(this.deps.onSettingsChange(() => this.renderResults()));
    this.redraw();
    void this.load();
  }

  redraw(): void {
    if (!this.titleEl || !this.searchEl || !this.refreshEl) return;
    const t = texts(this.deps.uiLanguage());
    this.titleEl.textContent = t["skills.title"];
    this.searchEl.placeholder = t["skills.search"];
    this.refreshEl.setAttribute("aria-label", t["skills.refresh"]);
    this.renderResults();
  }

  stop(): void {
    this.running = false;
    this.generation++;
  }

  private async load(): Promise<void> {
    if (!this.running) return;
    const gen = ++this.generation;
    try {
      const found = await this.deps.discover();
      if (gen !== this.generation) return;
      this.skills = found;
      this.loaded = true;
    } catch (fehler) {
      if (gen !== this.generation) return;
      new Notice(texts(this.deps.uiLanguage())["skills.readFailed"](fehler instanceof Error ? fehler.message : String(fehler)));
    }
    this.renderResults();
  }

  private renderResults(): void {
    const box = this.resultsEl;
    if (!box) return;
    const t = texts(this.deps.uiLanguage());
    box.empty();
    if (!this.loaded) {
      box.createDiv({ text: t["skills.loading"], cls: "cockpit-hint" });
      return;
    }
    const ranked = rankSkills(this.skills, this.deps.recentSkills(), this.deps.uiLanguage());
    const searching = this.query.trim() !== "";
    const shown = searching ? filterSkills(ranked, this.query) : ranked.slice(0, this.deps.settings().skillButtons);
    if (shown.length === 0) {
      box.createDiv({ text: searching ? t["skills.noMatch"] : t["skills.empty"], cls: "cockpit-hint" });
      return;
    }
    const list = box.createDiv({ cls: searching ? "cockpit-skill-list cockpit-skill-scroll" : "cockpit-skill-list" });
    for (const skill of shown) {
      const button = list.createEl("button", { text: skill.name, cls: "cockpit-skill-button" });
      if (skill.description !== "") button.setAttribute("title", skill.description);
      button.addEventListener("click", () => this.deps.run(skill.name));
    }
  }
}
