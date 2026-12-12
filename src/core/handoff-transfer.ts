import { createHash } from "node:crypto";

export type HandoffTargetKind = "claude" | "codex";

interface HandoffIdentity {
  sourceId: string;
  requestId: string;
  startedDay: string;
}

interface HandoffDetails {
  targetKind: HandoffTargetKind;
  targetCwd: string;
  handoffPath: string;
  /** Vergleich bei Wiederholung. Der Folgeauftrag selbst steht nur in der zugelassenen Übergabedatei. */
  nextTaskHash: string;
}

type BoundStatus = "reserved" | "awaiting-confirmation" | "confirmed" | "uncertain";
type BoundTransfer = HandoffIdentity & HandoffDetails & { status: BoundStatus; targetId: string; attempt?: number };

export type HandoffRecord =
  | (HandoffIdentity & { status: "storing" })
  | (HandoffIdentity & HandoffDetails & { status: "ready" })
  | BoundTransfer;

type TransitionFailure = { ok: false; reason: "invalid" | "unknown-request" | "wrong-state" | "conflict" };
type TransitionResult = { ok: true; changed: boolean; transfer: HandoffRecord } | TransitionFailure;
export type HandoffResult = TransitionResult | { ok: false; reason: "save-failed" };
type Transition = (records: readonly HandoffRecord[]) => TransitionResult;
export type CommitHandoff = (transition: Transition) => Promise<HandoffResult>;

const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const isDay = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const isKind = (value: unknown): value is HandoffTargetKind => value === "claude" || value === "codex";
const isBound = (status: unknown): status is BoundStatus =>
  status === "reserved" || status === "awaiting-confirmation" || status === "confirmed" || status === "uncertain";
const success = (transfer: HandoffRecord, changed: boolean): TransitionResult => ({ ok: true, transfer, changed });

/** Dauerhafte Zustandswechsel. Der Speicher führt Prüfung und Übernahme in derselben Schreibreihenfolge aus. */
export class HandoffTransfer {
  private readonly read: () => readonly HandoffRecord[];
  private readonly commit: CommitHandoff;
  private readonly sessionExists: (id: string) => boolean;

  constructor(read: () => readonly HandoffRecord[], commit: CommitHandoff, sessionExists: (id: string) => boolean) {
    this.read = read;
    this.commit = commit;
    this.sessionExists = sessionExists;
  }

  all(): HandoffRecord[] {
    return this.read().map((transfer) => ({ ...transfer }));
  }

  get(requestId: string): HandoffRecord | null {
    const transfer = this.read().find((record) => record.requestId === requestId);
    return transfer ? { ...transfer } : null;
  }

  begin(sourceId: string, requestId: string, startedDay: string): Promise<HandoffResult> {
    return this.commit((records) => {
      if (!isText(sourceId) || !isText(requestId) || !isDay(startedDay)) return { ok: false, reason: "invalid" };
      const prior = records.find((record) => record.requestId === requestId);
      if (!prior) return success({ sourceId, requestId, startedDay, status: "storing" }, true);
      if (prior.sourceId !== sourceId || prior.startedDay !== startedDay) return { ok: false, reason: "conflict" };
      return success(prior, false);
    });
  }

  ready(requestId: string, targetKind: HandoffTargetKind, targetCwd: string, handoffPath: string, nextTask: string): Promise<HandoffResult> {
    return this.update(requestId, (prior) => {
      if (!isKind(targetKind) || !isText(targetCwd) || !isText(handoffPath) || !isText(nextTask)) {
        return { ok: false, reason: "invalid" };
      }
      const nextTaskHash = createHash("sha256").update(JSON.stringify(nextTask)).digest("hex");
      if (prior.status === "storing") {
        return success({ ...prior, status: "ready", targetKind, targetCwd, handoffPath, nextTaskHash }, true);
      }
      if (prior.targetKind !== targetKind || prior.targetCwd !== targetCwd ||
          prior.handoffPath !== handoffPath || prior.nextTaskHash !== nextTaskHash) {
        return { ok: false, reason: "conflict" };
      }
      return success(prior, false);
    });
  }

  bindTarget(requestId: string, targetId: string): Promise<HandoffResult> {
    return this.update(requestId, (prior, records) => {
      if (!isText(targetId) || prior.sourceId === targetId) return { ok: false, reason: "invalid" };
      if (prior.status === "storing") return { ok: false, reason: "wrong-state" };
      if (prior.status === "ready") {
        if (this.sessionExists(targetId) || records.some((record) =>
          record.sourceId === targetId || ("targetId" in record && record.targetId === targetId))) {
          return { ok: false, reason: "conflict" };
        }
        return success({ ...prior, status: "reserved", targetId }, true);
      }
      return prior.targetId === targetId ? success(prior, false) : { ok: false, reason: "conflict" };
    });
  }

  /** Muss vor jedem möglichen Versand dauerhaft gelingen. Nur changed: true erteilt den einmaligen Startauftrag. */
  expectConfirmation(requestId: string, targetId: string): Promise<HandoffResult> {
    return this.advanceTarget(requestId, targetId, "awaiting-confirmation", ["reserved"]);
  }

  /** Nur zum nachweislich ungesendeten Versuch. Die neue Generation verhindert, dass
   * verspätete Fehler oder ein älteres Wiederherstellungsabbild ihn überschreiben. */
  reserveUnsent(requestId: string, targetId: string, attempt: number): Promise<HandoffResult> {
    return this.update(requestId, prior => {
      if (!("targetId" in prior) || prior.targetId !== targetId || (prior.attempt ?? 0) !== attempt)
        return { ok: false, reason: "conflict" };
      if (prior.status !== "awaiting-confirmation") return { ok: false, reason: "wrong-state" };
      return success({ ...prior, status: "reserved", attempt: attempt + 1 }, true);
    });
  }

  confirm(requestId: string, targetId: string): Promise<HandoffResult> {
    return this.advanceTarget(requestId, targetId, "confirmed", ["awaiting-confirmation", "uncertain"]);
  }

  markUncertain(requestId: string, targetId: string): Promise<HandoffResult> {
    return this.advanceTarget(requestId, targetId, "uncertain", ["awaiting-confirmation"]);
  }

  private advanceTarget(requestId: string, targetId: string, status: BoundStatus, from: readonly BoundStatus[]): Promise<HandoffResult> {
    return this.update(requestId, (prior) => {
      if (!("targetId" in prior)) return { ok: false, reason: "wrong-state" };
      if (prior.targetId !== targetId) return { ok: false, reason: "conflict" };
      if (prior.status === status) return success(prior, false);
      if (!from.includes(prior.status)) return { ok: false, reason: "wrong-state" };
      return success({ ...prior, status }, true);
    });
  }

  private update(
    requestId: string,
    fn: (transfer: HandoffRecord, records: readonly HandoffRecord[]) => TransitionResult,
  ): Promise<HandoffResult> {
    return this.commit((records) => {
      const transfer = records.find((record) => record.requestId === requestId);
      return transfer ? fn(transfer, records) : { ok: false, reason: "unknown-request" };
    });
  }
}

function parseHandoffRecord(value: unknown): HandoffRecord | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const { sourceId, requestId, startedDay, status, targetKind, targetCwd, handoffPath, nextTaskHash, targetId, attempt } =
    value as Record<string, unknown>;
  if (!isText(sourceId) || !isText(requestId) || !isDay(startedDay)) return null;
  const identity = { sourceId, requestId, startedDay };
  if (status === "storing") return { ...identity, status };
  if (!isKind(targetKind) || !isText(targetCwd) || !isText(handoffPath) ||
      typeof nextTaskHash !== "string" || !/^[0-9a-f]{64}$/.test(nextTaskHash)) return null;
  const details = { ...identity, targetKind, targetCwd, handoffPath, nextTaskHash };
  if (status === "ready") return { ...details, status };
  if (!isBound(status) || !isText(targetId) || targetId === sourceId) return null;
  if (attempt !== undefined && (typeof attempt !== "number" || !Number.isSafeInteger(attempt) || attempt < 0)) return null;
  return { ...details, status, targetId, ...(typeof attempt === "number" ? { attempt } : {}) };
}

export function parseHandoffTransfers(raw: unknown): HandoffRecord[] {
  if (!Array.isArray(raw)) return [];
  const records = new Map<string, HandoffRecord>();
  const targets = new Set<string>();
  for (const value of raw) {
    const record = parseHandoffRecord(value);
    if (!record || records.has(record.requestId)) continue;
    if ("targetId" in record) {
      if (targets.has(record.targetId)) continue;
      targets.add(record.targetId);
    }
    records.set(record.requestId, record);
  }
  return [...records.values()];
}

const PROGRESS: Record<HandoffRecord["status"], number> = {
  storing: 0, ready: 1, reserved: 2, "awaiting-confirmation": 3, uncertain: 4, confirmed: 5,
};

function sameHandoff(a: HandoffRecord, b: HandoffRecord): boolean {
  if (a.sourceId !== b.sourceId || a.startedDay !== b.startedDay) return false;
  if (a.status === "storing" || b.status === "storing") return true;
  if (a.targetKind !== b.targetKind || a.targetCwd !== b.targetCwd ||
      a.handoffPath !== b.handoffPath || a.nextTaskHash !== b.nextTaskHash) return false;
  return !("targetId" in a && "targetId" in b) || a.targetId === b.targetId;
}

/** Bei gleicher Identität gilt der weiter fortgeschrittene Zustand. Widersprüche sind nicht auflösbar. */
export function mergeHandoffProgress(
  primary: readonly HandoffRecord[],
  recovery: readonly HandoffRecord[],
): HandoffRecord[] | null {
  const merged = new Map(primary.map((record) => [record.requestId, record]));
  for (const record of recovery) {
    const earlier = merged.get(record.requestId);
    if (earlier && !sameHandoff(earlier, record)) return null;
    const generation = "targetId" in record ? record.attempt ?? 0 : 0;
    const previous = earlier && "targetId" in earlier ? earlier.attempt ?? 0 : 0;
    if (earlier && generation !== previous) {
      const older = generation < previous ? record : earlier;
      if (older.status === "confirmed" || older.status === "uncertain") return null;
    }
    if (!earlier || generation > previous || (generation === previous && PROGRESS[record.status] > PROGRESS[earlier.status]))
      merged.set(record.requestId, record);
  }
  const records = [...merged.values()];
  return parseHandoffTransfers(records).length === records.length ? records : null;
}
