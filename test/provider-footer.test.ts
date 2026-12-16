import { fakeWindow, platform, uuidA, uuidB, viewRig } from "./helpers/provider-view";
import { Window } from "happy-dom";
import { expect, it, vi } from "vitest";
import { PROVIDER_POLL_MS } from "../src/core/constants";
import { texts } from "../src/core/i18n";
import { claudeStatus, emptyStatus, type ProviderStatus } from "../src/core/provider-status";
import { providerFor, type ProviderId } from "../src/core/providers";
import { ProviderFooter, type FooterState } from "../src/host/provider-footer";

const document = new Window().document as unknown as Document;
const nowMs = new Date(2026, 11, 15, 10, 0).getTime();
const now = nowMs / 1000;

function footerRig(kind: ProviderId) {
  const root = document.createElement("div");
  const run = vi.fn();
  const update = vi.fn();
  const help = vi.fn();
  const footer = new ProviderFooter(root, { run, update, help }, () => texts("de"));
  const state: FooterState = {
    provider: providerFor(kind)!, nowMs, level: "warn", disabled: {},
    status: {
      ...emptyStatus("A"), model: "Modell A", effort: "high", tokens: 150000, contextPercent: 75,
      observedAt: now, planType: "plus", limitState: "available", windows: [
        { minutes: 300, percent: 0, resetsAt: now + 3600, observedAt: now },
        { minutes: 10080, percent: 63, resetsAt: now + 86400, observedAt: now },
      ],
    },
  };
  return { root, run, update, help, footer, state };
}

it.each(["claude", "codex"] as const)("zeichnet %s in derselben Reihenfolge", kind => {
  const r = footerRig(kind);
  r.footer.render(r.state);
  expect([...r.root.querySelectorAll("[data-part]")].map(e => e.getAttribute("data-part")))
    .toEqual(["badge", "model", "effort", "context", "limits", "signals", "warning", "handoff", "reset", "help"]);
  expect(r.root.querySelectorAll("progress")).toHaveLength(3);
  expect(r.root.textContent).toContain("75%");
  expect(r.root.textContent).toContain("0%");
  expect(r.root.textContent).toContain("63%");
  expect(r.root.querySelectorAll("time")).toHaveLength(2);
  expect(r.root.querySelector('[data-part="reset"]')?.textContent)
    .toBe(kind === "codex" ? "Neu" : "Clear");
  const times = r.root.querySelectorAll("time");
  expect(times[0].textContent).toBe("11:00");
  expect(times[1].textContent).toMatch(/16\.12\..*10:00/);
  expect(r.root.querySelector('[data-part="limits"]')?.getAttribute("title")).toContain("plus");
  expect(r.root.querySelector('[data-part="warning"]')?.textContent).toContain("Warn");
});

it("öffnet die lokale Hilfe einmal ohne Eingabe in die Sitzung", () => {
  const r = footerRig("claude");
  r.footer.render(r.state);
  const button = r.root.querySelector<HTMLButtonElement>('[data-part="help"]');
  expect(button?.textContent).toBe("?");
  button!.click();
  expect(r.help).toHaveBeenCalledOnce();
  expect(r.run).not.toHaveBeenCalled();
});

it("erklärt eine fehlende Funktion", () => {
  const r = footerRig("codex");
  r.footer.render({ ...r.state, disabled: { handoff: "Kein Übergabekanal" } });
  const button = r.root.querySelector<HTMLButtonElement>('[data-part="handoff"]')!;
  expect(button.disabled).toBe(true);
  expect(button.title).toBe("Kein Übergabekanal");
  button.click();
  expect(r.run).not.toHaveBeenCalled();
});

it("zeigt Lücken ohne erfundene Nullwerte und alle gesperrten Funktionen mit Grund", () => {
  const r = footerRig("codex");
  const disabled = { signals: "Keine Datei", warning: "Keine Warnung", reset: "Beendet" };
  r.footer.render({ ...r.state, disabled, status: emptyStatus(null), level: "unknown" });
  expect(r.root.querySelector("progress")).toBeNull();
  expect(r.root.textContent).not.toContain("0%");
  for (const part of ["model", "effort"]) {
    expect(r.root.querySelector(`[data-part="${part}"]`)?.textContent).toBe("—");
  }
  for (const [part, reason] of Object.entries(disabled)) {
    const el = r.root.querySelector<HTMLElement>(`[data-part="${part}"]`)!;
    expect(el?.title).toBe(reason);
    expect(el.getAttribute("aria-disabled")).toBe("true");
  }
});

it.each([["de", "7 T", "5 Std.", "45 Min."], ["en", "7 d", "5 h", "45 min"]] as const)(
  "übersetzt Tage, Stunden und Minuten (%s)", (lang, days, hours, minutes) => {
    const r = footerRig("codex");
    r.state.status.resetMinutes = [45];
    new ProviderFooter(r.root, r, () => texts(lang)).render(r.state);
    const labels = [...r.root.querySelectorAll('[data-part="limits"] span')].map(el => el.textContent);
    expect(labels).toEqual([minutes + " " + texts(lang)["cockpit.reset"], hours, days]);
  },
);

it("entfernt abgelaufene Prozentwerte und unterscheidet den Wegfall vom Reset", () => {
  const r = footerRig("claude");
  r.footer.render({ ...r.state, nowMs: nowMs + 86400000 });
  expect(r.root.textContent).not.toContain("63%");
  expect(r.root.querySelector("time")).toBeNull();
  for (const dropped of [true, false]) {
    const status = claudeStatus("A", null, { writtenAt: now, windows: {
      five_hour: { usedPercentage: 98, resetsAt: now - 60 },
      seven_day: { usedPercentage: 44, resetsAt: now + 600, observedAt: dropped ? now : now - 90 },
    } }, nowMs);
    r.footer.render({ ...r.state, status, level: "unknown" });
    expect(r.root.textContent).toContain(dropped ? "kein 5h-Limit" : "5 Std. zurückgesetzt");
    expect(r.root.textContent).not.toContain("98%");
  }
});

it("löst Aktionen einmal aus und entwertet alte Knöpfe beim Ausblenden und Entladen", () => {
  const r = footerRig("claude");
  r.footer.render(r.state);
  const buttons = r.root.querySelectorAll("button");
  expect(buttons).toHaveLength(3);
  r.footer.render(r.state);
  for (const button of buttons) button.click();
  expect(r.run.mock.calls).toEqual([["handoff"], ["reset"]]);
  r.footer.render(null);
  expect(r.root.childElementCount).toBe(0);
  buttons[0].click();
  r.footer.render(r.state);
  const next = r.root.querySelector("button")!;
  r.footer.dispose();
  next.click();
  r.footer.render(r.state);
  expect(r.root.childElementCount).toBe(0);
  expect(r.run).toHaveBeenCalledTimes(2);
});

it("reserviert vor dem Spawn, prüft aktive Kanäle und stoppt beim Abschalten", async () => {
  const r = await viewRig();
  await r.connect();
  const root = r.content.querySelector(".cockpit-terminal-body + .cockpit-provider-footer");
  expect(root).toBeTruthy();
  expect(r.pane.setInsetTarget).toHaveBeenCalledWith(root);
  expect(r.pane.setInsetTarget.mock.invocationCallOrder[0]).toBeLessThan(r.pane.fit.mock.invocationCallOrder[0]);
  expect(r.pane.fit.mock.invocationCallOrder[0]).toBeLessThan(r.spawn.mock.invocationCallOrder[0]);
  const part = (name: string) => root!.querySelector<HTMLButtonElement>(`[data-part="${name}"]`)!;
  expect(part("handoff").disabled).toBe(true);
  expect(part("signals").title).toContain("Signaldatei");
  expect(part("warning").title).toContain("unterstützt");
  r.deps.handoffAvailable.mockReturnValue(true);
  r.deps.codexSignalsAvailable.mockReturnValue(true);
  r.refresh();
  expect(part("handoff").disabled).toBe(false);
  expect(part("signals").textContent).toBe("wartet auf dich");
  const run = vi.spyOn(r.view, "providerAction").mockResolvedValue("sent");
  part("help").click();
  expect(r.deps.showHelp).toHaveBeenCalledExactlyOnceWith(r.record.id);
  expect(run).not.toHaveBeenCalled();
  part("handoff").click();
  expect(run).toHaveBeenCalledExactlyOnceWith("handoff");
  r.settings.providerFooter = false;
  r.refresh();
  expect(r.pane.setInsetTarget).toHaveBeenLastCalledWith(null);
  expect(r.content.querySelector("[data-part]")).toBeNull();
  expect(r.win.timers.size).toBe(0);
  r.settings.providerFooter = true;
  r.refresh();
  expect(r.read).toHaveBeenCalledTimes(2);
  await r.view.onClose();
  expect(r.win.timers.size).toBe(0);
});

it.each([["shell", true], ["command", true], ["codex", false]] as const)(
  "ohne Anbieterleiste kein Abruf (%s, %s)", async (kind, enabled) => {
    const r = await viewRig(kind, enabled);
    await r.connect();
    expect(r.content.querySelector("[data-part]")).toBeNull();
    expect(r.read).not.toHaveBeenCalled();
    await r.view.onClose();
  },
);

it("verhindert parallele Abrufe, zieht den Timer um und verwirft verspätete Ergebnisse", async () => {
  const r = await viewRig();
  let resolve!: (value: ProviderStatus) => void;
  r.read.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  await r.connect();
  expect(r.read).toHaveBeenCalledOnce();
  expect(r.win.setInterval).toHaveBeenCalledWith(expect.any(Function), PROVIDER_POLL_MS);
  r.win.tick();
  const next = fakeWindow();
  Object.assign(r.content, { win: next });
  r.migrate();
  expect(r.win.timers.size).toBe(0);
  next.tick();
  expect(r.read).toHaveBeenCalledOnce();
  r.record.codexSessionId = uuidB;
  r.read.mockResolvedValue({ ...emptyStatus(uuidB), model: "Modell B" });
  r.change();
  expect(r.read).toHaveBeenCalledTimes(2);
  await vi.waitFor(() => expect(r.content.textContent).toContain("Modell B"));
  resolve({ ...emptyStatus(uuidA), model: "Fremd" });
  await Promise.resolve();
  expect(r.content.textContent).not.toContain("Fremd");
  next.tick();
  expect(r.read).toHaveBeenCalledTimes(3);
  r.view.detach("");
  expect(next.timers.size).toBe(0);
  await Promise.resolve();
  expect(r.content.textContent).toBe("");
  await r.view.onClose();
});

it("wechselt die Gesprächs-ID ohne neuen Leistenplatz oder Fokusverlust, auch bei A → B → A", async () => {
  const r = await viewRig();
  const doc = r.content.ownerDocument;
  doc.body.append(r.content);
  try {
    let late!: (status: ProviderStatus) => void;
    r.read.mockImplementationOnce(() => new Promise(resolve => { late = resolve; }));
    await r.connect();
    const button = r.content.querySelector<HTMLButtonElement>('[data-part="help"]')!;
    button.focus();
    expect(doc.activeElement).toBe(button);
    for (const id of [uuidB, uuidA]) {
      r.record.codexSessionId = id;
      r.read.mockResolvedValue({ ...emptyStatus(id), model: "Aktuell" });
      r.change();
      expect(r.pane.setInsetTarget).toHaveBeenCalledOnce();
      expect(doc.activeElement).toBe(button);
      await Promise.resolve();
    }
    late({ ...emptyStatus(uuidA), model: "Alt" });
    await Promise.resolve();
    expect(r.content.textContent).toContain("Aktuell");
    expect(r.win.timers.size).toBe(1);
  } finally { await r.view.onClose(); r.content.remove(); }
});

it("blendet das Ersetzungsangebot beim Abschalten auch vor dem nächsten Poll aus", async () => {
  const r = await viewRig("claude");
  r.read.mockResolvedValue({ ...emptyStatus(uuidA), outdatedScript: true });
  await r.connect();
  expect(r.content.textContent).toContain("Statusskript veraltet");
  r.deps.statuslineWarningOn.mockReturnValue(false);
  r.refresh();
  expect(r.content.querySelector('[data-part="update"]')).toBeNull();
  await r.view.onClose();
});

it("sperrt Signale und Übergabe unter Windows selbst bei gemeldetem Codex-Kanal", async () => {
  platform.value = "win32";
  try {
    const r = await viewRig();
    r.deps.handoffAvailable.mockReturnValue(true);
    r.deps.codexSignalsAvailable.mockReturnValue(true);
    await r.connect();
    for (const part of ["handoff", "signals"]) {
      expect(r.content.querySelector(`[data-part="${part}"]`)?.getAttribute("title")).toContain("Windows");
    }
    await r.view.onClose();
  } finally { platform.value = "darwin"; }
});

it("entlädt vor einem ausstehenden Messwert und startet bei einem späten Ereignis keinen Timer", async () => {
  const r = await viewRig();
  let resolve!: (value: ProviderStatus) => void;
  r.read.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  await r.connect();
  expect(r.deps.providerStatus.retain).toHaveBeenCalledOnce();
  r.view.disposeFooter();
  expect(r.deps.providerStatus.retain.mock.results[0].value).toHaveBeenCalledOnce();
  r.refresh();
  r.change();
  resolve({ ...emptyStatus(uuidA), model: "Alt" });
  await Promise.resolve();
  expect(r.content.textContent).toBe("");
  expect(r.win.timers.size).toBe(0);
  await r.view.onClose();
});

it("trennt Tokenzahl und Prozente, kennzeichnet veralteten Kontext und übersetzt Lesefehler", () => {
  const r = footerRig("claude");
  const footer = new ProviderFooter(r.root, { run: r.run, help: r.help }, () => texts("en"));
  footer.render({ ...r.state, level: "unknown", status: { ...r.state.status, windows: [], limitState: "error" } });
  expect(r.root.textContent).toContain("75% (150,000)");
  expect(r.root.textContent).toContain("Outdated measurement");
  expect(r.root.textContent).toContain("Unable to read limits");
});

it.each(["claude", "agent"] as const)("nutzt bei %s die aktuelle Kontextmessung und behält den Transkript-Timer", async kind => {
  const r = await viewRig(kind);
  r.deps.handoffAvailable.mockReturnValue(true);
  r.read.mockResolvedValue({
    ...emptyStatus(uuidA), contextPercent: 75, tokens: 150000, observedAt: Date.now() / 1000,
  });
  await r.connect();
  const part = (name: string) => r.content.querySelector<HTMLButtonElement>(`[data-part="${name}"]`)!;
  expect(part("handoff").disabled).toBe(kind === "agent");
  expect(part("signals").textContent).toBe("wartet auf dich");
  expect(part("warning").dataset.level).toBe("warn");
  r.settings.contextWarn = 160000;
  r.refresh();
  expect(part("warning").dataset.level).toBe("normal");
  r.record.claudeSessionId = uuidB;
  r.change();
  expect(part("warning").title).toContain("Kontextmessung");
  expect(part("context").textContent).not.toContain("75%");
  expect(r.win.timers.size).toBe(2);
  r.settings.providerFooter = false;
  r.refresh();
  expect(r.win.timers.size).toBe(1);
  await r.view.onClose();
  expect(r.win.timers.size).toBe(0);
});

it("trennt unbekannte FCC-Ziele und fehlende Limits und aktualisiert alle Empfänger", () => {
  const r = footerRig("fcc-proxy");
  r.state.status = { ...emptyStatus("A"), limitState: "unreported" };
  r.footer.render(r.state);
  expect(r.root.textContent).toContain("vom Anbieter nicht gemeldet");
  expect(r.root.textContent).toContain("Ziel unbekannt");
  for (const targets of [["NVIDIA"], ["NVIDIA", "OpenAI"]]) {
    r.state.status.targets = targets;
    r.footer.render(r.state);
    expect(r.root.textContent).toContain(targets.join(", "));
    expect(r.root.textContent).not.toContain("Ziel unbekannt");
  }
});

it("zeigt die Aktualisierung nur bei einem veralteten Statusskript", () => {
  const r = footerRig("claude");
  r.state.status.outdatedScript = true;
  r.footer.render(r.state);
  expect(r.root.textContent).toContain("Statusskript veraltet");
  expect(r.root.querySelector('[data-part="update"]')?.textContent).toContain("Aktualisieren");
  r.root.querySelector<HTMLButtonElement>('[data-part="update"]')!.click();
  expect(r.update).toHaveBeenCalledOnce();
  r.state.status.outdatedScript = false;
  r.footer.render(r.state);
  expect(r.root.textContent).not.toContain("Statusskript veraltet");
});

it("führt FCC-Ziele ohne Fußleiste im Titel nach", async () => {
  const r = await viewRig("fcc-proxy", false);
  r.read.mockResolvedValue({ ...emptyStatus(uuidA), targets: ["NVIDIA"] });
  await r.connect();
  expect(r.content.querySelector(".cockpit-provider-footer")).toBeNull();
  expect(r.view.getDisplayText()).toContain("NVIDIA");
  r.read.mockResolvedValue(emptyStatus(uuidA));
  r.win.tick();
  await Promise.resolve();
  expect(r.view.getDisplayText()).toContain("Ziel unbekannt");
  r.settings.providerFooter = true;
  r.refresh();
  expect(r.content.querySelector(".cockpit-provider-footer")?.textContent).toContain("Ziel unbekannt");
  await r.view.onClose();
});

it.each(["Abbruch", "abgelehnte Übergabe", "Spawnfehler", "zweite View"])(
  "räumt den FCC-Start ohne Rohfehler auf (%s)", async mode => {
    const r = await viewRig("fcc-proxy");
    const release = vi.fn();
    const afterSpawn = vi.fn(async () => {});
    const beforeSpawn = vi.fn(async () => {
      if (mode === "Abbruch") r.view.detach("");
      return mode !== "abgelehnte Übergabe";
    });
    const raw = crypto.randomUUID();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      Object.assign(r.deps, { plan: async () => ({ ok: true, meta: { kind: r.record.kind }, spawn: { args: [raw] },
        beforeSpawn, afterSpawn, release }) });
      r.spawn.mockReturnValue(mode === "Spawnfehler" ? { ok: false, error: raw } as unknown as ReturnType<typeof r.spawn>
        : { ok: true, created: false });
      await r.connect();
      expect(r.spawn).toHaveBeenCalledTimes(mode === "Spawnfehler" || mode === "zweite View" ? 1 : 0);
      expect(afterSpawn).toHaveBeenCalledExactlyOnceWith(false);
      expect(release).toHaveBeenCalledOnce();
      expect(error).not.toHaveBeenCalled();
      const pane = r.pane as unknown as { write: ReturnType<typeof vi.fn> };
      expect(JSON.stringify(pane.write.mock.calls).includes(raw)).toBe(false);
    } finally { error.mockRestore(); await r.view.onClose(); }
  },
);
