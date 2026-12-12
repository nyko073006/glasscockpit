import { createHash, randomUUID } from "node:crypto";
import type { Language } from "../core/i18n";
import type { CatalogFile } from "../core/handoff-catalog";
import type { HandoffRecord } from "../core/handoff-transfer";
import type { DeliveryStatus } from "./handoff-transfer";

interface CatalogStart {
  language: Language; path: string; cwd: string; task: string; requestId: string;
  validate(): Promise<void>; taken(): Promise<void>;
}
interface CatalogHost {
  language: Language;
  records(): HandoffRecord[];
  current(file: CatalogFile): Promise<CatalogFile[]>;
  start(selection: CatalogStart): Promise<DeliveryStatus>;
  mark(file: CatalogFile): Promise<void>;
}

/** Eine erneute Auswahl nach Nichtversand/Unklarheit setzt genau diesen Vorgang fort,
 * auch nach Neustart des Plugins. Die UUID unterscheidet spätere bewusste Neustarts. */
export class CatalogRequests {
  private readonly pending = new Map<string, string>();

  async take(origin: CatalogFile, task: string, host: CatalogHost): Promise<DeliveryStatus> {
    const identity = JSON.stringify([origin.main, origin.path, origin.cwd, origin.content]);
    const binding = "." + createHash("sha256").update(identity).digest("hex");
    const markTarget = origin.source === "vault" ? origin : origin.vaultTwin;
    const records = host.records();
    const cached = this.pending.get(binding);
    const finished = !markTarget && records.some(r => r.requestId === cached && r.status === "confirmed");
    const prior = records.find(r => r.requestId.endsWith(binding) &&
      (r.status !== "confirmed" || !!markTarget));
    const requestId = (finished ? undefined : cached) ?? prior?.requestId ?? randomUUID() + "." + host.language + binding;
    this.pending.set(binding, requestId);
    const verify = async (file: CatalogFile) => {
      const current = await host.current(file);
      if (!current.some(f => f.source === file.source && f.main === file.main && f.path === file.path &&
          f.cwd === file.cwd && f.content === file.content && (!origin.vaultTwin || f.physicalId === file.physicalId)))
        throw Error("handoff-binding-changed");
    };
    const validate = async () => {
      await verify(origin);
      if (origin.vaultTwin) await verify(origin.vaultTwin);
    };
    const taken = async () => {
      if (markTarget) { await validate(); await host.mark(markTarget); }
    };
    // Der Text der ersten Nachricht bleibt selbst nach einem Sprachwechsel beim Wiederholen gleich.
    const language = requestId.split(".").at(-2) === "en" ? "en" : "de";
    const status = await host.start({ language, path: origin.path, cwd: origin.cwd, task, requestId, validate, taken });
    if (status === "confirmed" && this.pending.get(binding) === requestId) this.pending.delete(binding);
    return status;
  }
}
