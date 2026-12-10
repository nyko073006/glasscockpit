export interface CustomCommand {
  name: string;
  commandLine: string;
}

export type SessionProgram =
  | { kind: "claude"; name: string }
  | { kind: "codex"; name: string }
  | ({ kind: "command" } & CustomCommand);

/** Einfache und doppelte Anführungszeichen gruppieren Wörter. Backslashes bleiben Pfadzeichen. */
export function splitCommandLine(line: string): string[] | null {
  if ([...line].some((char) => char !== "\t" && (char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127))) return null;
  const words: string[] = [];
  let word = "";
  let quote: "'" | '"' | null = null;
  let started = false;
  for (const char of line) {
    if (quote !== null) {
      if (char === quote) quote = null;
      else word += char;
    } else if (char === "'" || char === '"') {
      quote = char;
      started = true;
    } else if (/\s/.test(char)) {
      if (started) words.push(word);
      word = "";
      started = false;
    } else {
      word += char;
      started = true;
    }
  }
  if (started) words.push(word);
  return quote === null && words[0]?.trim() ? words : null;
}

export function validCustomCommand(value: unknown): value is CustomCommand {
  if (typeof value !== "object" || value === null) return false;
  const { name, commandLine } = value as Partial<CustomCommand>;
  return typeof name === "string" && name.trim() !== "" && !/[\r\n]/.test(name)
    && !["claude", "codex"].includes(name.trim().toLowerCase())
    && typeof commandLine === "string" && splitCommandLine(commandLine) !== null;
}

export function programChoices(commands: readonly CustomCommand[], codexAvailable: boolean, preferred: string, onlyCustom = false): SessionProgram[] {
  const programs: SessionProgram[] = onlyCustom ? [] : [{ kind: "claude", name: "claude" }];
  if (!onlyCustom && codexAvailable) programs.push({ kind: "codex", name: "codex" });
  programs.push(...commands.map((command) => ({ ...command, kind: "command" as const })));
  const index = programs.findIndex(({ name }) => name === preferred);
  if (index > 0) programs.unshift(...programs.splice(index, 1));
  return programs;
}
