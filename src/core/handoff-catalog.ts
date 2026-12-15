import { readFrontmatter, splitFrontmatter, type YamlParse } from "./frontmatter";
import { createdOf, isoDay, markTakenUp } from "./handoffs";

export interface CatalogFile {
  project: string; main: string; cwd: string; path: string; name: string;
  physicalId?: string;
  /** Nur bei zwei unterschiedlichen Startordnern für denselben zugelassenen Dateiknoten. */
  vaultTwin?: CatalogFile;
  source: "worktree" | "vault"; content: string; mtime: number;
}
export interface CatalogItem {
  title: string; day: string; task: string; origins: CatalogFile[];
}

export function catalog(files: readonly CatalogFile[], parse: YamlParse): CatalogItem[] {
  const groups = new Map<string, CatalogItem>();
  for (const file of files) {
    const { frontmatter } = splitFrontmatter(file.content);
    const { fields, body } = readFrontmatter(file.content, parse);
    if (file.source === "vault" && (fields.status !== "offen" ||
        !markTakenUp(file.content, isoDay(new Date(file.mtime))).ok)) continue;
    if (/^\s*>\s*(?:Ü|Ue)bernommen von\s/i.test(body)) continue;
    // Ältere Projekt-Handoffs ohne Status bleiben über ihren Dateinamen auffindbar.
    if (file.source === "worktree" && (fields.status ? fields.status !== "offen" : !/handoff/i.test(file.name))) continue;
    const title = fields.titel || fields.title || /^#\s+([^\n]+)/m.exec(body)?.[1].trim() || file.name;
    const day = createdOf(frontmatter ?? "", file.name, true) ?? isoDay(new Date(file.mtime));
    const key = JSON.stringify([file.main, file.name, file.content]);
    const existing = groups.get(key);
    if (existing) {
      existing.origins.push(file);
      if (day > existing.day) existing.day = day;
    } else {
      const section = /^#{1,6}\s+(?:Nächster Auftrag|Folgeauftrag|Next task)\s*\r?\n([\s\S]*?)(?=^#{1,6}\s|(?![\s\S]))/im.exec(body);
      const task = fields.naechster_auftrag || section?.[1].trim() || "";
      groups.set(key, { title, day, task, origins: [file] });
    }
  }
  for (const row of groups.values()) {
    const vaults = row.origins.filter(o => o.source === "vault");
    const unique = new Map<string, CatalogFile>();
    for (const origin of row.origins) {
      const twin = origin.source === "worktree" && vaults.find(v => v.path === origin.path ||
        (!!v.physicalId && v.physicalId === origin.physicalId));
      if (twin && twin.cwd === origin.cwd) continue;
      unique.set(JSON.stringify([origin.path, origin.cwd]), twin ? { ...origin, vaultTwin: twin } : origin);
    }
    row.origins = [...unique.values()].sort((a, b) => a.path.localeCompare(b.path));
    if (row.origins.length <= 1) continue;
    const { fields, body } = readFrontmatter(row.origins[0].content, parse);
    const declared = fields.source_cwd || fields.worktree ||
      /^\s*(?:[-*]\s+)?(?:Worktree|Quellworktree|Arbeitsordner):\s*`?([^`\n]+?)`?\s*$/im.exec(body)?.[1];
    // Nur unter bereits freigegebenen, tatsächlich vorhandenen Fassungen auswählen.
    const original = row.origins.find(o => o.source === "worktree" && o.cwd === declared);
    if (original) row.origins = row.origins.filter(o => o === original || o.source === "vault");
  }
  return [...groups.values()].sort((a, b) => b.day.localeCompare(a.day) ||
    a.title.localeCompare(b.title) || a.origins[0].path.localeCompare(b.origins[0].path));
}


export function catalogChoices(files: readonly CatalogFile[], parse: YamlParse) {
  return catalog(files, parse).map(item => {
    const first = item.origins[0];
    return { catalog: item, cwd: first.cwd, baseName: first.name,
      label: [first.project, item.title, item.day, item.task, first.path].filter(Boolean).join(" · ") };
  });
}
