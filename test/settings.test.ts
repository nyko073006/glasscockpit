import { describe, expect, it } from "vitest";
import { texts, type Reason } from "../src/core/i18n";
import { isGerman } from "../scripts/lib/german-literals";
import { applyDependencies, DEFAULT_SETTINGS, dependencyReason, expandHome, invalidMessage, normalizeSetting, parseNumberInput, parseSettings, validateSetting } from "../src/core/settings";
import { COCKPIT_CROPS, DEFAULT_COCKPIT_CROP, DEFAULT_HIDDEN_PROJECT_DIRS, DEFAULT_IDE_BRIDGE, DEFAULT_IDE_DIFF, DEFAULT_TODAY_BRIEFING, DEFAULT_TASKS_ADD_HEADING, DEFAULT_REMINDERS_ENABLED, DEFAULT_REMINDERS_LISTS, DEFAULT_REMINDERS_OVERDUE, DEFAULT_REMINDERS_INTERVAL_MIN, TODAY_DONE_MAX, DEFAULT_AUTO_HANDOFF_TEXT, AUTO_HANDOFF_MIN_GROWTH } from "../src/core/constants";

const de = texts("de"), en = texts("en");
const grund = (r: Reason | null, t = de) => r?.(t) ?? null;

describe("FCC-Einstellungen", () => {
  it("verwendet Port 8082 und startet standardmäßig automatisch", () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ fccPort: 8082, fccAutoServer: true });
    expect(parseSettings({ fccAutoServer: false }).settings.fccAutoServer).toBe(false);
    expect(parseSettings({ fccAutoServer: 1 }).invalid).toContain("fccAutoServer");
  });
  it.each([8082, 1, 65535])("akzeptiert Port %s", port => {
    expect(validateSetting("fccPort", port)).toBeNull();
    expect(parseSettings({ fccPort: port }).settings.fccPort).toBe(port);
  });
  it.each([0, 65536, 8.5, "8082"])("verwirft Port %s auch beim Laden", port => {
    expect(grund(validateSetting("fccPort", port))).toBe("ganze Zahl von 1 bis 65535");
    const result = parseSettings({ fccPort: port });
    expect(result.invalid).toContain("fccPort");
    expect(result.settings.fccPort).toBe(8082);
  });
});

describe("parseSettings", () => {
  it("trimmt Textwerte beim Laden", () => {
    const r = parseSettings({ projectsRoot: "  ~/x  ", soundFile: " /a.aiff " });
    expect(r.settings.projectsRoot).toBe("~/x");
    expect(r.settings.soundFile).toBe("/a.aiff");
    expect(r.invalid).toEqual([]);
  });
  it("fehlend ergibt Vorgaben", () => {
    expect(parseSettings(undefined)).toEqual({ settings: DEFAULT_SETTINGS, invalid: [] });
  });
  it("kein Objekt ergibt Vorgaben mit settings als ungültig", () => {
    for (const raw of [[], "x", 5, null]) {
      expect(parseSettings(raw)).toEqual({ settings: DEFAULT_SETTINGS, invalid: ["settings"] });
    }
  });
  it("ungültige Felder fallen einzeln auf die Vorgabe", () => {
    const r = parseSettings({ maxSessions: "0", alertGapMs: 1.5, alertSound: "ja", projectsRoot: 5 });
    expect(r.settings).toEqual({ ...DEFAULT_SETTINGS, language: "de" });
    expect([...r.invalid].sort()).toEqual(["alertGapMs", "alertSound", "maxSessions", "projectsRoot"]);
  });
  it("gültige Werte bleiben", () => {
    const r = parseSettings({ maxSessions: 3, alertSound: false });
    expect(r.settings).toEqual({ ...DEFAULT_SETTINGS, language: "de", maxSessions: 3, alertSound: false });
    expect(r.invalid).toEqual([]);
  });
  it("ganze Zahlen außerhalb der Grenzen werden beim Laden geklemmt, nicht verworfen", () => {
    const hoch = parseSettings({ maxSessions: 51, alertGapMs: 60001, fontSize: 99, scrollback: 10 ** 9 });
    expect(hoch.invalid).toEqual([]);
    expect(hoch.settings).toEqual({ ...DEFAULT_SETTINGS, language: "de", maxSessions: 50, alertGapMs: 60000, fontSize: 32, scrollback: 100000 });
    const tief = parseSettings({ maxSessions: 0, alertGapMs: -5, fontSize: 7, scrollback: 499 });
    expect(tief.invalid).toEqual([]);
    expect(tief.settings).toEqual({ ...DEFAULT_SETTINGS, language: "de", maxSessions: 1, alertGapMs: 0, fontSize: 8, scrollback: 500 });
  });
  it("die Grenzen selbst bleiben unverändert", () => {
    const r = parseSettings({ maxSessions: 50, alertGapMs: 0, fontSize: 8, scrollback: 100000 });
    expect(r.invalid).toEqual([]);
    expect(r.settings).toEqual({ ...DEFAULT_SETTINGS, language: "de", maxSessions: 50, alertGapMs: 0, fontSize: 8, scrollback: 100000 });
  });
  it("falscher Typ bei Zahlen bleibt ungültig: Vorgabe und gemeldet", () => {
    const r = parseSettings({ maxSessions: "5", alertGapMs: 1.5, fontSize: NaN, scrollback: null, skillButtons: Infinity });
    expect(r.settings).toEqual({ ...DEFAULT_SETTINGS, language: "de" });
    expect([...r.invalid].sort()).toEqual(["alertGapMs", "fontSize", "maxSessions", "scrollback", "skillButtons"]);
  });
  it("unbekannte Felder werden ignoriert und nicht gemeldet", () => {
    const r = parseSettings({ foo: 1, maxSessions: 4 });
    expect(r.invalid).toEqual([]);
    expect(r.settings).toEqual({ ...DEFAULT_SETTINGS, language: "de", maxSessions: 4 });
    expect("foo" in r.settings).toBe(false);
  });
});

describe("fixedPrompt (Abend 19f)", () => {
  it("Vorgabe aus, an bleibt an, Unsinn fällt auf die Vorgabe", () => {
    expect(DEFAULT_SETTINGS.fixedPrompt).toBe(false);
    expect(parseSettings({ fixedPrompt: true }).settings.fixedPrompt).toBe(true);
    const kaputt = parseSettings({ fixedPrompt: "ja" });
    expect(kaputt.settings.fixedPrompt).toBe(false);
    expect(kaputt.invalid).toContain("fixedPrompt");
  });
});

describe("Weich scrollen (Nachtrag 43f)", () => {
  it("Vorgaben: an, 1, 3", () => {
    expect(DEFAULT_SETTINGS.smoothScroll).toBe(true);
    expect(DEFAULT_SETTINGS.scrollSpeed).toBe(1);
    expect(DEFAULT_SETTINGS.scrollMaxPerFrame).toBe(3);
  });
  it("scrollSpeed: Dezimalzahl im Bereich gilt, darunter nicht", () => {
    expect(grund(validateSetting("scrollSpeed", 2.5))).toBeNull();
    expect(grund(validateSetting("scrollSpeed", 0.05))).toBe("Zahl von 0.1 bis 5");
  });
  it("scrollMaxPerFrame: nur ganze Zahlen von 1 bis 20", () => {
    expect(grund(validateSetting("scrollMaxPerFrame", 2.5))).toBe("ganze Zahl von 1 bis 20");
    expect(grund(validateSetting("scrollMaxPerFrame", 21))).toBe("ganze Zahl von 1 bis 20");
    expect(grund(validateSetting("scrollMaxPerFrame", 20))).toBeNull();
  });
  it("Laden klemmt auf die Grenzen, auch Dezimalwerte", () => {
    expect(parseSettings({ scrollSpeed: 9 }).settings.scrollSpeed).toBe(5);
    expect(parseSettings({ scrollSpeed: 0 }).settings.scrollSpeed).toBe(0.1);
    expect(parseSettings({ scrollSpeed: 0.05 }).settings.scrollSpeed).toBe(0.1);
    expect(parseSettings({ scrollMaxPerFrame: 50 }).settings.scrollMaxPerFrame).toBe(20);
  });
  it("smoothScroll: Unsinn fällt auf die Vorgabe", () => {
    const kaputt = parseSettings({ smoothScroll: "ja" });
    expect(kaputt.settings.smoothScroll).toBe(true);
    expect(kaputt.invalid).toContain("smoothScroll");
  });
});

describe("skipPermissions (Abend 20)", () => {
  it("Vorgabe aus, an bleibt an, fehlender Schlüssel in geladenen Daten ist aus", () => {
    expect(DEFAULT_SETTINGS.skipPermissions).toBe(false);
    expect(parseSettings({ skipPermissions: true }).settings.skipPermissions).toBe(true);
    expect(parseSettings({ fontSize: 14 }).settings.skipPermissions).toBe(false);
    expect(parseSettings(undefined).settings.skipPermissions).toBe(false);
  });
  it("Unsinn fällt auf aus und wird gemeldet", () => {
    const kaputt = parseSettings({ skipPermissions: "ja" });
    expect(kaputt.settings.skipPermissions).toBe(false);
    expect(kaputt.invalid).toContain("skipPermissions");
  });
});

describe("validateSetting", () => {
  it("nennt den Grund oder null", () => {
    expect(grund(validateSetting("maxSessions", 0))).toBe("ganze Zahl von 1 bis 50");
    expect(grund(validateSetting("maxSessions", "3"))).toBe("ganze Zahl von 1 bis 50");
    expect(grund(validateSetting("maxSessions", 3))).toBeNull();
    expect(grund(validateSetting("alertGapMs", -1))).toBe("ganze Zahl von 0 bis 60000");
    expect(grund(validateSetting("alertGapMs", 0))).toBeNull();
    expect(grund(validateSetting("projectsRoot", " "))).toBeNull();
    expect(grund(validateSetting("soundFile", 5))).toBe("darf nicht leer sein");
    expect(grund(validateSetting("soundFile", "/a.aiff"))).toBeNull();
    expect(grund(validateSetting("markTab", "an"))).toBe("muss an oder aus sein");
    expect(grund(validateSetting("notifyOnDone", true))).toBeNull();
  });
});

describe("expandHome", () => {
  it("ersetzt Tilde", () => {
    expect(expandHome("~/x", "/h")).toBe("/h/x");
    expect(expandHome("~", "/h")).toBe("/h");
    expect(expandHome("/a", "/h")).toBe("/a");
    expect(expandHome("~x/y", "/h")).toBe("~x/y");
  });
  it("win32: ~\\x und ~/x werden zu Backslash-Pfaden unter Home", () => {
    expect(expandHome("~\\Dev", "C:\\Users\\x", "win32")).toBe("C:\\Users\\x\\Dev");
    expect(expandHome("~/Dev", "C:\\Users\\x", "win32")).toBe("C:\\Users\\x\\Dev");
    expect(expandHome("~", "C:\\Users\\x", "win32")).toBe("C:\\Users\\x");
    expect(expandHome("D:\\a", "C:\\Users\\x", "win32")).toBe("D:\\a");
  });
  it("darwin mit und ohne Angabe: Backslash nach ~ zählt nicht", () => {
    expect(expandHome("~\\Dev", "/h")).toBe("~\\Dev");
    expect(expandHome("~/Dev", "/h", "darwin")).toBe("/h/Dev");
  });
});

describe("parseNumberInput", () => {
  it("leer und nur Leerzeichen ergeben NaN, nicht 0", () => {
    expect(parseNumberInput("")).toBeNaN();
    expect(parseNumberInput("  ")).toBeNaN();
  });
  it("Zahlen werden getrimmt gelesen", () => {
    expect(parseNumberInput(" 12 ")).toBe(12);
    expect(parseNumberInput("1.5")).toBe(1.5);
  });
  it("Text ergibt NaN", () => {
    expect(parseNumberInput("abc")).toBeNaN();
  });
  it("NaN wird von der Prüfung mit Grund abgelehnt, auch bei alertGapMs", () => {
    expect(grund(validateSetting("alertGapMs", parseNumberInput("")))).not.toBeNull();
    expect(grund(validateSetting("maxSessions", parseNumberInput("abc")))).not.toBeNull();
  });
});

describe("Dashboard-Einstellungen", () => {
  it("Vorgaben", () => {
    expect(DEFAULT_SETTINGS.briefingsDir).toBe("");
    expect(DEFAULT_SETTINGS.pullIntervalMin).toBe(5);
    expect(DEFAULT_SETTINGS.continuePrompt).toContain("{ordner}/");
  });
  it("alte data.json ohne die Felder lädt mit Vorgaben", () => {
    const r = parseSettings({ maxSessions: 4, projectsRoot: "~/x" });
    expect(r.invalid).toEqual([]);
    expect(r.settings.briefingsDir).toBe("");
    expect(r.settings.pullIntervalMin).toBe(5);
    expect(r.settings.continuePrompt).toBe(DEFAULT_SETTINGS.continuePrompt);
  });
  it("briefingsDir: nicht leer, kein .., Schrägstriche normalisiert", () => {
    expect(grund(validateSetting("briefingsDir", ""))).toBeNull();
    expect(grund(validateSetting("briefingsDir", " / "))).toBeNull();
    expect(grund(validateSetting("briefingsDir", "../x"))).toBe("darf kein .. enthalten");
    expect(grund(validateSetting("briefingsDir", "a/../b"))).toBe("darf kein .. enthalten");
    expect(grund(validateSetting("briefingsDir", "a..b"))).toBeNull();
    expect(grund(validateSetting("briefingsDir", "Briefings"))).toBeNull();
    expect(normalizeSetting("briefingsDir", "/Briefings/")).toBe("Briefings");
    expect(normalizeSetting("briefingsDir", "  //a/b//  ")).toBe("a/b");
    expect(parseSettings({ briefingsDir: "/B/" }).settings.briefingsDir).toBe("B");
    expect(parseSettings({ briefingsDir: "../B" }).invalid).toEqual(["briefingsDir"]);
  });
  it("pullIntervalMin: ganze Zahl 0 bis 1440", () => {
    expect(grund(validateSetting("pullIntervalMin", 0))).toBeNull();
    expect(grund(validateSetting("pullIntervalMin", 1440))).toBeNull();
    expect(grund(validateSetting("pullIntervalMin", 1441))).toBe("ganze Zahl von 0 bis 1440");
    expect(grund(validateSetting("pullIntervalMin", -1))).toBe("ganze Zahl von 0 bis 1440");
    expect(grund(validateSetting("pullIntervalMin", 2.5))).toBe("ganze Zahl von 0 bis 1440");
  });
  it("cloudRetryWaitSec: ganze Zahl von 0 bis 300, gespeicherte Werte werden geklemmt", () => {
    for (const wert of [0, 300]) {
      expect(grund(validateSetting("cloudRetryWaitSec", wert))).toBeNull();
      expect(parseSettings({ cloudRetryWaitSec: wert }).settings.cloudRetryWaitSec).toBe(wert);
    }
    for (const [wert, grenze] of [[301, 300], [-1, 0]]) {
      expect(grund(validateSetting("cloudRetryWaitSec", wert))).toBe("ganze Zahl von 0 bis 300");
      const geladen = parseSettings({ cloudRetryWaitSec: wert });
      expect(geladen.invalid).toEqual([]);
      expect(geladen.settings.cloudRetryWaitSec).toBe(grenze);
    }
    expect(grund(validateSetting("cloudRetryWaitSec", 2.5))).toBe("ganze Zahl von 0 bis 300");
  });
  it("continuePrompt: nicht leer", () => {
    expect(grund(validateSetting("continuePrompt", "  "))).toBe("darf nicht leer sein");
    expect(grund(validateSetting("continuePrompt", "Hallo {ordner}"))).toBeNull();
  });
});

describe("Tasks-Einstellungen (Abend 10)", () => {
  it("Vorgaben", () => {
    expect(DEFAULT_SETTINGS.tasksFile).toBe("Cockpit Tasks.md");
    expect(DEFAULT_SETTINGS.skillButtons).toBe(12);
  });
  it("alte data.json ohne die Felder lädt mit Vorgaben", () => {
    const r = parseSettings({ maxSessions: 4 });
    expect(r.invalid).toEqual([]);
    expect(r.settings.tasksFile).toBe("Cockpit Tasks.md");
    expect(r.settings.skillButtons).toBe(12);
  });
  it("tasksFile: nicht leer, kein .., endet auf .md, Schrägstriche normalisiert", () => {
    expect(grund(validateSetting("tasksFile", ""))).toBe("darf nicht leer sein");
    expect(grund(validateSetting("tasksFile", " / "))).toBe("darf nicht leer sein");
    expect(grund(validateSetting("tasksFile", "../x.md"))).toBe("darf kein .. enthalten");
    expect(grund(validateSetting("tasksFile", "a/../b.md"))).toBe("darf kein .. enthalten");
    expect(grund(validateSetting("tasksFile", "Aufgaben.txt"))).toBe("muss auf .md enden");
    expect(grund(validateSetting("tasksFile", "Ordner/"))).toBe("muss auf .md enden");
    expect(grund(validateSetting("tasksFile", "a..b.md"))).toBeNull();
    expect(grund(validateSetting("tasksFile", "Ordner/Tasks.md"))).toBeNull();
    expect(grund(validateSetting("tasksFile", 5))).toBe("darf nicht leer sein");
    expect(normalizeSetting("tasksFile", " /Ordner/Tasks.md ")).toBe("Ordner/Tasks.md");
    expect(parseSettings({ tasksFile: "/T.md" }).settings.tasksFile).toBe("T.md");
    expect(parseSettings({ tasksFile: "T.txt" }).invalid).toEqual(["tasksFile"]);
  });
  it("skillButtons: ganze Zahl 1 bis 30", () => {
    expect(grund(validateSetting("skillButtons", 1))).toBeNull();
    expect(grund(validateSetting("skillButtons", 30))).toBeNull();
    expect(grund(validateSetting("skillButtons", 0))).toBe("ganze Zahl von 1 bis 30");
    expect(grund(validateSetting("skillButtons", 31))).toBe("ganze Zahl von 1 bis 30");
    expect(grund(validateSetting("skillButtons", 2.5))).toBe("ganze Zahl von 1 bis 30");
    expect(grund(validateSetting("skillButtons", NaN))).toBe("ganze Zahl von 1 bis 30");
  });
});

describe("Terminal-Einstellungen (Abend 11)", () => {
  it("Vorgaben sind die bisherigen Werte", () => {
    expect(DEFAULT_SETTINGS.resumeConversations).toBe(true);
    expect(DEFAULT_SETTINGS.fontSize).toBe(13);
    expect(DEFAULT_SETTINGS.scrollback).toBe(5000);
  });
  it("alte data.json ohne die Felder lädt mit Vorgaben", () => {
    const r = parseSettings({ maxSessions: 4 });
    expect(r.invalid).toEqual([]);
    expect(r.settings.resumeConversations).toBe(true);
    expect(r.settings.fontSize).toBe(13);
    expect(r.settings.scrollback).toBe(5000);
  });
  it("gültige Werte werden gelesen", () => {
    const r = parseSettings({ resumeConversations: false, fontSize: 16, scrollback: 20000 });
    expect(r.invalid).toEqual([]);
    expect(r.settings).toMatchObject({ resumeConversations: false, fontSize: 16, scrollback: 20000 });
  });
  it("resumeConversations: nur an oder aus", () => {
    expect(parseSettings({ resumeConversations: "nein" }).invalid).toEqual(["resumeConversations"]);
    expect(grund(validateSetting("resumeConversations", 1))).toBe("muss an oder aus sein");
    expect(grund(validateSetting("resumeConversations", false))).toBeNull();
  });
  it("die Seite prüft streng: außerhalb der Grenzen ist ungültig, nur geladene Werte werden geklemmt", () => {
    expect(grund(validateSetting("fontSize", 7))).toBe("ganze Zahl von 8 bis 32");
    expect(grund(validateSetting("fontSize", 33))).toBe("ganze Zahl von 8 bis 32");
    expect(grund(validateSetting("fontSize", 8))).toBeNull();
    expect(grund(validateSetting("fontSize", 32))).toBeNull();
    expect(grund(validateSetting("scrollback", 499))).toBe("ganze Zahl von 500 bis 100000");
    expect(grund(validateSetting("scrollback", 100001))).toBe("ganze Zahl von 500 bis 100000");
    expect(grund(validateSetting("scrollback", 500))).toBeNull();
    expect(grund(validateSetting("scrollback", 12.5))).toBe("ganze Zahl von 500 bis 100000");
  });
  it("unbekannte Schlüssel fallen weg, auch Reste wie die alten Konstanten", () => {
    const r = parseSettings({ TERMINAL_FONT_SIZE: 20, alteKonstante: false, fontSize: 14 });
    expect(r.settings).toEqual({ ...DEFAULT_SETTINGS, language: "de", fontSize: 14 });
    expect(Object.keys(r.settings).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
    expect("alteKonstante" in r.settings).toBe(false);
  });
});

describe("invalidMessage (Einstellungsseite)", () => {
  it("hängt den weiter geltenden Wert an den Grund", () => {
    expect(invalidMessage(validateSetting("fontSize", 40)!, 13, de)).toBe("ganze Zahl von 8 bis 32 (gilt weiter: 13)");
    expect(invalidMessage(validateSetting("soundFile", "")!, "~/Projekte", de)).toBe("darf nicht leer sein (gilt weiter: ~/Projekte)");
  });
  it("Englisch: Grenzen und Wert stehen im Text, kein Deutsch", () => {
    const m = invalidMessage(validateSetting("maxSessions", 0)!, 8, en);
    for (const teil of ["1", "50", "8"]) expect(m).toContain(teil);
    expect(isGerman(m)).toBe(false);
    expect(invalidMessage(validateSetting("maxSessions", 0)!, 8, de)).toBe("ganze Zahl von 1 bis 50 (gilt weiter: 8)");
  });
});

describe("Prüfgründe zweisprachig", () => {
  it("Auswahlgründe kommen aus den Werten der Konstanten", () => {
    expect(grund(validateSetting("language", "fr"))).toBe("auto, de oder en");
    expect(grund(validateSetting("newSessionOrder", "x"))).toBe("recent oder alpha");
    expect(grund(validateSetting("language", "fr"), en)).toBe("auto, de or en");
    expect(grund(validateSetting("cockpitCrop", "x"), en)).toBe("crop or full");
  });
  it("ganze Zahl mit Grenzen", () => {
    expect(grund(validateSetting("maxSessions", 0))).toBe("ganze Zahl von 1 bis 50");
    expect(grund(validateSetting("maxSessions", 0), en)).toBe("integer from 1 to 50");
  });
  it("kein englischer Grund enthält Deutsch", () => {
    const falsch: Array<[keyof typeof DEFAULT_SETTINGS, unknown]> = [
      ["language", "x"], ["maxSessions", 0], ["scrollSpeed", 99], ["soundFile", ""], ["markTab", 1], ["projectsRoot", 1], ["briefingsDir", "../x"],
      ["inboxDir", "."], ["tasksFile", "a.txt"], ["fileViewerMdText", "rot"], ["telegramChatId", "x"], ["focusHeading", ""], ["tasksAddHeading", "a\nb"],
      ["nextEffort", "x"], ["radars", 1], ["radars", [1]], ["radars", Array(9).fill({ name: "", stateFile: "" })], ["handoffsDir", "a/b"], ["hubSuffix", "x"],
      ["handoffPrompt", ""], ["handoffPrompt", "-x"],
    ];
    for (const [key, wert] of falsch) {
      const r = validateSetting(key, wert);
      expect(r, String(key)).not.toBeNull();
      // nextEffort nennt die Stufen („aus“ ist selbst ein deutsches Wort), dort zählt nur der Unterschied.
      if (key !== "nextEffort") expect(isGerman(grund(r, en)!), `${String(key)}: ${grund(r, en)}`).toBe(false);
      expect(grund(r, en), String(key)).not.toBe(grund(r, de));
    }
  });
  it("Abhängigkeitsgründe in beiden Sprachen", () => {
    const aus = { ...DEFAULT_SETTINGS, ideBridge: false };
    expect(grund(dependencyReason(aus, "ideDiff", true))).toBe("braucht die IDE-Brücke");
    expect(isGerman(grund(dependencyReason(aus, "ideDiff", true), en)!)).toBe(false);
    const s = { ...DEFAULT_SETTINGS, contextWarn: 150000, contextHandoff: 175000 };
    expect(isGerman(grund(dependencyReason(s, "contextWarn", 175000), en)!)).toBe(false);
    expect(grund(dependencyReason(s, "contextHandoff", 150000), en)).not.toBe(grund(dependencyReason(s, "contextHandoff", 150000)));
  });
});

describe("Telegram-Einstellungen (Abend 11)", () => {
  it("Vorgaben: Arten aus, Standard-.env, Chat-ID leer, 2 Minuten", () => {
    expect(DEFAULT_SETTINGS.telegramOnDone).toBe(false);
    expect(DEFAULT_SETTINGS.telegramOnQuestion).toBe(false);
    expect(DEFAULT_SETTINGS.telegramEnvFile).toBe("~/.claude/channels/telegram/.env");
    expect(DEFAULT_SETTINGS.telegramChatId).toBe("");
    expect(DEFAULT_SETTINGS.telegramIdleMin).toBe(2);
  });
  it("telegramIdleMin: ganze Zahl 0 bis 240", () => {
    for (const ok of [0, 2, 240]) expect(grund(validateSetting("telegramIdleMin", ok))).toBeNull();
    for (const bad of [-1, 241, 1.5, NaN, "2"]) expect(grund(validateSetting("telegramIdleMin", bad))).toBe("ganze Zahl von 0 bis 240");
  });
  it("Schalter nur boolesch", () => {
    expect(grund(validateSetting("telegramOnDone", true))).toBeNull();
    expect(grund(validateSetting("telegramOnQuestion", "ja"))).toBe("muss an oder aus sein");
  });
  it("telegramEnvFile nicht leer, Text getrimmt", () => {
    expect(grund(validateSetting("telegramEnvFile", "  "))).toBe("darf nicht leer sein");
    expect(grund(validateSetting("telegramEnvFile", 5))).toBe("darf nicht leer sein");
    expect(normalizeSetting("telegramEnvFile", " ~/x/.env ")).toBe("~/x/.env");
  });
  it("telegramChatId: leer erlaubt, Ziffern, - vorn; sonst Grund", () => {
    for (const ok of ["", "  ", "4711", "-100123", " 55 "]) expect(grund(validateSetting("telegramChatId", ok))).toBeNull();
    for (const bad of ["abc", "12a", "--1", "-", "1 2", 5, null]) expect(grund(validateSetting("telegramChatId", bad))).not.toBeNull();
    expect(normalizeSetting("telegramChatId", " 55 ")).toBe("55");
  });
  it("parseSettings: leere Chat-ID bleibt gültig, falsche Typen fallen auf die Vorgabe, Zahlen werden geklemmt", () => {
    const r = parseSettings({ telegramChatId: "", telegramOnDone: "an", telegramIdleMin: 999, telegramEnvFile: "" });
    expect(r.settings.telegramChatId).toBe("");
    expect([...r.invalid].sort()).toEqual(["telegramEnvFile", "telegramOnDone"]);
    expect(r.settings.telegramIdleMin).toBe(240);
  });
});

describe("usagePollSec (Abend 12)", () => {
  it("Vorgabe 60, Grenzen 10 bis 3600, beim Laden geklemmt", () => {
    expect(DEFAULT_SETTINGS.usagePollSec).toBe(60);
    expect(grund(validateSetting("usagePollSec", 10))).toBeNull();
    expect(grund(validateSetting("usagePollSec", 3600))).toBeNull();
    expect(grund(validateSetting("usagePollSec", 9))).toBe("ganze Zahl von 10 bis 3600");
    expect(grund(validateSetting("usagePollSec", 30.5))).toBe("ganze Zahl von 10 bis 3600");
    expect(parseSettings({ usagePollSec: 1 }).settings.usagePollSec).toBe(10);
    expect(parseSettings({ usagePollSec: 99999 }).settings.usagePollSec).toBe(3600);
    expect(parseSettings({ usagePollSec: "60" }).invalid).toEqual(["usagePollSec"]);
  });
});

describe("writeTokensFile (Abend 13)", () => {
  it("Vorgabe an, nur an oder aus erlaubt", () => {
    expect(DEFAULT_SETTINGS.writeTokensFile).toBe(true);
    expect(grund(validateSetting("writeTokensFile", false))).toBeNull();
    expect(grund(validateSetting("writeTokensFile", "an"))).toBe("muss an oder aus sein");
    expect(parseSettings({ writeTokensFile: false }).settings.writeTokensFile).toBe(false);
    expect(parseSettings({ writeTokensFile: 1 }).invalid).toEqual(["writeTokensFile"]);
  });
});

describe("Research-Einstellungen (Abend 14)", () => {
  it("Vorgaben: drei Suchen, 120 Minuten Gültigkeit", () => {
    expect(DEFAULT_SETTINGS.researchSearches.split("\n")).toEqual([
      "claude-code stars:>8 | updated | 8",
      "claude skill OR claude subagent stars:>5 | stars | 8",
      "claude-code OR claude-agent stars:>30 | stars | 8",
    ]);
    expect(DEFAULT_SETTINGS.researchMaxAgeMin).toBe(120);
  });
  it("researchMaxAgeMin: ganze Zahl 10 bis 1440", () => {
    for (const ok of [10, 120, 1440]) expect(grund(validateSetting("researchMaxAgeMin", ok))).toBeNull();
    for (const bad of [9, 1441, 1.5, NaN, "120"]) expect(grund(validateSetting("researchMaxAgeMin", bad))).toBe("ganze Zahl von 10 bis 1440");
    expect(parseSettings({ researchMaxAgeMin: 9 }).settings.researchMaxAgeMin).toBe(10);
    expect(parseSettings({ researchMaxAgeMin: 1441 }).settings.researchMaxAgeMin).toBe(1440);
  });
  it("researchSearches: jeder Text gilt, auch leer oder mit ungültiger Zeile; Nicht-Text nicht", () => {
    for (const ok of ["", "   ", "kaputt", "a | stars | 5\nkaputt\nb | updated | 99"]) expect(grund(validateSetting("researchSearches", ok))).toBeNull();
    for (const bad of [5, null, undefined, ["a"]]) expect(grund(validateSetting("researchSearches", bad))).toBe("muss Text sein");
    const r = parseSettings({ researchSearches: "kaputt\na | stars | 5" });
    expect(r.invalid).toEqual([]);
    expect(r.settings.researchSearches).toBe("kaputt\na | stars | 5");
    expect(parseSettings({ researchSearches: 7 }).invalid).toEqual(["researchSearches"]);
  });
  it("researchSearches: nur am Ende gekürzt, führende Leerzeilen bleiben (Zeilennummern stabil)", () => {
    expect(normalizeSetting("researchSearches", "\n\na | stars | 5\n\n  ")).toBe("\n\na | stars | 5");
  });
});

describe("dashboardLayout (Abend 15)", () => {
  it("Vorgabe cockpit", () => {
    expect(DEFAULT_SETTINGS.dashboardLayout).toBe("cockpit");
    expect(parseSettings(undefined).settings.dashboardLayout).toBe("cockpit");
  });
  it("gültig sind cockpit und list, sonst ein Grund", () => {
    expect(grund(validateSetting("dashboardLayout", "cockpit"))).toBeNull();
    expect(grund(validateSetting("dashboardLayout", "list"))).toBeNull();
    expect(grund(validateSetting("dashboardLayout", "grid"))).toBe("cockpit oder list");
    expect(grund(validateSetting("dashboardLayout", ""))).toBe("cockpit oder list");
    expect(grund(validateSetting("dashboardLayout", true))).toBe("cockpit oder list");
    expect(grund(validateSetting("dashboardLayout", undefined))).toBe("cockpit oder list");
  });
  it("beim Laden bleibt list erhalten, Ungültiges fällt auf die Vorgabe und wird gemeldet", () => {
    expect(parseSettings({ dashboardLayout: "list" }).settings.dashboardLayout).toBe("list");
    const r = parseSettings({ dashboardLayout: "kachel" });
    expect(r.settings.dashboardLayout).toBe("cockpit");
    expect(r.invalid).toEqual(["dashboardLayout"]);
  });
});

describe("cockpitCrop (Abend 19b)", () => {
  it("Vorgabe crop (zugeschnitten)", () => {
    expect(DEFAULT_SETTINGS.cockpitCrop).toBe("crop");
    expect(parseSettings(undefined).settings.cockpitCrop).toBe("crop");
    expect(DEFAULT_COCKPIT_CROP).toBe("crop");
  });
  it("die zwei Werte stehen in dieser Reihenfolge fest: crop, full", () => {
    expect([...COCKPIT_CROPS]).toEqual(["crop", "full"]);
  });
  it("gültig sind crop und full, sonst ein Grund", () => {
    expect(grund(validateSetting("cockpitCrop", "crop"))).toBeNull();
    expect(grund(validateSetting("cockpitCrop", "full"))).toBeNull();
    expect(grund(validateSetting("cockpitCrop", "zugeschnitten"))).toBe("crop oder full");
    expect(grund(validateSetting("cockpitCrop", ""))).toBe("crop oder full");
    expect(grund(validateSetting("cockpitCrop", true))).toBe("crop oder full");
    expect(grund(validateSetting("cockpitCrop", undefined))).toBe("crop oder full");
  });
  it("beim Laden bleibt full erhalten, Ungültiges fällt auf die Vorgabe und wird gemeldet", () => {
    expect(parseSettings({ cockpitCrop: "full" }).settings.cockpitCrop).toBe("full");
    const r = parseSettings({ cockpitCrop: "klein" });
    expect(r.settings.cockpitCrop).toBe("crop");
    expect(r.invalid).toEqual(["cockpitCrop"]);
  });
  it("unabhängig von dashboardLayout: beide Werte bleiben, wie sie sind", () => {
    const r = parseSettings({ dashboardLayout: "list", cockpitCrop: "full" });
    expect([r.settings.dashboardLayout, r.settings.cockpitCrop, r.invalid]).toEqual(["list", "full", []]);
  });
});

describe("ideBridge (Abend 16)", () => {
  it("Vorgabe: an", () => {
    expect(DEFAULT_SETTINGS.ideBridge).toBe(true);
    expect(DEFAULT_IDE_BRIDGE).toBe(true);
  });
  it("aus dem Speicher gelesen, fehlend ergibt die Vorgabe", () => {
    expect(parseSettings({ ideBridge: false }).settings.ideBridge).toBe(false);
    expect(parseSettings({}).settings.ideBridge).toBe(true);
  });
  it("nur an oder aus", () => {
    expect(parseSettings({ ideBridge: "nein" }).invalid).toEqual(["ideBridge"]);
    expect(parseSettings({ ideBridge: "nein" }).settings.ideBridge).toBe(true);
    expect(grund(validateSetting("ideBridge", 1))).toBe("muss an oder aus sein");
    expect(grund(validateSetting("ideBridge", false))).toBeNull();
  });
});

describe("ideDiff (Abend 17)", () => {
  it("Vorgabe: aus", () => {
    expect(DEFAULT_SETTINGS.ideDiff).toBe(false);
    expect(DEFAULT_IDE_DIFF).toBe(false);
  });
  it("aus dem Speicher gelesen, fehlend ergibt die Vorgabe", () => {
    expect(parseSettings({ ideDiff: true }).settings.ideDiff).toBe(true);
    expect(parseSettings({}).settings.ideDiff).toBe(false);
  });
  it("nur an oder aus", () => {
    expect(parseSettings({ ideDiff: "ja" }).invalid).toEqual(["ideDiff"]);
    expect(parseSettings({ ideDiff: "ja" }).settings.ideDiff).toBe(false);
    expect(grund(validateSetting("ideDiff", 1))).toBe("muss an oder aus sein");
    expect(grund(validateSetting("ideDiff", true))).toBeNull();
  });
});

describe("ideDiff braucht ideBridge (06.10.2026)", () => {
  const aus = { ...DEFAULT_SETTINGS, ideBridge: false };
  it("geladen: Brücke aus heißt Diffs aus, ohne den Wert als ungültig zu melden", () => {
    const p = parseSettings({ ideBridge: false, ideDiff: true });
    expect(p.settings.ideDiff).toBe(false);
    expect(p.invalid).toEqual([]);
    expect(parseSettings({ ideBridge: true, ideDiff: true }).settings.ideDiff).toBe(true);
  });
  it("applyDependencies schaltet nur ideDiff ab und nur bei ausgeschalteter Brücke", () => {
    expect(applyDependencies({ ...aus, ideDiff: true })).toEqual({ ...aus, ideDiff: false });
    expect(applyDependencies({ ...DEFAULT_SETTINGS, ideDiff: true }).ideDiff).toBe(true);
  });
  it("dependencyReason: Einschalten bei ausgeschalteter Brücke hat einen Grund, alles andere nicht", () => {
    expect(grund(dependencyReason(aus, "ideDiff", true))).toBe("braucht die IDE-Brücke");
    expect(grund(dependencyReason(aus, "ideDiff", false))).toBeNull();
    expect(grund(dependencyReason(DEFAULT_SETTINGS, "ideDiff", true))).toBeNull();
    expect(grund(dependencyReason(aus, "ideBridge", true))).toBeNull();
  });
});

describe("Einstellungen Cockpit füllen (Abend 18)", () => {
  it("Vorgaben", () => {
    expect(DEFAULT_SETTINGS).toMatchObject({
      contextWarn: 150000, contextHandoff: 175000, tokensDayMedian: 800000, tokensDayP90: 4500000,
      focusHeading: "Heute dran", inboxDir: "", indexFile: "", lintAfterDays: 7, dailyDir: "",
      nextEffort: "aus", radars: [], lintCommand: "",
    });
  });
  it("Zahlen werden geklemmt, nicht verworfen", () => {
    const hoch = parseSettings({ contextWarn: 999999, contextHandoff: 10 ** 9, tokensDayMedian: 99999999, tokensDayP90: 10 ** 12, lintAfterDays: 9999 });
    expect(hoch.invalid).toEqual([]);
    expect(hoch.settings).toMatchObject({ contextWarn: 999999, contextHandoff: 1000000, tokensDayMedian: 99999999, tokensDayP90: 100000000, lintAfterDays: 365 });
    const tief = parseSettings({ contextWarn: 1, contextHandoff: 2000, tokensDayMedian: 1, tokensDayP90: 2000, lintAfterDays: 0 });
    expect(tief.invalid).toEqual([]);
    expect(tief.settings).toMatchObject({ contextWarn: 1000, contextHandoff: 2000, tokensDayMedian: 1000, tokensDayP90: 2000, lintAfterDays: 1 });
  });
  it("validateSetting nennt die Grenzen", () => {
    expect(grund(validateSetting("lintAfterDays", 0))).toBe("ganze Zahl von 1 bis 365");
    expect(grund(validateSetting("lintAfterDays", 1))).toBeNull();
    expect(grund(validateSetting("lintAfterDays", 365))).toBeNull();
    expect(grund(validateSetting("lintAfterDays", 366))).toBe("ganze Zahl von 1 bis 365");
    expect(grund(validateSetting("contextWarn", 999))).not.toBeNull();
    expect(grund(validateSetting("contextWarn", 1000))).toBeNull();
  });
  it("warn >= handoff beim Laden: beide auf die Vorgabe, kein Absturz", () => {
    for (const [warn, handoff] of [[200000, 175000], [175000, 175000]]) {
      const r = parseSettings({ contextWarn: warn, contextHandoff: handoff, fontSize: 14 });
      expect(r.settings.contextWarn).toBe(150000);
      expect(r.settings.contextHandoff).toBe(175000);
      expect(r.settings.fontSize).toBe(14);
    }
  });
  it("median >= p90 beim Laden: beide auf die Vorgabe", () => {
    for (const [m, p] of [[5000000, 4500000], [4500000, 4500000]]) {
      const r = parseSettings({ tokensDayMedian: m, tokensDayP90: p });
      expect(r.settings.tokensDayMedian).toBe(800000);
      expect(r.settings.tokensDayP90).toBe(4500000);
    }
  });
  it("gültige Paare bleiben, auch knapp darunter", () => {
    const r = parseSettings({ contextWarn: 100000, contextHandoff: 100001, tokensDayMedian: 5000, tokensDayP90: 5001 });
    expect(r.settings).toMatchObject({ contextWarn: 100000, contextHandoff: 100001, tokensDayMedian: 5000, tokensDayP90: 5001 });
  });
  it("nur ein Wert des Paars gesetzt: gegen die Vorgabe des anderen geprüft", () => {
    expect(parseSettings({ contextWarn: 180000 }).settings).toMatchObject({ contextWarn: 150000, contextHandoff: 175000 });
    expect(parseSettings({ contextHandoff: 140000 }).settings).toMatchObject({ contextWarn: 150000, contextHandoff: 175000 });
    expect(parseSettings({ contextWarn: 120000 }).settings.contextWarn).toBe(120000);
  });
  it("Handoff-Freigabe: Vorgabe 10 % Kontext und 2 Nachrichten, geklemmt auf 0–100 und 1–50", () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ clearableMinContextPct: 10, clearableMinPrompts: 2 });
    expect(parseSettings({ clearableMinContextPct: 250, clearableMinPrompts: 0 }).settings)
      .toMatchObject({ clearableMinContextPct: 100, clearableMinPrompts: 1 });
    expect(parseSettings({ clearableMinContextPct: 0, clearableMinPrompts: 5 }).settings)
      .toMatchObject({ clearableMinContextPct: 0, clearableMinPrompts: 5 });
    expect(grund(validateSetting("clearableMinPrompts", 0))).toBe("ganze Zahl von 1 bis 50");
    expect(grund(validateSetting("clearableMinContextPct", 101))).toBe("ganze Zahl von 0 bis 100");
    expect(grund(validateSetting("clearableMinContextPct", 0))).toBeNull();
  });
  it("dependencyReason: Einzeländerung gegen das Paar", () => {
    const s = DEFAULT_SETTINGS;
    expect(grund(dependencyReason(s, "contextWarn", 175000))).toBe("muss unter der Handoff-Schwelle liegen");
    expect(grund(dependencyReason(s, "contextWarn", 174999))).toBeNull();
    expect(grund(dependencyReason(s, "contextHandoff", 150000))).toBe("muss über der Warn-Schwelle liegen");
    expect(grund(dependencyReason(s, "contextHandoff", 150001))).toBeNull();
    expect(grund(dependencyReason(s, "tokensDayMedian", 4500000))).toBe("muss unter dem p90 liegen");
    expect(grund(dependencyReason(s, "tokensDayMedian", 4499999))).toBeNull();
    expect(grund(dependencyReason(s, "tokensDayP90", 800000))).toBe("muss über dem Median liegen");
    expect(grund(dependencyReason(s, "tokensDayP90", 800001))).toBeNull();
  });
  it("Ordner und Datei wie briefingsDir und tasksFile", () => {
    expect(parseSettings({ inboxDir: " /Eingang/ ", dailyDir: "Tage/" }).settings).toMatchObject({ inboxDir: "Eingang", dailyDir: "Tage" });
    expect(parseSettings({ inboxDir: "../x" }).invalid).toEqual(["inboxDir"]);
    expect(parseSettings({ dailyDir: "  " }).invalid).toEqual([]);
    expect(parseSettings({ dailyDir: "  " }).settings.dailyDir).toBe("");
    expect(parseSettings({ indexFile: "Start.md" }).settings.indexFile).toBe("Start.md");
    expect(parseSettings({ indexFile: "Start.txt" }).invalid).toEqual(["indexFile"]);
    expect(parseSettings({ indexFile: "../Index.md" }).invalid).toEqual(["indexFile"]);
  });
  it("focusHeading: wortgetreu, einzeilig, nicht leer", () => {
    expect(parseSettings({ focusHeading: "  Fokus " }).settings.focusHeading).toBe("  Fokus ");
    expect(parseSettings({ focusHeading: "  " }).invalid).toEqual(["focusHeading"]);
    expect(parseSettings({ focusHeading: "a\nb" }).invalid).toEqual(["focusHeading"]);
  });
  it("nextEffort nur gültige Stufe", () => {
    expect(parseSettings({ nextEffort: "xhigh" }).settings.nextEffort).toBe("xhigh");
    expect(parseSettings({ nextEffort: "ultra" })).toMatchObject({ invalid: ["nextEffort"], settings: { nextEffort: "aus" } });
    expect(parseSettings({ nextEffort: 3 }).invalid).toEqual(["nextEffort"]);
  });
  it("Radar-Pfade: getrimmt (Liste seit Abend 21, siehe vault-neutral.test.ts)", () => {
    expect(parseSettings({ radars: [{ name: "A", stateFile: " ~/x/state.json " }] }).settings.radars[0].stateFile).toBe("~/x/state.json");
  });
});

describe("handoffPrefix (Abend 19b)", () => {
  it("Vorgabe „Handoff:“", () => {
    expect(DEFAULT_SETTINGS.handoffPrefix).toBe("Handoff:");
  });
  it("alte data.json ohne das Feld lädt mit der Vorgabe, ohne Meldung", () => {
    const r = parseSettings({ maxSessions: 4 });
    expect(r.invalid).toEqual([]);
    expect(r.settings.handoffPrefix).toBe("Handoff:");
  });
  it("ein gültiger Text bleibt, getrimmt", () => {
    expect(parseSettings({ handoffPrefix: "Übergabe:" }).settings.handoffPrefix).toBe("Übergabe:");
    expect(parseSettings({ handoffPrefix: "  Übergabe: " }).settings.handoffPrefix).toBe("Übergabe:");
    expect(normalizeSetting("handoffPrefix", "  Start: ")).toBe("Start:");
  });
  it("leer oder nur Leerzeichen ist erlaubt (Knopf aus) und wird zu leer, nicht zur Vorgabe", () => {
    expect(grund(validateSetting("handoffPrefix", ""))).toBeNull();
    expect(grund(validateSetting("handoffPrefix", "   "))).toBeNull();
    const r = parseSettings({ handoffPrefix: "   " });
    expect(r.invalid).toEqual([]);
    expect(r.settings.handoffPrefix).toBe("");
    expect(parseSettings({ handoffPrefix: "" }).settings.handoffPrefix).toBe("");
  });
  it("Nicht-Strings fallen auf die Vorgabe und werden gemeldet", () => {
    for (const v of [5, true, null, ["Handoff:"], { a: 1 }]) {
      const r = parseSettings({ handoffPrefix: v });
      expect([v, r.settings.handoffPrefix, r.invalid]).toEqual([v, "Handoff:", ["handoffPrefix"]]);
      expect([v, grund(validateSetting("handoffPrefix", v))]).toEqual([v, "muss Text sein"]);
    }
  });
});

describe("Sitzungen nach dem Abschalten wieder öffnen (Abend 19c)", () => {
  it("Vorgabe an, alte data.json ohne das Feld lädt mit der Vorgabe", () => {
    expect(DEFAULT_SETTINGS.reopenAfterDisable).toBe(true);
    const r = parseSettings({ maxSessions: 4 });
    expect(r.invalid).toEqual([]);
    expect(r.settings.reopenAfterDisable).toBe(true);
  });
  it("nur an oder aus", () => {
    expect(parseSettings({ reopenAfterDisable: false }).settings.reopenAfterDisable).toBe(false);
    expect(parseSettings({ reopenAfterDisable: "ja" }).invalid).toEqual(["reopenAfterDisable"]);
    expect(grund(validateSetting("reopenAfterDisable", 1))).toBe("muss an oder aus sein");
  });
});

describe("Handoff-Einstellungen (Abend 19h)", () => {
  it("Vorgaben: Ordner leer, Suffix und Vorlage gesetzt", () => {
    expect(DEFAULT_SETTINGS.hubsDir).toBe("");
    expect(DEFAULT_SETTINGS.handoffsDir).toBe("");
    expect(DEFAULT_SETTINGS.hubSuffix).toBe(" - PMO HUB.md");
    expect(DEFAULT_SETTINGS.handoffPrompt).toBe("Handoff: {datei}\nNächster Auftrag: {auftrag}");
  });
  it("hubsDir wie ein Vault-Ordner: leer erlaubt, .. verboten, Schrägstriche weg", () => {
    expect(grund(validateSetting("hubsDir", ""))).toBeNull();
    expect(grund(validateSetting("hubsDir", "../x"))).not.toBeNull();
    expect(normalizeSetting("hubsDir", "/Projekte/")).toBe("Projekte");
  });
  it("handoffsDir: ein Ordnername ohne Schrägstrich", () => {
    expect(grund(validateSetting("handoffsDir", ""))).toBeNull();
    expect(grund(validateSetting("handoffsDir", "Handoffs"))).toBeNull();
    expect(grund(validateSetting("handoffsDir", "a/b"))).not.toBeNull();
    expect(grund(validateSetting("handoffsDir", ".."))).not.toBeNull();
  });
  it("hubSuffix endet auf .md", () => {
    expect(grund(validateSetting("hubSuffix", " - HUB.md"))).toBeNull();
    expect(grund(validateSetting("hubSuffix", "HUB"))).not.toBeNull();
  });
  it("handoffPrompt: nicht leer, beginnt nicht mit -", () => {
    expect(grund(validateSetting("handoffPrompt", ""))).not.toBeNull();
    expect(grund(validateSetting("handoffPrompt", "-p x"))).not.toBeNull();
    expect(grund(validateSetting("handoffPrompt", "Handoff: {datei}"))).toBeNull();
  });
});

describe("Automatische Übergabe (Abend 54)", () => {
  it("Vorgaben: aus, 15 Minuten, Text aus den Inhaltstexten", () => {
    expect(DEFAULT_SETTINGS.autoHandoff).toBe(false);
    expect(DEFAULT_SETTINGS.autoHandoffCloseMin).toBe(15);
    expect(DEFAULT_SETTINGS.autoHandoffText).toBe(DEFAULT_AUTO_HANDOFF_TEXT);
    expect(DEFAULT_AUTO_HANDOFF_TEXT).toBe("Der Kontext ist voll. Setz das in einem neuen Chat fort.");
    expect(texts("en")["content.autoHandoffText"]).toBe("The context is full. Continue this in a new chat.");
    expect(AUTO_HANDOFF_MIN_GROWTH).toBe(20_000);
  });
  it("autoHandoffCloseMin: 0 bis 1440 und null gültig, sonst ungültig", () => {
    for (const ok of [0, 1, 15, 1440, null]) expect(grund(validateSetting("autoHandoffCloseMin", ok)), String(ok)).toBeNull();
    for (const bad of [-1, 1441, 2.5, "15", undefined, NaN]) expect(grund(validateSetting("autoHandoffCloseMin", bad)), String(bad)).not.toBeNull();
    expect(grund(validateSetting("autoHandoffCloseMin", 1441))).toBe("ganze Zahl von 0 bis 1440 oder leer");
    expect(grund(validateSetting("autoHandoffCloseMin", 1441), en)).toBe("integer from 0 to 1440 or empty");
  });
  it("autoHandoffCloseMin: ungültig fällt beim Laden auf die Vorgabe, null bleibt null", () => {
    for (const bad of [-1, 1441, 2.5, "15"]) {
      const r = parseSettings({ autoHandoffCloseMin: bad });
      expect(r.settings.autoHandoffCloseMin, String(bad)).toBe(15);
      expect(r.invalid, String(bad)).toEqual(["autoHandoffCloseMin"]);
    }
    expect(parseSettings({ autoHandoffCloseMin: null })).toMatchObject({ settings: { autoHandoffCloseMin: null }, invalid: [] });
    expect(parseSettings({ autoHandoffCloseMin: 0 }).settings.autoHandoffCloseMin).toBe(0);
  });
  it("autoHandoffText: leer oder nur Leerzeichen ungültig", () => {
    expect(grund(validateSetting("autoHandoffText", ""))).not.toBeNull();
    expect(grund(validateSetting("autoHandoffText", "   \n"))).not.toBeNull();
    expect(grund(validateSetting("autoHandoffText", 5))).not.toBeNull();
    expect(grund(validateSetting("autoHandoffText", "Übergib jetzt"))).toBeNull();
  });
  it("autoHandoff: Nicht-Boolean fällt auf aus und wird gemeldet", () => {
    const r = parseSettings({ autoHandoff: "ja" });
    expect(r.settings.autoHandoff).toBe(false);
    expect(r.invalid).toEqual(["autoHandoff"]);
    expect(parseSettings({ autoHandoff: true }).settings.autoHandoff).toBe(true);
  });
});

describe("Stille Zwischenstände (Abend 28)", () => {
  it("Vorgaben: Schalter an, Höchstalter 60 Minuten, Anzeige im Tab an", () => {
    expect(DEFAULT_SETTINGS.quietWhileAgents).toBe(true);
    expect(DEFAULT_SETTINGS.quietMaxAgeMin).toBe(60);
    expect(DEFAULT_SETTINGS.showOpenTasks).toBe(true);
  });
  it("quietWhileAgents und showOpenTasks: nur Wahrheitswerte, aus bleibt aus, Unsinn fällt auf die Vorgabe und wird gemeldet", () => {
    for (const key of ["quietWhileAgents", "showOpenTasks"] as const) {
      expect(grund(validateSetting(key, true)), key).toBeNull();
      expect(grund(validateSetting(key, false)), key).toBeNull();
      for (const unsinn of ["ja", 1, 0, null]) expect(grund(validateSetting(key, unsinn)), `${key} ${String(unsinn)}`).not.toBeNull();
      expect(parseSettings({ [key]: false }).settings[key], key).toBe(false);
      const r = parseSettings({ [key]: "ja" });
      expect(r.invalid, key).toEqual([key]);
      expect(r.settings[key], key).toBe(true);
    }
  });
  it("quietMaxAgeMin: ganze Zahl von 1 bis 1440", () => {
    for (const ok of [1, 60, 1440]) expect(grund(validateSetting("quietMaxAgeMin", ok)), String(ok)).toBeNull();
    for (const falsch of [0, -5, 1441, 1.5, "60", null, Number.NaN, Infinity]) {
      expect(grund(validateSetting("quietMaxAgeMin", falsch)), String(falsch)).not.toBeNull();
    }
  });
  it("quietMaxAgeMin beim Laden: gültige Werte bleiben, ganze Zahlen außerhalb werden geklemmt, Unsinn fällt auf die Vorgabe", () => {
    expect(parseSettings({ quietMaxAgeMin: 90 }).settings.quietMaxAgeMin).toBe(90);
    expect(parseSettings({ quietMaxAgeMin: 0 })).toMatchObject({ settings: { quietMaxAgeMin: 1 }, invalid: [] });
    expect(parseSettings({ quietMaxAgeMin: 99999 })).toMatchObject({ settings: { quietMaxAgeMin: 1440 }, invalid: [] });
    for (const unsinn of ["60", 1.5, null, Number.NaN]) {
      const r = parseSettings({ quietMaxAgeMin: unsinn });
      expect(r.settings.quietMaxAgeMin, String(unsinn)).toBe(60);
      expect(r.invalid, String(unsinn)).toEqual(["quietMaxAgeMin"]);
    }
  });
});

describe("newSessionOrder (Nachtrag 40a)", () => {
  it("Vorgabe recent (zuletzt benutzt)", () => {
    expect(DEFAULT_SETTINGS.newSessionOrder).toBe("recent");
    expect(parseSettings(undefined).settings.newSessionOrder).toBe("recent");
  });
  it("recent und alpha sind gültig, alles andere nicht", () => {
    expect(grund(validateSetting("newSessionOrder", "recent"))).toBeNull();
    expect(grund(validateSetting("newSessionOrder", "alpha"))).toBeNull();
    for (const v of ["zuletzt", "", true, undefined]) expect(grund(validateSetting("newSessionOrder", v)), String(v)).toBe("recent oder alpha");
  });
  it("beim Laden bleibt alpha erhalten, Ungültiges fällt auf die Vorgabe und wird gemeldet", () => {
    expect(parseSettings({ newSessionOrder: "alpha" }).settings.newSessionOrder).toBe("alpha");
    const r = parseSettings({ newSessionOrder: "x" });
    expect(r.settings.newSessionOrder).toBe("recent");
    expect(r.invalid).toEqual(["newSessionOrder"]);
  });
});

describe("windowsShell (Abend 41)", () => {
  it("Vorgabe leer (automatisch)", () => {
    expect(DEFAULT_SETTINGS.windowsShell).toBe("");
    expect(parseSettings(undefined).settings.windowsShell).toBe("");
  });
  it("Text ist gültig, alles andere nicht", () => {
    expect(grund(validateSetting("windowsShell", ""))).toBeNull();
    expect(grund(validateSetting("windowsShell", "D:\\tools\\nu.exe"))).toBeNull();
    for (const v of [1, true, undefined, null]) expect(grund(validateSetting("windowsShell", v)), String(v)).toBe("muss Text sein");
  });
  it("beim Laden bleibt der Wert erhalten, getrimmt", () => {
    expect(parseSettings({ windowsShell: "  D:\\tools\\nu.exe " }).settings.windowsShell).toBe("D:\\tools\\nu.exe");
  });
  it("normalizeSetting trimmt", () => {
    expect(normalizeSetting("windowsShell", " pwsh.exe\t")).toBe("pwsh.exe");
  });
});

describe("hiddenProjectDirs (Nachtrag Abend 41)", () => {
  it("Vorgabe worktrees", () => {
    expect(DEFAULT_HIDDEN_PROJECT_DIRS).toBe("worktrees");
    expect(DEFAULT_SETTINGS.hiddenProjectDirs).toBe("worktrees");
    expect(parseSettings(undefined).settings.hiddenProjectDirs).toBe("worktrees");
  });
  it("Text ist gültig (auch leer), alles andere nicht", () => {
    expect(grund(validateSetting("hiddenProjectDirs", ""))).toBeNull();
    expect(grund(validateSetting("hiddenProjectDirs", "worktrees, tmp"))).toBeNull();
    for (const v of [1, true, undefined, null]) expect(grund(validateSetting("hiddenProjectDirs", v)), String(v)).toBe("muss Text sein");
  });
  it("beim Laden bleibt leer leer (nicht die Vorgabe), Wert getrimmt, Ungültiges fällt auf die Vorgabe", () => {
    expect(parseSettings({ hiddenProjectDirs: "" }).settings.hiddenProjectDirs).toBe("");
    expect(parseSettings({ hiddenProjectDirs: "  a, b " }).settings.hiddenProjectDirs).toBe("a, b");
    const r = parseSettings({ hiddenProjectDirs: 5 });
    expect(r.settings.hiddenProjectDirs).toBe("worktrees");
    expect(r.invalid).toEqual(["hiddenProjectDirs"]);
  });
  it("normalizeSetting trimmt", () => {
    expect(normalizeSetting("hiddenProjectDirs", " a,b\t")).toBe("a,b");
  });
});

describe("Einstellungen der Karte „Heute“ (Abend 44)", () => {
  it("sechs Vorgaben, auch in DEFAULT_SETTINGS und beim Laden ohne Werte", () => {
    expect([DEFAULT_TODAY_BRIEFING, DEFAULT_TASKS_ADD_HEADING, DEFAULT_REMINDERS_ENABLED, DEFAULT_REMINDERS_LISTS, DEFAULT_REMINDERS_OVERDUE, DEFAULT_REMINDERS_INTERVAL_MIN])
      .toEqual([true, "Heute", false, "", true, 5]);
    expect(TODAY_DONE_MAX).toBe(500);
    const want = { todayBriefing: true, tasksAddHeading: "Heute", remindersEnabled: false, remindersLists: "", remindersOverdue: true, remindersIntervalMin: 5 };
    expect(DEFAULT_SETTINGS).toMatchObject(want);
    expect(parseSettings(undefined).settings).toMatchObject(want);
    expect(parseSettings({}).settings).toMatchObject(want);
  });

  it("Schalter: nur an oder aus", () => {
    for (const key of ["todayBriefing", "remindersEnabled", "remindersOverdue"] as const) {
      expect(grund(validateSetting(key, true))).toBeNull();
      expect(grund(validateSetting(key, false))).toBeNull();
      for (const v of ["ja", 1, null, undefined]) expect(grund(validateSetting(key, v)), `${key} ${String(v)}`).toBe("muss an oder aus sein");
    }
  });

  it("tasksAddHeading und remindersLists: eine Zeile, leer erlaubt", () => {
    for (const key of ["tasksAddHeading", "remindersLists"] as const) {
      expect(grund(validateSetting(key, ""))).toBeNull();
      expect(grund(validateSetting(key, "Arbeit, Privat"))).toBeNull();
      for (const v of ["a\nb", "a\rb", 5, null, undefined]) expect(grund(validateSetting(key, v)), `${key} ${JSON.stringify(v)}`).not.toBeNull();
    }
  });

  it("remindersIntervalMin: ganze Zahl von 0 bis 1440", () => {
    expect(grund(validateSetting("remindersIntervalMin", 0))).toBeNull();
    expect(grund(validateSetting("remindersIntervalMin", 1440))).toBeNull();
    expect(grund(validateSetting("remindersIntervalMin", 1441))).toBe("ganze Zahl von 0 bis 1440");
    expect(grund(validateSetting("remindersIntervalMin", -1))).toBe("ganze Zahl von 0 bis 1440");
    expect(grund(validateSetting("remindersIntervalMin", 2.5))).toBe("ganze Zahl von 0 bis 1440");
    expect(grund(validateSetting("remindersIntervalMin", "5"))).toBe("ganze Zahl von 0 bis 1440");
  });

  it("beim Laden: kaputte Werte fallen auf die Vorgabe, leer bleibt leer, Text getrimmt", () => {
    const r = parseSettings({ todayBriefing: "ja", tasksAddHeading: "a\nb", remindersEnabled: 1, remindersLists: 5, remindersOverdue: null, remindersIntervalMin: "x" });
    expect(r.settings).toMatchObject({ todayBriefing: true, tasksAddHeading: "Heute", remindersEnabled: false, remindersLists: "", remindersOverdue: true, remindersIntervalMin: 5 });
    expect([...r.invalid].sort()).toEqual(["remindersEnabled", "remindersIntervalMin", "remindersLists", "remindersOverdue", "tasksAddHeading", "todayBriefing"]);
    expect(parseSettings({ tasksAddHeading: "" }).settings.tasksAddHeading).toBe("");
    expect(parseSettings({ tasksAddHeading: "  Heute  ", remindersLists: " Arbeit, Privat " }).settings).toMatchObject({ tasksAddHeading: "  Heute  ", remindersLists: "Arbeit, Privat" });
    // Ganze Zahl außerhalb: geklemmt wie bei den übrigen Abständen.
    expect(parseSettings({ remindersIntervalMin: 5000 }).settings.remindersIntervalMin).toBe(1440);
  });

  it("normalizeSetting erhält die Überschrift und trimmt die Listennamen", () => {
    expect(normalizeSetting("tasksAddHeading", " Heute\t")).toBe(" Heute\t");
    expect(normalizeSetting("remindersLists", " Arbeit ")).toBe("Arbeit");
  });
});

describe("Sprache", () => {
  it("hat Auto als Vorgabe und erhält vorhandene Spracheinstellungen", () => {
    expect(DEFAULT_SETTINGS.language).toBe("auto");
    expect(parseSettings(undefined).settings.language).toBe("auto");
    expect(parseSettings({ language: "en" }).settings.language).toBe("en");
  });

  it("bewahrt bei vorhandenen Bestandsdaten Deutsch und meldet ungültige Sprachen", () => {
    expect(parseSettings({ maxSessions: 8 }).settings.language).toBe("de");
    const parsed = parseSettings({ language: "fr" });
    expect(parsed.settings.language).toBe("de");
    expect(parsed.invalid).toContain("language");
    expect(grund(validateSetting("language", 42))).not.toBeNull();
  });
});

describe("Programmeinstellungen", () => {
  it("bewahrt den gewählten eigenen Befehl und seine Argumente", () => {
    const customCommands = [{ name: "Demo", commandLine: 'demo "a b"' }];
    const parsed = parseSettings({ customCommands, defaultProgram: "Demo" });
    expect(parsed.settings.customCommands).toEqual(customCommands);
    expect(parsed.settings.defaultProgram).toBe("Demo");
  });
});

describe("Codex-Rechte", () => {
  it("bleibt bei aktivem Claude-Schalter aus und lässt sich getrennt speichern", () => {
    expect(parseSettings({ skipPermissions: true }).settings).toMatchObject({
      skipPermissions: true, codexSkipPermissions: false,
    });
    expect(parseSettings({ codexSkipPermissions: true }).settings).toMatchObject({
      skipPermissions: false, codexSkipPermissions: true,
    });
    expect(parseSettings({ codexSkipPermissions: "ja" }).invalid).toContain("codexSkipPermissions");
  });
});

describe("Wurzelfreigabe für Übergaben (Abend 53)", () => {
  it("hat die Vorgaben: Schalter an, Wurzeln und Rückfall-Hub leer", () => {
    expect(DEFAULT_SETTINGS.handoffRootsEnabled).toBe(true);
    expect(DEFAULT_SETTINGS.handoffProjectRoots).toBe("");
    expect(DEFAULT_SETTINGS.handoffFallbackHub).toBe("");
  });

  it("verwirft falsche Typen und behält die Vorgabe", () => {
    const r = parseSettings({ handoffRootsEnabled: "ja", handoffProjectRoots: 5, handoffFallbackHub: true });
    expect(r.invalid).toEqual(expect.arrayContaining(["handoffRootsEnabled", "handoffProjectRoots", "handoffFallbackHub"]));
    expect(r.settings.handoffRootsEnabled).toBe(true);
    expect(r.settings.handoffProjectRoots).toBe("");
    expect(r.settings.handoffFallbackHub).toBe("");
  });

  it("übernimmt gültige Werte und trimmt Text", () => {
    const r = parseSettings({ handoffRootsEnabled: false, handoffProjectRoots: "  ~/Developer;~/x ", handoffFallbackHub: " 03 Bereiche/A/A Hub.md " });
    expect(r.invalid).toEqual([]);
    expect(r.settings.handoffRootsEnabled).toBe(false);
    expect(r.settings.handoffProjectRoots).toBe("~/Developer;~/x");
    expect(r.settings.handoffFallbackHub).toBe("03 Bereiche/A/A Hub.md");
  });

  it("hat Namen und Beschreibung in DE und EN, in EN nicht deutsch", () => {
    for (const k of ["handoffRootsEnabled", "handoffProjectRoots", "handoffFallbackHub"]) {
      for (const f of ["name", "desc"]) {
        const key = `settings.${k}.${f}` as keyof typeof de;
        expect(de[key], key).toBeTruthy();
        expect(en[key], key).toBeTruthy();
        expect(isGerman(String(en[key])), key).toBe(false);
      }
    }
  });
});

it("aktiviert die Anbieter-Fußleiste standardmäßig und akzeptiert nur boolesche Werte", () => {
  expect(DEFAULT_SETTINGS.providerFooter).toBe(true);
  expect(DEFAULT_SETTINGS.statuslineWarning).toBe(true);
  expect(parseSettings({ statuslineWarning: false }).settings.statuslineWarning).toBe(false);
  expect(parseSettings({ statuslineWarning: "ja" }).invalid).toContain("statuslineWarning");
  expect(parseSettings({ providerFooter: false }).settings.providerFooter).toBe(false);
  expect(parseSettings({ providerFooter: "ja" }).invalid).toContain("providerFooter");
});
