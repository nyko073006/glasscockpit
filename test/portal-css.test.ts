import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Portal-Scorecard prüft styles.css gegen Obsidian 1.11.4 (13.10.2026): "Unexpected property all",
// "multicolumn" (column-gap) und "extended-system-fonts" (ui-monospace). Lokal deckt der Linter CSS nicht ab.
const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "");

describe("styles.css ohne Portal-CSS-Befunde", () => {
  it("kein all:", () => { expect(css.match(/(^|[;{\s])all\s*:/gm) ?? []).toEqual([]); });
  it("kein column-gap", () => { expect(css.match(/column-gap\s*:/g) ?? []).toEqual([]); });
  it("kein ui-monospace", () => { expect(css.match(/ui-monospace/g) ?? []).toEqual([]); });
});

it("hält die Anbieterzeile scrollbar, ausgegraute Funktionen sichtbar und die drei Plaketten getrennt", () => {
  const block = css.match(/\.cockpit-provider-footer\s*\{([^}]+)\}/)?.[1];
  expect(block).toContain("flex: 0 0 auto");
  expect(block).toContain("overflow-x: auto");
  expect(css).toMatch(/\.cockpit-provider-footer \[aria-disabled="true"\]\s*\{[^}]*--text-muted/);
  for (const badge of ["orange", "blue", "green"]) expect(css).toContain(`[data-badge="${badge}"]`);
});
