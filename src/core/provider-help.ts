import { knownFccTarget } from "./fcc-status";
import type { Provider } from "./providers";
import type { Texts } from "./texts/en";

export interface HelpState {
  provider: Provider;
  ideEnabled: boolean;
  handoffEnabled: boolean;
  autoHandoffEnabled: boolean;
  footerEnabled: boolean;
  skipPermissions: boolean;
  exclusionEnabled: boolean;
  location: "vault" | "home" | "other";
  targets: readonly string[] | null;
  signalsEnabled: boolean;
  contextAvailable: boolean;
}

export function providerHelp(state: HelpState, t: Texts): string {
  const { provider } = state;
  const toggle = (enabled: boolean) => t[enabled ? "main.on" : "main.off"];
  const warning = !provider.contextWarning ? t["footer.noWarning"]
    : state.contextAvailable ? t["help.warning"] : t["help.warning"] + " " + t["footer.noContext"];
  const manual = provider.handoff && state.handoffEnabled;
  const parts = [
    t["help.intro"](provider.name, toggle(state.footerEnabled)),
    [t["help.metrics"], t["help.signals"](toggle(state.signalsEnabled)), warning].join(" "),
    t["help.handoff"](toggle(manual), toggle(manual && provider.autoHandoff && state.autoHandoffEnabled)),
    t["help.reset"](t[provider.reset === "/new " ? "footer.new" : "footer.clear"], provider.reset.trim()),
    [t[`help.${state.location}`], t["help.files"], t["help.ide"](toggle(provider.ide && state.ideEnabled))].join(" "),
    t["help.access"](toggle(state.skipPermissions), toggle(state.exclusionEnabled))
      + (provider.id === "codex" ? " " + t["help.sandbox"] : ""),
  ];
  if (provider.id === "fcc-proxy") {
    const names = state.targets?.every(knownFccTarget) ? state.targets.join(", ") : null;
    parts.push([t["help.fcc"], names ? t["help.targets"](names) : t["fcc.access.unknown"], t["help.training"]].join(" "));
  }
  return parts.join("\n\n");
}

export function helpReference(path: string, t: Texts): string {
  return t["help.reference"](path);
}

/** JSON lässt DEL wörtlich stehen, TOML verlangt hier eine Escape-Sequenz. */
export function codexHelpArgument(config: string, reference: string): string {
  const value = codexDeveloperInstructions(config, reference);
  return "developer_instructions=" + JSON.stringify(value).replace(/\x7f/g, "\\u007f");
}

/** Codex ersetzt mit -c den ganzen Wert. Nur die globale Zeichenkette übernehmen.
 * Kommentare, fremde (auch mehrzeilige) Zeichenketten und Tabellen überspringen. */
export function codexDeveloperInstructions(config: string, reference: string): string {
  const tokens = /#[^\n]*|(^[ \t]*\[)|\[|\]|^[ \t]*(?:developer_instructions|"developer_instructions"|'developer_instructions')[ \t]*=[ \t]*|"""(?:\\[\s\S]|"(?!"")|[^"\\])*"{3,5}|'''(?:'(?!'')|[^'])*'{3,5}|"(?:\\.|[^"\\\n])*"|'[^'\n]*'/gm;
  const source = config.replace(/\r\n/g, "\n");
  let depth = 0;
  for (const match of source.matchAll(tokens)) {
    const key = match[0].trim();
    if (key === "[") {
      // Nur ein Tabellenkopf auf oberster Ebene beendet den globalen Abschnitt.
      if (depth === 0 && match[1] !== undefined) break;
      depth++;
      continue;
    }
    if (key === "]") {
      if (--depth < 0) throw Error();
      continue;
    }
    if (!key.endsWith("=") || key.startsWith("#")) continue;
    if (depth > 0) throw Error();
    const value = source.slice(match.index + match[0].length);
    const literal = tokens.exec(value);
    if (!literal || literal.index !== 0 || !/^['"]/.test(literal[0])) throw Error();
    const raw = literal[0];
    if (!/^[ \t]*(?:#|\n|$)/.test(value.slice(raw.length))) throw Error();
    for (const char of raw) {
      const code = char.charCodeAt(0);
      if ((code < 32 && code !== 9 && code !== 10) || code === 127) throw Error();
    }
    const n = raw.startsWith('"""') || raw.startsWith("'''") ? 3 : 1;
    let text = raw.slice(n, -n).replace(/^\n/, "");
    if (raw.startsWith('"')) {
      text = text.replace(/\\(?:[ \t]*\n\s*|U[0-9a-fA-F]{8}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)/g, escape => {
        if (escape.includes("\n")) return "";
        if (escape.length > 2) {
          const code = parseInt(escape.slice(2), 16);
          if (code >= 0xd800 && code <= 0xdfff) throw Error();
          return String.fromCodePoint(code);
        }
        return escape === "\\e" ? "\x1b" : JSON.parse('"' + escape + '"') as string;
      });
    }
    return text ? text + "\n\n" + reference : reference;
  }
  if (depth > 0) throw Error();
  return reference;
}
