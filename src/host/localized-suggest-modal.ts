import { type App, type FuzzyMatch, FuzzySuggestModal } from "obsidian";
import { type DialogLanguage, dialogTexts } from "./dialog-language";

/** Obsidians Suche auch beim Sprachwechsel verwenden. Der aktuell ausgewählte Treffer bleibt vorn, falls er weiterhin passt. */
export abstract class LocalizedSuggestModal<T> extends FuzzySuggestModal<T> {
  protected readonly language: DialogLanguage;
  private readonly matches = new WeakMap<HTMLElement, FuzzyMatch<T>>();
  private preferred?: { item: T; query: string };
  private stopWatching?: () => void;

  constructor(app: App, language: DialogLanguage) {
    super(app);
    this.language = language;
  }

  protected get t() { return dialogTexts(this.language); }
  protected abstract placeholder(): string;
  protected abstract drawSuggestion(match: FuzzyMatch<T>, el: HTMLElement): void;

  protected sameItem(a: T, b: T): boolean { return a === b; }

  protected orderedSuggestions(query: string): FuzzyMatch<T>[] {
    return super.getSuggestions(query);
  }

  getSuggestions(query: string): FuzzyMatch<T>[] {
    const matches = this.orderedSuggestions(query);
    const preferred = this.preferred;
    this.preferred = undefined;
    if (!preferred || preferred.query !== query) return matches;
    const index = matches.findIndex(match => this.sameItem(match.item, preferred.item));
    // Eine neue Suche markiert den ersten Treffer. Bei unveränderter Suche dieselbe Auswahl anbieten.
    if (index > 0) matches.unshift(...matches.splice(index, 1));
    return matches;
  }

  private applyLabels(): void {
    this.setPlaceholder(this.placeholder());
    this.emptyStateText = this.t["dialog.noResults"];
  }

  async onOpen(): Promise<void> {
    this.applyLabels();
    this.stopWatching = this.language.onTextChange?.(() => {
      const row = this.resultContainerEl.querySelector<HTMLElement>(".is-selected");
      const selected = row && this.matches.get(row);
      if (selected) this.preferred = { item: selected.item, query: this.inputEl.value };
      this.applyLabels();
      // Öffentlicher Eingabeweg aus dem passenden Fenster (auch Pop-out), ohne Tastaturfokus oder Cursor zu versetzen.
      const owner = this.inputEl.ownerDocument.defaultView;
      if (owner) this.inputEl.dispatchEvent(new owner.Event("input", { bubbles: true }));
    });
    await super.onOpen();
  }

  protected drawDefaultSuggestion(match: FuzzyMatch<T>, el: HTMLElement): void {
    super.renderSuggestion(match, el);
  }

  renderSuggestion(match: FuzzyMatch<T>, el: HTMLElement): void {
    this.matches.set(el, match);
    this.drawSuggestion(match, el);
  }

  onClose(): void {
    this.stopWatching?.();
    super.onClose();
  }
}
