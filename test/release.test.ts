import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, symlinkSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { parseGeneratedAt } from "../src/core/vault-state";
import { parseData } from "../src/core/session-model";
import { readOpenHandoffs } from "../src/host/handoff-vault";
import { afterEach, describe, expect, it } from "vitest";
import { hashTree } from "../scripts/lib/native-checksums";
import { packRelease } from "../scripts/lib/release";
import { NATIVE_CHECKSUMS } from "../src/core/native-checksums";
import { nativeAssetName, verifyNative } from "../src/core/native-verify";
import { texts } from "../src/core/i18n";
import { nativeLayout } from "../src/core/shell";
import { ROOT } from "./helpers/files";
import { ON_WINDOWS } from "./helpers/platform";

const PTY = join(ROOT, "node_modules", "node-pty");
const aufraeumen: string[] = [];

/** Kleine Wurzel mit Platzhalter-Build; node-pty kommt echt aus dem Repo. */
function fakeWurzel(ohne: string[] = [], version = "9.9.9"): string {
  const dir = mkdtempSync(join(tmpdir(), "glasscockpit-release-"));
  aufraeumen.push(dir);
  mkdirSync(join(dir, "build"));
  cpSync(join(ROOT, "starter"), join(dir, "starter"), { recursive: true });
  const dateien: Record<string, string> = {
    "build/main.js": "// main",
    "build/styles.css": "/* css */",
    "manifest.json": JSON.stringify({ id: "glasscockpit", name: "Glasscockpit", version }),
    "package.json": JSON.stringify({ name: "glasscockpit", version: "9.9.9" }),
    LICENSE: "MIT",
    "THIRD-PARTY-NOTICES.md": "# Notices",
  };
  for (const [name, inhalt] of Object.entries(dateien)) {
    if (!ohne.includes(name)) writeFileSync(join(dir, name), inhalt);
  }
  return dir;
}

interface Eintrag {
  rechte: string;
  name: string;
}
function zipListe(zip: string): Eintrag[] {
  const roh = execFileSync("unzip", ["-Z", zip], { encoding: "utf8" });
  return roh
    .split("\n")
    .map((z) => /^([-d][rwx-]{9})\s+\S+\s+\S+\s+\d+\s+\S+\s+\S+\s+\S+\s+\S+\s+(.+)$/.exec(z))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ rechte: m[1], name: m[2] }));
}

afterEach(() => {
  for (const d of aufraeumen.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("Abend 25 (2): Release-ZIP", () => {
  // Windows: packRelease ruft xattr und zip, der Test unzip (Inventur H18)
  it.skipIf(ON_WINDOWS)("heißt <id>-<version>.zip in dist/ und enthält genau <id>/ mit den Pflichtdateien", () => {
    const wurzel = fakeWurzel();
    const zip = packRelease({ root: wurzel, ptyQuelle: PTY });
    expect(zip).toBe(join(wurzel, "dist", "glasscockpit-9.9.9.zip"));
    const dateien = zipListe(zip).filter((e) => !e.rechte.startsWith("d")).map((e) => e.name);
    for (const pflicht of ["main.js", "manifest.json", "styles.css", "LICENSE", "THIRD-PARTY-NOTICES.md"]) {
      expect(dateien, pflicht).toContain(`glasscockpit/${pflicht}`);
    }
    // Nichts außerhalb von glasscockpit/, und nichts außer den Pflichtdateien und native/
    expect(dateien.filter((n) => !n.startsWith("glasscockpit/"))).toEqual([]);
    const rest = dateien.map((n) => n.slice("glasscockpit/".length)).filter((n) => !n.startsWith("native/"));
    expect(rest.sort()).toEqual(["LICENSE", "THIRD-PARTY-NOTICES.md", "main.js", "manifest.json", "styles.css"]);
  });

  // Windows: packRelease ruft xattr und zip, der Test unzip (Inventur H18)
  it.skipIf(ON_WINDOWS)("native/ hat genau die vier Ziele, ohne Tests, Maps, .pdb, winpty oder Macken", () => {
    const zip = packRelease({ root: fakeWurzel(), ptyQuelle: PTY });
    const namen = zipListe(zip).map((e) => e.name);
    const native = namen.filter((n) => n.startsWith("glasscockpit/native/"));
    const ziele = new Set(native.map((n) => n.split("/")[2]).filter(Boolean));
    expect([...ziele].sort()).toEqual(["darwin-arm64", "darwin-x64", "win32-arm64", "win32-x64"]);
    for (const t of ["darwin-arm64", "darwin-x64"]) {
      for (const d of ["package.json", "lib/index.js", `prebuilds/${t}/pty.node`, `prebuilds/${t}/spawn-helper`]) {
        expect(namen, `${t}/${d}`).toContain(`glasscockpit/native/${t}/${d}`);
      }
    }
    for (const t of ["win32-arm64", "win32-x64"]) {
      for (const d of nativeLayout("win32", t.split("-")[1]).required) {
        expect(namen, `${t}/${d}`).toContain(`glasscockpit/native/${t}/${d}`);
      }
    }
    expect(namen.filter((n) => /\.map$|\.test\.js$|\.DS_Store|__MACOSX|\.pdb$|winpty/.test(n))).toEqual([]);
    // Jedes Ziel bringt nur die Prebuilds der eigenen Plattform mit
    expect(native.filter((n) => /\/darwin-[a-z0-9]+\/prebuilds\/win32-/.test(n) || /\/win32-[a-z0-9]+\/prebuilds\/darwin-/.test(n))).toEqual([]);
  });

  // Windows: packRelease ruft xattr und zip, der Test unzip (Inventur H18)
  it.skipIf(ON_WINDOWS)("win32 bekommt im ZIP die Ersatzdatei, darwin das Original", () => {
    const zip = packRelease({ root: fakeWurzel(), ptyQuelle: PTY });
    const aus = mkdtempSync(join(tmpdir(), "glasscockpit-unzip-"));
    aufraeumen.push(aus);
    execFileSync("unzip", ["-q", zip, "-d", aus]);
    const lib = (t: string) => readFileSync(join(aus, "glasscockpit", "native", t, "lib", "windowsConoutConnection.js"));
    const ersatz = readFileSync(join(ROOT, "scripts", "lib", "node-pty-windows", "windowsConoutConnection.js"));
    const original = readFileSync(join(PTY, "lib", "windowsConoutConnection.js"));
    for (const t of ["win32-arm64", "win32-x64"]) expect(lib(t).equals(ersatz), t).toBe(true);
    for (const t of ["darwin-arm64", "darwin-x64"]) expect(lib(t).equals(original), t).toBe(true);
  });

  // Windows: packRelease ruft xattr und zip, der Test unzip (Inventur H18)
  it.skipIf(ON_WINDOWS)("pty.node und spawn-helper tragen im ZIP das Ausführrecht (0755), die übrigen Dateien nicht", () => {
    const zip = packRelease({ root: fakeWurzel(), ptyQuelle: PTY });
    const liste = zipListe(zip).filter((e) => !e.rechte.startsWith("d"));
    for (const t of ["darwin-arm64", "darwin-x64"]) {
      for (const b of ["pty.node", "spawn-helper"]) {
        const e = liste.find((x) => x.name === `glasscockpit/native/${t}/prebuilds/${t}/${b}`);
        expect(e?.rechte, `${t}/${b}`).toBe("-rwxr-xr-x");
      }
    }
    for (const e of liste.filter((x) => !/\/(pty\.node|spawn-helper)$/.test(x.name))) {
      expect(e.rechte, e.name).toBe("-rw-r--r--");
    }
  });

  // Windows: packRelease ruft xattr und zip, der Test unzip (Inventur H18)
  it.skipIf(ON_WINDOWS)("entpackt gibt das ZIP dieselben Bytes wie die Quelle", () => {
    const wurzel = fakeWurzel();
    const zip = packRelease({ root: wurzel, ptyQuelle: PTY });
    const aus = mkdtempSync(join(tmpdir(), "glasscockpit-unzip-"));
    aufraeumen.push(aus);
    execFileSync("unzip", ["-q", zip, "-d", aus]);
    expect(readFileSync(join(aus, "glasscockpit", "main.js"), "utf8")).toBe("// main");
    const t = "darwin-x64";
    const a = readFileSync(join(aus, "glasscockpit", "native", t, "prebuilds", t, "pty.node"));
    expect(a.equals(readFileSync(join(PTY, "prebuilds", t, "pty.node")))).toBe(true);
  });

  it.each(["build/main.js", "build/styles.css", "manifest.json", "LICENSE", "THIRD-PARTY-NOTICES.md"])(
    "fehlt %s, bricht es ab und hinterlässt kein ZIP",
    (fehlt) => {
      const wurzel = fakeWurzel([fehlt]);
      expect(() => packRelease({ root: wurzel, ptyQuelle: PTY })).toThrow(fehlt);
      expect(existsSync(join(wurzel, "dist"))).toBe(false);
    },
  );

  it("Manifest-Version ungleich package.json bricht ab", () => {
    const wurzel = fakeWurzel([], "1.0.0");
    expect(() => packRelease({ root: wurzel, ptyQuelle: PTY })).toThrow("Version");
  });

  // Windows: packRelease ruft xattr und zip, der Test unzip (Inventur H18)
  it.skipIf(ON_WINDOWS)("ein altes ZIP gleichen Namens wird ersetzt, nicht ergänzt", () => {
    const wurzel = fakeWurzel();
    const zip = packRelease({ root: wurzel, ptyQuelle: PTY });
    // Ein Rest im alten Archiv, der im neuen nicht mehr vorkommen darf
    writeFileSync(join(wurzel, "altlast.txt"), "alt");
    execFileSync("zip", ["-X", "-q", zip, "altlast.txt"], { cwd: wurzel });
    expect(zipListe(zip).map((e) => e.name)).toContain("altlast.txt");
    packRelease({ root: wurzel, ptyQuelle: PTY });
    expect(zipListe(zip).map((e) => e.name)).not.toContain("altlast.txt");
    expect(existsSync(join(wurzel, "dist", "glasscockpit"))).toBe(false);
  });
});

// Windows: packRelease ruft xattr und zip, die Tests unzip und prüfen Modi (Inventur H18)
describe.skipIf(ON_WINDOWS)("Abend 26 (3): Release-Assets für Store, BRAT und Download", () => {
  const ZIELE = ["darwin-arm64", "darwin-x64", "win32-arm64", "win32-x64"] as const;

  it("die Dateinamen der Native-ZIPs sind die, die das Plugin herunterlädt", () => {
    const wurzel = fakeWurzel();
    packRelease({ root: wurzel, ptyQuelle: PTY });
    for (const t of ZIELE) expect(existsSync(join(wurzel, "dist", nativeAssetName(t, texts("de")))), t).toBe(true);
  });

  it("legt main.js, manifest.json und styles.css einzeln neben die ZIPs in dist/", () => {
    const wurzel = fakeWurzel();
    packRelease({ root: wurzel, ptyQuelle: PTY });
    expect(readFileSync(join(wurzel, "dist", "main.js"), "utf8")).toBe("// main");
    expect(readFileSync(join(wurzel, "dist", "styles.css"), "utf8")).toBe("/* css */");
    expect(readFileSync(join(wurzel, "dist", "manifest.json"), "utf8")).toBe(readFileSync(join(wurzel, "manifest.json"), "utf8"));
  });

  it.each(ZIELE)("dist/glasscockpit-native-%s.zip hat die Dateien von native/%s/ direkt an der Wurzel", (t) => {
    const wurzel = fakeWurzel();
    packRelease({ root: wurzel, ptyQuelle: PTY });
    const zip = join(wurzel, "dist", `glasscockpit-native-${t}.zip`);
    const dateien = zipListe(zip).filter((e) => !e.rechte.startsWith("d")).map((e) => e.name).sort();
    expect(dateien).toEqual(Object.keys(NATIVE_CHECKSUMS[t]).sort());
    const fremde = ZIELE.filter((z) => z !== t);
    expect(dateien.filter((n) => n.startsWith("native/") || n.startsWith("/") || fremde.some((f) => n.includes(`prebuilds/${f}/`)))).toEqual([]);
  });

  it.each(ZIELE)("%s: pty.node und spawn-helper 0755, die übrigen 0644", (t) => {
    const wurzel = fakeWurzel();
    packRelease({ root: wurzel, ptyQuelle: PTY });
    const liste = zipListe(join(wurzel, "dist", `glasscockpit-native-${t}.zip`)).filter((e) => !e.rechte.startsWith("d"));
    for (const e of liste) {
      const ausfuehrbar = /(^|\/)(pty\.node|spawn-helper)$/.test(e.name);
      expect(e.rechte, e.name).toBe(ausfuehrbar ? "-rwxr-xr-x" : "-rw-r--r--");
    }
  });

  it.each(ZIELE)("%s: entpackt besteht der Baum verifyNative gegen die eingecheckten Summen", (t) => {
    const wurzel = fakeWurzel();
    packRelease({ root: wurzel, ptyQuelle: PTY });
    const aus = mkdtempSync(join(tmpdir(), "glasscockpit-unzip-"));
    aufraeumen.push(aus);
    execFileSync("unzip", ["-q", join(wurzel, "dist", `glasscockpit-native-${t}.zip`), "-d", aus]);
    expect(verifyNative(NATIVE_CHECKSUMS[t], hashTree(aus))).toEqual({ ok: true });
  });

  it("passen die eingecheckten Summen nicht zum Paket, bricht es ab und legt dist/ nicht an", () => {
    const wurzel = fakeWurzel();
    const falsch = structuredClone(NATIVE_CHECKSUMS) as Record<string, Record<string, string>>;
    falsch["darwin-x64"]["package.json"] = "0".repeat(64);
    expect(() => packRelease({ root: wurzel, ptyQuelle: PTY, checksums: falsch })).toThrow(/darwin-x64.*package\.json/s);
    expect(existsSync(join(wurzel, "dist"))).toBe(false);
  });

  it("eine Summe, die im Paket gar nicht vorkommt (Datei fehlt im Paket), bricht ebenfalls ab", () => {
    const wurzel = fakeWurzel();
    const mehr = structuredClone(NATIVE_CHECKSUMS) as Record<string, Record<string, string>>;
    mehr["darwin-arm64"]["lib/gibt-es-nicht.js"] = "1".repeat(64);
    expect(() => packRelease({ root: wurzel, ptyQuelle: PTY, checksums: mehr })).toThrow("gibt-es-nicht.js");
    expect(existsSync(join(wurzel, "dist"))).toBe(false);
  });
});

describe.skipIf(ON_WINDOWS)("Optionaler Starter-Vault", () => {
  const archiv = "glasscockpit-starter-vault.zip";

  it("öffnet mit gültigen Einstellungen, einer offenen Übergabe und dem unveränderten Plugin", async () => {
    const root = fakeWurzel();
    const normal = packRelease({ root, ptyQuelle: PTY });
    const zip = join(root, "dist", archiv);
    expect(existsSync(zip), archiv).toBe(true);
    const aus = join(root, "Probe mit Leerzeichen");
    for (const file of [normal, zip]) execFileSync("unzip", ["-q", file, "-d", aus]);
    const vault = join(aus, "Glasscockpit Starter");
    const plugin = ".obsidian/plugins/glasscockpit";
    const read = (path: string) => readFileSync(join(vault, path), "utf8");
    const json = (path: string) => JSON.parse(read(path));
    expect(hashTree(join(vault, plugin)).filter(e => e.path !== "data.json")).toEqual(hashTree(join(aus, "glasscockpit")));
    expect(json(".obsidian/community-plugins.json")).toEqual(["glasscockpit"]);
    const raw = json(plugin + "/data.json");
    const { data, reason } = parseData(raw);
    expect(reason).toBeNull();
    expect(raw).toEqual({ schemaVersion: 1, sessions: [], settings: expect.any(Object) });
    const s = data.settings;
    expect(s).toMatchObject({ tasksFile: "TASKS.md", indexFile: "Index.md", dailyDir: "05 Daily Notes", inboxDir: "01 Inbox",
      skipPermissions: false, codexSkipPermissions: false, projectsRoot: "", handoffProjects: "", handoffRootsEnabled: false,
      remindersEnabled: false, telegramOnDone: false, telegramOnQuestion: false, autoHandoff: false, writeTokensFile: false });
    expect(parseGeneratedAt(read(s.indexFile))).toBeInstanceOf(Date);
    expect(read(s.tasksFile)).toMatch(/^- \[ \] /m);
    const daily = json(".obsidian/daily-notes.json");
    expect(daily).toMatchObject({ folder: s.dailyDir, format: "YYYY-MM-DD" });
    expect(read(daily.template + ".md")).toContain("{{date");
    expect(json(".obsidian/workspace.json").main.children[0].children[0].state.state.file).toBe(s.indexFile);
    const handoffs = await readOpenHandoffs({
      getFolderByPath(path) {
        return { children: readdirSync(join(vault, path), { withFileTypes: true }).map(e => ({
          name: e.name, path: path + "/" + e.name, extension: e.isDirectory() ? undefined : e.name.split(".").pop(),
        })) };
      },
      cachedRead: async file => read(file.path),
    }, s, parse, "", "darwin");
    expect(handoffs.errors).toEqual([]);
    expect(handoffs.items).toMatchObject([{ project: "Pausenlotse", repo: null, task: expect.stringContaining("5 Minuten") }]);

    const files = hashTree(vault).map(e => e.path).filter(p => !p.startsWith(".obsidian/"));
    expect(files).toEqual(expect.arrayContaining(["00 Kontext", "01 Inbox", "02 Projekte", "03 Bereiche", "04 Ressourcen",
      "05 Daily Notes", "06 Archiv", "07 Anhaenge", "CLAUDE.md", "02 Projekte/Pausenlotse/Pausenlotse.html"]));
    expect(json(".obsidian/app.json").attachmentFolderPath).toBe("07 Anhaenge");
    for (const p of files.filter(p => p.endsWith(".md"))) {
      const note = read(p);
      if (note.startsWith("---\n")) parse(note.split("---\n")[1]);
      // In Tabellen beendet ein ungeschützter Alias-Strich die Zelle vor dem Linkende.
      expect(note, p).not.toMatch(/^\|.*\[\[[^\]\n|]*[^\\]\|[^\]\n]*\]\]/m);
      for (const [, target] of note.matchAll(/\[\[([^#|\]]+)/g)) {
        const name = target.endsWith(".html") ? target : target + ".md";
        expect(files.filter(f => f === name || f.endsWith("/" + name)), p + " → " + target).toHaveLength(1);
      }
    }
  });

  it("ignoriert lokale Zusätze und ersetzt alte ZIP-Inhalte", () => {
    const root = fakeWurzel();
    const dir = join(root, "starter");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "privat.md"), "privat");
    mkdirSync(join(root, "dist"));
    const zip = join(root, "dist", archiv);
    execFileSync("zip", ["-q", zip, "privat.md"], { cwd: dir });
    packRelease({ root, ptyQuelle: PTY });
    expect(zipListe(zip).some(e => e.name.endsWith("privat.md"))).toBe(false);
  });

  it.each(["build/main.js", "build/styles.css"])("stoppt bei externen Paketpfaden in %s", datei => {
    const root = fakeWurzel();
    writeFileSync(join(root, datei), "/* ../../anderer-ordner/node_modules/beispiel/datei */");
    expect(() => packRelease({ root, ptyQuelle: PTY })).toThrow(/node_modules/);
    expect(existsSync(join(root, "dist"))).toBe(false);
  });

  it.each(["// ../lokales-paket/index.js", "/* ../O'Neil/node_modules/stil/a.css */"])(
    "verwirft externe esbuild-Quellkommentare wie %s", kommentar => {
      const root = fakeWurzel();
      writeFileSync(join(root, "build/main.js"), "\n" + kommentar);
      expect(() => packRelease({ root, ptyQuelle: PTY })).toThrow(/Paketpfad/);
    },
  );

  it("bricht bei einer verlinkten Vorlage vor dem Packen ab", () => {
    const root = fakeWurzel();
    const dir = join(root, "starter");
    mkdirSync(dir, { recursive: true });
    rmSync(join(dir, "Index.md"), { force: true });
    symlinkSync(join(root, "LICENSE"), join(dir, "Index.md"));
    expect(() => packRelease({ root, ptyQuelle: PTY })).toThrow(/Index.md/);
    expect(existsSync(join(root, "dist"))).toBe(false);
  });
});
