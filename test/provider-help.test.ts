import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { Window } from "happy-dom";
import { expect, it, vi } from "vitest";
import { texts, type Language } from "../src/core/i18n";
import { codexDeveloperInstructions, providerHelp, helpReference, type HelpState } from "../src/core/provider-help";
import { providerFor, type ProviderId } from "../src/core/providers";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import { ProviderHelpFiles, ProviderHelpSessions, showProviderHelp } from "../src/host/provider-help";
import { ON_WINDOWS } from "./helpers/platform";
import { Launcher, type StartContext } from "../src/host/launcher";
import { ProviderStatusSource } from "../src/host/provider-status";

const start: StartContext = { startKind: "new", fresh: true, resumeConversations: true,
  fullscreen: false, effort: "aus", skipPermissions: false, prompt: '-Ä "B"\nWeiter' };
const codex = { kind: "codex" as const, id: crypto.randomUUID(), cwd: tmpdir(), name: "Tab", createdAt: "" };

it.each(["gültig", "Verzeichnis", "ungültig", "Schreibfehler"])("behält die exakte Codex-Startnachricht (%s)", async mode => {
  const dir = await mkdtemp(join(tmpdir(), "codex-test-"));
  const config = join(dir, "config.toml");
  try {
    if (mode === "Verzeichnis") await mkdir(config);
    if (mode === "ungültig") await writeFile(config, "developer_instructions = 123");
    const launcher = new Launcher(() => {}, undefined, undefined, {
      platform: "win32", env: () => ({ Path: "C:\\bin", CODEX_HOME: dir }), exists: () => true,
    });
    const plan = await launcher.plan(codex, { ...start,
      helpReference: mode === "Schreibfehler" ? async () => { throw Error(); } : "Hilfe",
    });
    expect(plan).toMatchObject(mode === "gültig"
      ? { ok: true, spawn: { args: ["-c", 'developer_instructions="Hilfe"', "--", start.prompt] } }
      : { ok: true, helpOmitted: true, spawn: { args: ["--", start.prompt] } });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

it("erhält globale Codex-Anweisungen hinter verschachtelten mehrzeiligen Arrays", () => {
  const config = 'matrix = [\n  [1, 2],\n]\ndeveloper_instructions = "Eigen"';
  expect(codexDeveloperInstructions(config, "Hilfe")).toBe("Eigen\n\nHilfe");
  const quoted = 'brackets = [ # ]\n  ["[", "]"],\n]\n';
  expect(codexDeveloperInstructions(quoted + config, "Hilfe")).toBe("Eigen\n\nHilfe");
  expect(codexDeveloperInstructions(quoted + '[[profile]]\ndeveloper_instructions = "Lokal"', "Hilfe")).toBe("Hilfe");
  expect(() => codexDeveloperInstructions('matrix = [\n[1]\ndeveloper_instructions = "Eigen"', "Hilfe")).toThrow();
});

it("schützt das TOML-Steuerzeichen DEL auch im Argument für Codex", async () => {
  const dir = await mkdtemp(join(tmpdir(), "codex-del-"));
  try {
    await writeFile(join(dir, "config.toml"), 'developer_instructions = "A\\u007FB"');
    const launcher = new Launcher(() => {}, undefined, undefined, {
      platform: "win32", env: () => ({ Path: "C:\\bin", CODEX_HOME: dir }), exists: () => true,
    });
    const plan = await launcher.plan(codex, { ...start, helpReference: "Hilfe" });
    expect(plan).toMatchObject({ ok: true, spawn: {
      args: ["-c", 'developer_instructions="A\\u007fB\\n\\nHilfe"', "--", start.prompt],
    } });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

it("startet bei fehlendem temporärem Ordner ohne Verweis und hält die lokale Hilfe verfügbar", async () => {
  const home = tmpdir();
  const missing = join(home, crypto.randomUUID());
  const help = new ProviderHelpSessions({
    settings: () => DEFAULT_SETTINGS, running: () => true, texts: () => texts("de"),
    handoffAvailable: () => false, vault: () => null, home,
  });
  try {
    vi.stubEnv(ON_WINDOWS ? "TEMP" : "TMPDIR", missing);
    const session = await help.prepare(codex.id, home, helpState("codex"));
    const launcher = new Launcher(() => {}, undefined, undefined, {
      platform: "win32", env: () => ({ Path: "C:\\bin", CODEX_HOME: home }), exists: () => true,
    });
    const plan = await launcher.plan(codex, { ...start, helpReference: session.write });
    expect(plan).toMatchObject({ ok: true, helpOmitted: true, spawn: { args: ["--", start.prompt] } });
    await session.finish(true, true);
    help.show({} as never, codex.id);
    expect(modal.current?.contentEl.textContent).toContain("Startordner ist Home.");
    modal.current?.onClose();
  } finally { vi.unstubAllEnvs(); await help.dispose(); }
});

function helpState(kind: ProviderId): HelpState {
  return {
    provider: providerFor(kind)!, ideEnabled: kind !== "codex", handoffEnabled: true,
    autoHandoffEnabled: kind !== "codex", footerEnabled: true, skipPermissions: false,
    exclusionEnabled: kind !== "codex", location: "vault", targets: ["NVIDIA", "OpenAI"],
    signalsEnabled: true, contextAvailable: true,
  };
}

it.each(["claude", "codex", "fcc-proxy"] as const)(
  "erklärt Funktionen und Datenwege für %s", kind => {
    const state = helpState(kind);
    const de = providerHelp(state, texts("de"));
    for (const word of ["Handoff", "Vault", "Home", "IDE-Brücke", "Kontext", "Limits"]) {
      expect(de).toContain(word);
    }
    expect(de).toContain(state.provider.name);
    expect(de).toContain(state.provider.reset.trim());
    expect(providerHelp(state, texts("en"))).toContain("IDE bridge");
    if (kind !== "fcc-proxy") expect(de).not.toContain("NVIDIA");
  },
);

it("erklärt wirksame FCC-Schalter und unbekannte Ziele", () => {
  const state = { ...helpState("fcc-proxy"), ideEnabled: false, targets: null };
  const help = providerHelp(state, texts("de"));
  expect(help).toContain("Ziel unbekannt");
  expect(help).toContain("aus");
  expect(providerHelp({ ...state, targets: ["NVIDIA", "OpenAI"] }, texts("de")))
    .toContain("OpenAI");
});

it.each(["de", "en"] as const)("erklärt Einrichtung und Training ohne Rohdaten (%s)", lang => {
  const raw = crypto.randomUUID();
  const state = { ...helpState("fcc-proxy"), raw, conversation: raw, settings: { raw } };
  const help = providerHelp(state, texts(lang));
  expect(help).toMatch(/Training/i);
  expect(help).toMatch(/Modellprobe|model test/i);
  expect(help).toMatch(/Konflikt|conflict/i);
  expect(help).toMatch(/nie automatisch|never automatically/i);
  expect(help).not.toContain(raw);
  expect(help).not.toMatch(/token|schlüssel|secret|\/Users\/|\\Users\\/i);
  const path = "/temp/Hilfe für Tab.txt";
  const ref = helpReference(path, texts(lang));
  expect(ref).toContain(path);
  expect(ref).toMatch(/Warn|warn/);
  expect(ref.length).toBeLessThan(300);
});

const modal = vi.hoisted(() => ({ current: null as null | { contentEl: HTMLElement; title: string; onClose(): void } }));
vi.mock("obsidian", () => ({
  Modal: class {
    contentEl = new Window().document.createElement("div") as unknown as HTMLElement;
    title = "";
    setTitle(value: string) { this.title = value; }
    open() { modal.current = this; this.onOpen(); }
    onOpen() {}
    onClose() {}
  },
}));

it("zeigt exakt den aktuellen Text und wechselt die Sprache auch im offenen Dialog", () => {
  let lang: Language = "de";
  const state = helpState("fcc-proxy");
  const read = () => providerHelp(state, texts(lang));
  let refresh!: () => void;
  const off = vi.fn();
  showProviderHelp({} as never, read, { texts: () => texts(lang), onTextChange: cb => { refresh = cb; return off; } });
  const view = modal.current;
  expect(view?.contentEl.textContent).toBe(read());
  const title = view!.title;
  lang = "en";
  state.targets = null;
  refresh();
  expect(view!.title).not.toBe(title);
  expect(view!.contentEl.textContent).toBe(read());
  view!.onClose();
  expect(off).toHaveBeenCalledOnce();
});

it("trennt parallele PTYs, erneuert unter demselben Pfad und entfernt nur eigene Dateien", async () => {
  const files = new ProviderHelpFiles();
  try {
    const [a, b] = await Promise.all([files.write("../Tab", "A"), files.write("Tab", "B")]);
    expect(a).not.toBe(b);
    expect(basename(a)).toMatch(/^[a-f0-9-]{36}\.txt$/);
    expect(await readFile(a, "utf8")).toBe("A");
    if (!ON_WINDOWS) {
      expect((await stat(dirname(a))).mode & 0o777).toBe(0o700);
      expect((await stat(a)).mode & 0o777).toBe(0o600);
    }
    expect(await files.write("../Tab", "AA")).toBe(a);
    expect(await readFile(a, "utf8")).toBe("AA");
    await files.remove("../Tab");
    await expect(stat(a)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(b, "utf8")).toBe("B");
    await files.dispose();
    await expect(stat(b)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(dirname(a))).rejects.toMatchObject({ code: "ENOENT" });
  } finally { await files.dispose(); }
});

it("weist ungeprüfte Empfänger ab und erklärt auch bei fehlender Messung die Kontextwarnung", () => {
  const unknown = crypto.randomUUID();
  const help = providerHelp({ ...helpState("fcc-proxy"), targets: ["OpenAI", unknown], contextAvailable: false }, texts("de"));
  expect(help).not.toContain(unknown);
  expect(help).toContain("Ziel unbekannt");
  expect(help).toContain("Kontextwarnung");
});

it("lässt bei einem Schreibfehler die letzte vollständige Fassung stehen", async () => {
  const files = new ProviderHelpFiles();
  try {
    const path = await files.write("A", "vorher");
    await mkdir(path + ".tmp");
    await expect(files.write("A", "nachher")).rejects.toThrow();
    expect(await readFile(path, "utf8")).toBe("vorher");
  } finally { await files.dispose(); }
});

it("hält Datei und offenes Modal synchron und trennt konkurrierende Starts desselben Tabs", async () => {
  const settings = { ...DEFAULT_SETTINGS, ideBridge: true, fccIdeBridge: true };
  let lang: Language = "de";
  let running = true;
  const help = new ProviderHelpSessions({
    settings: () => settings, running: () => running, texts: () => texts(lang),
    handoffAvailable: () => true, vault: () => tmpdir(), home: join(tmpdir(), "home"),
  });
  const start = () => help.prepare("tab", tmpdir(), { ...helpState("fcc-proxy"), targets: ["NVIDIA"] });
  const file = (ref: string) => /„(.+)“/.exec(ref)![1];
  try {
    const [active, other] = await Promise.all([start(), start()]);
    const [reference, otherReference] = await Promise.all([active.write(true, false), other.write(false, false)]);
    const path = file(reference);
    expect(await readFile(path, "utf8")).toContain("IDE-Brücke ist an");
    await active.finish(true);
    await other.finish(false);
    await expect(stat(file(otherReference))).rejects.toMatchObject({ code: "ENOENT" });
    help.show({} as never, "tab");
    const dialog = modal.current!;
    expect(dialog.contentEl.textContent).toBe(await readFile(path, "utf8"));
    settings.fccIdeBridge = false;
    settings.providerFooter = false;
    lang = "en";
    help.refreshAll();
    expect(dialog.contentEl.textContent).not.toContain("OpenAI");
    const observed = vi.fn((id: string, status: { targets: string[] | null }) => help.observe(id, status.targets, true));
    const record = { ...codex, kind: "fcc-proxy" as const, id: "tab", claudeSessionId: codex.id };
    const source = new ProviderStatusSource({
      record: () => record, observed, sessionDir: tmpdir(), usagePath: null, codexRoot: tmpdir(),
      fcc: { sessionDir: tmpdir(), port: () => 8082, api: {
        targets: async () => ["OpenAI"],
        check: async () => ({ kind: "running", status: { state: "running", port: 8082, windows: [], targets: null, instanceId: crypto.randomUUID() } }),
      } },
    });
    try { await source.read(record, 123); } finally { source.dispose(); }
    expect(observed).toHaveBeenCalledExactlyOnceWith("tab", expect.objectContaining({ targets: ["OpenAI"] }), 123);
    expect(dialog.contentEl.textContent).toContain("IDE bridge is off");
    expect(dialog.contentEl.textContent).toContain("footer is off");
    expect(dialog.contentEl.textContent).toContain(texts("en")["help.targets"]("OpenAI"));
    expect(dialog.contentEl.textContent).not.toContain(texts("en")["help.targets"]("NVIDIA"));
    await vi.waitFor(async () => expect(await readFile(path, "utf8")).toBe(dialog.contentEl.textContent));
    dialog.onClose();
    running = false;
    help.refreshAll();
    await vi.waitFor(async () => expect(stat(path)).rejects.toMatchObject({ code: "ENOENT" }));
  } finally { await help.dispose(); }
});

it("übernimmt ausschließlich die globalen Codex-Entwickleranweisungen", () => {
  const config = [
    '# developer_instructions = "Kommentar"',
    'other = """',
    'developer_instructions = "Fremder Text"',
    '"""',
    '"developer_instructions" = "A\\nB" # Kommentar',
    '[projects.abc]',
    'developer_instructions = "Fremdes Projekt"',
  ].join("\n");
  expect(codexDeveloperInstructions(config, "Hilfe")).toBe("A\nB\n\nHilfe");
  expect(codexDeveloperInstructions("[section]\ndeveloper_instructions = 'Wert'", "Hilfe")).toBe("Hilfe");
  expect(codexDeveloperInstructions("developer_instructions = 'A\\B'", "Hilfe")).toBe("A\\B\n\nHilfe");
});

it.each([
  ['"A\\"B\\\\C\\nD\\r\\t\\b\\f"', 'A"B\\C\nD\r\t\b\f'],
  ['"ä\\u03A9\\U0001F600\\x41\\e"', "äΩ😀A\x1b"],
  ['"""\r\nA\\\r\n   B\r\nC"""', "AB\nC"],
  ["'''\n\"A\"\\B\n🌱'''", '"A"\\B\n🌱'],
  ['"""A""""', 'A"'],
])("liest globale TOML-Zeichenketten %j", (value, expected) => {
  expect(codexDeveloperInstructions("developer_instructions = " + value, "Hilfe")).toBe(expected + "\n\nHilfe");
});

it.each(['"A\u0001B"', "'A\u007fB'", '"\\uD800"', '"\\q"', '"offen', '"A" Rest', '"""offen'])(
  "verwirft ungültige Codex-Anweisungen %j", value => {
    expect(() => codexDeveloperInstructions("developer_instructions = " + value, "Hilfe")).toThrow();
  },
);
