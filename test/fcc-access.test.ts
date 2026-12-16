import { mkdtemp, mkdir, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, it, vi } from "vitest";
import { fccIdeEnabled, fccWarnings } from "../src/core/fcc-access";
import { texts } from "../src/core/i18n";
import { emptyData } from "../src/core/session-model";
import { SessionStore } from "../src/core/session-store";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import { FccAccess, type FccQuestion } from "../src/host/fcc-access";
import { FakeTimers } from "./helpers/fakes";
import { ON_WINDOWS } from "./helpers/platform";

it("fragt nur bei den beiden besonderen Startordnern", () => {
  expect(fccWarnings("/vault", "/vault", "/home", false, ["NVIDIA"]))
    .toEqual({ folder: "vault", unknownTarget: false });
  expect(fccWarnings("/home", "/vault", "/home", false, ["NVIDIA"]).folder).toBe("home");
  expect(fccWarnings("/home/projekt", "/vault", "/home", false, ["NVIDIA"]).folder).toBeNull();
  expect(fccWarnings("/vault/unter", "/vault", "/home", false, ["NVIDIA"]).folder).toBeNull();
  expect(fccWarnings("/vault", "/vault", "/home", true, null))
    .toEqual({ folder: null, unknownTarget: true });
  expect(fccWarnings("/projekt", null, "/home", false, [])).toEqual({ folder: null, unknownTarget: true });
});

it("benötigt beide IDE-Schalter", () => {
  expect(DEFAULT_SETTINGS.fccIdeBridge).toBe(false);
  expect(fccIdeEnabled({ ideBridge: true, fccIdeBridge: false })).toBe(false);
  expect(fccIdeEnabled({ ideBridge: false, fccIdeBridge: true })).toBe(false);
  expect(fccIdeEnabled({ ideBridge: true, fccIdeBridge: true })).toBe(true);
});

function rig(realpath = async (path: string) => path === "/alias" ? "/vault" : path) {
  const store = new SessionStore(emptyData(), async () => {}, new FakeTimers());
  const ask = vi.fn(async (_question: FccQuestion) => true);
  const access = new FccAccess({ store, ask, realpath, vaultBase: () => "/vault", home: "/home" });
  return { store, ask, access };
}

it("teilt einen offenen Ordnerdialog über den kanonischen Pfad und trennt Home vom Vault", async () => {
  const { store, ask, access } = rig();
  let answer!: (yes: boolean) => void;
  ask.mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
  const starts = ["/alias", "/vault"].map(path => access.confirm(path, ["NVIDIA", "OpenAI"]));
  await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
  expect(store.fccFolderConfirmed("/vault")).toBe(false);
  const question = ask.mock.calls[0][0];
  for (const language of ["de", "en"] as const) {
    const message = question.message(texts(language));
    for (const term of ["/vault", "NVIDIA", "OpenAI", "IDE"]) expect(message).toContain(term);
  }
  answer(true);
  expect(await Promise.all(starts)).toEqual([true, true]);
  expect(store.fccFolderConfirmed("/vault")).toBe(true);
  expect(store.fccFolderConfirmed("/alias")).toBe(false);
  await access.confirm("/vault", ["NVIDIA"]);
  await access.confirm("/home/projekt", ["NVIDIA"]);
  expect(ask).toHaveBeenCalledTimes(1);
  await access.confirm("/home", ["NVIDIA"]);
  expect(ask).toHaveBeenCalledTimes(2);
});

it("Abbruch speichert nichts, auch beim zweiten Dialog, unbekannte Empfänger brauchen pro Start eine Zusage", async () => {
  const { store, ask, access } = rig();
  ask.mockResolvedValueOnce(false);
  expect(await access.confirm("/vault", ["NVIDIA"])).toBe(false);
  expect(store.fccFolderConfirmed("/vault")).toBe(false);
  ask.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  expect(await access.confirm("/vault", null)).toBe(false);
  expect(store.fccFolderConfirmed("/vault")).toBe(false);
  expect(await access.confirm("/vault", null)).toBe(true);
  expect(store.fccFolderConfirmed("/vault")).toBe(true);
  ask.mockClear();
  await Promise.all([access.confirm("/alias", null), access.confirm("/vault", null)]);
  expect(ask).toHaveBeenCalledTimes(2);
  expect(ask.mock.calls[0][0].message(texts("de"))).toContain("Ziel unbekannt");
  ask.mockResolvedValueOnce(false);
  expect(await access.confirm("/projekt", null)).toBe(false);
});

it("kennzeichnet einen ungeklärten Sonderordner und speichert keinen ungeprüften Pfad", async () => {
  const { store, ask, access } = rig(async () => { throw new Error(); });
  expect(await access.confirm("/vault/./", ["NVIDIA"])).toBe(true);
  expect(ask.mock.calls[0]?.[0].message(texts("de"))).toMatch(/nicht eindeutig/);
  expect(store.fccFolderConfirmed("/vault")).toBe(false);
});

// Windows: FCC ist nur auf dem Mac verfügbar, Symlinks erfordern unter Windows Sonderrechte.
it.skipIf(ON_WINDOWS)("erkennt echte Symlinks in Startordner, Vault und Home", async () => {
  const base = await mkdtemp(join(tmpdir(), "fcc-ordner-"));
  try {
    const { store, ask } = rig();
    const access = new FccAccess({ store, ask, vaultBase: () => join(base, "v-link"), home: join(base, "h-link") });
    for (const name of ["v", "h"]) {
      const path = join(base, name);
      await mkdir(path);
      await symlink(path, path + "-link");
      await symlink(path, path + "-alias");
      await access.confirm(path + "-alias", ["NVIDIA"]);
      await access.confirm(path, ["NVIDIA"]);
    }
    expect(ask).toHaveBeenCalledTimes(2);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
