import { describe, expect, it } from "vitest";
import { resolveLanguage, texts } from "../src/core/i18n";

describe("Sprache", () => {
  it.each([
    ["auto", "de", "de"], ["auto", "de-AT", "de"], ["auto", "DE", "de"],
    ["auto", "en", "en"], ["auto", "", "en"], ["auto", "pt-BR", "en"], ["auto", "dk", "en"],
    ["de", "en", "de"], ["en", "de", "en"],
  ] as const)("löst %s mit Obsidian-Sprache %s zu %s auf", (setting, host, expected) => {
    expect(resolveLanguage(setting, host)).toBe(expected);
  });

  it("liefert die Spracheinstellung in beiden Texttabellen", () => {
    expect(texts("de")["settings.language.auto"]).toBe("Wie Obsidian");
    expect(texts("en")["settings.language.auto"]).toBe("Same as Obsidian");
  });

  it.each([
    ["de", "Neue Sitzung", "Effort für nächste Sitzung"],
    ["en", "New session", "Effort for next session"],
  ] as const)("liefert Befehlsnamen und Effort-Hilfetext auf %s", (sprache, neueSitzung, effort) => {
    const t = texts(sprache);
    expect(t["command.new-session"]).toBe(neueSitzung);
    expect(t["command.next-effort"]).toBe(effort);
    expect(t["settings.nextEffort.desc"]).toContain(t["command.next-effort"]);
  });

  it("hat für jeden englischen Schlüssel einen nicht leeren deutschen Text", () => {
    const english = texts("en");
    const german = texts("de");
    for (const key of Object.keys(english) as (keyof typeof english)[]) {
      expect(german[key], key).toBeTruthy();
    }
  });

  it("Textfunktionen der Prüfgründe setzen ihre Werte ein", () => {
    expect(texts("de")["settings.reason.choice"]("a, b", "c")).toBe("a, b oder c");
    expect(texts("en")["settings.reason.choice"]("a, b", "c")).toBe("a, b or c");
    expect(texts("de")["settings.reason.invalid"]("x", "8")).toBe("x (gilt weiter: 8)");
    expect(texts("en")["settings.reason.invalid"]("x", "8")).toBe("x (still applies: 8)");
    expect(texts("de")["settings.reason.intRange"](1, 50)).toBe("ganze Zahl von 1 bis 50");
    expect(texts("en")["settings.reason.intRange"](1, 50)).toBe("integer from 1 to 50");
    expect(texts("de")["settings.reason.numRange"](0.1, 5)).toBe("Zahl von 0.1 bis 5");
    expect(texts("en")["settings.reason.numRange"](0.1, 5)).toBe("number from 0.1 to 5");
    expect(texts("de")["settings.reason.effortStep"]("low, high")).toBe("eine der Stufen low, high");
    expect(texts("en")["settings.reason.effortStep"]("low, high")).toBe("one of the levels low, high");
    expect(texts("de")["settings.reason.radarMax"](4)).toBe("höchstens 4 Radare");
    expect(texts("en")["settings.reason.radarMax"](4)).toBe("at most 4 radars");
  });
});
