import type { CockpitSettings } from "./settings";
import { de } from "./texts/de";
import { en, type Texts } from "./texts/en";

export type Language = "de" | "en";
export const LANGUAGE_SETTINGS = ["auto", "de", "en"] as const;
export type LanguageSetting = (typeof LANGUAGE_SETTINGS)[number];

/** Ein Grund, der erst bei der Anzeige in die gewählte Sprache gesetzt wird. */
export type Reason = (t: Texts) => string;

/** Löst die gewählte Sprache auf; automatisch gilt Deutsch für alle de-Sprachen Obsidians. */
export function resolveLanguage(setting: LanguageSetting, obsidianLanguage: string): Language {
  if (setting !== "auto") return setting;
  return obsidianLanguage.toLowerCase().startsWith("de") ? "de" : "en";
}

export function texts(lang: Language): Texts {
  return lang === "de" ? de : en;
}

/** Die gespeicherten Werte bleiben erhalten. Nur exakte Vorgaben folgen der Anzeigesprache. */
export function contentSettings(stored: CockpitSettings, language: Language): CockpitSettings {
  const result = { ...stored };
  const t = texts(language);
  for (const key of ["focusHeading", "tasksAddHeading", "continuePrompt", "handoffPrompt", "autoHandoffText"] as const) {
    const entry = `content.${key}` as const;
    if (stored[key] === de[entry] || stored[key] === en[entry]) result[key] = t[entry];
  }
  return result;
}
