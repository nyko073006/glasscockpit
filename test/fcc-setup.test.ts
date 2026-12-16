import { expect, it } from "vitest";
import { nextFccSetupStep, type FccSetupEvent, type FccSetupStep } from "../src/core/fcc-setup";

it("erlaubt keine Freischaltung vor der Modellantwort", () => {
  expect(nextFccSetupStep("notice", "accept")).toBe("uv");
  expect(nextFccSetupStep("uv", "uv-missing")).toBe("uv");
  expect(nextFccSetupStep("uv", "uv-found")).toBe("install");
  expect(nextFccSetupStep("install", "uv-missing")).toBe("uv");
  expect(nextFccSetupStep("install", "installed")).toBe("server");
  expect(nextFccSetupStep("server", "server-ready")).toBe("admin");
  expect(nextFccSetupStep("admin", "admin-opened")).toBe("probe");
  expect(nextFccSetupStep("probe", "probe-failed")).toBe("probe");
  expect(nextFccSetupStep("probe", "probe-ok")).toBe("ready");
  expect(nextFccSetupStep("admin", "probe-ok")).toBe("admin");
});

it("führt eine abweichende Installation in einen eigenen Zustand mit erneuter Prüfung", () => {
  expect(nextFccSetupStep("install", "conflict")).toBe("conflict");
  expect(nextFccSetupStep("conflict", "recheck")).toBe("install");
  expect(nextFccSetupStep("conflict", "installed")).toBe("conflict");
  expect(nextFccSetupStep("conflict", "server-ready")).toBe("conflict");
  expect(nextFccSetupStep("conflict", "probe-ok")).toBe("conflict");
});

it("erlaubt bei einer unlesbaren uv-Liste nur die erneute Prüfung", () => {
  expect(nextFccSetupStep("install", "unreadable")).toBe("unreadable");
  expect(nextFccSetupStep("unreadable", "recheck")).toBe("install");
});

it("ignoriert auch verspätete und doppelte Ereignisse in jedem Schritt", () => {
  const valid: Record<FccSetupStep, FccSetupEvent[]> = {
    notice: ["accept"], uv: ["uv-found"], install: ["installed", "conflict", "unreadable", "uv-missing"],
    conflict: ["recheck"], unreadable: ["recheck"],
    server: ["server-ready"], admin: ["admin-opened"], probe: ["probe-ok"], ready: [],
  };
  const events: FccSetupEvent[] = ["accept", "uv-found", "installed", "conflict", "unreadable", "recheck", "server-ready", "admin-opened", "probe-ok", "uv-missing", "probe-failed"];
  for (const step of Object.keys(valid) as FccSetupStep[]) {
    for (const event of events) {
      if (!valid[step].includes(event)) expect(nextFccSetupStep(step, event)).toBe(step);
    }
  }
});
