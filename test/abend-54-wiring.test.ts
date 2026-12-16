import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { WorkspaceLeaf } from "obsidian";
import { ROOT } from "./helpers/files";
import { type BehindWorkspace, type DetachWorkspace, detachKeepingFocus, openLeafBehind } from "../src/host/auto-handoff";

const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");

/** Rumpf einer Klassenmethode: ab der Signatur bis zur schließenden Klammer in der Einrückung der Klasse (zwei Leerzeichen). */
function method(source: string, signature: string): string {
  const start = source.indexOf(signature);
  expect(start, `Methode ${signature} fehlt`).toBeGreaterThanOrEqual(0);
  const end = source.indexOf("\n  }\n", start);
  expect(end, `Ende von ${signature} nicht gefunden`).toBeGreaterThan(start);
  return source.slice(start, end);
}

// Abend 54: Automatische Übergabe. Was nur in Obsidian läuft (Hintergrund-Tab lädt, Fokus bleibt), prüft die Abnahme;
// hier nur die Verkabelung.
describe("Abend 54: automatische Übergabe verkabelt", () => {
  const main = read("src/main.ts");
  const view = read("src/host/terminal-view.ts");
  const actions = read("src/host/provider-actions.ts");

  it("sendQuiet schreibt nur über writeSteps, ohne revealLeaf und setActiveLeaf", () => {
    const body = method(main, "private sendQuiet(");
    expect(body).toMatch(/this\.writeSteps\(id, buildSubmit\(text\), true\)/);
    expect(body).not.toMatch(/revealLeaf|setActiveLeaf/);
    const write = method(main, "private writeSteps(");
    expect(write).not.toMatch(/revealLeaf|setActiveLeaf/);
  });

  it("deliver = writeSteps plus Tab nach vorn und meldet Senden oder Einfügen an den Host", () => {
    const body = method(main, "private deliver(");
    expect(body).toMatch(/this\.writeSteps\(id, steps\)/);
    expect(body).toMatch(/revealLeaf/);
    const write = method(main, "private writeSteps(");
    expect(write).toContain("writeSessionSteps(id, handle, steps, this.autoHandoff,");
    expect(actions).toMatch(/handle\.write\(step\.data\);\s*if \(step\.data\.endsWith\("\\r"\)\) input\.pluginSend\(id, automatic\);\s*else input\.pluginInsert\(id, automatic\);/);
  });

  it("Hintergrundzweig: openLeafBehind; kein revealLeaf, setActiveLeaf, newSessionTarget, recent.touch", () => {
    const body = method(main, "private async openInBackground(");
    expect(body).toMatch(/openLeafBehind\(this\.app\.workspace, /);
    expect(body).not.toMatch(/revealLeaf|setActiveLeaf|newSessionTarget|recent\.touch/);
    const create = method(main, "private async createSession(");
    // Im Hintergrundzweig kehrt createSession vor newSessionTarget und recent.touch zurück.
    const bg = create.indexOf("openInBackground(");
    expect(bg).toBeGreaterThan(0);
    expect(bg).toBeLessThan(create.indexOf("this.newSessionTarget()"));
    expect(create.slice(bg, create.indexOf("this.newSessionTarget()"))).toMatch(/return record\.id;/);
  });

  it("Wiederholungszweig in deliveryHost.open holt Auto-Quellen nicht nach vorn", () => {
    const start = main.indexOf("this.deliveryHost = new HandoffDeliveryHost(");
    const open = main.slice(start, main.indexOf("\n    });\n", start));
    expect(open).toMatch(/const auto = this\.autoHandoff\?\.isAutoSource\(input\.sourceId\) \?\? false;/);
    for (const m of open.matchAll(/revealLeaf\(/g)) {
      const line = open.slice(open.lastIndexOf("\n", m.index), m.index);
      expect(line, "revealLeaf nur hinter if (!auto)").toMatch(/if \(!auto\)/);
    }
    expect(open).toMatch(/auto && await this\.openInBackground\(targetId, input\.sourceId\)/);
  });

  it("connect fokussiert nur, wenn die eigene View das aktive Leaf ist", () => {
    const connect = method(view, "private async connect(");
    expect(connect).toMatch(/if \(this\.app\.workspace\.activeLeaf === this\.leaf\) pane\.focus\(\);/);
    expect(connect).not.toMatch(/\n\s*pane\.focus\(\);/);
  });

  it("deliveryHost.open öffnet nur vom Auto-Auslöser gestartete Übergaben im Hintergrund", () => {
    expect(main).toMatch(/background: this\.autoHandoff\?\.isAutoSource\(input\.sourceId\)/);
  });

  it("closeSession stoppt die Sitzung und löst alle Leaves der Sitzung, auch verzögerte, über detachKeepingFocus", () => {
    const body = method(main, "private closeSession(");
    expect(body).toMatch(/this\.stopSession\(id\)/);
    expect(body).toMatch(/readSessionId\(/);
    expect(body).toMatch(/detachKeepingFocus\(this\.app\.workspace, leaves, /);
    expect(body).not.toMatch(/\.detach\(\)/);
  });

  it("manuelle Wiederholung gibt dem Tab vor reconnect die Tastatur, die automatische lädt ein verzögertes Leaf", () => {
    const start = main.indexOf("this.deliveryHost = new HandoffDeliveryHost(");
    const open = main.slice(start, main.indexOf("\n    });\n", start));
    const active = open.indexOf("if (!auto) this.app.workspace.setActiveLeaf(views[0].leaf, { focus: true });");
    expect(active).toBeGreaterThan(0);
    expect(active).toBeLessThan(open.indexOf("await views[0].reconnect();"));
    expect(open).toMatch(/if \(!auto\) await this\.app\.workspace\.revealLeaf\(leaf\);\s*(\/\/.*\s*)?if \(auto\) await leaf\.loadIfDeferred\(\);\s*else this\.app\.workspace\.setActiveLeaf\(leaf, \{ focus: true \}\);/);
  });

  it("IDE-Erwähnung meldet die Eingabe als Plugin-Einfügung", () => {
    const body = method(main, "private mentionSelection(");
    const ok = body.indexOf('if (result === "ok")');
    expect(body.slice(ok, body.indexOf("} else if", ok))).toMatch(/this\.autoHandoff\?\.pluginInsert\(id\);/);
  });

  it("onunload räumt den Host ab", () => {
    expect(method(main, "onunload(")).toMatch(/this\.autoHandoff\?\.dispose\(\)/);
  });

  it("notifyAttention meldet nur done an autoHandoff, vor der repeatsQuestion-Prüfung", () => {
    const body = method(view, "private notifyAttention(");
    expect(body).toMatch(/if \(signal === "done" && this\.sessionId !== null\) this\.deps\.autoHandoff\?\.done\(this\.sessionId\);/);
    expect(body.indexOf("autoHandoff?.done")).toBeLessThan(body.indexOf("repeatsQuestion("));
    expect(view.split("autoHandoff?.done(").length - 1).toBe(1);
  });

  it("pane.onInput meldet jede Eingabe an autoHandoff.userInput, der /clear-Klick an pluginInsert", () => {
    expect(view).toMatch(/pane\.onInput\(\(input\) => \{\s*handle\.write\(input\);\s*this\.deps\.autoHandoff\?\.userInput\(id, input\);\s*\}\)/);
    const action = method(view, "async providerAction(");
    expect(action).toMatch(/handle\.write\(text\);\s*input\.pluginInsert\(id\);/);
    expect(action).toContain("writeSessionSteps(id, handle, buildSubmit(text), input,");
    expect(actions).toContain("input.inputRevision(id) !== revision");
    expect(main).toContain("this.handoffChannels.get(id)?.active(conversation.toLowerCase())");
  });

  it("prüft für alle Anbieter den Stand der eigenen Unterhaltung, auch vor Codex /new", () => {
    const body = method(main, "private async handoffCheckFor(");
    expect(body).toContain("providerFor(record.kind)");
    expect(body).toContain("current: this.handoffs.current(sessionId), claudeId: conversationId(record)");
    expect(body).not.toMatch(/isClaudeLike|claudeIdOf|handoffs\.get\(/);
  });

  it("main.ts reicht den Host an die View weiter", () => {
    expect(main).toMatch(/autoHandoff: this\.autoHandoff,/);
  });

  it("main.ts reicht refreshTranscript mit dem Fertig-Zeitpunkt über viewsOf an alle Views der Sitzung durch (Abend 54b)", () => {
    expect(main).toMatch(/refreshTranscript: async \(id, doneAtMs\) => \{\s*await Promise\.all\(this\.viewsOf\(id\)\.map\(\(view\) => view\.refreshTranscript\(doneAtMs\)\)\);\s*\}/);
  });
});

/**
 * Workspace-Attrappe nach Obsidian 1.15.1 (app.js): createLeafInParent fügt ein und ruft setActiveLeaf(neu);
 * setActiveLeaf setzt activeLeaf und wählt den Tab in seiner Gruppe aus (selectTabIndex), mit focus zusätzlich focusLeaf.
 */
function workspace() {
  class Tabs { children: Leaf[] = []; currentTab = 0; insertChild(i: number, l: Leaf) { this.children.splice(i, 0, l); l.parent = this; } selectTabIndex(i: number) { this.currentTab = i; } shown() { return this.children[this.currentTab]; } }
  class Leaf {
    parent!: Tabs;
    viewStates: unknown[] = [];
    loaded = 0;
    readonly name: string;
    constructor(name: string) { this.name = name; }
    async setViewState(v: unknown) { this.viewStates.push(v); }
    async loadIfDeferred() { this.loaded++; }
  }
  const focusCalls: string[] = [];
  const ws = {
    activeLeaf: null as Leaf | null,
    setActiveLeaf(leaf: Leaf, params: { focus?: boolean }) {
      if (this.activeLeaf === leaf) { if (params?.focus) focusCalls.push(leaf.name); return; }
      this.activeLeaf = leaf;
      leaf.parent.selectTabIndex(leaf.parent.children.indexOf(leaf));
      if (params?.focus) focusCalls.push(leaf.name);
    },
    createLeafInParent(parent: Tabs, index: number) {
      const leaf = new Leaf("neu");
      parent.insertChild(index, leaf);
      this.setActiveLeaf(leaf, {});
      return leaf;
    },
  };
  return { ws, Tabs, Leaf, focusCalls, asWs: ws as unknown as BehindWorkspace, asLeaf: (l: Leaf) => l as unknown as WorkspaceLeaf };
}

describe("Abend 54: Hintergrund-Tab ohne Fokuswechsel (Workspace-Attrappe wie Obsidian)", () => {
  it("Nutzer arbeitet in derselben Gruppe: aktives Leaf und sichtbarer Tab bleiben die alten, ohne focus: true", async () => {
    const { ws, Tabs, Leaf, focusCalls, asWs, asLeaf } = workspace();
    const g = new Tabs();
    const a = new Leaf("A (Quelle)"), b = new Leaf("B (Nutzer)");
    g.insertChild(0, a); g.insertChild(1, b);
    ws.setActiveLeaf(b, {});
    const leaf = await openLeafBehind(asWs, asLeaf(a), { sessionId: "neu" });
    expect(ws.activeLeaf?.name).toBe("B (Nutzer)");
    expect(g.shown().name).toBe("B (Nutzer)");
    expect(g.children.map((l) => l.name)).toEqual(["A (Quelle)", "neu", "B (Nutzer)"]);
    // Nie focus: true: focusLeaf holte bei nicht fokussiertem Fenster das Obsidian-Fenster nach vorn (G3).
    expect(focusCalls).toEqual([]);
    const neu = leaf as unknown as InstanceType<typeof Leaf>;
    expect(neu.viewStates).toEqual([{ type: "glasscockpit-terminal", state: { sessionId: "neu" }, active: false }]);
    expect(neu.loaded).toBe(1);
  });

  it("Nutzer arbeitet in einer anderen Gruppe ohne Fokus: aktives Leaf dort, sichtbarer Tab der Quellgruppe unverändert, kein Fokus", async () => {
    const { ws, Tabs, Leaf, focusCalls, asWs, asLeaf } = workspace();
    const g1 = new Tabs(), g2 = new Tabs();
    const a = new Leaf("A (Quelle)"), x = new Leaf("X (sichtbar in Gruppe 1)"), c = new Leaf("C (Nutzer)");
    g1.insertChild(0, a); g1.insertChild(1, x); g2.insertChild(0, c);
    ws.setActiveLeaf(x, {});
    ws.setActiveLeaf(c, {});
    await openLeafBehind(asWs, asLeaf(a), { sessionId: "neu" });
    expect(ws.activeLeaf?.name).toBe("C (Nutzer)");
    expect(g1.shown().name).toBe("X (sichtbar in Gruppe 1)");
    expect(g2.shown().name).toBe("C (Nutzer)");
    expect(focusCalls).toEqual([]);
  });

  it("Quell-Tab nicht in der Gruppe: null, nichts angelegt", async () => {
    const { ws, Tabs, Leaf, asWs, asLeaf } = workspace();
    const g = new Tabs();
    const a = new Leaf("A");
    a.parent = g;
    expect(await openLeafBehind(asWs, asLeaf(a), {})).toBeNull();
    expect(g.children).toEqual([]);
    expect(ws.activeLeaf).toBeNull();
  });
});

// Obsidian 1.15.1 (app.js) nachgebaut: setActiveLeaf -> focusLeaf -> WorkspaceContainer.focus().
//   focusLeaf(e){let i=e.getContainer(); if(this.isWorkspaceFocused()&&i.focus(), e.setEphemeralState({focus:!0}) ...}
//   focus(){if(S.isDesktopApp&&!this.doc.hasFocus()){let e=this.win.electronWindow;e.isMinimized()&&e.restore(),e.focus()}}
function obsidian(docHasFocus: boolean) {
  const electronWindow = { isMinimized: vi.fn(() => true), restore: vi.fn(), focus: vi.fn() };
  const container = {
    doc: { hasFocus: () => docHasFocus },
    focus(): void {
      if (!this.doc.hasFocus()) { if (electronWindow.isMinimized()) electronWindow.restore(); electronWindow.focus(); }
    },
  };
  const group: { children: unknown[]; currentTab: number } = { children: [], currentTab: 0 };
  const mk = (name: string) => ({ name, parent: group, getContainer: () => container, setEphemeralState: vi.fn(),
    setViewState: vi.fn(async () => undefined), loadIfDeferred: vi.fn(async () => undefined) });
  const ws = {
    activeLeaf: null as unknown,
    focusLeaf(e: ReturnType<typeof mk>): void { e.getContainer().focus(); e.setEphemeralState({ focus: true }); },
    setActiveLeaf(e: ReturnType<typeof mk>, p?: { focus?: boolean }): void {
      const r = p?.focus;
      if (this.activeLeaf === e) { if (r) this.focusLeaf(e); return; }
      this.activeLeaf = e;
      group.currentTab = group.children.indexOf(e);
      if (r) this.focusLeaf(e);
    },
    createLeafInParent(parent: typeof group, index: number) { const l = mk("neu"); parent.children.splice(index, 0, l); this.setActiveLeaf(l); return l; },
  };
  return { ws, group, mk, electronWindow };
}

describe("G3: Hintergrund-Tab, während Obsidian nicht vorn ist", () => {
  it("holt das Obsidian-Fenster nicht nach vorn und stellt es nicht aus dem Dock wieder her", async () => {
    const { ws, group, mk, electronWindow } = obsidian(false);
    const quelle = mk("quelle");
    group.children.push(quelle);
    ws.activeLeaf = quelle;
    await openLeafBehind(ws as never, quelle as never, { sessionId: "neu" });
    expect(ws.activeLeaf).toBe(quelle);
    expect(group.currentTab).toBe(0);
    expect(electronWindow.restore).not.toHaveBeenCalled();
    expect(electronWindow.focus).not.toHaveBeenCalled();
  });
  it("Kontrolle: Obsidian vorn, kein Fensteraufruf", async () => {
    const { ws, group, mk, electronWindow } = obsidian(true);
    const quelle = mk("quelle");
    group.children.push(quelle);
    ws.activeLeaf = quelle;
    await openLeafBehind(ws as never, quelle as never, { sessionId: "neu" });
    expect(electronWindow.focus).not.toHaveBeenCalled();
  });
});

/**
 * Schließen nach Frist: Obsidian (updateLayout nach detach) setzt für ein gelöstes aktives Leaf ein Ersatz-Leaf mit
 * focus: true. Die Attrappe bildet das nach: detach des aktiven Leafs ruft setActiveLeaf(Nachbar, { focus: true }).
 */
function detachWorkspace() {
  const focusCalls: string[] = [];
  const quiet: string[] = [];
  class Group { children: Leaf[] = []; }
  class Leaf {
    readonly name: string;
    parent: Group;
    constructor(name: string, parent: Group) { this.name = name; this.parent = parent; parent.children.push(this); }
    detach(): void {
      const i = this.parent.children.indexOf(this);
      this.parent.children.splice(i, 1);
      if (ws.activeLeaf === this) {
        const next = this.parent.children[i] ?? this.parent.children[i - 1] ?? null;
        ws.activeLeaf = null;
        if (next) ws.setActiveLeaf(next, { focus: true });
      }
    }
  }
  const ws = {
    activeLeaf: null as Leaf | null,
    setActiveLeaf(leaf: Leaf, params: { focus?: boolean }): void {
      this.activeLeaf = leaf;
      (params.focus ? focusCalls : quiet).push(leaf.name);
    },
  };
  const as = (l: Leaf[]) => l as unknown as WorkspaceLeaf[];
  return { ws, Group, Leaf, focusCalls, quiet, asWs: ws as unknown as DetachWorkspace, as };
}

describe("Abend 54: Schließen nach Frist ohne Fokussprung", () => {
  it("aktives Leaf wird geschlossen: vorher der neue Chat daneben still aktiv, kein focus: true", () => {
    const { ws, Group, Leaf, focusCalls, quiet, asWs, as } = detachWorkspace();
    const g = new Group();
    const alt = new Leaf("alt", g), neu = new Leaf("neu", g);
    ws.activeLeaf = alt;
    detachKeepingFocus(asWs, as([alt]), []);
    expect(ws.activeLeaf).toBe(neu);
    expect(quiet).toEqual(["neu"]);
    expect(focusCalls).toEqual([]);
    expect(g.children.map((l) => l.name)).toEqual(["neu"]);
  });
  it("linker Nachbar, wenn rechts keiner ist; zweiter Tab derselben Sitzung zählt nicht", () => {
    const { ws, Group, Leaf, focusCalls, asWs, as } = detachWorkspace();
    const g = new Group();
    const links = new Leaf("links", g), alt = new Leaf("alt", g), alt2 = new Leaf("alt2", g);
    ws.activeLeaf = alt;
    detachKeepingFocus(asWs, as([alt, alt2]), []);
    expect(ws.activeLeaf).toBe(links);
    expect(focusCalls).toEqual([]);
  });
  it("allein in der Gruppe: erstes Ersatz-Leaf, das nicht mitgeschlossen wird", () => {
    const { ws, Group, Leaf, focusCalls, asWs, as } = detachWorkspace();
    const g = new Group(), h = new Group();
    const alt = new Leaf("alt", g), zuletzt = new Leaf("zuletzt", h);
    ws.activeLeaf = alt;
    detachKeepingFocus(asWs, as([alt]), as([alt, zuletzt]));
    expect(ws.activeLeaf).toBe(zuletzt);
    expect(focusCalls).toEqual([]);
  });
  it("aktives Leaf bleibt offen: kein setActiveLeaf", () => {
    const { ws, Group, Leaf, focusCalls, quiet, asWs, as } = detachWorkspace();
    const g = new Group();
    const alt = new Leaf("alt", g), nutzer = new Leaf("nutzer", g);
    ws.activeLeaf = nutzer;
    detachKeepingFocus(asWs, as([alt]), []);
    expect(ws.activeLeaf).toBe(nutzer);
    expect(quiet).toEqual([]);
    expect(focusCalls).toEqual([]);
    expect(g.children).toEqual([nutzer]);
  });
});
