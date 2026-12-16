import { describe, expect, it, vi } from "vitest";
import { dailyEntry, dailyTags } from "../src/core/handoff-notes";

describe("Übergabe in der Daily Note", () => {
  it("ergänzt den vorhandenen Projektabschnitt und behält fremde Abschnitte und Tags", () => {
    const original = "---\ntags: [alt]\n---\n## Probe\nBestehend\n## Fremd\nBleibt\n";
    const lines = ["- [[Probe-HUB]] #Probe", "- Ergebnis", "- Quelle codex [[Handoffs/Datei]]"];
    const result = dailyEntry(original, "Probe", lines, "<!-- vorgang-1 -->");
    expect(result).toBe(original.replace("## Fremd", lines.join("\n") + " <!-- vorgang-1 -->\n## Fremd"));
    expect(dailyEntry(result, "Probe", lines, "<!-- vorgang-1 -->")).toBe(result);
  });
});

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { mkdir, mkdtemp, open, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import type { TFile, TFolder, Vault } from "obsidian";
vi.mock("node:fs/promises", { spy: true });

import { parseIgnoreFilters } from "../src/core/exclusion";
import { texts } from "../src/core/i18n";
import { HandoffTransfer, type HandoffRecord } from "../src/core/handoff-transfer";
import { handoffWriteReason, HandoffWriter, type HandoffDraft } from "../src/host/handoff-write";

async function fixture(same: boolean, failAfter = 0, chatUrl?: string) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "cockpit-write-")));
  const folder = join(root, "Hubs", "Probe");
  const project = same ? folder : join(root, "checkout");
  await Promise.all([mkdir(folder, { recursive: true }), mkdir(join(project, "unter"), { recursive: true }), mkdir(join(root, "Daily"))]);
  const hub = "Hubs/Probe/Probe-HUB.md";
  await writeFile(join(root, hub), "---\nrepo: " + JSON.stringify(project) + "\n---\n");
  const records = new Map<string, HandoffRecord>();
  const transfers = new HandoffTransfer(() => [...records.values()], async change => {
    const result = change([...records.values()]);
    if (result.ok) records.set(result.transfer.requestId, result.transfer);
    return result;
  }, () => false);
  const files = new Map<string, TFile>();
  files.set(hub, { path: hub, name: "Probe-HUB.md" } as TFile);
  const folders = new Map<string, TFolder>([
    ["Hubs", { children: [{ path: "Hubs/Probe" }] } as TFolder],
    ["Hubs/Probe", { children: [files.get(hub)!] } as unknown as TFolder],
  ]);
  let queue = Promise.resolve("");
  const vault = {
    getFolderByPath: (path: string) => folders.get(path) ?? null,
    getFileByPath: (path: string) => files.get(path) ?? null,
    create: async (path: string, value: string) => {
      await writeFile(join(root, path), value, { flag: "wx" });
      const file = { path } as TFile;
      files.set(path, file);
      return file;
    },
    process: (file: TFile, update: (text: string) => string) => {
      queue = queue.then(async () => {
        const path = join(root, file.path);
        const value = update(await readFile(path, "utf8"));
        await writeFile(path, value);
        return value;
      });
      return queue;
    },
  } satisfies Pick<Vault, "getFolderByPath" | "getFileByPath" | "create" | "process">;
  let day = 11;
  const projectArea = join(project, "handoffs"), vaultArea = join(folder, "handoffs");
  function published(area: string) { return existsSync(area) && readdirSync(area).some(name => name.endsWith(".md")); }
  const host: ConstructorParameters<typeof HandoffWriter>[0] = {
    vault, parse, transfers, cachedRepo: () => project, now: () => new Date(2026, 11, day),
    config: async () => {
      const completed = published(projectArea) ? published(vaultArea) ? (await queue).includes("<!-- glasscockpit:") ? 3 : 2 : 1 : 0;
      if (failAfter && completed === failAfter) { failAfter = 0; throw new Error("fixture-interrupt"); }
      return { policy: { platform: "darwin", vaultRoot: root }, hubRoots: ["Hubs"], hubSuffix: "-HUB.md", handoffsDir: "handoffs", dailyDir: "Daily", home: root };
    },
  };
  const source = { id: "quelle", kind: "codex" as const, conversationId: "cli-1", cwd: join(project, "unter"), chatUrl };
  const writer = new HandoffWriter(host, source);
  const draft: HandoffDraft = {
    markdown: "---\nstatus: offen\nsource: codex\nnaechster_auftrag: Weiter\nsonderfeld: bleibt\n---\n# Ergebnis\nInhalt",
    daily: ["Ergebnis", "Entscheidung", "Offenes"], nextTask: "Weiter",
  };
  return { root, folder, folders, files, hub, host, source, writer, draft, projectArea, vaultArea, transfers, nextDay: () => { day++; } };
}

describe("Wurzelfreigabe im Writer (Abend 53)", () => {
  it("begin klappt mit leerer Liste und Wurzel über dem Checkout, ohne Wurzel unconfigured-project", async () => {
    const f = await fixture(false);
    try {
      const project = join(f.root, "checkout");
      execFileSync("git", ["init", "-q"], { cwd: project });
      execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "i"], { cwd: project });
      const current = f.host.config;
      f.host.config = async () => ({ ...(await current()), home: "/nonexistent-home", projects: [], roots: [f.root] });
      await expect(f.writer.begin()).resolves.toHaveProperty("requestId");
      f.host.config = async () => ({ ...(await current()), home: "/nonexistent-home", projects: [], roots: [] });
      await expect(f.writer.begin()).rejects.toHaveProperty("code", "unconfigured-project");
    } finally { await rm(f.root, { recursive: true, force: true }); }
  });
});

it("bindet die Übergabe an FCC und prüft die tatsächliche Quelle im Frontmatter", async () => {
  const f = await fixture(false);
  try {
    const writer = new HandoffWriter(f.host, { ...f.source, kind: "fcc-proxy" });
    const { requestId } = await writer.begin();
    await expect(writer.complete(requestId, {}, f.draft)).rejects.toThrow("handoff-invalid-frontmatter");
    const result = await writer.complete(requestId, {}, {
      ...f.draft, markdown: f.draft.markdown.replace("source: codex", "source: fcc-proxy"),
    });
    expect(f.transfers.get(requestId)).toMatchObject({ targetKind: "fcc-proxy", status: "ready" });
    expect(await readFile(result.projectPath, "utf8")).toContain("source: fcc-proxy");
    expect(await readFile(result.vaultPath, "utf8")).toContain("> [!info] Via FCC —");
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

describe("Wiederaufnahme der drei Schreibschritte", () => {
  it.each([1, 2, 3])("setzt nach bestätigtem Schritt %i ohne doppelte Dateien fort", async step => {
    const f = await fixture(false, step);
    try {
      const { requestId } = await f.writer.begin();
      await expect(f.writer.complete(requestId, {}, f.draft)).rejects.toThrow("fixture-interrupt");
      expect(f.transfers.get(requestId)?.status).toBe("storing");
      f.nextDay();
      const result = await f.writer.complete(requestId, {}, f.draft);
      expect(f.transfers.get(requestId)?.status).toBe("ready");
      expect(readdirSync(f.projectArea)).toHaveLength(1);
      expect(readdirSync(f.vaultArea)).toHaveLength(1);
      expect(await readFile(result.projectPath, "utf8")).toContain("sonderfeld: bleibt");
      const daily = await readFile(join(f.root, "Daily/2026-12-11.md"), "utf8");
      expect(daily).toContain("## Probe #probe");
      expect(daily).toContain("> [!info] Via Codex — [[Hubs/Probe/Probe-HUB]]");
      expect(daily).toContain("daily");
      expect(await readFile(result.vaultPath, "utf8")).toContain("chat_url: unbekannt");
      expect(daily).toContain(result.vaultPath.slice(f.root.length + 1, -3) + "]]");
    } finally { await rm(f.root, { recursive: true, force: true }); }
  });

  it("weist eine andere Zielwahl und einen belegten Projektnamen ohne Überschreiben zurück", async () => {
    const f = await fixture(false);
    try {
      const { requestId, filename } = await f.writer.begin();
      await expect(f.writer.complete(requestId, { targetKind: "claude" }, f.draft)).rejects.toThrow("handoff-binding-changed");
      await writeFile(join(f.projectArea, filename), "Fremde Datei");
      await expect(f.writer.complete(requestId, {}, f.draft)).rejects.toThrow("handoff-file-conflict");
      expect(await readFile(join(f.projectArea, filename), "utf8")).toBe("Fremde Datei");
      expect(readdirSync(f.vaultArea)).toEqual([]);
      expect(f.transfers.get(requestId)?.status).toBe("storing");
    } finally { await rm(f.root, { recursive: true, force: true }); }
  });

  it("übernimmt ausschließlich einen tatsächlich an der Quelle gebundenen Chat-Verweis", async () => {
    const f = await fixture(false, 0, "https://example.invalid/original");
    try {
      const { requestId } = await f.writer.begin();
      const result = await f.writer.complete(requestId, {}, f.draft);
      expect(await readFile(result.vaultPath, "utf8")).toContain("https://example.invalid/original");
      expect(await readFile(join(f.root, "Daily/2026-12-11.md"), "utf8")).toContain("[Original-Chat](https://example.invalid/original)");
    } finally { await rm(f.root, { recursive: true, force: true }); }
  });

  it("stoppt bei Umbenennung der TFile im process-Aufruf vor der Änderung fremder Bytes", async () => {
    const f = await fixture(false);
    try {
      const foreign = "Daily/fremd.md";
      await writeFile(join(f.root, foreign), "Fremder Text");
      const process = f.host.vault.process;
      f.host.vault.process = (file, change) => { file.path = foreign; return process(file, change); };
      const { requestId } = await f.writer.begin();
      await expect(f.writer.complete(requestId, {}, f.draft)).rejects.toThrow("handoff-daily-unconfirmed");
      expect(await readFile(join(f.root, foreign), "utf8")).toBe("Fremder Text");
      expect(f.transfers.get(requestId)?.status).toBe("storing");
    } finally { await rm(f.root, { recursive: true, force: true }); }
  });

  it("erkennt eine geänderte Tageszusammenfassung bei Wiederaufnahme", async () => {
    const f = await fixture(false, 3);
    try {
      const { requestId } = await f.writer.begin();
      await expect(f.writer.complete(requestId, {}, f.draft)).rejects.toThrow("fixture-interrupt");
      await expect(f.writer.complete(requestId, {}, { ...f.draft, daily: ["Anders", "Anders", "Anders"] })).rejects.toThrow("handoff-file-conflict");
      expect(f.transfers.get(requestId)?.status).toBe("storing");
    } finally { await rm(f.root, { recursive: true, force: true }); }
  });

  it("bindet die laufende Unterhaltung und erlaubt eine reine Umbenennung", async () => {
    const f = await fixture(false);
    try {
      const { requestId } = await f.writer.begin();
      const renamed = { ...f.source, name: "Neuer Name" };
      await expect(new HandoffWriter(f.host, renamed).begin({}, requestId)).resolves.toMatchObject({ requestId });
      for (const other of [{ ...f.source, id: "anderer-tab" }, { ...f.source, conversationId: "nach-clear" }]) {
        await expect(new HandoffWriter(f.host, other).begin({}, requestId)).rejects.toThrow("handoff-binding-changed");
      }
    } finally { await rm(f.root, { recursive: true, force: true }); }
  });

  it("räumt eine selbst angelegte temporäre Datei nach einem realen Teilschreiben auf", async () => {
    const f = await fixture(false);
    try {
      const { requestId } = await f.writer.begin();
      const original = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
      vi.mocked(open).mockImplementationOnce(async (...args) => {
        const handle = await original.open(...args);
        handle.writeFile = async () => { await handle.write("Teil"); throw new Error("fixture-short-write"); };
        return handle;
      });
      await expect(f.writer.complete(requestId, {}, f.draft)).rejects.toThrow("fixture-short-write");
      expect(readdirSync(f.projectArea)).toEqual([]);
      expect(f.transfers.get(requestId)?.status).toBe("storing");
    } finally { await rm(f.root, { recursive: true, force: true }); }
  });

  it("nutzt bei der Zuordnung nur bestehende Metadaten und liest ausschließlich den gewählten Hub", async () => {
    const f = await fixture(false);
    try {
      const elsewhere = "Hubs/Fremd/Fremd-HUB.md";
      const another = { path: elsewhere, name: "Fremd-HUB.md" } as TFile;
      f.files.set(elsewhere, another);
      f.folders.get("Hubs")!.children.push({ path: "Hubs/Fremd" } as TFolder);
      f.folders.set("Hubs/Fremd", { children: [another] } as unknown as TFolder);
      const project = join(f.root, "checkout");
      f.host.cachedRepo = file => file.path === f.hub ? project : join(f.root, "fremd");
      await expect(f.writer.begin()).resolves.toHaveProperty("requestId");
      expect(vi.mocked(readFile).mock.calls.filter(([path]) => path === join(f.root, elsewhere))).toHaveLength(0);
      await writeFile(join(f.root, f.hub), "---\nrepo: /fixture/fremd\n---");
      await expect(f.writer.begin()).rejects.toThrow("handoff-setup-project");
      expect(f.transfers.all()).toHaveLength(1);
    } finally { await rm(f.root, { recursive: true, force: true }); }
  });

  it("prüft Ausschlüsse vor der Kennungsvergabe und erneut vor der Inhaltsablage", async () => {
    const f = await fixture(false);
    try {
      const current = f.host.config;
      let exclude = "Daily";
      let lookups = 0;
      const lookup = f.host.cachedRepo;
      f.host.cachedRepo = file => { lookups++; return lookup(file); };
      f.host.config = async () => {
        const c = await current();
        return { ...c, policy: { ...c.policy, excluded: parseIgnoreFilters([exclude]).filters } };
      };
      await expect(f.writer.begin()).rejects.toHaveProperty("code", "excluded-path");
      expect(f.transfers.all()).toEqual([]);
      exclude = "";
      const { requestId } = await f.writer.begin();
      lookups = 0;
      exclude = "Hubs/Probe";
      await expect(f.writer.complete(requestId, {}, f.draft)).rejects.toHaveProperty("code", "unconfigured-project");
      expect(lookups).toBe(0);
      expect(readdirSync(f.projectArea)).toEqual([]);
      expect(f.transfers.get(requestId)?.status).toBe("storing");
    } finally { await rm(f.root, { recursive: true, force: true }); }
  });

  it("weist ein nicht erweiterbares YAML vor Erstellung beider Notizen zurück", async () => {
    const f = await fixture(false);
    try {
      const { requestId } = await f.writer.begin();
      const markdown = "---\n{status: offen, source: codex, naechster_auftrag: Weiter}\n---\nInhalt";
      await expect(f.writer.complete(requestId, {}, { ...f.draft, markdown })).rejects.toThrow("handoff-invalid-frontmatter");
      expect(readdirSync(f.projectArea)).toEqual([]);
      expect(readdirSync(f.vaultArea)).toEqual([]);
      expect(f.transfers.get(requestId)?.status).toBe("storing");
    } finally { await rm(f.root, { recursive: true, force: true }); }
  });

  it("belässt eine Daily mit offenem Codezaun beim fehlgeschlagenen Schreibversuch bytegleich", async () => {
    const f = await fixture(false);
    try {
      const text = "---\ntags: [bestehend]\n---\n~~~md\nOffenes Beispiel\n";
      const file = await f.host.vault.create("Daily/2026-12-11.md", text);
      const { requestId } = await f.writer.begin();
      await expect(f.writer.complete(requestId, {}, f.draft)).rejects.toThrow();
      expect(await readFile(join(f.root, file.path), "utf8")).toBe(text);
      expect(f.transfers.get(requestId)?.status).toBe("storing");
    } finally { await rm(f.root, { recursive: true, force: true }); }
  });

  it("behält den qualifizierten Hub-Link bei, wenn nach der Projektablage ein gleichnamiger Hub hinzukommt", async () => {
    const f = await fixture(false, 1);
    try {
      const { requestId } = await f.writer.begin();
      await expect(f.writer.complete(requestId, {}, f.draft)).rejects.toThrow("fixture-interrupt");
      const other = { path: "Hubs/Fremd/Probe-HUB.md", name: "Probe-HUB.md" } as TFile;
      f.files.set(other.path, other);
      f.folders.get("Hubs")!.children.push({ path: "Hubs/Fremd" } as TFolder);
      f.folders.set("Hubs/Fremd", { children: [other] } as unknown as TFolder);
      const lookup = f.host.cachedRepo;
      f.host.cachedRepo = file => file === other ? null : lookup(file);
      const result = await f.writer.complete(requestId, {}, f.draft);
      expect(await readFile(result.vaultPath, "utf8")).toContain("[[Hubs/Probe/Probe-HUB]]");
    } finally { await rm(f.root, { recursive: true, force: true }); }
  });

  it("bindet den lokalen Tag vor der ersten asynchronen Hubprüfung", async () => {
    const f = await fixture(false);
    try {
      const current = f.host.config;
      let first = true;
      f.host.config = async () => {
        if (first) { f.nextDay(); first = false; }
        return current();
      };
      expect((await f.writer.begin()).day).toBe("2026-12-11");
    } finally { await rm(f.root, { recursive: true, force: true }); }
  });

  it("liefert lokalisierte Einrichtungsfehler und gibt keine internen Fehlerdetails aus", () => {
    expect(handoffWriteReason(new Error("handoff-setup-daily"), texts("de"))).toContain("Daily Notes");
    expect(handoffWriteReason(new Error("private fixture path"), texts("en"))).toBe(texts("en")["handoff.write.failure"]);
  });

  it("erhält zwei Vorgänge bei konkurrierender Daily-Neuanlage und zusammenfallender Ablage", async () => {
    const f = await fixture(true);
    try {
      const starts = await Promise.all([f.writer.begin(), f.writer.begin()]);
      await Promise.all(starts.map(start => f.writer.complete(start.requestId, {}, f.draft)));
      expect(readdirSync(f.projectArea)).toHaveLength(2);
      const daily = await readFile(join(f.root, "Daily/2026-12-11.md"), "utf8");
      expect(daily.match(/<!-- glasscockpit:/g)).toHaveLength(2);
      expect(daily.match(/## Probe/g)).toHaveLength(1);
    } finally { await rm(f.root, { recursive: true, force: true }); }
  });
});


describe("Rückfall-Hub (Abend 53)", () => {
  /** Kein Hub trägt ein Repo-Feld; der Rückfall-Hub liegt im selben Ordner wie der Probe-Hub. */
  async function setup(fallbackHub: string | undefined, mutate?: (f: Awaited<ReturnType<typeof fixture>>) => void) {
    const f = await fixture(false);
    const second = "Hubs/Probe/Zwei-HUB.md";
    await writeFile(join(f.root, second), "---\ntag: '#Eigen'\n---\n");
    const file = { path: second, name: "Zwei-HUB.md" } as TFile;
    f.files.set(second, file);
    f.folders.get("Hubs/Probe")!.children.push(file);
    // Die Attrappe kennt auch Pfade, die ein echter Index nie liefern würde: Die Prüfung muss selbst greifen.
    await writeFile(join(f.root, "Hubs/Probe/Notiz.md"), "---\n---\n");
    for (const odd of ["Hubs/Probe/Notiz.md", "Hubs/../Hubs/Probe/Zwei-HUB.md"]) f.files.set(odd, { path: odd, name: odd.split("/").pop() } as TFile);
    f.host.cachedRepo = () => null;
    const current = f.host.config;
    f.host.config = async () => ({ ...(await current()), projects: [join(f.root, "checkout")], fallbackHub });
    mutate?.(f);
    return f;
  }
  const done = (root: string) => rm(root, { recursive: true, force: true });

  it("greift ohne eigenen Hub: Projektname aus dem Ordner, Tag aus dem Frontmatter, kein repo nötig", async () => {
    const f = await setup("Hubs/Probe/Zwei-HUB.md");
    try {
      const { layout } = await f.writer.begin();
      expect(layout.hub).toMatchObject({ project: "Probe", tag: "Eigen", path: join(f.root, "Hubs/Probe/Zwei-HUB.md") });
    } finally { await done(f.root); }
  });

  it("akzeptiert einen führenden Schrägstrich", async () => {
    const f = await setup("/Hubs/Probe/Zwei-HUB.md");
    try { await expect(f.writer.begin()).resolves.toHaveProperty("requestId"); } finally { await done(f.root); }
  });

  it.each([
    ["leer", undefined], ["leer als Text", "  "], ["fehlende Notiz", "Hubs/Probe/Fehlt-HUB.md"],
    ["Pfad mit ..", "Hubs/../Hubs/Probe/Zwei-HUB.md"], ["Notiz ohne hubSuffix", "Hubs/Probe/Notiz.md"], ["Laufwerkspfad", "C:/Hubs/Probe/Zwei-HUB.md"],
  ])("meldet handoff-setup-project: %s", async (_name, fallback) => {
    const f = await setup(fallback);
    try { await expect(f.writer.begin()).rejects.toThrow("handoff-setup-project"); expect(f.transfers.all()).toEqual([]); }
    finally { await done(f.root); }
  });

  it("meldet handoff-setup-project bei ausgeschlossenem Pfad", async () => {
    const f = await setup("Hubs/Probe/Zwei-HUB.md");
    try {
      const current = f.host.config;
      f.host.config = async () => { const c = await current(); return { ...c, policy: { ...c.policy, excluded: parseIgnoreFilters(["Hubs/Probe"]).filters } }; };
      await expect(f.writer.begin()).rejects.toThrow("handoff-setup-project");
    } finally { await done(f.root); }
  });

  it("meldet handoff-setup-project bei Pfad mit .. direkt vor dem Dateinamen", async () => {
    const f = await setup("../Zwei-HUB.md");
    try { await expect(f.writer.begin()).rejects.toThrow("handoff-setup-project"); } finally { await done(f.root); }
  });

  it("lässt zwei passende Hubs ein Fehler bleiben, auch mit Rückfall-Hub", async () => {
    const f = await setup("Hubs/Probe/Zwei-HUB.md", g => {
      g.host.cachedRepo = () => join(g.root, "checkout");
    });
    try {
      await expect(f.writer.begin()).rejects.toThrow("handoff-setup-project");
    } finally { await done(f.root); }
  });

  it("G1 eigener Hub gewinnt gegen gesetzten Rückfall-Hub", async () => {
    const f = await setup("Hubs/Probe/Zwei-HUB.md", g => { g.host.cachedRepo = file => file.path === g.hub ? join(g.root, "checkout") : null; });
    try {
      const { layout } = await f.writer.begin();
      expect(layout.hub.path).toBe(join(f.root, f.hub));
    } finally { await done(f.root); }
  });

  it("G2 veralteter Index am eigenen Hub bleibt Fehler, auch mit gesetztem Rückfall-Hub", async () => {
    const f = await setup("Hubs/Probe/Zwei-HUB.md", g => { g.host.cachedRepo = file => file.path === g.hub ? join(g.root, "checkout") : null; });
    try {
      await writeFile(join(f.root, f.hub), "---\nrepo: /anderswo\n---\n");
      await expect(f.writer.begin()).rejects.toThrow("handoff-setup-project");
    } finally { await done(f.root); }
  });

  it("G3 Rückfall-Hub hinter einem Ordner-Symlink aus dem Vault hinaus wird abgelehnt", async () => {
    const f = await setup("Hubs/Link/Ext-HUB.md");
    const outside = await realpath(await mkdtemp(join(tmpdir(), "cockpit-out-")));
    try {
      await writeFile(join(outside, "Ext-HUB.md"), "---\ntag: ext\n---\n");
      await symlink(outside, join(f.root, "Hubs/Link"));
      f.files.set("Hubs/Link/Ext-HUB.md", { path: "Hubs/Link/Ext-HUB.md", name: "Ext-HUB.md" } as TFile);
      await expect(f.writer.begin()).rejects.toThrow("handoff-setup-project");
      expect(existsSync(join(outside, "handoffs"))).toBe(false);
    } finally { await done(f.root); await rm(outside, { recursive: true, force: true }); }
  });

  it("G4 complete() legt Handoff und Daily-Zeile unter dem Rückfall-Projekt ab, auch außerhalb der hubRoots", async () => {
    const f = await setup("Bereiche/Claude Code/Claude Code-HUB.md");
    try {
      await mkdir(join(f.root, "Bereiche/Claude Code"), { recursive: true });
      await writeFile(join(f.root, "Bereiche/Claude Code/Claude Code-HUB.md"), "---\nrepo: /irgendwas\n---\n");
      f.files.set("Bereiche/Claude Code/Claude Code-HUB.md", { path: "Bereiche/Claude Code/Claude Code-HUB.md", name: "Claude Code-HUB.md" } as TFile);
      const { requestId } = await f.writer.begin();
      const result = await f.writer.complete(requestId, {}, f.draft);
      expect(result.vaultPath.startsWith(join(f.root, "Bereiche/Claude Code/handoffs") + "/")).toBe(true);
      expect(result.projectPath.startsWith(join(f.root, "checkout/handoffs") + "/")).toBe(true);
      const daily = await readFile(join(f.root, "Daily/2026-12-11.md"), "utf8");
      expect(daily).toContain("## Claude Code #claude-code");
      expect(daily).toContain("[[Bereiche/Claude Code/Claude Code-HUB]]");
    } finally { await done(f.root); }
  });

  it("bindet die Kennung an den wirksamen Rückfall-Hub", async () => {
    const f = await setup("Hubs/Probe/Zwei-HUB.md");
    try {
      const { requestId } = await f.writer.begin();
      const current = f.host.config;
      f.host.config = async () => ({ ...(await current()), fallbackHub: "Hubs/Probe/Drei-HUB.md" });
      const third = "Hubs/Probe/Drei-HUB.md";
      await writeFile(join(f.root, third), "---\n---\n");
      const file = { path: third, name: "Drei-HUB.md" } as TFile;
      f.files.set(third, file);
      f.folders.get("Hubs/Probe")!.children.push(file);
      await expect(f.writer.begin({}, requestId)).rejects.toThrow("handoff-binding-changed");
    } finally { await done(f.root); }
  });
});

describe("Format der bestehenden Vault-Routine", () => {
  it.each([
    "tags: [alt] # Kommentar",
    "tags:\n  - alt # Kommentar",
    "tags: alt # Kommentar",
  ])("erhält weitere Frontmatter-Felder und bestehende Tags in %s", tags => {
    const original = "---\r\n" + tags.replace(/\n/g, "\r\n") + "\r\nstatus: bleibt\r\n---\r\nText";
    const updated = dailyTags(original, "probe", parse);
    expect(updated).toContain("# Kommentar\r\nstatus: bleibt\r\n---\r\nText");
    expect(parse(updated.split("---")[1]).tags.sort()).toEqual(["alt", "daily", "probe"]);
    expect(dailyTags(updated, "probe", parse)).toBe(updated);
  });

  it("ignoriert Beispielüberschriften, prüft Marker und erhält den Nachbarabschnitt", () => {
    const fenced = ["~~~md", "## Probe #probe", "~~~", ""].join("\n");
    const text = fenced + "## Probe #probe\nVorhanden\n## Nachbar\nBleibt\n";
    const lines = ["> [!info] Via Codex — [[Probe PMO HUB]]", "- Ergebnis", "- Offen", "- [[Datei]]"];
    const marker = "<!-- marker -->";
    const answer = dailyEntry(text, "Probe #probe", lines, marker);
    expect(answer).toBe(text.replace("## Nachbar", lines.join("\n") + " " + marker + "\n## Nachbar"));
    expect(() => dailyEntry("~~~\n" + marker + "\n~~~\n" + text, "Probe #probe", lines, marker)).toThrow("handoff-file-conflict");
    expect(() => dailyEntry(answer.replace("- Ergebnis\n", ""), "Probe #probe", lines, marker)).toThrow("handoff-file-conflict");
  });
});

import { createConnection } from "node:net";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { relative } from "node:path";
import { emptyData, type SessionRecord } from "../src/core/session-model";
import { SessionStore } from "../src/core/session-store";
import { FakeTimers } from "./helpers/fakes";
import { HandoffDeliveryHost, openHandoffSession, handoffHash } from "../src/host/handoff-transfer";

describe.skipIf(process.platform !== "darwin")("Produktkanäle bis zur Aufnahme im synthetischen Vault", () => {
  for (const kind of ["claude", "codex"] as const) {
    for (const target of ["claude", "codex"] as const) {
      it(kind + " schreibt und übergibt an " + target, async () => {
        const f = await fixture(false);
        const store = new SessionStore(emptyData(), async () => {}, new FakeTimers());
        const sourceId = "11111111-1111-4111-8111-111111111111";
        const targetId = "22222222-2222-4222-8222-222222222222";
        const record: SessionRecord = { kind, id: sourceId, cwd: f.source.cwd, createdAt: "test", name: "test" };
        const hooks = async (path: string, id: string, cwd: string, event: string, hash = "") => {
          const s = createConnection(path);
          const ended = once(s, "close");
          s.resume();
          s.write(JSON.stringify({ event, hash, session_id: id, cwd, source: "startup",
            transcript_path: "/tmp/rollout-" + id + ".jsonl", turn_id: "1" }) + "\n");
          await ended;
        };
        let requestId = "";
        const delivery = new HandoffDeliveryHost({ transfers: store.handoffs, uuid: () => targetId, available: async () => true,
          waitMs: 2000, open: async (id, task) => {
            const dest = await openHandoffSession(ctx, { ...record, kind: target, id, cwd: task.cwd }, task);
            try {
              expect(await delivery.authorize(id, task)).toBe(true);
              await hooks(dest.hookPath, id, task.cwd, "SessionStart");
              await hooks(dest.hookPath, id, task.cwd, "UserPromptSubmit", handoffHash("anderer Auftrag"));
              expect(store.handoffs.get(requestId)?.status).toBe("awaiting-confirmation");
              await hooks(dest.hookPath, id, task.cwd, "UserPromptSubmit", handoffHash(task.prompt));
            } finally { await dest.close(); }
          } });
        const ctx = { vault: f.host.vault, root: f.root, store, config: f.host.config, live: () => true,
          deliveries: delivery, texts: () => texts("de"), parse, cachedRepo: f.host.cachedRepo, ptyPid: () => process.pid };
        const ch = await openHandoffSession(ctx, record);
        try {
          await hooks(ch.hookPath, sourceId, record.cwd, "SessionStart");
          const conn = createConnection(ch.rpcPath);
          await once(conn, "connect");
          const lines = createInterface({ input: conn })[Symbol.asyncIterator]();
          const call = async (name: string, args: object) => {
            conn.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) + "\n");
            const response = JSON.parse((await lines.next()).value!).result;
            expect(response.isError, response.content[0].text).toBeUndefined();
            return JSON.parse(response.content[0].text);
          };
          const begun = await call("handoff_begin", { targetKind: target });
          requestId = begun.requestId;
          const path = relative(f.root, begun.vaultPath);
          f.files.set(path, { path } as TFile);
          const result = await call("handoff_complete", { requestId, ...f.draft, markdown: f.draft.markdown.replace("source: codex", "source: " + kind) });
          expect(result.status).toBe("confirmed");
          expect(await readFile(begun.vaultPath, "utf8")).toContain("status: aufgenommen");
          expect(await readFile(begun.projectPath, "utf8")).toContain("source: " + kind);
          expect(readdirSync(join(f.root, "Daily"))).toHaveLength(1);
        } finally { await ch.close(); await rm(f.root, { recursive: true, force: true }); }
      });
    }
  }
});
