import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseIgnoreFilters } from "../src/core/exclusion";
import { checkHandoffPath, HandoffProjectResolver } from "../src/host/handoff-project";

// Das Home-Verzeichnis der Tests liegt im Tempbaum; leer = echtes os.homedir().
const osHome = vi.hoisted(() => ({ path: "" }));
vi.mock("node:os", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:os")>();
  return { ...actual, homedir: () => osHome.path || actual.homedir() };
});

function git(cwd: string, ...args: string[]): void {
  execFileSync("git", args, { cwd, windowsHide: true, stdio: "pipe" });
}

function init(path: string): void {
  git(path, "init", "-q");
  git(path, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "Start", "--allow-empty");
}

let root: string;
let main: string;
let worktree: string;
let nested: string;
let exported: string;
let noGit: string;
let resolver: HandoffProjectResolver;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "cockpit-handoff-")));
  main = join(root, "Privates Projekt");
  worktree = join(root, "Worktree mit Leerzeichen");
  nested = join(worktree, "Unterordner");
  exported = join(root, "Öffentlicher Export");
  noGit = join(root, "Ohne Git");
  await Promise.all([mkdir(main), mkdir(exported), mkdir(noGit)]);
  init(main);
  init(exported);
  git(main, "worktree", "add", "-q", "--detach", worktree);
  await mkdir(nested);
  resolver = new HandoffProjectResolver({ platform: "darwin", projects: [main, noGit] });
});

afterEach(async () => rm(root, { force: true, recursive: true }));

describe("Projekt und Ziel der Übergabe", () => {
  it("findet den Hauptcheckout und den registrierten Worktree aus einem Unterordner mit getrenntem HEAD", async () => {
    await expect(resolver.resolveProject(nested)).resolves.toEqual({
      mainCwd: main,
      worktreeCwd: worktree,
      worktrees: [main, worktree],
    });
    await expect(resolver.resolveProject(main)).resolves.toMatchObject({ mainCwd: main, worktreeCwd: main });
  });

  it("überspringt verschwundene Worktrees und weist ihre Startpfade zurück", async () => {
    const gone = join(root, "Nicht mehr da");
    git(main, "worktree", "add", "-q", "--detach", gone);
    await rm(gone, { recursive: true, force: true });
    await expect(resolver.getWorktrees(main)).resolves.toEqual([main, worktree]);
    await expect(resolver.resolveProject(gone)).rejects.toMatchObject({ code: "path-unavailable" });
  });

  it("behält Zeilenumbrüche in Git-Pfaden und überspringt einen fremden Ersatzcheckout", async () => {
    const unusual = join(root, "Zeile 1\nZeile 2 ");
    git(main, "worktree", "add", "-q", "--detach", unusual);
    await expect(resolver.getWorktrees(main)).resolves.toEqual([main, worktree, unusual]);
    await rename(worktree, join(root, "Unregistriert"));
    await mkdir(worktree);
    init(worktree);
    await expect(resolver.getWorktrees(main)).resolves.toEqual([main, unusual]);
    await expect(resolver.resolveProject(worktree)).rejects.toMatchObject({ code: "unconfigured-project" });
  });

  it("weist einen Checkout mit fremdem Einzeleintrag derselben Registry zurück", async () => {
    const other = join(root, "Zweiter Worktree");
    git(main, "worktree", "add", "-q", "--detach", other);
    await writeFile(join(worktree, ".git"), await readFile(join(other, ".git")));
    await expect(resolver.getWorktrees(main)).resolves.toEqual([main, other]);
    await expect(resolver.resolveProject(nested)).rejects.toMatchObject({ code: "unconfigured-project" });
  });

  it("überspringt den Symlink am alten Registry-Pfad eines verschobenen Worktrees", async () => {
    const moved = join(root, "Physisch verschobener Worktree");
    await rename(worktree, moved);
    await symlink(moved, worktree);
    await expect(resolver.getWorktrees(main)).resolves.toEqual([main]);
    await expect(resolver.resolveProject(join(moved, "Unterordner"))).rejects.toMatchObject({ code: "unconfigured-project" });
  });

  it("verwendet freigegebene Ordner ohne Git auch bei fehlender Git-Installation", async () => {
    const offline = new HandoffProjectResolver({ platform: "darwin", projects: [main, noGit], gitPath: join(root, "git fehlt") });
    await expect(offline.resolveTarget({ cwd: noGit, kind: "codex" }, { targetKind: "claude" })).resolves.toMatchObject({
      targetKind: "claude", targetCwd: noGit,
    });
    await expect(offline.resolveTarget({ cwd: noGit, kind: "codex" }, { directory: "main" }))
      .rejects.toMatchObject({ code: "main-unavailable" });
    await expect(offline.resolveTarget({ cwd: main, kind: "codex" })).rejects.toMatchObject({ code: "git-unavailable" });
  });

  it("verwechselt ein unabhängiges Exportrepo nicht mit dem privaten Projekt", async () => {
    await expect(resolver.resolveProject(exported)).rejects.toMatchObject({ code: "unconfigured-project" });
    await expect(resolver.getWorktrees(exported)).rejects.toMatchObject({ code: "unconfigured-project" });
  });

  it("erkennt ein Bare-Repo und ein Hauptrepo ohne erreichbaren Checkout", async () => {
    const bare = join(root, "Bare");
    const bareWorktree = join(root, "Bare Worktree");
    git(root, "clone", "-q", "--bare", main, bare);
    git(bare, "worktree", "add", "-q", "--detach", bareWorktree);
    await expect(resolver.resolveProject(bare)).rejects.toMatchObject({ code: "bare-repo" });
    await expect(resolver.resolveProject(bareWorktree)).rejects.toMatchObject({ code: "main-unavailable" });
    await rename(main, join(root, "Verschobenes Projekt"));
    await expect(resolver.resolveProject(nested)).rejects.toMatchObject({ code: "main-unavailable" });
  });

  it("löst Programm und Ordner unabhängig aus dem Quelltab auf", async () => {
    await expect(resolver.resolveTarget({ cwd: nested, kind: "claude" }, { targetKind: "codex" })).resolves.toEqual({
      sourceKind: "claude", sourceCwd: nested, targetKind: "codex", targetCwd: nested,
    });
    await expect(resolver.resolveTarget({ cwd: nested, kind: "codex" }, { directory: "main" })).resolves.toEqual({
      sourceKind: "codex", sourceCwd: nested, targetKind: "codex", targetCwd: main,
    });
    await expect(resolver.resolveTarget({ cwd: noGit, kind: "claude" })).resolves.toMatchObject({
      targetKind: "claude", targetCwd: noGit,
    });
    await expect(resolver.resolveTarget({ cwd: noGit, kind: "claude" }, { directory: "main" }))
      .rejects.toMatchObject({ code: "main-unavailable" });
    for (const kind of ["agent", "shell", "command"] as const) {
      await expect(resolver.resolveTarget({ cwd: nested, kind })).rejects.toMatchObject({ code: "unsupported-program" });
    }
  });
});

describe("Ablagegrenzen der Übergabe", () => {
  it("gibt über einen externen Symlink weder Dateipfad noch Inhalt frei", async () => {
    const handoffs = join(worktree, "Handoffs");
    const outside = join(root, "Geschützt.md");
    const link = join(handoffs, "Bericht.md");
    await mkdir(handoffs);
    await writeFile(outside, "Synthetischer geschützter Inhalt");
    await symlink(outside, link);
    const read = async () => readFile(await checkHandoffPath({ root: handoffs, path: link, kind: "file" }, { platform: "darwin" }), "utf8");
    await expect(read()).rejects.toMatchObject({ code: "outside-root" });
  });

  it("verankert den Handoff-Ordner in der Projektwurzel und prüft beide Grenzen", async () => {
    const area = join(worktree, "Handoffs");
    const external = join(root, "Außen");
    const other = join(worktree, "Außerhalb des Ablagebereichs");
    await Promise.all([mkdir(external), mkdir(other)]);
    await writeFile(join(external, "Bericht.md"), "Synthetischer externer Inhalt");
    await symlink(external, area);
    const policy = { platform: "darwin" } as const;
    const externalRequest = { root: worktree, area, path: join(area, "Bericht.md"), kind: "file" } as const;
    const read = async () => readFile(await checkHandoffPath(externalRequest, policy), "utf8");
    await expect(read()).rejects.toMatchObject({ code: "outside-root" });
    await expect(checkHandoffPath({ ...externalRequest, area: external }, policy)).rejects.toMatchObject({ code: "outside-root" });

    await rm(area);
    await mkdir(area);
    const local = join(area, "Neu.md");
    await expect(checkHandoffPath({ root: worktree, area, path: local, kind: "new-file" }, policy)).resolves.toBe(local);
    await expect(checkHandoffPath({ root: worktree, area, path: area, kind: "directory" }, policy)).resolves.toBe(area);
    await expect(checkHandoffPath({ root: worktree, area, path: join(other, "Neu.md"), kind: "new-file" }, policy))
      .rejects.toMatchObject({ code: "outside-root" });
  });

  it("prüft neue Dateien, den vorhandenen Elternordner und einen erneuten Zugriff nach Austausch", async () => {
    const handoffs = join(worktree, "Handoffs");
    const path = join(handoffs, "Neu.md");
    const request = { root: worktree, path, kind: "new-file" } as const;
    const policy = { platform: "darwin" } as const;
    await expect(checkHandoffPath(request, policy)).rejects.toMatchObject({ code: "path-unavailable" });
    await mkdir(handoffs);
    await expect(checkHandoffPath(request, policy)).resolves.toBe(path);
    await expect(checkHandoffPath({ ...request, kind: "file" }, policy)).rejects.toMatchObject({ code: "path-unavailable" });
    await writeFile(path, "Übergabe");
    await expect(checkHandoffPath({ ...request, kind: "file" }, policy)).resolves.toBe(path);
    await rename(handoffs, join(worktree, "Verschoben"));
    await symlink(root, handoffs);
    await expect(checkHandoffPath(request, policy)).rejects.toMatchObject({ code: "outside-root" });
  });

  it("wendet Vault-Ausschlüsse auf tatsächliche Pfade und deren Eltern an", async () => {
    const area = join(root, "Bereich");
    const alias = join(root, "Verweis");
    await mkdir(area);
    await symlink(area, alias);
    const path = join(alias, "Neu.md");
    const excluded = parseIgnoreFilters(["/^Bereich$/"]).filters;
    await expect(checkHandoffPath({ root: alias, path, kind: "new-file" }, { platform: "darwin", vaultRoot: root, excluded }))
      .rejects.toMatchObject({ code: "excluded-path" });
  });

  it("weist Pfadtraversierung, geschützte Dateien und eine ausdrücklich gesperrte Wurzel zurück", async () => {
    const policy = { platform: "darwin", deniedRoots: [exported] } as const;
    await expect(checkHandoffPath({ root: worktree, path: join(worktree, ".env.local"), kind: "new-file" }, policy))
      .rejects.toMatchObject({ code: "excluded-path" });
    await expect(checkHandoffPath({ root: worktree, path: `${worktree}/../Fremd.md`, kind: "new-file" }, policy))
      .rejects.toMatchObject({ code: "outside-root" });
    await expect(checkHandoffPath({ root: exported, path: exported, kind: "directory" }, policy))
      .rejects.toMatchObject({ code: "excluded-path" });
  });
});

describe("Freigabe über Wurzelordner (Nachtrag Abend 53)", () => {
  let base: string;
  let dev: string;
  const unconfigured = { code: "unconfigured-project" };
  const withRoots = (roots: readonly string[], extra: { projects?: string[]; home?: string } = {}) =>
    new HandoffProjectResolver({ platform: "darwin", projects: extra.projects ?? [], roots, home: extra.home });
  const repo = async (path: string) => { await mkdir(path, { recursive: true }); init(path); return path; };

  beforeEach(async () => {
    base = await realpath(await mkdtemp(join(tmpdir(), "cockpit-wurzel-")));
    dev = join(base, "Developer");
    await mkdir(dev);
    osHome.path = join(base, "Kein Home");
  });

  afterEach(async () => {
    osHome.path = "";
    await rm(base, { force: true, recursive: true });
  });

  it("gibt ein neues Repo direkt und ein tiefes Repo unter der Wurzel frei, ohne Listeneintrag", async () => {
    const x = await repo(join(dev, "x"));
    const deep = await repo(join(dev, "a", "b"));
    const sub = join(deep, "Unterordner");
    await mkdir(sub);
    await expect(withRoots([dev]).resolveProject(x)).resolves.toEqual({ mainCwd: x, worktreeCwd: x, worktrees: [x] });
    await expect(withRoots([dev]).resolveProject(sub)).resolves.toMatchObject({ mainCwd: deep, worktreeCwd: deep });
  });

  it("vergleicht ganze Pfadteile: Wurzel /a/Dev umfasst /a/Developer2 nicht", async () => {
    const short = join(base, "Dev");
    await mkdir(short);
    const sibling = await repo(join(base, "Developer2"));
    await expect(withRoots([short]).resolveProject(sibling)).rejects.toMatchObject(unconfigured);
  });

  it("gibt Ordner ohne Git unter der Wurzel nicht frei", async () => {
    const plain = join(dev, "Ordner ohne Git");
    await mkdir(plain);
    await expect(withRoots([dev]).resolveProject(plain)).rejects.toMatchObject(unconfigured);
  });

  it("gibt das Hauptrepo nicht frei, das selbst der Wurzelordner ist, auch nicht seine Ordner ohne eigenes Git", async () => {
    init(dev);
    const plain = join(dev, "Ordner ohne Git");
    await mkdir(plain);
    await expect(withRoots([dev]).resolveProject(dev)).rejects.toMatchObject(unconfigured);
    await expect(withRoots([dev]).resolveProject(plain)).rejects.toMatchObject(unconfigured);
    await expect(withRoots([dev], { projects: [dev] }).resolveProject(dev)).resolves.toMatchObject({ mainCwd: dev });
  });

  it("übergeht die Wurzel /", async () => {
    const x = await repo(join(dev, "x"));
    await expect(withRoots(["/"]).resolveProject(x)).rejects.toMatchObject(unconfigured);
  });

  it("übergeht das Home-Verzeichnis als Wurzel, auch über einen Verweis, aber nicht einen Ordner darunter", async () => {
    const x = await repo(join(dev, "x"));
    const alias = join(base, "Heimverweis");
    await symlink(base, alias);
    await expect(withRoots([base]).resolveProject(x)).resolves.toMatchObject({ mainCwd: x });
    await expect(withRoots([base], { home: base }).resolveProject(x)).rejects.toMatchObject(unconfigured);
    await expect(withRoots([alias], { home: base }).resolveProject(x)).rejects.toMatchObject(unconfigured);
    await expect(withRoots([base], { home: alias }).resolveProject(x)).rejects.toMatchObject(unconfigured);
    await expect(withRoots([dev], { home: base }).resolveProject(x)).resolves.toMatchObject({ mainCwd: x });
  });

  it("nimmt ohne oder mit unauflösbarem home das Home des Systems", async () => {
    const x = await repo(join(dev, "x"));
    osHome.path = base;
    for (const home of [undefined, "~", "~/", join(base, "Fehlt"), "relativ/home"]) {
      await expect(withRoots([base], { home }).resolveProject(x), String(home)).rejects.toMatchObject(unconfigured);
    }
    await expect(withRoots([dev]).resolveProject(x)).resolves.toMatchObject({ mainCwd: x });
  });

  it("übergeht Wurzeln, die das Home umfassen, aber nicht Wurzeln darunter", async () => {
    const users = join(base, "Users");
    const home = join(users, "nutzer");
    const mine = await repo(join(home, "Developer", "x"));
    const other = await repo(join(users, "anderer", "y"));
    for (const roots of [[users], [base], [home]]) {
      await expect(withRoots(roots, { home }).resolveProject(mine), roots[0]).rejects.toMatchObject(unconfigured);
    }
    await expect(withRoots([users], { home }).resolveProject(other)).rejects.toMatchObject(unconfigured);
    await expect(withRoots([join(home, "Developer")], { home }).resolveProject(mine)).resolves.toMatchObject({ mainCwd: mine });
    await expect(withRoots([users]).resolveProject(other)).resolves.toMatchObject({ mainCwd: other });
  });

  it("übergeht Wurzeln mit Pfadtraversierung statt sie aufzulösen", async () => {
    const x = await repo(join(dev, "x"));
    await expect(withRoots([`${x}/..`]).resolveProject(x)).rejects.toMatchObject(unconfigured);
    await expect(withRoots([dev]).resolveProject(x)).resolves.toMatchObject({ mainCwd: x });
  });

  it("gibt Repos unter einer Wurzel als Symlink oder in anderer Schreibung frei", async () => {
    const x = await repo(join(dev, "x"));
    const link = join(base, "Verweis");
    await symlink(dev, link);
    await expect(withRoots([link]).resolveProject(x)).resolves.toMatchObject({ mainCwd: x });
    await expect(withRoots([join(base, "developer")]).resolveProject(x)).resolves.toMatchObject({ mainCwd: x });
    await expect(withRoots([join(base, "DEVELOPER")]).resolveProject(x)).resolves.toMatchObject({ mainCwd: x });
  });

  it("weist einen Worktree unter der Wurzel ab, dessen Hauptrepo außerhalb liegt", async () => {
    const outside = await repo(join(base, "Außen"));
    const tree = join(dev, "fremder-worktree");
    git(outside, "worktree", "add", "-q", "--detach", tree);
    await expect(withRoots([dev]).resolveProject(tree)).rejects.toMatchObject(unconfigured);
    await expect(withRoots([dev]).resolveTarget({ cwd: tree, kind: "codex" }, { directory: "main" }))
      .rejects.toMatchObject(unconfigured);
  });

  it("gibt den Worktree eines Wurzel-Repos außerhalb der Wurzel frei, Ziel Hauptrepo führt ins Hauptrepo", async () => {
    const x = await repo(join(dev, "x"));
    const tree = join(base, "codex-worktrees", "w");
    await mkdir(join(base, "codex-worktrees"));
    git(x, "worktree", "add", "-q", "--detach", tree);
    await expect(withRoots([dev]).resolveProject(tree)).resolves.toEqual({ mainCwd: x, worktreeCwd: tree, worktrees: [x, tree] });
    await expect(withRoots([dev]).resolveTarget({ cwd: tree, kind: "codex" }, { directory: "main" })).resolves.toEqual({
      sourceKind: "codex", sourceCwd: tree, targetKind: "codex", targetCwd: x,
    });
  });

  it("übergeht fehlende Wurzeln still", async () => {
    const x = await repo(join(dev, "x"));
    const gone = join(base, "Fehlt");
    await expect(withRoots([gone]).resolveProject(x)).rejects.toMatchObject(unconfigured);
    await expect(withRoots([gone, dev]).resolveProject(x)).resolves.toMatchObject({ mainCwd: x });
  });

  it("verhält sich ohne Wurzeln wie bisher: nur Listeneinträge", async () => {
    const x = await repo(join(dev, "x"));
    const plain = join(base, "Ohne Git");
    await mkdir(plain);
    for (const resolver of [withRoots([]), new HandoffProjectResolver({ platform: "darwin", projects: [] })]) {
      await expect(resolver.resolveProject(x)).rejects.toMatchObject(unconfigured);
      await expect(resolver.resolveProject(plain)).rejects.toMatchObject(unconfigured);
    }
    await expect(withRoots([], { projects: [x, plain] }).resolveProject(x)).resolves.toMatchObject({ mainCwd: x });
    await expect(withRoots([], { projects: [x, plain] }).resolveProject(plain)).resolves.toMatchObject({ mainCwd: plain });
  });

  it("lässt Listeneinträge außerhalb der Wurzeln neben den Wurzeln gelten", async () => {
    const single = await repo(join(base, "Einzelrepo"));
    const plain = join(base, "Ohne Git");
    await mkdir(plain);
    const resolver = withRoots([dev], { projects: [single, plain] });
    await expect(resolver.resolveProject(single)).resolves.toMatchObject({ mainCwd: single });
    await expect(resolver.resolveProject(plain)).resolves.toMatchObject({ mainCwd: plain });
  });
});

it.each(["claude", "codex", "fcc-proxy"] as const)(
  "behält FCC als Quelle für das Ziel %s", async targetKind => {
    const target = await resolver.resolveTarget(
      { cwd: nested, kind: "fcc-proxy" }, { targetKind },
    );
    expect(target).toMatchObject({ sourceKind: "fcc-proxy", targetKind });
  },
);

it("bleibt bei einer FCC-Übergabe ohne Zielangabe bei FCC", async () => {
  expect(await resolver.resolveTarget({ cwd: nested, kind: "fcc-proxy" }))
    .toMatchObject({ sourceKind: "fcc-proxy", targetKind: "fcc-proxy" });
});
