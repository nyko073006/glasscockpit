import { describe, expect, it } from "vitest";
import { ThresholdsSync } from "../src/core/thresholds-sync";
import { mergeThresholdsFileText, thresholdsFileText } from "../src/core/gauges";

type Read = { kind: "missing" } | { kind: "ok"; text: string } | { kind: "error"; message: string };

/** Die Datei lebt in `file.text`; write legt sie dort ab, read liest sie, wie der Host es täte. */
const rig = (failOnce = false, start: Read = { kind: "missing" }) => {
  const writes: string[] = [];
  const logs: string[] = [];
  const file: { read: Read } = { read: start };
  let fail = failOnce;
  const sync = new ThresholdsSync({
    read: async () => file.read,
    write: async (text) => {
      if (fail) { fail = false; throw new Error("Platte voll"); }
      writes.push(text);
      file.read = { kind: "ok", text };
    },
    log: (m) => logs.push(m),
  });
  return { sync, writes, logs, file };
};
const s = (warn: number, handoff: number, pct = 10, prompts = 2) =>
  ({ contextWarn: warn, contextHandoff: handoff, clearableMinContextPct: pct, clearableMinPrompts: prompts });

describe("ThresholdsSync (Festlegung 1: Schwellen eine Quelle)", () => {
  it("schreibt beim ersten Aufruf den Inhalt aus thresholdsFileText", async () => {
    const { sync, writes } = rig();
    await sync.sync(s(150000, 175000));
    expect(writes).toEqual([thresholdsFileText(s(150000, 175000))]);
  });
  it("schreibt nur bei geänderten Schwellen, nicht bei jeder Einstellung", async () => {
    const { sync, writes } = rig();
    await sync.sync(s(150000, 175000));
    await sync.sync({ ...s(150000, 175000), fontSize: 12 } as never);
    expect(writes.length).toBe(1);
    await sync.sync(s(100000, 120000));
    expect(writes.map((w) => JSON.parse(w))).toEqual([
      JSON.parse(thresholdsFileText(s(150000, 175000))), JSON.parse(thresholdsFileText(s(100000, 120000))),
    ]);
  });
  it("schreibt auch, wenn sich nur eine Handoff-Freigabe ändert", async () => {
    const { sync, writes } = rig();
    await sync.sync(s(150000, 175000, 10, 2));
    await sync.sync(s(150000, 175000, 10, 3));
    await sync.sync(s(150000, 175000, 20, 3));
    expect(writes.length).toBe(3);
  });
  it("Schreibfehler: nur ins Log, kein Wurf, der nächste Aufruf versucht es noch einmal", async () => {
    const { sync, writes, logs } = rig(true);
    await expect(sync.sync(s(1000, 2000))).resolves.toBeUndefined();
    expect(writes).toEqual([]);
    expect(logs.join()).toMatch(/Platte voll/);
    await sync.sync(s(1000, 2000));
    expect(writes).toEqual([thresholdsFileText(s(1000, 2000))]);
  });
  it("fremde Schlüssel bleiben erhalten, nur die eigenen vier werden ersetzt", async () => {
    const fremd = JSON.stringify({ context_warn: 1, fokus_lead_modell: "claude-opus-5-5", handoff_prefix: "HANDOFF-", budget_melden_ab_tag: 4 });
    const { sync, writes } = rig(false, { kind: "ok", text: fremd });
    await sync.sync(s(150000, 175000, 10, 3));
    expect(writes.length).toBe(1);
    expect(JSON.parse(writes[0])).toEqual({
      context_warn: 150000, context_handoff: 175000, clearable_min_context_pct: 10, clearable_min_prompts: 3,
      fokus_lead_modell: "claude-opus-5-5", handoff_prefix: "HANDOFF-", budget_melden_ab_tag: 4,
    });
  });
  it("ein fremder Schreiber zwischen zwei Änderungen verliert seinen Schlüssel nicht", async () => {
    const { sync, writes, file } = rig();
    await sync.sync(s(150000, 175000));
    const nachFremd = { ...JSON.parse(writes[0]), fokus_lead_modell: "claude-opus-5-5" };
    file.read = { kind: "ok", text: JSON.stringify(nachFremd) };
    await sync.sync(s(100000, 120000));
    expect(JSON.parse(writes[1]).fokus_lead_modell).toBe("claude-opus-5-5");
    expect(JSON.parse(writes[1]).context_warn).toBe(100000);
  });
  it("stimmt die Datei schon, wird nicht geschrieben", async () => {
    const vorhanden = mergeThresholdsFileText(JSON.stringify({ fokus_lead_modell: "x" }), s(150000, 175000)) as string;
    const { sync, writes } = rig(false, { kind: "ok", text: vorhanden });
    await sync.sync(s(150000, 175000));
    expect(writes).toEqual([]);
  });
  it("unlesbare Datei (kein JSON, kein Objekt) wird nicht überschrieben, nur geloggt", async () => {
    for (const kaputt of ["{nicht json", "[1,2]", "null", "42"]) {
      const { sync, writes, logs } = rig(false, { kind: "ok", text: kaputt });
      await sync.sync(s(150000, 175000));
      expect(writes).toEqual([]);
      expect(logs.join()).toMatch(/thresholds\.json/);
    }
  });
  it("Lesefehler: kein Schreiben, ins Log, der nächste Aufruf versucht es noch einmal", async () => {
    const { sync, writes, logs, file } = rig(false, { kind: "error", message: "EACCES" });
    await sync.sync(s(150000, 175000));
    expect(writes).toEqual([]);
    expect(logs.join()).toMatch(/EACCES/);
    file.read = { kind: "missing" };
    await sync.sync(s(150000, 175000));
    expect(writes).toEqual([thresholdsFileText(s(150000, 175000))]);
  });
});
