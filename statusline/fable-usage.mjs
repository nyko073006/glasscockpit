import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function windowOf(row, nowSec) {
  const percent = row?.utilization;
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) return null;
  const iso = row.resets_at;
  if (typeof iso !== "string" ||
      !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(iso)) return null;
  const reset = Math.floor(Date.parse(iso) / 1000);
  if (!Number.isFinite(reset)) return null;
  // Date.parse normalisiert z.B. einen 31. Februar still in den März.
  const day = iso.slice(0, 10);
  if (new Date(day + "T00:00:00Z").toISOString().slice(0, 10) !== day) return null;
  return reset > nowSec ? { used_percentage: percent, resets_at: reset } : null;
}

export function parseUsageResponse(event, requestId, nowSec) {
  const reply = event?.response;
  if (event?.type !== "control_response" || reply?.subtype !== "success" || reply.request_id !== requestId) return null;
  const data = reply.response;
  const limits = data?.rate_limits;
  if (data?.rate_limits_available !== true || !limits || typeof limits !== "object" || Array.isArray(limits)) return null;
  const rows = Array.isArray(limits.model_scoped) ? limits.model_scoped.filter(row => row?.display_name === "Fable") : [];
  const windows = rows.map(row => windowOf(row, nowSec));
  const first = windows[0];
  const consistent = first && windows.every(w => w?.used_percentage === first.used_percentage && w.resets_at === first.resets_at);
  const snapshot = { observed_at: nowSec, fable: consistent ? first : null };
  const five = windowOf(limits.five_hour, nowSec);
  if (five || limits.five_hour === null) snapshot.five_hour = five;
  return snapshot;
}

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const requestId = "glasscockpit-fable";

function writeAtomic(file, content) {
  const tmp = file + ".tmp";
  try {
    writeFileSync(tmp, content, { mode: 0o600, flag: "wx" });
    renameSync(tmp, file);
  } finally {
    rmSync(tmp, { force: true });
  }
}

function cleanOld(dir, now) {
  for (const name of readdirSync(dir)) {
    const [id, kind, suffix, extra] = name.split(".");
    if (!uuid.test(id) || !["attempt", "json"].includes(kind) || (suffix && suffix !== "tmp") || extra) continue;
    const file = join(dir, name);
    // Aufruf unter der Profilsperre: ein übrig gebliebenes Tempfile gehört einem beendeten Schreiber.
    if (suffix === "tmp" || statSync(file).mtimeMs / 1000 < now - 86400) rmSync(file, { force: true });
  }
}

// Der Aufrufer hält die Betriebssystemsperre für diesen Profilordner bis zum Prozessende.
function refresh(dir, sid, now) {
  if (!uuid.test(sid) || !Number.isSafeInteger(now) || now <= 0) return;
  const attempt = join(dir, sid + ".attempt");
  let previous = 0;
  try { previous = Number(readFileSync(attempt, "utf8")); } catch (e) { if (e.code !== "ENOENT") throw e; }
  if (previous > 0 && Math.abs(now - previous) < 300) return;
  cleanOld(dir, now);
  writeAtomic(attempt, now + "\n");
  const deadline = Date.now() + 12000;
  function cli(args, input = "") {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return null;
    const result = spawnSync("claude", args, { input, encoding: "utf8", stdio: ["pipe", "pipe", "ignore"],
      timeout: remaining, killSignal: "SIGKILL", maxBuffer: 1024 * 1024 });
    return result.error ? null : result;
  }

  const file = join(dir, sid + ".json");
  const status = cli(["auth", "status", "--json"]);
  if (!status || ![0, 1].includes(status.status)) return;
  const auth = JSON.parse(status.stdout);
  if (auth?.loggedIn === false) {
    rmSync(file, { force: true });
    return;
  }
  if (status.status !== 0 || auth?.loggedIn !== true) return;
  if (!["claude.ai", "oauth_token"].includes(auth.authMethod) || auth.apiProvider !== "firstParty") {
    rmSync(file, { force: true });
    return;
  }
  const input = JSON.stringify({ type: "control_request", request_id: requestId,
    request: { subtype: "get_usage", skip_behaviors: true } });
  const output = cli(["-p", "--safe-mode", "--no-session-persistence", "--input-format", "stream-json",
    "--output-format", "stream-json", "--verbose"], input + "\n");
  if (output?.status !== 0) return;
  for (const line of output.stdout.trim().split("\n")) {
    if (!line.trim()) continue;
    const snapshot = parseUsageResponse(JSON.parse(line), requestId, now);
    if (snapshot) {
      writeAtomic(file, JSON.stringify(snapshot) + "\n");
      return;
    }
  }
}

if (import.meta.main) {
  try { refresh(process.argv[2], process.argv[3], Number(process.argv[4])); }
  catch { process.exitCode = 1; } // Weder die CLI-Antwort noch Kontodaten protokollieren.
}
