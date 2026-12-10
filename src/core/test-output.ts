import { texts } from "./i18n";
import type { Texts } from "./texts/en";
export const SCROLLBACK_TEST_LINES = 200;

const ESC = "\x1b";
const CRLF = "\r\n";
const sgr = (code: number) => `${ESC}[${code}m`;
const RESET = sgr(0);

const FARBEN = [
  "main.testOutput.black",
  "main.testOutput.red",
  "main.testOutput.green",
  "main.testOutput.yellow",
  "main.testOutput.blue",
  "main.testOutput.magenta",
  "main.testOutput.cyan",
  "main.testOutput.white",
] as const;

/**
 * Testausgabe für die xterm-Pane: 16 ANSI-Farben (als Text und als Fläche), Attribute,
 * Umlauttest und nummerierte Zeilen für den Scrollback. Zeilenenden \r\n, weil convertEol aus ist.
 */
export function buildTestOutput(t: Texts = texts("de")): string {
  const zeilen: string[] = [];
  zeilen.push(t["main.testOutput.title"](sgr(1), RESET), "");

  for (const [titel, basis] of [
    [t["main.testOutput.normal"], 30],
    [t["main.testOutput.bright"], 90],
  ] as const) {
    const text = FARBEN.map((name, i) => `${sgr(basis + i)}${t[name]}${RESET}`).join(" ");
    const flaechen = FARBEN.map((_, i) => `${sgr(basis + 10 + i)}    ${RESET}`).join(" ");
    zeilen.push(`${titel} ${text}`, `       ${flaechen}`);
  }

  zeilen.push(
    "",
    t["main.testOutput.attributes"](sgr(1), sgr(4), sgr(7), RESET),
    t["main.testOutput.umlauts"],
    "",
  );

  for (let i = 1; i <= SCROLLBACK_TEST_LINES; i++) {
    zeilen.push(t["main.testOutput.line"](i, SCROLLBACK_TEST_LINES));
  }

  return zeilen.join(CRLF) + CRLF;
}
