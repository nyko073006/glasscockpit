import type { Reason } from "../core/i18n";
import { spawn } from "child_process";
import { LANG_MARK_END, LANG_MARK_START, loginShellScript, parseMarked, parseMarkedPath } from "../core/login-path";

export type LoginShellResult = { ok: true; dirs: string[]; lang: string | null } | { ok: false; reason: Reason };

/**
 * `$SHELL -i -l -c` gibt PATH und LANG zwischen Markern aus. stdin zu, stderr verworfen,
 * nach timeoutMs abgebrochen. Wirft nie, Fehler kommen als ok: false.
 */
export function readLoginShell(shell: string, timeoutMs: number): Promise<LoginShellResult> {
  return new Promise((resolve) => {
    let stdout = "";
    let done = false;
    const finish = (result: LoginShellResult) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      resolve(result);
    };

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(shell, ["-i", "-l", "-c", loginShellScript()], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    } catch (fehler) {
      resolve({ ok: false, reason: () => fehler instanceof Error ? fehler.message : String(fehler) });
      return;
    }
    const timer = window.setTimeout(() => {
      child.kill("SIGKILL");
      finish({ ok: false, reason: (t) => t["main.launcher.timeout"](timeoutMs / 1000) });
    }, timeoutMs);

    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => (stdout += chunk));
    child.on("error", (fehler) => finish({ ok: false, reason: () => fehler.message }));
    child.on("close", () => {
      const dirs = parseMarkedPath(stdout);
      if (dirs === null) {
        finish({ ok: false, reason: (t) => t["main.launcher.noMarkers"] });
        return;
      }
      finish({ ok: true, dirs, lang: parseMarked(stdout, LANG_MARK_START, LANG_MARK_END) || null });
    });
  });
}
