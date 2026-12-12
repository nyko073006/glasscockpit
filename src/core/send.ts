import { SEND_ENTER_DELAY_MS } from "./constants";
import { preparePaste } from "./paste";
import { isClaudeLike, type SessionKind } from "./session-model";

export interface SendStep {
  data: string;
  delayMs: number;
}

export type TargetCheck = "ok" | "no-session" | "exited" | "not-claude";

/** Enthält der Text einen Zeilenumbruch (`\r` oder `\n`)? Dann geht er als Paste. */
function isMultiline(text: string): boolean {
  return /[\r\n]/.test(text);
}

/** Text samt Enter an Claude Code. Mehrzeiler als Paste, das Enter folgt nach SEND_ENTER_DELAY_MS. */
export function buildSend(text: string): SendStep[] {
  if (text === "") return [];
  if (isMultiline(text)) {
    return [
      { data: preparePaste(text), delayMs: 0 },
      { data: "\r", delayMs: SEND_ENTER_DELAY_MS },
    ];
  }
  return [{ data: `${text}\r`, delayMs: 0 }];
}

/** Text absenden mit getrenntem Enter: Auch Einzeiler gehen ohne `\r`, das Enter folgt nach SEND_ENTER_DELAY_MS. Grund: Claude Code behandelt lange Einzeiler samt `\r` in einem Stück als Einfügen und schluckt das Enter. */
export function buildSubmit(text: string): SendStep[] {
  if (text === "") return [];
  if (isMultiline(text)) return buildSend(text);
  return [
    { data: text, delayMs: 0 },
    { data: "\r", delayMs: SEND_ENTER_DELAY_MS },
  ];
}

/** Text ohne Enter einfügen (etwa „/name “ zum Weitertippen). */
export function buildInsert(text: string): SendStep[] {
  if (text === "") return [];
  return [{ data: preparePaste(text), delayMs: 0 }];
}

/** Darf hier blind gesendet werden? Eine Shell bekäme „/skill“ als Befehl, das wäre Raten. */
export function checkTarget(t: { sessionId: string | null; kind: SessionKind | null; running: boolean }): TargetCheck {
  if (t.sessionId === null) return "no-session";
  if (!t.running) return "exited";
  if (!isClaudeLike(t.kind)) return "not-claude";
  return "ok";
}
