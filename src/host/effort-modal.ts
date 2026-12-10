import { LocalizedSuggestModal } from "./localized-suggest-modal";
import type { DialogLanguage } from "./dialog-language";
import { type App, type FuzzyMatch } from "obsidian";
import { EFFORT_STEPS } from "../core/constants";
import type { EffortStep } from "../core/effort";

/** Auswahl der Stufe für die nächste Claude-Sitzung; die aktuelle ist markiert. Gespeichert wird im Aufrufer. */
export class EffortModal extends LocalizedSuggestModal<EffortStep> {
  private readonly current: EffortStep;
  private readonly choose: (step: EffortStep) => void;

  constructor(app: App, current: EffortStep, choose: (step: EffortStep) => void, language: DialogLanguage = {}) {
    super(app, language);
    this.current = current;
    this.choose = choose;
  }

  protected placeholder(): string {
    return this.t["dialog.effort"];
  }

  getItems(): EffortStep[] {
    return [...EFFORT_STEPS];
  }

  getItemText(item: EffortStep): string {
    return item === "aus" ? this.t["settings.nextEffort.opt.aus"] : item;
  }

  protected drawSuggestion(match: FuzzyMatch<EffortStep>, el: HTMLElement): void {
    const step = match.item;
    el.addClass("cockpit-launch-item");
    const head = el.createDiv({ cls: "cockpit-launch-head" });
    head.createSpan({ cls: "cockpit-launch-name", text: this.getItemText(step) });
    if (step === this.current) head.createSpan({ cls: "cockpit-launch-source", text: this.t["dialog.current"] });
    el.createDiv({ cls: "cockpit-launch-desc", text: step === "aus" ? this.t["dialog.noFlag"] : `--effort ${step}` });
  }

  onChooseItem(item: EffortStep): void {
    this.choose(item);
  }
}
