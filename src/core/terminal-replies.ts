/**
 * Terminal-Antworten aus dem xterm-Eingabestrom (onData) entfernen. xterm schickt dort neben Tasten und Einfügen auch
 * Antworten auf Anfragen des Programms (Cursor-Report, Geräteattribute, Modus- und Farbantworten) sowie Fokus- und
 * Mausmeldungen. Erkannt werden nur diese Klassen, jeweils verankert am ESC; alles andere bleibt stehen und zählt als
 * echte Eingabe (im Zweifel lieber "getippt" als "leer").
 */
// Steuerzeichen nur über Konstanten in die Muster (Portal-Lint `no-control-regex` verbietet sie im Regex-Literal).
const ESC = String.fromCharCode(0x1b);
const BEL = String.fromCharCode(0x07);
const ST = `${ESC}\\\\`;

function muster(rest: string): RegExp {
  return new RegExp(`^${ESC}${rest}`, "u");
}

const REPLY_PATTERNS: RegExp[] = [
  // Cursor-Report (CPR). `ESC[1;2R` bis `ESC[1;8R` ist zugleich Shift/Alt/Ctrl+F3 und bleibt echte Eingabe.
  muster("\\[(?!1;[2-8]R)\\d+;\\d+R"),
  // Cursor-Report DEC-Form (DECXCPR), keine Verwechslung mit F3.
  muster("\\[\\?\\d+;\\d+R"),
  // Gerätestatus „in Ordnung“ (Antwort auf `CSI 5 n`).
  muster("\\[0n"),
  // Geräteattribute primär, sekundär, tertiär.
  muster("\\[[?>=][\\d;]*c"),
  // Fokus rein/raus.
  muster("\\[[IO]"),
  // SGR-Maus.
  muster("\\[<\\d+;\\d+;\\d+[Mm]"),
  // X10-Maus: drei Zeichen nach `ESC[M` (mit UTF-8-Koordinaten je ein JS-Zeichen).
  muster("\\[M[\\s\\S]{3}"),
  // Modus-Report (DECRPM).
  muster("\\[\\??\\d+;\\d+\\$y"),
  // OSC, Ende BEL oder ST.
  muster(`\\][^${BEL}${ESC}]*(?:${BEL}|${ST})`),
  // DCS, Ende ST.
  muster(`P[^${BEL}${ESC}]*${ST}`),
];

function replyLength(rest: string): number {
  for (const regel of REPLY_PATTERNS) {
    const treffer = regel.exec(rest);
    if (treffer) return treffer[0].length;
  }
  return 0;
}

/** Entfernt alle Terminal-Antworten; der Rest ist, was der Mensch getippt oder eingefügt hat. */
export function stripTerminalReplies(data: string): string {
  let ergebnis = "";
  let i = 0;
  while (i < data.length) {
    const esc = data.indexOf("\x1b", i);
    if (esc < 0) {
      ergebnis += data.slice(i);
      break;
    }
    ergebnis += data.slice(i, esc);
    const laenge = replyLength(data.slice(esc));
    if (laenge > 0) {
      i = esc + laenge;
    } else {
      ergebnis += "\x1b";
      i = esc + 1;
    }
  }
  return ergebnis;
}

const DRUCKBAR = /[\p{L}\p{M}\p{N}\p{P}\p{S}\p{Zs}]/u;

/**
 * Enter und einzelnes Strg+C leeren die Zeile. `ESC \r` und Shift+Enter `\n` sind Zeilenumbrüche.
 */
export class InputState {
  // null bedeutet unbekannte Zeilenlänge. Backspace darf dann keinen Entwurf freigeben.
  private zaehler: number | null = 0;

  /** Meldet einen Block aus xterm onData; true, wenn nach dem Entfernen der Antworten etwas Echtes übrig blieb. */
  userInput(data: string): boolean {
    const echt = stripTerminalReplies(data);
    if (echt.length === 0) return false;
    // Nach Esc können im Vim-Modus Befehle folgen. Die Länge eines Entwurfs ist dann unbekannt.
    if (echt === ESC) {
      if (this.zaehler !== null && this.zaehler > 0) this.zaehler = null;
      return true;
    }
    if (echt === "\x1b[Z") return true;
    if (echt === "\x03" || (echt.endsWith("\r") && !echt.endsWith("\x1b\r"))) {
      this.zaehler = 0;
    } else if (this.zaehler !== null) {
      for (const zeichen of echt) {
        if (zeichen === "\x7f" || zeichen === "\b") {
          this.zaehler = Math.max(0, this.zaehler - 1);
        } else if (DRUCKBAR.test(zeichen)) {
          this.zaehler++;
        } else {
          this.zaehler = null;
          break;
        }
      }
    }
    return true;
  }

  /** Das Plugin hat Text in die Eingabe geschrieben, ohne abzusenden. */
  pluginInsert(): void {
    this.zaehler = null;
  }

  /** Das Plugin hat abgesendet. */
  pluginSend(): void {
    this.zaehler = 0;
  }

  clean(): boolean {
    return this.zaehler === 0;
  }
}
