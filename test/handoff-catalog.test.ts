import { describe, it, expect } from "vitest";
import { markTakenUp } from "../src/core/handoffs";
import { catalog, type CatalogFile } from "../src/core/handoff-catalog";
import { parse } from "yaml";

describe("manueller Handoff-Katalog", () => {
  it("blendet übernommene und nicht mehr offene Projekt-Handoffs aus", () => {
    const file: CatalogFile = { project: "P", main: "/p", cwd: "/p", path: "/p/Handoff.md",
      name: "Handoff.md", content: "# Alt", mtime: 0, source: "worktree" };
    const closed = ["aufgenommen", "abgeschlossen", "verworfen", "gemergt", "eingespielt-macos-live-geprüft"]
      .map(status => ({ ...file, content: "---\nstatus: " + status + "\n---\n# Zu" }));
    expect(catalog([...closed, { ...file, content: "> Uebernommen von Codex am 12.12.2026\n# Alt" },
      { ...file, content: "---\nstatus: offen\n---\n> Übernommen von Claude am 12.12.2026\n# Alt" }], parse)).toHaveLength(0);
  });

  it("sortiert nach Fachdaten und gruppiert nur identische Projektfassungen", () => {
    const file: CatalogFile = { project: "P", main: "/p", cwd: "/p", path: "/p/handoffs/HANDOFF-2026-12-10-abend-51.md", name: "HANDOFF-2026-12-10-abend-51.md", content: "---\nstatus: offen\nerstellt: 2026-12-10\nsource: codex\n---\n# Abend 51", mtime: 0, source: "worktree" };
    const prior = { ...file, name: "HANDOFF-2026-12-09-abend-49.md", content: "# Abend 49", mtime: Date.now() };
    const rows = catalog([prior, file, { ...file, cwd: "/w", path: "/w/handoffs/" + file.name }, { ...file, content: "# Variante" }, { ...file, content: "---\nstatus: abgeschlossen\n---\n# Zu" }], parse);
    expect(rows.map(r => [r.title, r.origins.length])).toEqual([["Abend 51", 2], ["Variante", 1], ["Abend 49", 1]]);
  });
});

import { mkdtemp, mkdir, writeFile, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readCatalogFiles } from "../src/host/handoff-vault";
import type { Vault, TFile } from "obsidian";

it("liest zwei offene Vault-Handoffs nur im explizit freigegebenen Projekt und prüft beim Start dieselbe Freigabe erneut", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "catalog-")));
  const main = join(root, "Projekt");
  const area = "Bereiche/P/Notizen";
  const hub = "Bereiche/P/HUB.md";
  try {
    await mkdir(main);
    await mkdir(join(root, area), { recursive: true });
    await writeFile(join(root, hub), "---\nrepo: " + main + "\n---");
    for (const [name, status] of [["49", "offen"], ["51", "offen"], ["47", "verworfen"]])
      await writeFile(join(root, area, name + ".md"), "---\nstatus: " + status + "\n---\n# Abend " + name);
    const entries = (paths: string[]) => paths.map(path => ({ name: path.split("/").pop(), path }));
    const folders = { Bereiche: entries(["Bereiche/P", "Bereiche/Fremd"]), "Bereiche/P": entries([hub]),
      "Bereiche/Fremd": entries(["Bereiche/Fremd/HUB.md"]) };
    const vault = { getFolderByPath: (p: keyof typeof folders) => ({ children: folders[p] ?? [] }),
      getFileByPath: (path: string) => ({ path }) } as unknown as Vault;
    const cached = (f: TFile) => f.path === hub ? main : join(root, "Fremd");
    const config = { policy: { platform: "darwin" as const, vaultRoot: root }, hubRoots: ["Bereiche"], hubSuffix: "HUB.md",
      handoffsDir: "Notizen", dailyDir: "", home: root, projects: [main] };
    const found = await readCatalogFiles(vault, cached, config, parse);
    const slashed = await readCatalogFiles(vault, cached, { ...config, projects: [main + "/"] }, parse);
    expect(slashed.files).toEqual(found.files);
    expect(found.errors).toEqual([]); // Der fremde, nur im Index existierende Hub darf keinen Leseversuch auslösen.
    const rows = catalog(found.files, parse);
    expect(rows.map(r => r.title).sort()).toEqual(["Abend 49", "Abend 51"]);
    const selected = rows[0].origins[0];
    const current = await readCatalogFiles(vault, cached, config, parse, selected);
    expect(current.files).toEqual([selected]);
    const revoked = await readCatalogFiles(vault, cached, { ...config, projects: [] }, parse, selected);
    expect(revoked.files).toEqual([]);
  } finally { await rm(root, { force: true, recursive: true }); }
});

import { CatalogRequests } from "../src/host/handoff-catalog";
import { vi } from "vitest";
import type { HandoffRecord } from "../src/core/handoff-transfer";
import type { DeliveryStatus } from "../src/host/handoff-transfer";
import { texts } from "../src/core/i18n";

it("bindet Wiederholung und verspätete Quittung an ausgewählten Ursprung und unveränderten Inhalt", async () => {
  const origin: CatalogFile = { project: "P", main: "/p", cwd: "/w", path: "/w/handoffs/Handoff.md",
    name: "Handoff.md", content: "# Weiter", mtime: 0, source: "worktree" };
  const requests = new CatalogRequests();
  const ids: string[] = [];
  let language: "de" | "en" = "de";
  let reply: DeliveryStatus = "uncertain";
  let prior: HandoffRecord[] = [];
  let current = [origin];
  const mark = vi.fn(async () => {});
  const take = (controller: CatalogRequests, selected: CatalogFile) => controller.take(selected, "", {
    language, records: () => prior, current: async () => current, mark,
    start: async input => {
      await input.validate();
      ids.push(input.requestId);
      const t = texts(input.language);
      expect(t["handoff.transfer.prompt"](input.path, input.task || t["handoff.transfer.summarize"], input.requestId))
        .toContain("Lies diese Übergabe: " + selected.path + "\nFolgeauftrag: Lies die Übergabe und fasse sie zusammen.");
      if (reply === "confirmed") await input.taken();
      return reply;
    },
  });
  await take(requests, origin);
  expect(mark).not.toHaveBeenCalled();
  prior = [{ status: "uncertain", requestId: ids[0], sourceId: "catalog", startedDay: "2026-12-10", targetKind: "codex",
    targetCwd: origin.cwd, handoffPath: origin.path, nextTaskHash: "hash", targetId: "tab" }];
  language = "en";
  await take(new CatalogRequests(), origin);
  language = "de";
  expect(ids[1]).toBe(ids[0]);
  current = [{ ...origin, content: "geändert" }];
  await expect(take(requests, origin)).rejects.toThrow("handoff-binding-changed");
  current = [origin]; reply = "confirmed";
  await take(requests, origin);
  expect(mark).not.toHaveBeenCalled();
  reply = "uncertain";
  prior = []; await take(requests, origin);
  const pendingId = ids.at(-1)!;
  prior = [{ status: "confirmed", requestId: pendingId, sourceId: "catalog", startedDay: "2026-12-10", targetKind: "codex",
    targetCwd: origin.cwd, handoffPath: origin.path, nextTaskHash: "hash", targetId: "tab" }];
  reply = "confirmed";
  await take(requests, origin);
  expect(ids.at(-1)).not.toBe(pendingId);
  expect(ids.at(-1)).not.toBe(ids[0]);
  const vault = { ...origin, source: "vault" as const, path: "/vault/P/Handoff.md" };
  current = [vault];
  await take(requests, vault);
  expect(mark).toHaveBeenCalledTimes(1);
});

it("verwendet einen benannten Ursprung nur innerhalb der bestätigten Kopien", () => {
  const file: CatalogFile = { project: "P", main: "/p", cwd: "/p", path: "/p/handoffs/Handoff.md", name: "Handoff.md",
    content: "# Alt\nWorktree: `/w`\n## Folgeauftrag\nPrüfe den Satz.\n## Verlauf\nAlt.", mtime: 0, source: "worktree" };
  const sibling = { ...file, cwd: "/w", path: "/w/handoffs/Handoff.md" };
  const row = catalog([file, sibling], parse)[0];
  expect(row.origins).toEqual([sibling]);
  expect(row.task).toBe("Prüfe den Satz.");
  expect(catalog([file, sibling].map(f => ({ ...f, content: "Worktree: /fremd" })), parse)[0].origins).toHaveLength(2);
});

it("vereinigt die markierte Doppelablage und erhält beide auswählbaren Quellen", () => {
  const marker = "<!-- glasscockpit:" + "a".repeat(64) + " -->";
  const file: CatalogFile = { project: "P", main: "/p", cwd: "/w", path: "/w/handoffs/Handoff.md", name: "Handoff.md",
    content: "---\nstatus: offen\n---\n# Start\n" + marker, mtime: 0, source: "worktree" };
  const vault = { ...file, source: "vault" as const, cwd: "/p", path: "/vault/P/Handoff.md" };
  const items = catalog([file, vault], parse);
  expect(items).toHaveLength(1);
  expect(items[0].origins).toHaveLength(2);
  expect(catalog([file, vault].map(f => ({ ...f, content: f.content.replace(marker, "") })), parse)).toHaveLength(1);
  expect(catalog([file, { ...vault, main: "/anderes" }], parse)).toHaveLength(2);
});

it.each(['"status": offen', "'status': 'offen'", '{status: offen, beispiel: "Text"}'])("markiert offene YAML-Schreibweisen: %s", line => {
  const marked = markTakenUp("---\n" + line + "\n---\nText\n", "2026-12-11");
  expect(marked.ok).toBe(true);
  if (marked.ok) expect(parse(marked.content.split("---")[1])).toMatchObject({ status: "aufgenommen", aufgenommen: "2026-12-11" });
});

it("markiert bei einem physischen Ziel den Vault-Handoff auch nach Auswahl im gleichen Worktree", async () => {
  const file: CatalogFile = { project: "P", main: "/p", cwd: "/p", path: "/p/handoffs/Handoff.md", name: "Handoff.md",
    content: "---\nstatus: offen\n---\n# Start", mtime: 0, source: "worktree" };
  const vault = { ...file, source: "vault" as const };
  const [row] = catalog([file, vault], parse);
  const mark = vi.fn(async () => {});
  expect(row.origins).toHaveLength(1);
  await new CatalogRequests().take(row.origins[0], "", { language: "de", records: () => [], current: async () => [file,vault], mark,
    start: async input => { await input.validate(); expect(mark).not.toHaveBeenCalled(); await input.taken(); return "confirmed"; } });
  expect(mark).toHaveBeenCalledTimes(1);
});

it("erhält bei der Markierung die Bedeutung fremder YAML-Felder samt Statusalias", () => {
  const text = "---\nstatus: &offen offen\nfremd: *offen # wichtig\n---\n# Text";
  const result = markTakenUp(text, "2026-12-11");
  expect(result.ok).toBe(true);
  if (result.ok) {
    expect(parse(result.content.split("---")[1])).toMatchObject({ status: "aufgenommen", fremd: "offen" });
    expect(result.content).toContain("# wichtig");
  }
});

it("markiert auch einen offenen YAML-Blockskalar mit Schlusszeile", () => {
  const text = "---\nstatus: |\n  offen\n---\n# Text";
  const result = markTakenUp(text, "2026-12-11");
  expect(result.ok).toBe(true);
  if (result.ok) expect(parse(result.content.split("---")[1])).toMatchObject({status: "aufgenommen"});
});

it("bindet verschiedene Pfade derselben physischen Datei an die ausgewählte Arbeitskopie und ihre Vault-Markierung", async () => {
  const worktree: CatalogFile = { project: "P", main: "/p", cwd: "/w", path: "/w/handoffs/Handoff.md", name: "Handoff.md",
    content: "---\nstatus: offen\n---\n# Start", mtime: 0, physicalId: "1:123", source: "worktree" };
  const vault = { ...worktree, cwd: "/p", path: "/vault/P/Handoff.md", source: "vault" as const };
  const row = catalog([worktree, vault], parse)[0];
  const choice = row.origins.find(o => o.source === "worktree")!;
  expect(choice.vaultTwin).toBe(vault);
  const mark = vi.fn(async () => {});
  await new CatalogRequests().take(choice, "", { language: "de", records: () => [], current: async () => [worktree,vault], mark,
    start: async input => {
      await input.validate();
      expect(input.path).toBe(worktree.path);
      await input.taken(); return "confirmed";
    } });
  expect(mark.mock.calls).toEqual([[vault]]);
});

it("ersetzt einen Alias im Datumsfeld genau einmal und erhält andere Aliasnutzer", () => {
  const text = "---\nstatus: &offen offen\naufgenommen: *offen\nfremd: *offen\n---\n# Text";
  const result = markTakenUp(text, "2026-12-11");
  expect(result.ok).toBe(true);
  if (result.ok) expect(parse(result.content.split("---")[1])).toEqual({ status: "aufgenommen", aufgenommen: "2026-12-11", fremd: "offen" });
});
