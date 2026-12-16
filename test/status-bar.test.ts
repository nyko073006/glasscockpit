// @vitest-environment happy-dom
import { TerminalPane } from "../src/host/terminal-pane";
import { describe, expect, it, vi } from "vitest";
import { OBSIDIAN_STATUS_BAR, bottomOverlap } from "../src/core/status-bar";

const pane = { left: 0, top: 100, right: 800, bottom: 700 };

describe("bottomOverlap", () => {
  it("Leiste unten rechts in der Pane: so viele Pixel, wie sie von unten hineinragt", () => {
    expect(bottomOverlap(pane, { left: 600, top: 680, right: 800, bottom: 700 })).toBe(20);
  });
  it("Leiste ragt über den Rand hinaus: nur der Teil in der Pane zählt", () => {
    expect(bottomOverlap(pane, { left: 600, top: 690, right: 800, bottom: 720 })).toBe(10);
  });
  it("Leiste unter der Pane oder genau am Rand: 0", () => {
    expect(bottomOverlap(pane, { left: 600, top: 700, right: 800, bottom: 720 })).toBe(0);
    expect(bottomOverlap(pane, { left: 600, top: 710, right: 800, bottom: 730 })).toBe(0);
  });
  it("Leiste horizontal neben der Pane: 0, auch wenn sie auf gleicher Höhe liegt", () => {
    expect(bottomOverlap(pane, { left: 800, top: 680, right: 1000, bottom: 700 })).toBe(0);
    expect(bottomOverlap(pane, { left: -300, top: 680, right: 0, bottom: 700 })).toBe(0);
    expect(bottomOverlap(pane, { left: 900, top: 680, right: 1100, bottom: 700 })).toBe(0);
  });
  it("Leiste teilweise horizontal in der Pane: zählt", () => {
    expect(bottomOverlap(pane, { left: 700, top: 680, right: 900, bottom: 700 })).toBe(20);
  });
  it("Leiste über der Pane: 0", () => {
    expect(bottomOverlap(pane, { left: 600, top: 0, right: 800, bottom: 100 })).toBe(0);
  });
  it("ausgeblendete Leiste (Fläche 0): 0", () => {
    expect(bottomOverlap(pane, { left: 0, top: 0, right: 0, bottom: 0 })).toBe(0);
    expect(bottomOverlap(pane, { left: 700, top: 690, right: 700, bottom: 700 })).toBe(0);
    expect(bottomOverlap(pane, { left: 700, top: 700, right: 800, bottom: 700 })).toBe(0);
  });
  it("nie mehr als die Höhe der Pane", () => {
    expect(bottomOverlap({ left: 0, top: 0, right: 100, bottom: 30 }, { left: 0, top: -50, right: 100, bottom: 400 })).toBe(30);
  });
  it("keine endliche Zahl (NaN) ergibt 0", () => {
    expect(bottomOverlap(pane, { left: NaN, top: 680, right: 800, bottom: 700 })).toBe(0);
  });
});

describe("OBSIDIAN_STATUS_BAR", () => {
  // Obsidian 1.13.7: this.statusBarEl = this.appContainerEl.createDiv("status-bar"). Agentic OS hat in seiner View
  // ein eigenes div.status-bar (Abnahme Abend 11, Schritt 8); ein nackter ".status-bar" fand dieses zuerst.
  it("trifft nur das direkte Kind von .app-container", () => {
    expect(OBSIDIAN_STATUS_BAR).toBe(".app-container > .status-bar");
  });
});

vi.mock("@xterm/xterm", () => ({ Terminal: class {
  loadAddon() {}
  open() {}
  onRender() {}
  dispose() {}
} }));
vi.mock("@xterm/addon-fit", () => ({ FitAddon: class { proposeDimensions() {} } }));
vi.mock("../src/host/terminal-input", () => ({ TerminalInput: class { dispose() {} } }));
vi.mock("../src/host/host-platform", () => ({ hostPlatform: () => "darwin" }));
vi.mock("../src/host/css-vars", () => ({ createCssColorReader: () => () => "" }));

it("reserviert den Abstand nur einmal und misst im Dokument der Pane auch bei gleichbleibender Überdeckung", () => {
  const doc = document.implementation.createHTMLDocument();
  const app = doc.body.appendChild(doc.createElement("div"));
  app.className = "app-container";
  const content = app.appendChild(doc.createElement("div"));
  const body = content.appendChild(doc.createElement("div"));
  const host = body.appendChild(doc.createElement("div"));
  const footer = content.appendChild(doc.createElement("div"));
  body.appendChild(doc.createElement("div")).className = "status-bar";
  const bar = app.appendChild(doc.createElement("div"));
  bar.className = "status-bar";
  content.getBoundingClientRect = () => new DOMRect(0, 100, 800, 600);
  body.getBoundingClientRect = content.getBoundingClientRect;
  bar.getBoundingClientRect = () => new DOMRect(600, 680, 200, 20);
  Object.assign(body, { win: window, createDiv: () => host });
  const terminal = new TerminalPane(body, vi.fn(), () => null,
    { fontSize: 14, scrollback: 1000, minimumContrast: 1 }, { notify: vi.fn(), resolveName: () => null });
  expect(host.style.bottom).toBe("20px");
  body.getBoundingClientRect = () => new DOMRect(0, 100, 800, 550);
  terminal.setInsetTarget(footer);
  expect(footer.style.marginBottom).toBe("20px");
  expect(host.style.bottom).toBe("0px");
  bar.getBoundingClientRect = () => new DOMRect(600, 690, 200, 30);
  terminal.updateInset();
  expect(footer.style.marginBottom).toBe("10px");
  body.getBoundingClientRect = content.getBoundingClientRect;
  terminal.setInsetTarget(null);
  expect(footer.style.marginBottom).toBe("");
  expect(host.style.bottom).toBe("10px");
  bar.remove();
  terminal.updateInset();
  expect(host.style.bottom).toBe("0px");
  terminal.dispose();
});
