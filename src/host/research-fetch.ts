import { requestUrl } from "obsidian";
import { de } from "../core/texts/de";
import { RESEARCH_TIMEOUT_MS } from "../core/constants";
import { describeFailure, type FetchOutcome, parseSearchResponse, type ResearchSearch, searchUrl } from "../core/research";

/**
 * Eine GitHub-Suche, ohne Token (öffentliche Suche, wenige Anfragen je Minute). Die einzige Research-Stelle mit
 * requestUrl. Fehler kommen als Ergebnis zurück, nie als Wurf: der Aufrufer ersetzt damit nur den Abschnitt der Suche.
 */
export async function fetchSearch(s: ResearchSearch): Promise<FetchOutcome> {
  const timeout = new Error("timeout");
  let timer: number | undefined;
  try {
    // requestUrl kennt kein Zeitlimit: ein hängender Abruf darf den Lauf nicht sperren.
    const limit = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(timeout), RESEARCH_TIMEOUT_MS);
    });
    const res = await Promise.race([requestUrl({
      url: searchUrl(s),
      method: "GET",
      headers: { Accept: "application/vnd.github+json" },
      throw: false,
    }), limit]);
    if (res.status === 200) {
      const items = parseSearchResponse(res.text);
      return items === null ? { ok: false, error: de["research.noResponse"] } : { ok: true, items };
    }
    return { ok: false, error: describeFailure(res.status, res.headers, res.text, Date.now()) };
  } catch (fehler) {
    const msg = fehler instanceof Error ? fehler.message : String(fehler);
    return { ok: false, error: fehler === timeout ? de["research.timeout"](RESEARCH_TIMEOUT_MS / 1000) : de["research.network"](msg) };
  } finally {
    window.clearTimeout(timer);
  }
}
