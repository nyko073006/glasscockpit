import type { YamlParse } from "./frontmatter";

function front(text: string): { start: number; end: number; yaml: string; eol: string } | null {
  const open = /^\uFEFF?---(\r?\n)/.exec(text);
  if (!open) return null;
  const close = /^---\r?$/gm;
  close.lastIndex = open[0].length;
  const end = close.exec(text)?.index;
  if (end === undefined) throw new Error("handoff-invalid-frontmatter");
  return { start: open[0].length, end, yaml: text.slice(open[0].length, end), eol: open[1] };
}

/** Fremde Felder und Kommentare nicht neu serialisieren. Bereits vorhandene Herkunft muss stimmen. */
export function withChatUrl(text: string, value: string, parse: YamlParse): string {
  const header = front(text);
  if (!header) throw new Error("handoff-invalid-frontmatter");
  const fields = parse(header.yaml) as Record<string, unknown> | null;
  if (fields && Object.prototype.hasOwnProperty.call(fields, "chat_url")) {
    if (fields.chat_url !== value) throw new Error("handoff-invalid-frontmatter");
    return text;
  }
  const scalar = value === "unbekannt" ? value : JSON.stringify(value);
  return text.slice(0, header.end) + "chat_url: " + scalar + header.eol + text.slice(header.end);
}

/** Änderungen nur am Tags-Feld. Ungewohnte YAML-Strukturen vor dem Schreiben zurückweisen. */
export function dailyTags(text: string, tag: string, parse: YamlParse): string {
  const header = front(text);
  if (!header) {
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    return ["---", "tags: [daily, " + JSON.stringify(tag) + "]", "---", ""].join(eol) + text;
  }
  const { yaml, eol, start, end } = header;
  const fields = parse(yaml) as Record<string, unknown> | null;
  if (fields != null && (typeof fields !== "object" || Array.isArray(fields))) throw new Error("handoff-invalid-frontmatter");
  const tags = fields?.tags;
  const existing: unknown[] = Array.isArray(tags) ? tags : tags == null ? [] : [tags];
  if (!existing.every(t => typeof t === "string")) throw new Error("handoff-invalid-frontmatter");
  const extra = ["daily", tag].filter((v, i, all) => all.indexOf(v) === i && !existing.includes(v));
  if (!extra.length) return text;
  const values = extra.map(v => JSON.stringify(v));
  let updated = yaml;
  const key = /^tags[ \t]*:[ \t]*/m.exec(yaml);
  if (!fields || !Object.prototype.hasOwnProperty.call(fields, "tags")) {
    updated += "tags: [" + values.join(", ") + "]" + eol;
  } else if (key) {
    const at = key.index + key[0].length;
    const tail = yaml.slice(at);
    if (tail.startsWith("[")) {
      updated = yaml.slice(0, at + 1) + values.join(", ") + (existing.length ? ", " : "") + tail.slice(1);
    } else if (Array.isArray(tags)) {
      const first = /^( *)-([ \t]|\r?$)/m.exec(tail);
      if (!first) throw new Error("handoff-invalid-frontmatter");
      const pos = at + first.index;
      updated = yaml.slice(0, pos) + values.map(value => first[1] + "- " + value + eol).join("") + yaml.slice(pos);
    } else if (tags == null) {
      updated = yaml.slice(0, at) + " [" + values.join(", ") + "] " + tail;
    } else {
      const scalar = /^(?:"(?:\\.|[^"\\])*"|'(?:''|[^'])*'|[^#\r\n]+?)(?=[ \t]*(?:#|\r?$))/m.exec(tail);
      if (!scalar || scalar.index !== 0) throw new Error("handoff-invalid-frontmatter");
      updated = yaml.slice(0, at) + "[" + scalar[0] + ", " + values.join(", ") + "]" + tail.slice(scalar[0].length);
    }
  } else { throw new Error("handoff-invalid-frontmatter"); }
  const result = parse(updated) as { tags?: unknown };
  const resultingTags = result.tags;
  if (!Array.isArray(resultingTags) || ![...existing, ...extra].every(v => resultingTags.includes(v))) throw new Error("handoff-invalid-frontmatter");
  return text.slice(0, start) + updated + text.slice(end);
}

/** Projektüberschrift und Eintrag außerhalb von Frontmatter und Markdown-Codezäunen prüfen. */
export function dailyEntry(text: string, heading: string, lines: string[], marker: string): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const entry = lines.join(eol) + " " + marker;
  const header = front(text);
  let fence = "";
  let inSection = false;
  let sectionEnd: number | undefined;
  let verified = false;
  let pos = 0;
  let markerCount = 0;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\r$/, "");
    if (header && pos <= header.end) { pos += raw.length + 1; continue; }
    const delim = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (delim && (!fence || (delim[1][0] === fence[0] && delim[1].length >= fence.length && !delim[2].trim()))) {
      fence = fence ? "" : delim[1];
    } else if (!fence && /^#{1,2}[ \t]/.test(line)) {
      if (inSection) sectionEnd = pos;
      inSection = line.trimEnd() === "## " + heading;
      if (inSection && sectionEnd !== undefined) throw new Error("handoff-file-conflict");
    }
    if (line.includes(marker)) {
      markerCount++;
      const end = pos + line.length;
      const start = end - entry.length;
      verified = !fence && inSection && start >= 0 && text.slice(start, end) === entry &&
        (start === 0 || text[start - 1] === "\n");
    }
    pos += raw.length + 1;
  }
  if (markerCount) {
    if (markerCount !== 1 || !verified) throw new Error("handoff-file-conflict");
    return text;
  }
  const position = sectionEnd ?? text.length;
  const before = text.slice(0, position);
  const separator = before && !before.endsWith("\n") ? eol : "";
  return before + separator + (!inSection && sectionEnd === undefined ? "## " + heading + eol : "") +
    entry + eol + text.slice(position);
}
