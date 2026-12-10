import { texts } from "./i18n";
import type { Texts } from "./texts/en";
import type { Platform } from "./platform-path";

export type LoadErrorKind = "quarantine" | "spawn-helper" | "abi" | "blockiert" | "windows-alt" | "fehlt" | "unbekannt";

export interface ClassifiedLoadError {
  kind: LoadErrorKind;
  /** Lokalisierte Meldung mit Originaltext und Hinweis. */
  message: string;
}

interface Klasse {
  kind: LoadErrorKind;
  muster: string[];
  titel: (t: Texts) => string;
  hinweis: (t: Texts) => string;
}

// Reihenfolge zählt: Der dlopen-Text bei Quarantäne nennt auch „(no such file)“ für Ausweichpfade.
const KLASSEN: Klasse[] = [
  {
    kind: "quarantine",
    muster: ["library load disallowed by system policy", "code signature"],
    titel: (t) => t["main.load.quarantine.title"],
    hinweis: (t) => t["main.load.quarantine.hint"],
  },
  {
    kind: "spawn-helper",
    muster: ["posix_spawnp failed"],
    titel: (t) => t["main.load.spawn-helper.title"],
    hinweis: (t) => t["main.load.spawn-helper.hint"],
  },
  {
    kind: "abi",
    muster: ["node_module_version", "different node.js version"],
    titel: (t) => t["main.load.abi.title"],
    hinweis: (t) => t["main.load.abi.hint"],
  },
  {
    kind: "blockiert",
    muster: ["application control policy", "smart app control"],
    titel: (t) => t["main.load.blockiert.title"],
    hinweis: (t) => t["main.load.blockiert.hint"],
  },
  {
    kind: "windows-alt",
    muster: ["mindestens windows 10 version 1903", "requires windows 10 version 1903"],
    titel: (t) => t["main.load.windows-alt.title"],
    hinweis: (t) => t["main.load.windows-alt.hint"],
  },
  {
    kind: "fehlt",
    muster: ["cannot find module", "no such file", "the specified module could not be found"],
    titel: (t) => t["main.load.fehlt.title"],
    hinweis: (t) => t["main.load.fehlt.hint"](t["settings.native.button"]),
  },
];

/** Ordnet einen Lade- oder Startfehler von node-pty einer Ursache zu. Reine Funktion. */
export function classifyLoadError(message: string, platform: Platform, t: Texts = texts("de")): ClassifiedLoadError {
  const klein = message.toLowerCase();
  const klasse = KLASSEN.find((k) => k.muster.some((m) => klein.includes(m)));
  const titel = klasse ? klasse.titel(t) : t["main.load.unknown"];
  const hinweis = klasse ? klasse.hinweis(t) : t["main.load.unknownHint"](platform === "win32" ? t["main.load.windowsShortcut"] : "Cmd+Option+I");
  return {
    kind: klasse?.kind ?? "unbekannt",
    message: t["main.load.message"](titel, message, hinweis),
  };
}
