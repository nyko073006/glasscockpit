import { Window } from "happy-dom";
import type { App } from "obsidian";
import { expect, it, vi } from "vitest";
import { FCC_COMMIT, FCC_REPOSITORY } from "../src/core/fcc-release";
import { FCC_PROBE_TEXT } from "../src/core/fcc-status";
import { texts } from "../src/core/i18n";
import { parseData } from "../src/core/session-model";
import { SessionStore } from "../src/core/session-store";
import type { FccApi } from "../src/host/fcc-api";
import { type FccInstaller, UV_INSTALL_MACOS } from "../src/host/fcc-install";
import type { FccServer } from "../src/host/fcc-server";
import { FccSetupModal } from "../src/host/fcc-setup-modal";
import { FakeTimers } from "./helpers/fakes";
import { installObsidianDom } from "./helpers/obsidian-dom";

const win = new Window();
const doc = win.document as unknown as Document;
installObsidianDom({ Node: win.Node, document: doc });
vi.mock("obsidian", () => ({
  Modal: class {
    contentEl = doc.createElement("div");
    titleEl = doc.createElement("h1");
    setTitle(value: string) { this.titleEl.textContent = value; }
    open() { this.onOpen(); }
    close() { this.onClose(); }
    onOpen() {}
    onClose() {}
  },
}));

const settle = () => new Promise<void>(resolve => setImmediate(resolve));

function setupRig(port = 8082) {
  const store = new SessionStore(parseData(null).data, async () => {}, new FakeTimers());
  store.updateSettings({ fccPort: port, fccAutoServer: false, language: "de" });
  const findUv = vi.fn<FccInstaller["findUv"]>().mockResolvedValue("/test/uv");
  const installState = vi.fn<FccInstaller["installState"]>().mockResolvedValue("absent");
  const install = vi.fn<FccInstaller["install"]>().mockResolvedValue("installed");
  const acquire = vi.fn<FccServer["acquire"]>().mockResolvedValue({
    port, state: "running", targets: null, instanceId: "a".repeat(32), windows: [],
  });
  const release = vi.fn<FccServer["release"]>().mockResolvedValue(undefined);
  const probe = vi.fn<FccApi["probe"]>().mockResolvedValue("unavailable");
  const openAdmin = vi.fn();
  const copy = vi.fn().mockResolvedValue(undefined);
  const ready = vi.fn();
  const modal = new FccSetupModal({} as App, {
    store, openAdmin, copy, ready,
    installer: { findUv, installState, install } as unknown as FccInstaller,
    api: { probe } as unknown as FccApi,
    server: { acquire, release } as unknown as FccServer,
    texts: () => texts(store.language()), onTextChange: refresh => store.onSettingsChange(refresh),
  });
  const root = modal.contentEl;
  const open = async () => { modal.open(); await settle(); };
  const button = (label: string) => {
    const found = Array.from(root.querySelectorAll("button")).find(b => b.textContent === label);
    expect(found, label).toBeDefined();
    return found!;
  };
  const click = async (label: string) => { button(label).click(); await settle(); };
  const toServer = async () => {
    installState.mockResolvedValue("installed");
    await open();
    await click("Weiter");
  };
  const toProbe = async () => {
    await toServer();
    await click("Server starten");
    await click("Admin-Seite öffnen");
  };
  return { root, store, open, close: () => modal.close(), click, button, toServer, toProbe,
    findUv, installState, install, acquire, release, probe, openAdmin, copy, ready };
}

it("erklärt den Datenweg vor der ersten Aktion", async () => {
  const r = setupRig();
  await r.open();
  for (const word of ["NVIDIA", "Training", "Schlüssel", "Ausweich"]) expect(r.root.textContent).toContain(word);
  expect(r.findUv).not.toHaveBeenCalled();
  expect(r.install).not.toHaveBeenCalled();
  expect(r.acquire).not.toHaveBeenCalled();
  expect(r.root.querySelector('input[type="password"]')).toBeNull();
});

it("macht fehlendes uv wiederholbar und führt den Kopiertext nie aus", async () => {
  const r = setupRig();
  r.findUv.mockResolvedValue(null);
  await r.open();
  await r.click("Weiter");
  expect(r.root.textContent).toContain(UV_INSTALL_MACOS);
  await r.click("Befehl kopieren");
  expect(r.copy).toHaveBeenCalledWith(UV_INSTALL_MACOS);
  await r.click("Erneut prüfen");
  expect(r.findUv).toHaveBeenCalledTimes(2);
  expect(r.install).not.toHaveBeenCalled();
  r.findUv.mockResolvedValue("/test/uv");
  await r.click("Erneut prüfen");
  r.install.mockResolvedValueOnce("missing-uv");
  await r.click("FCC installieren");
  expect(r.root.textContent).toContain(UV_INSTALL_MACOS);
});

it.each(["vorher", "beim Installieren"])("löst einen Konflikt %s nur durch erneutes Prüfen auf", async phase => {
  const r = setupRig();
  if (phase === "vorher") r.installState.mockResolvedValueOnce("conflict");
  else r.install.mockResolvedValueOnce("conflict");
  await r.open();
  await r.click("Weiter");
  if (phase !== "vorher") await r.click("FCC installieren");
  expect(r.root.textContent).toContain("Eine vorhandene FCC-Installation oder die uv-Liste entspricht nicht der geprüften Quelle. Die Einrichtung ändert sie nicht automatisch.");
  const command = "uv tool uninstall free-claude-code";
  expect(r.root.textContent).toContain(command);
  await r.click("Befehl kopieren");
  expect(r.copy).toHaveBeenCalledWith(command);
  await r.click("Erneut prüfen");
  expect(r.installState).toHaveBeenCalledTimes(2);
  expect(r.install).toHaveBeenCalledTimes(phase === "vorher" ? 0 : 1);
  expect(r.acquire).not.toHaveBeenCalled();
  r.button("FCC installieren");
});

it.each(["vorher", "beim Installieren"])("zeigt eine unlesbare uv-Liste %s ohne Installations- oder Löschvorschlag", async phase => {
  const r = setupRig();
  if (phase === "vorher") r.installState.mockResolvedValueOnce("unreadable");
  else r.install.mockResolvedValueOnce("unreadable");
  await r.open();
  await r.click("Weiter");
  if (phase !== "vorher") await r.click("FCC installieren");
  expect(r.root.textContent).toContain("Die uv-Liste konnte nicht gelesen werden.");
  expect(r.root.textContent).not.toContain("FCC installieren");
  expect(r.root.querySelector("pre")).toBeNull();
  r.store.updateSetting("language", "en");
  expect(r.root.textContent).toContain("Could not read the uv tool list.");
  await r.click("Check again");
  expect(r.installState).toHaveBeenCalledTimes(2);
  expect(r.install).toHaveBeenCalledTimes(phase === "vorher" ? 0 : 1);
  expect(r.root.textContent).toContain(FCC_COMMIT);
});

it("gibt den Abbruch bei laufender Installation weiter", async () => {
  const r = setupRig();
  r.install.mockImplementationOnce(() => new Promise(() => {}));
  await r.open();
  await r.click("Weiter");
  await r.click("FCC installieren");
  await r.click("Abbrechen");
  expect(r.install.mock.calls[0][0]?.aborted).toBe(true);
});

it.each([8082, 8181])("installiert nur auf Klick und schaltet erst nach Modellantwort Port %i frei", async port => {
  const r = setupRig(port);
  await r.open();
  await r.click("Weiter");
  expect(r.root.textContent).toContain(FCC_REPOSITORY);
  expect(r.root.textContent).toContain(FCC_COMMIT);
  expect(r.install).not.toHaveBeenCalled();
  await r.click("FCC installieren");
  expect(r.install).toHaveBeenCalledOnce();
  expect(r.acquire).not.toHaveBeenCalled();
  await r.click("Server starten");
  expect(r.acquire).toHaveBeenCalledWith(expect.any(String), port, true);
  expect(r.root.querySelector("input")).toBeNull();
  expect(r.openAdmin).not.toHaveBeenCalled();
  await r.click("Admin-Seite öffnen");
  expect(r.openAdmin).toHaveBeenCalledWith(`http://127.0.0.1:${port}/admin`);
  expect(r.root.textContent).toContain(FCC_PROBE_TEXT);
  expect(r.probe).not.toHaveBeenCalled();
  expect(r.store.fccReady(FCC_COMMIT, port)).toBe(false);
  for (const result of ["authentication", "unavailable", "invalid-response"] as const) {
    r.probe.mockResolvedValueOnce(result);
    await r.click("Verbindung testen");
    expect(r.root.textContent).toContain(texts("de")[`fcc.probe.${result}`]);
    expect(r.store.fccReady(FCC_COMMIT, port)).toBe(false);
    expect(r.ready).not.toHaveBeenCalled();
  }
  r.probe.mockResolvedValueOnce("ok");
  await r.click("Verbindung testen");
  expect(r.probe).toHaveBeenCalledWith(port);
  expect(r.store.fccReady(FCC_COMMIT, port)).toBe(true);
  expect(r.store.fccReady(FCC_COMMIT, 8083)).toBe(false);
  expect(r.ready).toHaveBeenCalledOnce();
  await r.click("Fertig");
  expect(r.release).toHaveBeenCalledExactlyOnceWith(r.acquire.mock.calls[0][0]);
  expect(r.ready).toHaveBeenCalledOnce();
});

it("liest die Tab-Automatik beim Start neu und erklärt den manuellen Start", async () => {
  const r = setupRig();
  r.store.updateSetting("fccAutoServer", true);
  await r.toServer();
  expect(r.root.textContent).not.toContain(texts("de")["fcc.setup.manual"]);
  r.store.updateSetting("fccAutoServer", false);
  await r.click("Server starten");
  expect(r.acquire).toHaveBeenCalledWith(expect.any(String), 8082, true);
  expect(r.root.textContent).toContain(texts("de")["fcc.setup.manual"]);
});

it("bricht nach der uv-Suche vor der Folgeprüfung ab", async () => {
  const r = setupRig();
  await r.open();
  r.button("Weiter").click();
  r.close();
  await settle();
  expect(r.findUv).toHaveBeenCalledOnce();
  expect(r.installState).not.toHaveBeenCalled();
  expect(r.release).toHaveBeenCalledOnce();
});

it("verwirft einen verspäteten Start und reserviert bei Doppelklick nur einmal", async () => {
  const r = setupRig();
  await r.toServer();
  expect(r.install).not.toHaveBeenCalled();
  let finish!: () => void;
  r.acquire.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ state: "running", port: 8082, instanceId: "b".repeat(32), windows: [], targets: null });
  }));
  const start = r.button("Server starten");
  start.click();
  start.click();
  expect(r.acquire).toHaveBeenCalledOnce();
  r.close();
  finish();
  await settle();
  expect(r.release).toHaveBeenCalledExactlyOnceWith(r.acquire.mock.calls[0][0]);
  expect(r.root.textContent).toBe("");
  expect(r.openAdmin).not.toHaveBeenCalled();
});

it.each(["Schließen", "Portwechsel"])("verwirft eine verspätete Modellantwort nach %s", async reason => {
  const r = setupRig();
  await r.toProbe();
  let finish!: () => void;
  r.probe.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve("ok"); }));
  const button = r.button("Verbindung testen");
  button.click();
  button.click();
  expect(r.probe).toHaveBeenCalledOnce();
  if (reason === "Portwechsel") {
    r.store.updateSetting("fccPort", 8083);
    r.store.updateSetting("fccPort", 8082);
  } else r.close();
  finish();
  await settle();
  expect(r.release).toHaveBeenCalledExactlyOnceWith(r.acquire.mock.calls[0][0]);
  expect(r.store.fccReady(FCC_COMMIT, 8082)).toBe(false);
  expect(r.ready).not.toHaveBeenCalled();
});

it("übersetzt den offenen Dialog und zeigt keine Prozessfehler", async () => {
  const r = setupRig();
  await r.toServer();
  r.store.updateSetting("language", "en");
  const detail = crypto.randomUUID();
  r.acquire.mockRejectedValueOnce(new Error(detail));
  await r.click("Start server");
  expect(r.root.textContent).toContain(texts("en")["fcc.server"]);
  expect(r.root.textContent).not.toContain(detail);
  await r.click("Start server");
  await r.click("Open admin page");
  r.probe.mockRejectedValueOnce(new Error(detail));
  await r.click("Test connection");
  expect(r.root.textContent).not.toContain(detail);
  expect(r.root.textContent).toContain(texts("en")["fcc.probe.unavailable"]);
  expect(r.ready).not.toHaveBeenCalled();
});
