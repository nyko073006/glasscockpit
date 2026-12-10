import { type App, Modal } from "obsidian";
import { CSS_PREFIX, SESSION_NAME_MAX } from "../core/constants";
import { type DialogLanguage, dialogTexts } from "./dialog-language";
import type { Reason } from "../core/i18n";
import { type Change, renameProblem } from "../core/session-model";

/** „Sitzung umbenennen“: Textfeld mit dem aktuellen Namen. Ablehnung steht rot unter dem Feld, das Modal bleibt offen. */
export class RenameModal extends Modal {
  private readonly language: DialogLanguage;
  private stopWatching?: () => void;
  private readonly current: string;
  private readonly rename: (name: string) => Change;

  constructor(app: App, current: string, rename: (name: string) => Change, language: DialogLanguage = {}) {
    super(app);
    this.language = language;
    this.current = current;
    this.rename = rename;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    let lastError: Reason | null = null;
    const input = contentEl.createEl("input", {
      type: "text",
      cls: `${CSS_PREFIX}rename-input`,
      attr: { maxlength: String(SESSION_NAME_MAX + 10) },
    });
    input.value = this.current;
    const error = contentEl.createDiv({ cls: `${CSS_PREFIX}rename-error` });

    const submit = (): void => {
      const result = this.rename(input.value);
      if (result.ok) {
        this.close();
        return;
      }
      lastError = renameProblem(input.value, false);
      error.setText(result.reason);
      input.focus();
    };
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        submit();
      }
    });
    const buttons = contentEl.createDiv({ cls: "modal-button-container" });
    const apply = buttons.createEl("button", { cls: "mod-cta" });
    apply.addEventListener("click", submit);
    const cancel = buttons.createEl("button");
    cancel.addEventListener("click", () => this.close());
    const refresh = (): void => {
      const t = dialogTexts(this.language);
      this.setTitle(t["dialog.renameTitle"]);
      apply.setText(t["dialog.rename"]);
      cancel.setText(t["dialog.cancel"]);
      if (lastError) error.setText(lastError(t));
    };
    refresh();
    this.stopWatching = this.language.onTextChange?.(refresh);

    input.focus();
    input.select();
  }

  onClose(): void {
    this.stopWatching?.();
    this.contentEl.empty();
  }
}
