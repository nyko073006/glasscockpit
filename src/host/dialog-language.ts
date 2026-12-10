import { texts } from "../core/i18n";
import type { Texts } from "../core/texts/en";

export interface DialogLanguage {
  texts?: () => Texts;
  onTextChange?: (refresh: () => void) => () => void;
}

export const dialogTexts = (source: DialogLanguage): Texts => source.texts?.() ?? texts("de");
