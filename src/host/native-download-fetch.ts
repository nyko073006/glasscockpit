import { type App, type PluginManifest, requestUrl } from "obsidian";
import { NATIVE_DOWNLOAD_TIMEOUT_MS } from "../core/constants";
import { NativeDownloadError } from "../core/native-verify";
import type { Texts } from "../core/texts/en";
import type { Platform } from "../core/platform-path";
import { vaultBasePath } from "./host-platform";
import { defaultClearQuarantine, defaultExtract, type DownloadDeps, windowsExtract } from "./native-download";

/** Die einzige Stelle, die für den Binär-Download ins Netz geht: requestUrl mit Zeitlimit (nie fetch). */
async function fetchBytes(url: string, t: Texts): Promise<{ status: number; bytes: Uint8Array }> {
  let timer: number | undefined;
  try {
    const limit = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(new NativeDownloadError((t) => t["settings.native.err.timeout"](NATIVE_DOWNLOAD_TIMEOUT_MS / 1000), t)), NATIVE_DOWNLOAD_TIMEOUT_MS);
    });
    const res = await Promise.race([requestUrl({ url, method: "GET", throw: false }), limit]);
    return { status: res.status, bytes: new Uint8Array(res.arrayBuffer) };
  } catch (fehler) {
    if (fehler instanceof NativeDownloadError) throw fehler;
    const msg = fehler instanceof Error ? fehler.message : String(fehler);
    throw new NativeDownloadError((t) => t["settings.native.err.noNet"](msg), t);
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Die echten Abhängigkeiten des Downloads je Plattform. Mac: ditto und xattr. Windows: tar.exe und kein Quarantäne-Schritt
 * (es gibt dort kein xattr, und die Bytes schreibt das Plugin selbst, nicht ein Browser).
 */
export function realDownloadDeps(platform: Platform, t: Texts): DownloadDeps {
  const fetch = (url: string) => fetchBytes(url, t);
  if (platform === "win32") return { fetchBytes: fetch, extract: (zip, dest) => windowsExtract(zip, dest, undefined, undefined, t), clearQuarantine: async () => {} };
  return { fetchBytes: fetch, extract: (zip, dest) => defaultExtract(zip, dest, t), clearQuarantine: (dir) => defaultClearQuarantine(dir, t) };
}

/** Absoluter Plugin-Ordner, oder null, wenn der Vault nicht im Dateisystem liegt. */
export function pluginDirOf(app: App, manifest: PluginManifest): string | null {
  const base = vaultBasePath(app);
  if (base === null || !manifest.dir) return null;
  return `${base}/${manifest.dir}`;
}
