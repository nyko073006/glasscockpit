import { Window } from "happy-dom";
import type { ItemView } from "obsidian";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { Language } from "../src/core/i18n";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import type { TokenCounter } from "../src/core/usage";
import { ResearchCard } from "../src/host/research-card";
import { readResearchCache } from "../src/host/research-fs";
import { SkillsCard } from "../src/host/skills-card";
import { UsageCard } from "../src/host/usage-card";
import { readSnapshotFile } from "../src/host/usage-fs";
import { installObsidianDom } from "./helpers/obsidian-dom";

vi.mock("obsidian", () => ({ Notice: class {}, requestUrl: vi.fn() }));
vi.mock("../src/host/research-fs", () => ({ readResearchCache: vi.fn() }));
vi.mock("../src/host/usage-fs", () => ({ readSnapshotFile: vi.fn() }));
vi.mock("../src/host/host-platform", () => ({ hostPlatform: () => "darwin" }));

const win = new Window();
const doc = win.document as unknown as Document;
beforeAll(() => {
  installObsidianDom({ Node: win.Node, document: doc });
  const proto = win.HTMLElement.prototype as unknown as HTMLElement;
  proto.setText = function (text) { this.textContent = String(text); };
});
let language: Language;
let el: HTMLElement;
const uiLanguage = () => language;
const owner = {
  register: vi.fn(), registerEvent: vi.fn(), app: { workspace: { on: vi.fn() } },
} as unknown as ItemView;
beforeEach(() => {
  vi.clearAllMocks();
  language = "de";
  el = doc.createElement("div");
});

it("wechselt die Sprache der Skills und behält die Suche und die Beschreibung des Skills", async () => {
  const discover = vi.fn(async () => [{ kind: "skill" as const, source: "user" as const, name: "mein-skill", description: "Eigener Text" }]);
  const card = new SkillsCard(owner, el, {
    uiLanguage, discover, settings: () => DEFAULT_SETTINGS, recentSkills: () => [],
    onSettingsChange: () => () => {}, onRecentsChange: () => () => {}, run: vi.fn(),
  });
  card.start();
  try {
    await vi.waitFor(() => expect(el.querySelector(".cockpit-skill-button")?.textContent).toBe("mein-skill"));
    const search = el.querySelector("input")!;
    search.value = "Eigener";
    search.dispatchEvent(new win.Event("input") as unknown as Event);
    language = "en";
    card.redraw();
    expect(el.querySelector("input")).toBe(search);
    expect(search.value).toBe("Eigener");
    expect(search.placeholder).toBe("Search");
    expect(el.querySelector(".cockpit-skill-refresh")?.getAttribute("aria-label")).toBe("Refresh skills");
    expect(el.querySelector(".cockpit-skill-button")?.getAttribute("title")).toBe("Eigener Text");
    expect(discover).toHaveBeenCalledTimes(1);
  } finally { card.stop(); }
});

it("zeigt die Zahl der Output-Tokens und denselben fehlenden Schnappschuss in der neuen Sprache", async () => {
  vi.mocked(readSnapshotFile).mockResolvedValue({ kind: "missing" });
  const counter = {
    subscribe: () => () => {}, requestRun: vi.fn(), state: () => ({ kind: "ok", count: { tokens: 12345, skipped: 0, lines: 1400 } }),
  } as unknown as TokenCounter;
  const card = new UsageCard(owner, el, { uiLanguage, counter });
  card.start();
  try {
    await vi.waitFor(() => expect(el.textContent).toContain("Noch kein Stand."));
    expect(el.textContent).toContain("12.345");
    language = "en";
    card.redraw();
    expect(el.textContent).toContain("No data yet.");
    expect(el.textContent).toContain("Output tokens today: 12,345");
    expect(el.textContent).toContain("Skipped lines: 0 of 1,400");
    expect(readSnapshotFile).toHaveBeenCalledTimes(1);
  } finally { card.stop(); }
});

it("übersetzt einen bestehenden Research-Cache samt Fehler, Uhrzeit und ARIA ohne weiteren Abruf", async () => {
  const time = new Date(2026, 11, 9, 15, 20).getTime();
  vi.mocked(readResearchCache).mockResolvedValue({
    seen: [], fetched_at: time,
    sections: [{
      query: "Meine Suche", count: 3, sort: "stars", fetched_at: time, error: "Suche ungültig: Details vom Server",
      items: [{ id: 1, full_name: "test/repo", description: "Mein Text", pushed_at: "", html_url: "https://github.com/test/repo", stargazers_count: 1234 }],
    }],
  });
  el.isShown = () => false;
  const card = new ResearchCard(owner, el, {
    uiLanguage, settings: () => ({ ...DEFAULT_SETTINGS, researchSearches: "Meine Suche | stars | 3\n | stars | 2" }),
    openUrl: vi.fn(), onSettingsChange: () => () => {},
  });
  card.start();
  try {
    await vi.waitFor(() => expect(el.textContent).toContain("Stand von 15:20"));
    language = "en";
    card.redraw();
    expect(el.textContent).toContain("Invalid search on line 2: Query is empty (Settings → Research)");
    expect(el.textContent).toContain("Invalid search: Details vom Server. Data as of 03:20 PM");
    expect(el.textContent).toContain("Meine Suche (stars)");
    expect(el.textContent).toContain("★ 1,234");
    expect(el.querySelector("input")?.getAttribute("aria-label")).toBe("Mark as seen");
    expect(el.querySelector(".cockpit-research-desc")?.getAttribute("title")).toBe("Mein Text");
    expect(readResearchCache).toHaveBeenCalledTimes(1);
  } finally { card.stop(); }
});
