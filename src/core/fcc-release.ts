/**
 * Geprüfte Version von Free Claude Code (FCC). FCC wird nicht gebündelt, sondern separat aus diesem Commit installiert.
 * FCC_COMMIT ist der freigegebene Pin (Lead, 15.12.2026). FCC_ENV_VERIFIED_COMMIT ist der Commit, an dem der Nachbau
 * der Proxy-Umgebung (fcc-env.ts) gegen die echte Python-Funktion `build_claude_proxy_env` geprüft wurde. Bei einem
 * Pin-Wechsel zuerst die Referenzprobe in test/fcc-env.test.ts ausführen, erst danach FCC_ENV_VERIFIED_COMMIT anheben.
 * Sicherheits-Invariante, keine Einstellung.
 */
export const FCC_REPOSITORY = "https://github.com/Alishahryar1/free-claude-code.git";
export const FCC_COMMIT = "276b602ff85522d0fb6560f0db8dd2867fcf0385";
export const FCC_ENV_VERIFIED_COMMIT = "276b602ff85522d0fb6560f0db8dd2867fcf0385";
const source = `git+${FCC_REPOSITORY}@${FCC_COMMIT}`;

/** Argumente für `uv` zur Installation genau des geprüften Commits. */
export function fccInstallArgs(): string[] {
  return ["tool", "install", source];
}

export type FccInstallState = "installed" | "absent" | "conflict" | "unreadable";

/** Nur die beiden vom Launcher tatsächlich gewählten Programme dürfen den Nachweis liefern.
 * uv tool list --show-paths --show-version-specifiers ordnet sie dem vorigen Paket zu. */
export function fccInstallState(
  output: string | null, server: string | null, codex: string | null,
  sameFile: (path: string, entrypoint: string) => boolean,
): FccInstallState {
  if (output === null) return "unreadable";
  let toolDir: string | null | undefined;
  let found = false;
  // Erst eine vollständig lesbare Liste darf einen Deinstallationshinweis auslösen.
  let conflict = false;
  const expected = new Map([["fcc-server", server], ["fcc-codex", codex]]);
  for (const line of output.split(/\r?\n/)) {
    if (!line) continue;
    if (line.startsWith("- ")) {
      const entry = /^- (.+?) \((\/.+)\)$/.exec(line);
      if (!entry || toolDir === undefined) return "unreadable";
      if (!conflict && (entry[1] === "fcc-server" || entry[1] === "fcc-codex")) {
        try {
          conflict = !toolDir || expected.get(entry[1]) !== entry[2] || !sameFile(entry[2], `${toolDir}/bin/${entry[1]}`);
        } catch {
          // Ein fehlender Einstiegspunkt widerlegt den Nachweis. Die Liste selbst kann lesbar sein.
          conflict = true;
        }
        expected.delete(entry[1]);
      }
      continue;
    }
    const header = /^(\S+) v\S+(?: \[required:\s+(.+?)\])? \((\/.+)\)$/.exec(line);
    if (!header) return "unreadable";
    toolDir = header[1] === "free-claude-code" ? header[3] : null;
    if (toolDir) {
      if (found || header[2] !== source) conflict = true;
      found = true;
    }
  }
  if (conflict) return "conflict";
  if (found && !expected.size) return "installed";
  return found || server || codex ? "conflict" : "absent";
}
