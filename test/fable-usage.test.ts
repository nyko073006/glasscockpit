import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, statSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { execFile, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { ON_WINDOWS } from "./helpers/platform";

import { afterEach, describe, expect, it } from "vitest";
// Der eigenständig installierte Node-Helfer ist ein ES-Modul ohne Build-Schritt.
import { createRequire } from "node:module";
const { parseUsageResponse } = createRequire(import.meta.url)("../statusline/fable-usage.mjs");
const now = Date.UTC(2026, 11, 9) / 1000;
const iso = "2026-12-11T06:00:00.038872+01:00";
const reset = Math.floor(Date.parse(iso) / 1000);
const fable = { display_name: "Fable", utilization: 94, resets_at: iso };
const other = { ...fable, display_name: "Sonnet", utilization: 28 };
function response(limits: object, available = true) {
  return { type: "control_response", response: { subtype: "success", request_id: "probe",
    response: { rate_limits_available: available, rate_limits: { seven_day: { utilization: 98 }, ...limits } } } };
}

describe("Fenster aus get_usage", () => {
  it.each([[true, false], [false, true], [true, true], [false, false]])("5h %s, Fable %s", (five, model) => {
    const data = response({ five_hour: five ? { utilization: 0, resets_at: iso } : null,
      model_scoped: model ? [other, fable] : [other] });
    expect(parseUsageResponse(data, "probe", now)).toEqual({ observed_at: now,
      five_hour: five ? { used_percentage: 0, resets_at: reset } : null,
      fable: model ? { used_percentage: 94, resets_at: reset } : null });
  });
  it("verwirft fremde Ereignisse und fehlende Berechtigung", () => {
    for (const data of [{}, response({}, false), { ...response({}), type: "system" }]) {
      expect(parseUsageResponse(data, "probe", now)).toBeNull();
    }
    expect(parseUsageResponse(response({}), "andere-id", now)).toBeNull();
  });
  it("ungültiges 5h bleibt unbekannt, ein gültiges Fable-Fenster bei 100 % bleibt sichtbar", () => {
    expect(parseUsageResponse(response({ five_hour: {}, model_scoped: [{ ...fable, utilization: 100 }] }), "probe", now))
      .toEqual({ observed_at: now, fable: { used_percentage: 100, resets_at: reset } });
  });
  it("verwirft widersprüchliche, abgelaufene und ungültige Modellwerte", () => {
    for (const rows of [[fable, { ...fable, utilization: 99 }], [{ ...fable, utilization: -1 }],
      [{ ...fable, resets_at: "2027-02-31T03:00:00Z" }],
      [{ ...fable, resets_at: "2020-01-01T00:00:00Z" }], [{ ...fable, resets_at: "2030-01-01T00:00:00" }]]) {
      expect(parseUsageResponse(response({ model_scoped: rows }), "probe", now)).toEqual({ observed_at: now, fable: null });
    }
  });
});

const sid = "90ef2efe-1234-4abc-8def-0123456789ab";
const helper = createRequire(import.meta.url).resolve("../statusline/fable-usage.mjs");
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true }); });

function probe() {
  const root = mkdtempSync(join(tmpdir(), "fable-probe-"));
  roots.push(root);
  const dir = join(root, "cache");
  mkdirSync(dir);
  const result = response({ five_hour: null, model_scoped: [fable] });
  result.response.request_id = "glasscockpit-fable";
  writeFileSync(join(root, "antwort"), JSON.stringify(result));
  writeFileSync(join(root, "anmeldung"), '{"loggedIn":true,"authMethod":"claude.ai","apiProvider":"firstParty"}');
  writeFileSync(join(root, "claude"), [
    "#!/bin/sh", 'if [ "$1" = auth ]; then cat "$HOME/anmeldung"; exit; fi',
    'echo "$@" >> "$HOME/aufrufe"', 'cat > "$HOME/anfrage"', 'cat "$HOME/antwort"',
  ].join("\n"), { mode: 0o700 });
  const run = (time: number) => spawnSync(process.execPath, [helper, dir, sid, String(time)],
    { env: { HOME: root, PATH: root + ":/usr/bin:/bin" }, encoding: "utf8" });
  return { root, dir, run, cache: join(dir, sid + ".json") };
}

describe.skipIf(ON_WINDOWS)("CLI-Abfrage im temporären Profil", () => {
  it("schreibt normalisierte Fenster privat, drosselt bis Sekunde 300 und ersetzt weggefallenes Fable", () => {
    const p = probe();
    p.run(now);
    expect(existsSync(p.cache)).toBe(true);
    expect(JSON.parse(readFileSync(p.cache, "utf8"))).toEqual({ observed_at: now, five_hour: null, fable: { used_percentage: 94, resets_at: reset } });
    expect(statSync(p.cache).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(join(p.root, "anfrage"), "utf8")).request).toEqual({ subtype: "get_usage", skip_behaviors: true });
    const data = response({ five_hour: null }); data.response.request_id = "glasscockpit-fable";
    writeFileSync(join(p.root, "antwort"), JSON.stringify(data));
    p.run(now + 299);
    expect(readFileSync(join(p.root, "aufrufe"), "utf8").trim().split("\n")).toHaveLength(1);
    p.run(now + 300);
    expect(JSON.parse(readFileSync(p.cache, "utf8")).fable).toBeNull();
  });
  it("ignoriert API-Konten, drosselt Fehler und räumt alte Sitzungsdateien auf", () => {
    const p = probe();
    const old = join(p.dir, "12345678-0000-4000-8000-0123456789ab.attempt");
    writeFileSync(old, "1"); utimesSync(old, 1, 1);
    writeFileSync(join(p.root, "anmeldung"), '{"loggedIn":true,"authMethod":"api_key","apiProvider":"firstParty"}');
    p.run(now); p.run(now + 1);
    expect(existsSync(old)).toBe(false);
    expect(existsSync(join(p.root, "aufrufe"))).toBe(false);
    expect(existsSync(join(p.dir, sid + ".attempt"))).toBe(true);
    expect(existsSync(p.cache)).toBe(false);
  });
  it("ein überholter Aufrufer erneuert den jüngeren Stand nicht", () => {
    const p = probe(); p.run(now + 1); p.run(now);
    expect(readFileSync(join(p.root, "aufrufe"), "utf8").trim().split("\n")).toHaveLength(1);
    expect(JSON.parse(readFileSync(p.cache, "utf8")).observed_at).toBe(now + 1);
  });
  it("liest die Fenster auch mit einer OAuth-Token-Anmeldung bei Claude", () => {
    const p = probe();
    writeFileSync(join(p.root, "anmeldung"), '{"loggedIn":true,"authMethod":"oauth_token","apiProvider":"firstParty"}');
    p.run(now);
    expect(existsSync(p.cache)).toBe(true);
  });
  it("entfernt Kontowerte nach Abmeldung auch bei Exit 1 der CLI", () => {
    const p = probe(); p.run(now);
    const cli = join(p.root, "claude");
    writeFileSync(cli, readFileSync(cli, "utf8").replace('cat "$HOME/anmeldung"; exit;', 'echo \'{"loggedIn":false}\'; exit 1;'));
    p.run(now + 300);
    expect(existsSync(p.cache)).toBe(false);
  });
  it("behält den letzten Erfolg bei einem kaputten Antwortstrom", () => {
    const p = probe(); p.run(now); writeFileSync(join(p.root, "antwort"), "kaputt");
    p.run(now + 300);
    expect(existsSync(p.cache)).toBe(true);
    expect(JSON.parse(readFileSync(p.cache, "utf8")).observed_at).toBe(now);
  });
});

const install = resolve(__dirname, "../scripts/deploy-statusline.mjs");
const exec = promisify(execFile);
async function waitFor(condition: () => boolean, timeout = 5000) {
  const end = Date.now() + timeout;
  while (!condition() && Date.now() < end) await delay(20);
  expect(condition()).toBe(true);
}

// Gleicher Einstieg wie bei Claude Code, aber nur temporäre Ziele und CLI-Attrappen.
describe.skipIf(ON_WINDOWS)("installierte Statuszeile", () => {
  it("zeichnet während des ersten Abrufs, teilt die Sperre und startet warm keinen Prozess", async () => {
    const p = probe();
    const script = join(p.root, "installiert", "statusline-command.sh");
    expect(spawnSync(process.execPath, [install, script]).status).toBe(0);
    const cli = join(p.root, "claude");
    writeFileSync(cli, readFileSync(cli, "utf8").replace('cat "$HOME/antwort"',
      'while [ ! -f "$HOME/frei" ]; do sleep 0.05; done\ncat "$HOME/antwort"'));
    const node = join(p.root, "node");
    writeFileSync(node, '#!/bin/sh\necho start >> "$HOME/node-starts"\nexec "$ECHTES_NODE" "$@"\n', { mode: 0o700 });
    const firstProfile = join(p.root, "Profil A");
    const render = (profile = firstProfile, id = sid, time = now) => {
      const input = join(p.root, "eingabe");
      writeFileSync(input, JSON.stringify({ session_id: id, model: { display_name: "Opus" } }));
      return exec("/bin/bash", ["-c", 'exec /bin/bash "$1" < "$2"', "probe", script, input], {
        cwd: tmpdir(), timeout: 3000, env: { HOME: p.root, PATH: p.root + ":/usr/bin:/bin",
          ECHTES_NODE: process.execPath, CLAUDE_CONFIG_DIR: profile, COCKPIT_NOW: String(time) },
      });
    };
    const cache = join(firstProfile, "cockpit", "fable", sid + ".json");
    try {
      const cold = await Promise.all([render(), render()]);
      expect(cold.map(r => r.stdout.includes("Fable"))).toEqual([false, false]);
      await waitFor(() => existsSync(join(p.root, "anfrage")));
      expect(readFileSync(join(p.root, "aufrufe"), "utf8").trim().split("\n")).toHaveLength(1);
    } finally { writeFileSync(join(p.root, "frei"), ""); }
    await waitFor(() => existsSync(cache));
    expect((await render()).stdout).toContain("Fable ");
    expect(readFileSync(join(p.root, "node-starts"), "utf8").trim().split("\n")).toHaveLength(1);
    expect((await render(join(p.root, "Profil B"), sid)).stdout).not.toContain("Fable ");
    await waitFor(() => existsSync(join(p.root, "Profil B", "cockpit", "fable", sid + ".json")));
    const nextSession = "12345678-1000-4000-8000-0123456789ab";
    expect((await render(firstProfile, nextSession)).stdout).not.toContain("Fable ");
    await waitFor(() => existsSync(join(firstProfile, "cockpit", "fable", nextSession + ".json")));
  });

  it("löst nach Helferabbruch die Sperre und versucht es zum nächsten Fälligkeitszeitpunkt erneut", async () => {
    const p = probe();
    const script = join(p.root, "installiert", "statusline-command.sh");
    expect(spawnSync(process.execPath, [install, script]).status).toBe(0);
    const cli = join(p.root, "claude"), original = readFileSync(cli, "utf8");
    writeFileSync(cli, original.replace('cat "$HOME/antwort"', () => 'echo $$ > "$HOME/kind"\nexec /bin/sleep 120'));
    writeFileSync(join(p.root, "node"), '#!/bin/sh\necho $$ > "$HOME/helfer"\nexec "$ECHTES_NODE" "$@"\n', { mode: 0o700 });
    const render = (time: number) => spawnSync("/bin/bash", [script], { input: JSON.stringify({ session_id: sid }),
      env: { HOME: p.root, PATH: p.root + ":/usr/bin:/bin", ECHTES_NODE: process.execPath, COCKPIT_NOW: String(time) } });
    render(now);
    await waitFor(() => existsSync(join(p.root, "kind")));
    const worker = Number(readFileSync(join(p.root, "helfer"), "utf8"));
    const child = Number(readFileSync(join(p.root, "kind"), "utf8"));
    expect([worker, child].every(pid => Number.isInteger(pid) && pid > 1)).toBe(true);
    try { process.kill(worker, "SIGKILL"); }
    finally { process.kill(child, "SIGKILL"); }
    writeFileSync(cli, original);
    const cache = join(p.root, ".claude", "cockpit", "fable", sid + ".json");
    await waitFor(() => { if (existsSync(cache)) return true; render(now + 300); return false; });
    expect(JSON.parse(readFileSync(cache, "utf8")).fable.used_percentage).toBe(94);
  });
  it("bricht einen hängenden Abruf ab und bewahrt den letzten Erfolg", async () => {
    const p = probe(); p.run(now);
    const cli = join(p.root, "claude");
    writeFileSync(cli, readFileSync(cli, "utf8").replace('cat "$HOME/antwort"', () => 'echo $$ > "$HOME/pid"\nexec /bin/sleep 120'));
    await exec(process.execPath, [helper, p.dir, sid, String(now + 300)], {
      env: { HOME: p.root, PATH: p.root + ":/usr/bin:/bin" }, timeout: 17000,
    });
    const pid = Number(readFileSync(join(p.root, "pid"), "utf8"));
    expect(Number.isInteger(pid) && pid > 1).toBe(true);
    expect(() => process.kill(pid, 0)).toThrowError(expect.objectContaining({ code: "ESRCH" }));
    expect(JSON.parse(readFileSync(p.cache, "utf8")).observed_at).toBe(now);
  }, 20000);

  it("ein Fehler beim Helfertausch bewahrt das installierte Skript", () => {
    const p = probe();
    const script = join(p.dir, "statusline-command.sh"); writeFileSync(script, "vorher");
    mkdirSync(join(p.dir, "fable-usage.mjs"));
    expect(spawnSync(process.execPath, [install, script]).status).not.toBe(0);
    expect(readFileSync(script, "utf8")).toBe("vorher");
  });
});
