import { NewSessionModal } from "../src/host/new-session-modal";
import { catalogChoices, type CatalogFile } from "../src/core/handoff-catalog";
import { parse } from "yaml";
import { Window } from "happy-dom";
import type { App, FuzzyMatch, WorkspaceLeaf } from "obsidian";
import { DiffView } from "../src/host/diff-view";
import { IdeDiff } from "../src/host/ide-diff";
import { EffortModal } from "../src/host/effort-modal";
import { RenameModal } from "../src/host/rename-modal";
import { installObsidianDom } from "./helpers/obsidian-dom";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { texts } from "../src/core/i18n";
import { buildDiffView } from "../src/core/diff-view-model";
import { bannerText } from "../src/core/attention";
import { telegramText, resolveCredentials } from "../src/core/telegram";
import { barItems } from "../src/core/transcript-poll";
import { planDrop } from "../src/core/dropped-paths";

const win = new Window();
const doc = win.document as unknown as Document;
beforeAll(() => {
  installObsidianDom({ Node: win.Node, document: doc });
  const element = win.HTMLElement.prototype as unknown as HTMLElement;
  element.setText = function (text) { this.textContent = String(text); };
  element.addClass = function (...names) { this.classList.add(...names); };
});

vi.mock("obsidian", () => {
  class Modal {
    contentEl = doc.createElement("div");
    titleEl = doc.createElement("h1");
    setTitle(value: string) { this.titleEl.textContent = value; }
    onOpen() {}
    onClose() {}
  }
  class FuzzySuggestModal extends Modal {
    emptyStateText = "";
    getItems(): unknown[] { return []; }
    getItemText(item: unknown) { return String(item); }
    renderSuggestion(_match: FuzzyMatch<unknown>, _el: HTMLElement) {}
    getSuggestions(query: string) {
      return this.getItems().filter(item => this.getItemText(item).includes(query)).map(item => ({ item }));
    }
    onOpen() {
      const search = () => {
        this.resultContainerEl.empty();
        const matches = this.getSuggestions(this.inputEl.value);
        if (!matches.length) this.resultContainerEl.setText(this.emptyStateText);
        matches.forEach((match, index) => {
          const row = this.resultContainerEl.createDiv(index === 0 ? "is-selected" : "");
          this.renderSuggestion(match as FuzzyMatch<unknown>, row);
        });
      };
      this.inputEl.addEventListener("input", search);
      search();
    }
    inputEl = doc.createElement("input");
    resultContainerEl = doc.createElement("div");
    setPlaceholder(value: string) { this.inputEl.placeholder = value; }
  }
  class ItemView extends Modal {
    leaf = {};
    register() {}
    async setState() {}
  }
  return { Modal, FuzzySuggestModal, ItemView };
});

function languageSwitch() {
  let language: "en" | "de" = "de";
  const listeners = new Set<() => void>();
  return {
    texts: () => texts(language),
    onTextChange: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    english: () => { language = "en"; listeners.forEach(fn => fn()); },
    listeners,
  };
}

const en = texts("en");
describe("Sprachwahl in Dialogen und Terminal", () => {
  it("ändert im offenen Diff die sichtbaren Knöpfe und hält IDE-Drahtantworten wortgleich", async () => {
    const language = languageSwitch();
    const request = { tabName: "A", oldFilePath: "/A", newFilePath: "/A", newFileContents: "neu", oldContents: "alt", clientId: null };
    const view = new DiffView({} as WorkspaceLeaf, {
      ...language, lookup: () => request, decide: vi.fn(), closed: vi.fn(), vaultBase: () => null, platform: "darwin",
    });
    const diff = new IdeDiff({
      ...language, readOld: async () => { throw new Error("EACCES"); }, show: vi.fn(), hide: vi.fn(), attention: vi.fn(),
    });
    await view.setState({ id: "1" }, { history: false });
    expect(view.contentEl.querySelector(".cockpit-diff-accept")?.textContent).toBe("Annehmen");
    language.english();
    expect(view.contentEl.querySelector(".cockpit-diff-accept")?.textContent).toBe("Accept");
    const result = await diff.handlers().openDiff(request, null);
    expect(result.content).toEqual([{ type: "text", text: "Alte Fassung nicht lesbar: EACCES" }]);
  });

  it("übersetzt auch den Grund der Telegram-Testmeldung", () => {
    expect(resolveCredentials(null, null, "", en)).toEqual({ ok: false, reason: "Token file is missing" });
  });
  it("meldet den Sitzungsnamen unverändert in Banner und Telegram", () => {
    expect(bannerText("Süd", "done", en)).toBe("Süd is done");
    expect(telegramText("question", "Süd", "", "", "darwin", en)).toBe("❓ Süd has a question");
  });
  it("zeigt neue Dateien mit Einzahl und Mehrzahl", () => {
    expect(buildDiffView(null, "x", 3, en).summary).toBe("New file, +1 line");
    expect(buildDiffView(null, "x\ny", 3, en).summary).toBe("New file, +2 lines");
  });
  it("übersetzt Codeleiste und Dateidrop einschließlich leerer Blöcke", () => {
    expect(barItems([{ code: "", lang: "" }], "Eigener Text", en).map(b => b.label)).toEqual(["Copy handoff", "(empty)"]);
    expect(planDrop(['a" b.md'], "darwin", en).notice).toContain("Claude cannot read");
  });
  it("übersetzt den offenen Umbenennen-Dialog und behält die Eingabe samt Auswahl", () => {
    const language = languageSwitch();
    const modal = new RenameModal({} as App, "Vorher", () => ({ ok: false, reason: "Name ist leer" }), language);
    modal.onOpen();
    const input = modal.contentEl.querySelector("input")!;
    input.value = "";
    modal.contentEl.querySelector("button")!.click();
    expect(modal.contentEl.textContent).toContain("Name ist leer");
    input.value = "Eigener Entwurf";
    input.setSelectionRange(2, 8);
    language.english();
    expect(modal.titleEl.textContent).toBe("Rename session");
    expect(modal.contentEl.textContent).toContain("Name is empty");
    expect(modal.contentEl.querySelector("input")).toBe(input);
    expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(["Eigener Entwurf", 2, 8]);
    modal.onClose();
    expect(language.listeners.size).toBe(0);
  });

  it("behält die ausgewählte Stufe, wenn sie nach der Übersetzung weiter passt", async () => {
    const language = languageSwitch();
    const modal = new EffortModal({} as App, "aus", vi.fn(), language);
    await modal.onOpen();
    const rows = modal.resultContainerEl.children;
    rows[0]!.classList.remove("is-selected");
    rows[1]!.classList.add("is-selected");
    language.english();
    expect(modal.inputEl.value).toBe("");
    expect(modal.resultContainerEl.querySelector(".is-selected")?.textContent).toBe("low--effort low");
    expect(modal.resultContainerEl.textContent).toContain("offcurrentno flag, settings.json applies");
    modal.onClose();
    expect(language.listeners.size).toBe(0);
  });

  it.each([["aus", true, false], ["off", false, true]] as const)(
    "wertet die unveränderte Suche %s nach dem Umschalten neu aus", async (query, germanHit, englishHit) => {
      const language = languageSwitch();
      const modal = new EffortModal({} as App, "aus", vi.fn(), language);
      await modal.onOpen();
      modal.inputEl.value = query;
      modal.inputEl.dispatchEvent(new win.Event("input") as unknown as Event);
      expect(!!modal.resultContainerEl.querySelector(".is-selected")).toBe(germanHit);
      if (!germanHit) expect(modal.resultContainerEl.textContent).toBe("Keine Ergebnisse gefunden.");
      language.english();
      expect(modal.inputEl.value).toBe(query);
      expect(!!modal.resultContainerEl.querySelector(".is-selected")).toBe(englishHit);
      if (!englishHit) expect(modal.resultContainerEl.textContent).toBe("No results found.");
      modal.onClose();
    },
  );
});

it("zeigt Codex-Handoffs vor Ordnern und übergibt den nach Nummer oder Titel gewählten Ursprung", () => {
  const file: CatalogFile = { name: "HANDOFF-2026-12-10-Abend-51.md", path: "/p/handoffs/HANDOFF-2026-12-10-Abend-51.md",
    main: "/p", cwd: "/p", project: "Projekt", source: "worktree", mtime: 0, content: "# Auslieferung" };
  const old = { ...file, name: "HANDOFF-2026-12-09-Abend-49.md", path: "/p/handoffs/HANDOFF-2026-12-09-Abend-49.md", content: "# Farbwahl" };
  const deps = { programName: "codex", vaultPath: () => "/vault", projectsRoot: () => "",
    hiddenDirs: () => "", extraDirs: () => "", lastUsed: () => undefined, choose: vi.fn(), dismiss: async () => false };
  const modal = new NewSessionModal({} as App, { ...deps, handoffs: catalogChoices([old, file], parse) });
  expect(modal.getSuggestions("")[0].item.catalog?.title).toBe("Auslieferung");
  for (const query of ["49", "Farbwahl"]) {
    const selected = modal.getSuggestions(query)[0].item;
    modal.onChooseItem(selected);
    expect(deps.choose.mock.lastCall?.[0].catalog.origins[0].path).toBe(old.path);
  }
  const empty = new NewSessionModal({} as App, { ...deps, handoffs: [] });
  expect(empty.getSuggestions("")[0].item.cwd).toBe("/vault");
});

it("zeigt höchstens zehn Codex-Handoffs und durchsucht auch ältere Einträge", async () => {
  const old: CatalogFile = { name: "HANDOFF-2026-12-09.md", path: "/p/handoffs/HANDOFF-2026-12-09.md",
    main: "/p", cwd: "/p", project: "Projekt", source: "worktree", mtime: 0, content: "# Farbwahl" };
  const deps = { programName: "codex", vaultPath: () => "/vault", projectsRoot: () => "",
    hiddenDirs: () => "", extraDirs: () => "", lastUsed: () => undefined, choose: vi.fn(), dismiss: async () => false };
  const newer = Array.from({ length: 11 }, (_, i) => ({ ...old,
    name: "HANDOFF-2026-12-" + (11 + i) + ".md", content: "# Planung " + i }));
  const many = new NewSessionModal({} as App, { ...deps, handoffs: catalogChoices([old, ...newer], parse) });
  await many.onOpen();
  const results = many.getSuggestions("");
  expect(results.filter(m => m.item.catalog)).toHaveLength(10);
  expect(results[0].item.catalog?.day).toBe("2026-12-21");
  expect(results[10].item.cwd).toBe("/vault");
  expect(many.getSuggestions("Farbwahl")[0].item.catalog?.title).toBe("Farbwahl");
  expect(many.getSuggestions("Planung")).toHaveLength(10);
  many.inputEl.value = "Planung";
  many.inputEl.dispatchEvent(new win.Event("input") as unknown as Event);
  expect(many.resultContainerEl.children).toHaveLength(10);
  many.onClose();
});

it("weitere Projektordner: nur der vorhandene Ordner erscheint, der fehlende wird still übersprungen", () => {
  const tmp = mkdtempSync(join(tmpdir(), "cockpit-extra-"));
  try {
    mkdirSync(join(tmp, "da"));
    const modal = new NewSessionModal({} as App, { programName: undefined, vaultPath: () => "/vault", projectsRoot: () => "",
      hiddenDirs: () => "", extraDirs: () => `${join(tmp, "da")}; ${join(tmp, "fehlt")}`, lastUsed: () => undefined, choose: vi.fn(), dismiss: async () => false, handoffs: [] });
    const cwds = (modal.getItems() as { cwd: string }[]).map((c) => c.cwd);
    expect(cwds).toContain(join(tmp, "da"));
    expect(cwds).not.toContain(join(tmp, "fehlt"));
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

it("weitere Projektordner: die Einstellung wird bei jedem getItems frisch gelesen", () => {
  const tmp = mkdtempSync(join(tmpdir(), "cockpit-extra-"));
  try {
    mkdirSync(join(tmp, "da"));
    let setting = "";
    const modal = new NewSessionModal({} as App, { programName: undefined, vaultPath: () => "/vault", projectsRoot: () => "",
      hiddenDirs: () => "", extraDirs: () => setting, lastUsed: () => undefined, choose: vi.fn(), dismiss: async () => false, handoffs: [] });
    const cwds = () => (modal.getItems() as { cwd: string }[]).map((c) => c.cwd);
    expect(cwds()).not.toContain(join(tmp, "da"));
    setting = join(tmp, "da");
    expect(cwds()).toContain(join(tmp, "da"));
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});
