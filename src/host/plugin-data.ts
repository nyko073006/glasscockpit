import { isDeepStrictEqual } from "node:util";
import { mergeHandoffProgress, parseHandoffTransfers, type HandoffRecord } from "../core/handoff-transfer";
import { SCHEMA_VERSION, type CockpitData } from "../core/session-model";

interface Generation {
  retire(): Promise<void>;
}

/** Koordination über neu ausgewertete Plugin-Module hinweg. Der Vault ist ein schwacher Schlüssel. */
const GENERATIONS = Symbol.for("glasscockpit.pluginDataGenerations");

export function openPluginDataGeneration(vault: object, path: string) {
  const scope = window as Window & { [GENERATIONS]?: WeakMap<object, Map<string, Generation>> };
  const vaults = scope[GENERATIONS] ??= new WeakMap<object, Map<string, Generation>>();
  let paths = vaults.get(vault);
  if (!paths) {
    paths = new Map<string, Generation>();
    vaults.set(vault, paths);
  }

  const ready = paths.get(path)?.retire() ?? Promise.resolve();
  let pending = ready;
  let closing: Promise<void> | null = null;
  let accepting = true;
  const seal = () => {
    accepting = false;
    return pending;
  };
  const generation = {
    retire: () => closing ?? seal(),
  };
  paths.set(path, generation);

  return {
    ready,
    current: () => accepting && paths.get(path) === generation,
    finish(flush: Promise<void>): void {
      closing ??= flush.then(seal, seal);
    },
    write(save: () => Promise<void>): Promise<void> {
      if (!accepting) return Promise.reject(new Error("PLUGIN_DATA_GENERATION_EXPIRED"));
      const work = pending.then(save);
      // Auch bei einem Save-Fehler muss die nächste Operation auf diesen Versuch warten.
      pending = work.then(() => undefined, () => undefined);
      return work;
    },
  };
}

/** Obsidian kann einen Adapterfehler im Schreibweg abfangen. Der Dateistand ist für Übergaben maßgeblich. */
function verifyPluginData(raw: string, expected: object): void {
  try {
    if (isDeepStrictEqual(JSON.parse(raw), JSON.parse(JSON.stringify(expected)))) return;
  } catch {
    // Die Fehlermeldung des JSON-Parsers kann Teile des Dateiinhalts enthalten.
  }
  throw new Error("PLUGIN_DATA_VERIFICATION_FAILED");
}

export const HANDOFF_RECOVERY_FILE = "handoff-recovery.json";

interface PluginDataFiles {
  readPrimary(): Promise<string>;
  savePrimary(data: CockpitData): Promise<void>;
  readRecovery(): Promise<string | null>;
  writeRecoveryAtomic(raw: string): Promise<void>;
}

function dataObject(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Ein beschädigter Datensatz gilt nicht als Beleg für einen leeren Übergabestand.
  }
  return null;
}

function readTransfers(raw: unknown): HandoffRecord[] | null {
  if (!Array.isArray(raw)) return null;
  const parsed = parseHandoffTransfers(raw);
  return parsed.length === raw.length ? parsed : null;
}

function primaryIsReadable(raw: string | null): boolean {
  if (raw === null) return true;
  const data = dataObject(raw);
  return data !== null && data.schemaVersion === SCHEMA_VERSION && Array.isArray(data.sessions) &&
    (!("handoffTransfers" in data) || readTransfers(data.handoffTransfers) !== null);
}

type RecoveryState = HandoffRecord[] | "missing" | "unreadable" | "unknown-history";

/** Hält die bestätigten Übergabemetadaten bei einem beschädigten Primärschreibvorgang verfügbar. */
export class PluginDataPersistence {
  private readonly files: PluginDataFiles;
  private recovery: HandoffRecord[] | null = null;
  private primaryAtLoad: "trusted" | "corrupt" | "unreadable" = "unreadable";
  private unknownHistory = false;

  constructor(files: PluginDataFiles) {
    this.files = files;
  }

  async recover(data: CockpitData, primary: string | null, readSucceeded = true): Promise<CockpitData> {
    if (readSucceeded) this.primaryAtLoad = primaryIsReadable(primary) ? "trusted" : "corrupt";
    const disk = await this.readRecovery();
    this.unknownHistory = disk === "unknown-history";
    if (!Array.isArray(disk)) return data;
    this.recovery = disk;
    const candidate = this.primaryAtLoad === "trusted" ? data.handoffTransfers ?? [] : [];
    const merged = mergeHandoffProgress(candidate, disk);
    if (merged === null || merged.length === 0) return data;
    return { ...data, handoffTransfers: merged };
  }

  async save(data: CockpitData, confirmOnDisk: boolean): Promise<void> {
    // Nach jedem Fehler entscheidet der tatsächlich lesbare Nebenstand, was wieder möglich ist.
    const disk = await this.readRecovery();
    if (disk === "unreadable") throw new Error("PLUGIN_DATA_RECOVERY_UNAVAILABLE");
    if (disk === "unknown-history") this.unknownHistory = true;

    const noEvidence = this.primaryAtLoad !== "trusted" && this.recovery === null && disk === "missing";
    if (this.unknownHistory || noEvidence) {
      // Normale Änderungen dürfen kaputte Altdaten reparieren. Vor dem Überschreiben dauerhaft
      // vermerken, dass ein fehlender Übergabedatensatz keinen ungesendeten Vorgang beweist.
      if (confirmOnDisk || (!this.unknownHistory && this.primaryAtLoad !== "corrupt")) {
        throw new Error("PLUGIN_DATA_RECOVERY_UNAVAILABLE");
      }
      if (disk !== "unknown-history") await this.writeRecovery({ version: 1, unknownHistory: true });
      this.unknownHistory = true;
      await this.files.savePrimary(data);
      return;
    }

    const onDisk = Array.isArray(disk) ? disk : [];
    const earlier = mergeHandoffProgress(this.recovery ?? [], onDisk);
    if (earlier !== null && (this.recovery !== null || Array.isArray(disk))) this.recovery = earlier;
    const candidate = data.handoffTransfers ?? [];
    const merged = earlier === null ? null : mergeHandoffProgress(candidate, earlier);
    if (merged === null || (confirmOnDisk && !isDeepStrictEqual(merged, candidate))) {
      throw new Error("PLUGIN_DATA_RECOVERY_CONFLICT");
    }
    if (!isDeepStrictEqual(merged, onDisk)) {
      await this.writeRecovery({ version: 1, handoffTransfers: merged });
      this.recovery = merged;
    }

    // Schon vor diesem Aufruf ist insbesondere eine mögliche Zustellung in der Wiederherstellung vermerkt.
    const snapshot = merged.length > 0 ? { ...data, handoffTransfers: merged } : data;
    await this.files.savePrimary(snapshot);
    if (confirmOnDisk) verifyPluginData(await this.files.readPrimary(), snapshot);
  }

  private async readRecovery(): Promise<RecoveryState> {
    try {
      const raw = await this.files.readRecovery();
      if (raw === null) return "missing";
      const stored = dataObject(raw);
      if (stored?.version === 1) {
        if (stored.unknownHistory === true) return "unknown-history";
        return readTransfers(stored.handoffTransfers) ?? "unreadable";
      }
    } catch {
      // Eine vorübergehend unlesbare Wiederherstellungsdatei darf nicht durch einen leeren Stand ersetzt werden.
    }
    return "unreadable";
  }

  private async writeRecovery(snapshot: object): Promise<void> {
    const raw = JSON.stringify(snapshot);
    try {
      await this.files.writeRecoveryAtomic(raw);
      if (await this.files.readRecovery() === raw) return;
    } catch {
      // Der nächste Schreibversuch liest den tatsächlichen Stand der Nebenstelle erneut.
    }
    throw new Error("PLUGIN_DATA_RECOVERY_WRITE_FAILED");
  }
}
