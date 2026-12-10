import { LocalizedSuggestModal } from "./localized-suggest-modal";
import type { DialogLanguage } from "./dialog-language";
import { type App, type FuzzyMatch } from "obsidian";
import type { LaunchEntry, LaunchKind } from "../core/discovery";

/** Auswahl aus Skills, Agents oder Commands. Die Liste kommt fertig, gelesen wird vor dem Öffnen. */
export class LaunchModal extends LocalizedSuggestModal<LaunchEntry> {
  private readonly kind: LaunchKind;
  private readonly entries: LaunchEntry[];
  private readonly choose: (entry: LaunchEntry) => void;

  constructor(app: App, kind: LaunchKind, entries: LaunchEntry[], choose: (entry: LaunchEntry) => void, language: DialogLanguage = {}) {
    super(app, language);
    this.kind = kind;
    this.entries = entries;
    this.choose = choose;
  }

  protected placeholder(): string {
    return this.t[`dialog.launch.${this.kind}`];
  }

  getItems(): LaunchEntry[] {
    return this.entries;
  }

  getItemText(item: LaunchEntry): string {
    return `${item.name} ${this.description(item)}`;
  }

  private description(entry: LaunchEntry): string {
    return entry.descriptionKey ? this.t[entry.descriptionKey] : entry.description;
  }

  protected drawSuggestion(match: FuzzyMatch<LaunchEntry>, el: HTMLElement): void {
    const entry = match.item;
    el.addClass("cockpit-launch-item");
    const head = el.createDiv({ cls: "cockpit-launch-head" });
    head.createSpan({ cls: "cockpit-launch-name", text: entry.kind === "agent" ? entry.name : `/${entry.name}` });
    head.createSpan({ cls: "cockpit-launch-source", text: entry.source === "vault" ? "Vault" : entry.source === "plugin" ? "Plugin" : this.t[`dialog.source.${entry.source}`] });
    if (entry.description) el.createDiv({ cls: "cockpit-launch-desc", text: this.description(entry) });
  }

  onChooseItem(item: LaunchEntry): void {
    this.choose(item);
  }
}
