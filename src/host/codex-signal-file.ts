import { closeSync, constants, mkdtempSync, openSync, readSync, realpathSync, rmdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { CODEX_SIGNAL_CWD, CODEX_SIGNAL_PATH, CodexSignalStream, type CodexSignal } from "../core/codex-signal";

const READ_BYTES = 8192;
const MAX_LINE_BYTES = 128;

/** Eine Datei je Prozess, auch wenn mehrere PTYs denselben Arbeitsordner haben. */
export class CodexSignalFile {
  private readonly buffer = Buffer.alloc(READ_BYTES);
  private fragment = "";
  private skipFragment = false;
  private readonly stream = new CodexSignalStream();
  private closed = false;

  private readonly dir: string;
  private readonly fd: number;
  readonly env: Record<string, string>;

  private constructor(dir: string, fd: number, env: Record<string, string>) {
    this.dir = dir;
    this.fd = fd;
    this.env = env;
  }

  static create(pluginDir: string, cwd: string): CodexSignalFile | null {
    let dir: string | undefined;
    try {
      const expectedCwd = realpathSync(cwd);
      dir = mkdtempSync(join(realpathSync(pluginDir), ".codex-signal-"));
      const path = join(dir, "events");
      const fd = openSync(path, constants.O_RDONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
      return new CodexSignalFile(dir, fd, { [CODEX_SIGNAL_PATH]: path, [CODEX_SIGNAL_CWD]: expectedCwd });
    } catch {
      if (dir !== undefined) removeDir(dir);
      return null;
    }
  }

  read(): CodexSignal[] {
    if (this.closed) return [];
    let length: number;
    try {
      length = readSync(this.fd, this.buffer, 0, this.buffer.length, null);
    } catch {
      return [];
    }
    if (length === 0) return [];
    // Die Signalzeilen bestehen nur aus ASCII. Ein partieller Schreibvorgang wird beim nächsten Poll ergänzt.
    const lines = (this.fragment + this.buffer.toString("utf8", 0, length)).split("\n");
    this.fragment = lines.pop() ?? "";
    if (this.skipFragment && lines.length > 0) {
      lines.shift();
      this.skipFragment = false;
    }
    if (this.fragment.length > MAX_LINE_BYTES) {
      this.fragment = "";
      this.skipFragment = true;
    }
    const signals: CodexSignal[] = [];
    for (const line of lines) {
      if (line.length > MAX_LINE_BYTES) continue;
      const signal = this.stream.read(line);
      if (signal) signals.push(signal);
    }
    return signals;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try { closeSync(this.fd); } catch { /* Bereits geschlossen. */ }
    removeDir(this.dir);
  }
}

function removeDir(dir: string): void {
  try { unlinkSync(join(dir, "events")); } catch { /* Bereits entfernt. */ }
  try { rmdirSync(dir); } catch { /* Fremde Einträge bleiben stehen. */ }
}
