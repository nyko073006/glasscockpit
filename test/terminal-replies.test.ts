import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "./helpers/files";
import { InputState, stripTerminalReplies } from "../src/core/terminal-replies";

describe("stripTerminalReplies", () => {
  const antworten: [string, string][] = [
    ["Cursor-Report", "\x1b[12;40R"],
    ["Cursor-Report DEC", "\x1b[?12;40R"],
    ["Cursor-Report DEC in Zeile 1 (keine F3-Form)", "\x1b[?1;5R"],
    ["Gerätestatus in Ordnung", "\x1b[0n"],
    ["Geräteattribute primär", "\x1b[?1;2c"],
    ["Geräteattribute sekundär", "\x1b[>0;276;0c"],
    ["Fokus rein", "\x1b[I"],
    ["Fokus raus", "\x1b[O"],
    ["X10-Maus", "\x1b[M" + " !!"],
    ["SGR-Maus gedrückt", "\x1b[<0;10;5M"],
    ["SGR-Maus losgelassen", "\x1b[<0;10;5m"],
    ["Modus-Report", "\x1b[?2004;1$y"],
    ["OSC mit BEL", "\x1b]11;rgb:0000/0000/0000\x07"],
    ["OSC mit ST", "\x1b]11;rgb:0000/0000/0000\x1b\\"],
    ["DCS", "\x1bP1$r0m\x1b\\"],
  ];
  for (const [name, seq] of antworten) {
    it(`entfernt ${name}`, () => {
      expect(stripTerminalReplies(seq)).toBe("");
    });
  }

  const echt: [string, string][] = [
    ["Buchstabe", "a"],
    ["Enter", "\r"],
    ["Rücktaste", "\x7f"],
    ["Ctrl+C", "\x03"],
    ["Pfeil hoch", "\x1b[A"],
    ["Pfeil links", "\x1b[D"],
    ["Application-Pfeil (SS3, kein Fokus)", "\x1bOA"],
    ["Einfügen mit Klammer", "\x1b[200~text\x1b[201~"],
    ["Option+Enter", "\x1b\r"],
    ["Shift+Enter (Ctrl+J)", "\n"],
    ["Option+Pfeil", "\x1bb"],
    ["Shift+F3 (gleiche Form wie Cursor-Report)", "\x1b[1;2R"],
    ["einzelnes ESC", "\x1b"],
  ];
  for (const [name, seq] of echt) {
    it(`lässt ${name} stehen`, () => {
      expect(stripTerminalReplies(seq)).toBe(seq);
    });
  }

  it("trennt Antwort und Tippen im selben Block", () => {
    expect(stripTerminalReplies("\x1b[I" + "x")).toBe("x");
    expect(stripTerminalReplies("a\x1b[12;40Rb\x1b[<0;1;1Mc")).toBe("abc");
    expect(stripTerminalReplies("\x1b[O\x1b]10;rgb:ffff/ffff/ffff\x07\x1b[?1;2c")).toBe("");
  });

  it("lässt eine unvollständige Antwort als echte Eingabe stehen", () => {
    expect(stripTerminalReplies("\x1b]11;rgb:00")).toBe("\x1b]11;rgb:00");
    expect(stripTerminalReplies("\x1b[M !")).toBe("\x1b[M !");
  });
});

describe("InputState", () => {
  it("ist neu sauber", () => {
    expect(new InputState().clean()).toBe(true);
  });

  it("gibt Fokustest erst nach dem neunten Backspace frei", () => {
    const s = new InputState();
    for (const zeichen of "Fokustest") s.userInput(zeichen);
    for (let i = 0; i < 8; i++) s.userInput("\x7f");
    expect(s.clean()).toBe(false);
    expect(s.userInput("\x7f")).toBe(true);
    expect(s.clean()).toBe(true);
  });

  it("bleibt nach Pfeil links trotz passender Zahl von Backspaces gesperrt", () => {
    const s = new InputState();
    s.userInput("ab");
    s.userInput("\x1b[D");
    s.userInput("\x7f\x7f");
    expect(s.clean()).toBe(false);
  });

  it("bleibt nach pluginInsert trotz Backspaces gesperrt", () => {
    const s = new InputState();
    s.pluginInsert();
    s.userInput("\x7f\x7f");
    expect(s.clean()).toBe(false);
  });

  it("verrechnet Text und Backspaces aus zwei Blöcken", () => {
    const s = new InputState();
    s.userInput("ab");
    s.userInput("\x7f\x7f");
    expect(s.clean()).toBe(true);
  });

  it("verarbeitet Text und Backspaces im selben Block der Reihe nach", () => {
    const s = new InputState();
    s.userInput("ab\x7f\x7f");
    expect(s.clean()).toBe(true);
    s.userInput("\ba");
    expect(s.clean()).toBe(false);
    s.userInput("\b");
    expect(s.clean()).toBe(true);
  });

  it("zählt bei 👍🏽 beide Unicode-Codepoints", () => {
    const s = new InputState();
    s.userInput("👍🏽");
    s.userInput("\x7f");
    expect(s.clean()).toBe(false);
    s.userInput("\x7f");
    expect(s.clean()).toBe(true);
  });

  it("bleibt bei Backspace auf leerer Zeile sauber", () => {
    const s = new InputState();
    s.userInput("\x7f");
    expect(s.clean()).toBe(true);
  });

  it.each(["\t", "\x17", "\n", "\x1b\r", "\x1b[3~", "\x1b[200~a\x1b[201~", "\u009b"])(
    "sperrt nach %j im Mischblock auch bei weiteren Eingaben bis Enter", taste => {
      const s = new InputState();
      s.userInput("a" + taste + "\x7f".repeat(20));
      s.userInput("b\b");
      expect(s.clean()).toBe(false);
      s.userInput("a\t\r");
      expect(s.clean()).toBe(true);
    },
  );

  it("wird durch Tippen schmutzig und durch Enter wieder sauber", () => {
    const s = new InputState();
    expect(s.userInput("a")).toBe(true);
    expect(s.clean()).toBe(false);
    expect(s.userInput("\r")).toBe(true);
    expect(s.clean()).toBe(true);
  });

  it.each([["Esc", "\x1b"], ["Shift+Tab", "\x1b[Z"]])(
    "%s zählt als Eingabe und lässt sowohl eine leere Zeile als auch einen Entwurf stehen", (_, taste) => {
      const s = new InputState();
      expect(s.userInput(taste)).toBe(true);
      expect(s.clean()).toBe(true);
      s.userInput("Entwurf");
      expect(s.userInput(taste)).toBe(true);
      expect(s.clean()).toBe(false);
    },
  );

  it("gibt den Entwurf nach Esc, 0, i und fünf Backspaces im Vim-Modus nicht frei", () => {
    const s = new InputState();
    for (const z of "abc") s.userInput(z);
    s.userInput("\x1b");
    s.userInput("0");
    s.userInput("i");
    for (let i = 0; i < 5; i++) s.userInput("\x7f");
    expect(s.clean()).toBe(false);
  });

  it("bleibt bei Esc auf leerer Zeile sauber", () => {
    const s = new InputState();
    s.userInput("a");
    s.userInput("\x7f");
    expect(s.clean()).toBe(true);
    expect(s.userInput("\x1b")).toBe(true);
    expect(s.clean()).toBe(true);
  });

  it("beschreibt einzelnes Strg+C auch bei der automatischen Übergabe als saubere Eingabe", () => {
    const doc = readFileSync(join(ROOT, "docs/module.md"), "utf8");
    const section = doc.split("## Automatische Übergabe")[1]?.split("\n## ")[0];
    expect(section).toContain("Ein einzelnes Strg+C leert die Eingabe und markiert sie als sauber.");
  });

  it("wertet einzelnes Strg+C nach dem Filtern der Terminalantworten als Leeren", () => {
    const s = new InputState();
    s.userInput("Entwurf");
    expect(s.userInput("\x03")).toBe(true);
    expect(s.clean()).toBe(true);
    s.pluginInsert();
    s.userInput("\x1b[I\x03\x1b[O");
    expect(s.clean()).toBe(true);
  });

  it.each(["\x1b[A", "\x1b[B", "\x1b[C", "\x1b[D", "a\x1b", "a\x1b[Z", "a\x03"])(
    "behandelt Pfeile und gemischte Eingaben weiterhin als Entwurf (%j)", data => {
      const s = new InputState();
      expect(s.userInput(data)).toBe(true);
      expect(s.clean()).toBe(false);
    },
  );

  it("ignoriert reine Terminal-Antworten in beiden Zuständen", () => {
    const s = new InputState();
    expect(s.userInput("\x1b[I")).toBe(false);
    expect(s.clean()).toBe(true);
    s.userInput("a");
    expect(s.userInput("\x1b[I")).toBe(false);
    expect(s.userInput("\x1b[12;40R")).toBe(false);
    expect(s.clean()).toBe(false);
  });

  it("folgt Einfügen und Senden des Plugins", () => {
    const s = new InputState();
    s.pluginInsert();
    expect(s.clean()).toBe(false);
    s.pluginSend();
    expect(s.clean()).toBe(true);
  });

  it("gilt nach Text mit Enter am Ende als sauber", () => {
    const s = new InputState();
    expect(s.userInput("abc\r")).toBe(true);
    expect(s.clean()).toBe(true);
  });

  it("wertet einen Zeilenumbruch in der Eingabe nicht als Absenden", () => {
    const s = new InputState();
    s.userInput("\x1b\r");
    expect(s.clean()).toBe(false);
    const t = new InputState();
    t.userInput("abc\n");
    expect(t.clean()).toBe(false);
    const u = new InputState();
    u.userInput("abc\x1b\r");
    expect(u.clean()).toBe(false);
  });

  it("bewertet nur die echte Eingabe, nicht eine nachlaufende Antwort", () => {
    const s = new InputState();
    s.userInput("abc\r\x1b[O");
    expect(s.clean()).toBe(true);
    const t = new InputState();
    t.userInput("abc\x1b\x1b[I\r");
    expect(t.clean()).toBe(false);
  });

  it("bleibt nach einer eingefügten Zeile mit Umbruch schmutzig", () => {
    const s = new InputState();
    s.userInput("\x1b[200~a\nb\x1b[201~");
    expect(s.clean()).toBe(false);
  });
});
