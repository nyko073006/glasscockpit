import type { HandoffTransfer, HandoffTargetKind } from "../core/handoff-transfer";
import { spawn } from "node:child_process";
import { descendsFrom } from "../core/ide-clients";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { join, relative } from "node:path";
import { conversationId, isUuid, type SessionRecord } from "../core/session-model";
import { PROVIDER_IDS, isProviderId, providerFor, type ProviderId } from "../core/providers";
import { initializeResult, jsonResult, parseMessage, RPC, rpcError, rpcResult, textResult } from "../core/ide-protocol";
import { HandoffWriter, handoffWriteReason, type HandoffDraft, type HandoffWriteConfig } from "./handoff-write";
import type { TFile, Vault } from "obsidian";
import type { SessionStore } from "../core/session-store";
import type { Texts } from "../core/texts/en";
import { readFrontmatter, type YamlParse } from "../core/frontmatter";
import { isoDay, markTakenUp } from "../core/handoffs";
import { checkHandoffPath, type HandoffTargetRequest } from "./handoff-project";

export const handoffHash = (prompt: string) => createHash("sha256").update(prompt).digest("hex");
export const HANDOFF_HOOK_ENV = "GLASSCOCKPIT_HANDOFF_EVENT";
const object = (value: unknown): value is Record<string, unknown> => typeof value === "object" && !!value && !Array.isArray(value);
const string = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";

/** Der Hook sendet auch bei normalen Benutzereingaben ausschließlich deren Prüfsumme. */
export const HANDOFF_HOOK = `exec /usr/bin/perl -MJSON::PP -MIO::Socket::UNIX -MEncode -MDigest::SHA=sha256_hex -e '
my $d = eval { decode_json(do { local $/; <STDIN> }) }; exit unless ref($d) eq "HASH";
my $event = $d->{hook_event_name} // ""; exit unless $event eq "SessionStart" || $event eq "UserPromptSubmit";
my %r = map { $_ => $d->{$_} } qw(session_id cwd source transcript_path turn_id);
$r{event} = $event;
$r{hash} = sha256_hex(Encode::encode_utf8($d->{prompt})) if $event eq "UserPromptSubmit" && defined $d->{prompt} && !ref($d->{prompt});
my $s = IO::Socket::UNIX->new(Type => SOCK_STREAM, Peer => $ENV{GLASSCOCKPIT_HANDOFF_EVENT}) or exit;
my $old = select($s); $| = 1; select($old);
print $s encode_json(\\%r), "\\n"; local $SIG{ALRM} = sub { exit }; alarm 5; scalar <$s>; alarm 0; close $s;
if ($event eq "SessionStart" && defined $ENV{GLASSCOCKPIT_HANDOFF_ROUTINE}) { print encode_json({hookSpecificOutput => {hookEventName => "SessionStart", additionalContext => Encode::decode_utf8($ENV{GLASSCOCKPIT_HANDOFF_ROUTINE})}}); }'
`.trim();

export interface HandoffChannelHost {
  kind: ProviderId;
  cwd: string;
  live(): boolean;
  ptyPid(): number | undefined;
  closed?(): Promise<void>;
  sessionStarted?(): void;
  instructions: string;
  error(error: unknown): string;
  begin(conversation: string, options: HandoffTargetRequest, repeat?: string): Promise<{ requestId: string; [key: string]: unknown }>;
  complete(conversation: string, requestId: string, options: HandoffTargetRequest, draft: HandoffDraft): Promise<unknown>;
  receive(conversation: string, hash: string): Promise<void>;
}

function isHandoffTarget(value: unknown): value is ProviderId {
  return isProviderId(value) && providerFor(value)?.handoff === true;
}

const targetProperties = { targetKind: { enum: PROVIDER_IDS.filter(isHandoffTarget) }, directory: { enum: ["same", "main"] } };
const schemas = [
  { name: "handoff_begin", description: "Validate project and destination before supplying any conversation content.", inputSchema: { type: "object", properties: { ...targetProperties, requestId: { type: "string" } }, additionalProperties: false } },
  { name: "handoff_complete", description: "Store the authorized handoff and open its destination.", inputSchema: { type: "object", properties: { requestId: { type: "string" }, markdown: { type: "string" }, nextTask: { type: "string" }, daily: { type: "array", items: { type: "string" }, minItems: 3, maxItems: 3 } }, required: ["requestId", "markdown", "nextTask", "daily"], additionalProperties: false } },
];

/** macOS LOCAL_PEERPID am akzeptierten Socket. Die Verbindung muss zu einem
 * Nachfahren der bei spawn registrierten PTY gehören, auch bei bekanntem Socketpfad. */
async function peerBelongsTo(socket: Socket, ancestor: number | undefined): Promise<boolean> {
  if (!ancestor) return false;
  const script = `open(my $s, "+<&=3") or exit 1;
my $peer = getsockopt($s, 0, 2); exit 1 unless defined($peer);
print unpack("i", $peer), "\\n";
open(my $ps, "-|", "/bin/ps", "-axo", "pid=,ppid=") or exit 1; print while <$ps>; close($ps) or exit 1;`;
  return new Promise(resolve => {
    const child = spawn("/usr/bin/perl", ["-e", script], {
      stdio: ["ignore", "pipe", "ignore", socket], timeout: 2000, windowsHide: true,
    });
    let text = "";
    child.stdout!.on("data", chunk => { text += chunk; });
    child.on("error", () => resolve(false));
    child.on("close", code => {
      if (code !== 0) return resolve(false);
      const [peer, ...rows] = text.trim().split("\n");
      const parents = new Map<number, number>();
      for (const row of rows) {
        const [pid, ppid] = row.trim().split(/\s+/).map(Number);
        parents.set(pid, ppid);
      }
      resolve(descendsFrom(Number(peer), ancestor, pid => parents.get(pid) ?? null));
    });
  });
}

/** Zwei unbenannte Fähigkeiten pro PTY in einem nur für den Benutzer zugänglichen Verzeichnis.
 * Auf dem Werkzeug-Socket existiert keine Methode, die einen Empfang bestätigen könnte. */
export async function openHandoffChannel(host: HandoffChannelHost) {
  const provider = providerFor(host.kind);
  if (!provider?.handoff) throw Error();
  const hookFile = provider.signals === "hook-file";
  const dir = await mkdtemp("/tmp/glasscockpit-");
  const rpcPath = join(dir, "mcp");
  const hookPath = join(dir, "events");
  const sockets = new Set<Socket>();
  const bound = new Map<string, HandoffTargetRequest>();
  let conversation: string | null = null;
  let closed = false;
  let firstSession: string | null = null;
  const active = (id: string) => !closed && host.live() && conversation === id;
  async function rpc(line: string) {
    const req = parseMessage(line);
    if (req.kind !== "request") return null;
    const params = object(req.params) ? req.params : {};
    if (req.method === "initialize") return rpcResult(req.id, { ...initializeResult(params.protocolVersion), instructions: host.instructions });
    if (req.method === "ping") return rpcResult(req.id, {});
    if (req.method === "tools/list") return rpcResult(req.id, { tools: schemas });
    if (req.method !== "tools/call") return rpcError(req.id, RPC.METHOD_NOT_FOUND, "Unknown method");
    const id = conversation;
    try {
      if (!id || !active(id) || !object(params.arguments)) throw Error();
      const a = params.arguments;
      if (params.name === "handoff_begin") {
        if (Object.keys(a).some(k => !["requestId", "targetKind", "directory"].includes(k)) ||
            (a.targetKind !== undefined && !isHandoffTarget(a.targetKind)) ||
            (a.directory !== undefined && a.directory !== "same" && a.directory !== "main") ||
            (a.requestId !== undefined && !string(a.requestId))) throw Error();
        const options: HandoffTargetRequest = { targetKind: a.targetKind, directory: a.directory };
        const result = await host.begin(id, options, a.requestId);
        if (!active(id)) throw Error();
        bound.set(result.requestId, options);
        return rpcResult(req.id, jsonResult(result));
      }
      if (params.name !== "handoff_complete" || !string(a.requestId) || !bound.has(a.requestId) ||
          !string(a.markdown) || !string(a.nextTask) || !Array.isArray(a.daily) ||
          a.daily.length !== 3 || !a.daily.every(string)) throw Error();
      const result = await host.complete(id, a.requestId, bound.get(a.requestId)!, {
        markdown: a.markdown, nextTask: a.nextTask, daily: a.daily as [string,string,string],
      });
      return rpcResult(req.id, jsonResult(result));
    } catch (error) { return rpcResult(req.id, { ...textResult(host.error(error)), isError: true }); }
  }
  async function event(line: string) {
    const d: unknown = JSON.parse(line);
    if (closed || !host.live() || !object(d) || !isUuid(d.session_id) || d.cwd !== host.cwd) return null;
    const id = d.session_id.toLowerCase();
    if (hookFile && (!string(d.transcript_path) || !d.transcript_path.startsWith("/") || !d.transcript_path.toLowerCase().endsWith("-" + id + ".jsonl"))) return null;
    if (d.event === "SessionStart" && ["startup","resume","clear","fork"].includes(String(d.source))) {
      if (conversation !== id) bound.clear();
      firstSession ??= id;
      conversation = id;
      host.sessionStarted?.();
    } else if (d.event === "UserPromptSubmit" && active(id) && id === firstSession && typeof d.hash === "string" && /^[a-f0-9]{64}$/.test(d.hash) &&
               (!hookFile || string(d.turn_id))) await host.receive(id, d.hash);
    return null;
  }
  function server(dispatch: (line: string) => Promise<unknown>) {
    return createServer({ pauseOnConnect: true }, socket => {
      if (closed || sockets.size >= 32) { socket.destroy(); return; }
      sockets.add(socket);
      socket.once("close", () => sockets.delete(socket));
      socket.on("error", () => socket.destroy());
      void peerBelongsTo(socket, host.ptyPid()).then(ok => {
        if (ok && !closed && host.live()) socket.resume(); else socket.destroy();
      }, () => socket.destroy());
      socket.setEncoding("utf8");
      let buffer = "";
      let pending = Promise.resolve();
      socket.on("data", (chunk: string) => {
        buffer += chunk;
        if (Buffer.byteLength(buffer) > 1024 * 1024) { socket.destroy(); return; }
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        for (const line of lines) pending = pending.then(async () => {
          if (closed) return;
          const response = await dispatch(line);
          if (!socket.destroyed) {
            if (response) socket.write(JSON.stringify(response) + "\n");
            else if (dispatch === event) socket.end("ok\n");
          }
        }).catch(() => { socket.destroy(); });
      });
    });
  }
  const mcp = server(rpc), events = server(event);
  async function close() {
    if (closed) return;
    closed = true;
    for (const socket of sockets) socket.destroy();
    for (const server of [mcp, events]) if (server.listening) server.close();
    try { await rm(dir, { recursive: true, force: true }); }
    finally { await host.closed?.(); }
  }
  try {
    for (const [server, path] of [[mcp, rpcPath], [events, hookPath]] as const) {
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(path, () => { server.off("error", reject); resolve(); });
      });
    }
  } catch (e) { await close(); throw e; }
  return { rpcPath, hookPath, close, active };
}


export interface HandoffDelivery {
  requestId: string;
  sourceId: string;
  kind: HandoffTargetKind;
  cwd: string;
  prompt: string;
  sourceLive?(): boolean;
  /** Projekt, Pfad, Folgeauftrag und gebundene Quelle direkt vor dem Start erneut prüfen. */
  validate(): Promise<void>;
  taken(): Promise<void>;
}
export type DeliveryStatus = "reserved" | "uncertain" | "confirmed" | "mark-failed";

interface DeliveryHost {
  transfers: HandoffTransfer;
  available(program: HandoffTargetKind): Promise<boolean>;
  open(targetId: string, input: HandoffDelivery): Promise<void>;
  uuid(): string;
  waitMs: number;
}

interface PendingDelivery {
  input: HandoffDelivery;
  hash: string;
  receipt(): void;
  attempt: number | null;
  spawned: boolean;
  completion?: Promise<DeliveryStatus>;
}
export class HandoffDeliveryHost {
  private pending = new Map<string, PendingDelivery>();
  private running = new Map<string, Promise<DeliveryStatus>>();
  private readonly host: DeliveryHost;
  constructor(host: DeliveryHost) { this.host = host; }

  ownsStart(targetId: string): boolean {
    const waiting = this.pending.get(targetId);
    return !!waiting && !waiting.spawned && this.running.has(waiting.input.requestId);
  }

  spawned(id: string, input: HandoffDelivery) {
    const waiting = this.pending.get(id);
    if (waiting?.input === input) waiting.spawned = true;
  }

  /** Ende exakt dieser gestarteten PTY. Die dauerhafte Unsicherheit sperrt einen
   * Zweitversand, der normale Neustart darf ohne alten Prompt weitergehen. */
  async targetClosed(id: string, input: HandoffDelivery) {
    const waiting = this.pending.get(id);
    if (waiting?.input !== input || !waiting.spawned) return;
    this.pending.delete(id);
    if (waiting.completion) await waiting.completion;
    else await this.host.transfers.markUncertain(input.requestId, id);
    waiting.receipt();
  }

  deliver(input: HandoffDelivery): Promise<DeliveryStatus> {
    const record = this.host.transfers.get(input.requestId);
    if (!record || record.sourceId !== input.sourceId) return Promise.reject(Error("handoff-binding-changed"));
    const current = this.running.get(input.requestId);
    if (current) return current;
    const run = this.start(input).finally(() => this.running.delete(input.requestId));
    this.running.set(input.requestId, run);
    return run;
  }

  private async start(input: HandoffDelivery): Promise<DeliveryStatus> {
    let record = this.host.transfers.get(input.requestId);
    if (!record || record.status === "storing" || record.sourceId !== input.sourceId ||
        record.targetKind !== input.kind || record.targetCwd !== input.cwd) throw Error();
    if (record.status === "confirmed") {
      try { await input.taken(); } catch { return "mark-failed"; }
      return "confirmed";
    }
    await input.validate();
    if (!await this.host.available(input.kind)) throw Error("handoff-program-unavailable");
    if (record.status === "ready") {
      const bound = await this.host.transfers.bindTarget(input.requestId, this.host.uuid());
      if (!bound.ok) throw Error();
      record = bound.transfer;
    }
    if (!("targetId" in record)) throw Error();
    const id = record.targetId;
    if (record.status !== "reserved") {
      if (record.status === "awaiting-confirmation") await this.host.transfers.markUncertain(input.requestId, id);
      return "uncertain";
    }
    let receipt!: () => void;
    const received = new Promise<void>(resolve => { receipt = resolve; });
    const waiting: PendingDelivery = { input, hash: handoffHash(input.prompt), receipt, attempt: null, spawned: false };
    this.pending.set(id, waiting);
    try { await this.host.open(id, input); }
    catch (error) {
      if (waiting.attempt === null) { this.pending.delete(id); throw error; }
    }
    let timer: number | undefined;
    try {
      await Promise.race([received, new Promise<void>(resolve => { timer = window.setTimeout(resolve, this.host.waitMs); })]);
    } finally { window.clearTimeout(timer); }
    if (waiting.completion) return waiting.completion;
    if (waiting.attempt === null) { this.pending.delete(id); return "reserved"; }
    await this.host.transfers.markUncertain(input.requestId, id);
    return waiting.completion ?? "uncertain";
  }

  async authorize(id: string, input: HandoffDelivery): Promise<boolean> {
    const waiting = this.pending.get(id);
    if (!waiting || waiting.input !== input || waiting.attempt !== null) return false;
    await input.validate();
    const result = await this.host.transfers.expectConfirmation(input.requestId, id);
    if (!result.ok || !result.changed || !("targetId" in result.transfer)) return false;
    const attempt = result.transfer.attempt ?? 0;
    if (waiting !== this.pending.get(id) || input.sourceLive?.() === false) {
      await this.host.transfers.reserveUnsent(input.requestId, id, attempt);
      return false;
    }
    waiting.attempt = attempt;
    return true;
  }

  /** Ausschließlich nach dem synchronen, fehlgeschlagenen spawn bzw. Abbruch vor dem spawn. */
  async unsent(id: string, input: HandoffDelivery) {
    const waiting = this.pending.get(id);
    if (waiting?.input !== input) return;
    if (waiting.attempt !== null) {
      const reset = await this.host.transfers.reserveUnsent(input.requestId, id, waiting.attempt);
      if (reset.ok) waiting.attempt = null;
    }
    waiting.receipt();
  }

  async receive(id: string, input: HandoffDelivery, hash: string) {
    const waiting = this.pending.get(id);
    if (!waiting || waiting.attempt === null || waiting.input !== input || waiting.hash !== hash) return;
    if (waiting.completion) { await waiting.completion; return; }
    waiting.completion = (async (): Promise<DeliveryStatus> => {
      const result = await this.host.transfers.confirm(input.requestId, id);
      if (!result.ok) {
        waiting.completion = undefined;
        return "uncertain";
      }
      try { await input.taken(); return "confirmed"; }
      catch { return "mark-failed"; }
      finally {
        waiting.receipt();
        this.pending.delete(id);
      }
    })();
    await waiting.completion;
  }
}

interface HandoffSessionHost {
  sessionStarted?(): void;
  store: SessionStore;
  vault: Pick<Vault, "getFolderByPath" | "getFileByPath" | "process" | "create">;
  root: string;
  config(): Promise<HandoffWriteConfig>;
  cachedRepo(file: TFile): string | null;
  deliveries: HandoffDeliveryHost;
  texts(): Texts;
  parse: YamlParse;
  ptyPid(): number | undefined;
  live(channel: Awaited<ReturnType<typeof openHandoffChannel>>): boolean;
}

/** Ordnet Quelle, Werkzeug, Ablage und Start zu. Der Renderer liefert nur seine Host-Abhängigkeiten. */
export async function openHandoffSession(ctx: HandoffSessionHost, record: SessionRecord, delivery?: HandoffDelivery) {
  const { store, root, vault } = ctx;
  const config = () => ctx.config();
  const provider = providerFor(record.kind);
  if (!provider?.handoff) throw Error();
  const kind = provider.id;
  const writer = (conversationId: string) => new HandoffWriter({
    vault, cachedRepo: file => ctx.cachedRepo(file),
    config: async () => {
      if (!channel.active(conversationId)) throw Error("handoff-binding-changed");
      return config();
    }, transfers: store.handoffs, parse: ctx.parse, now: () => new Date(),
  }, { id: record.id, kind, cwd: record.cwd, conversationId });
  const channel: Awaited<ReturnType<typeof openHandoffChannel>> = await openHandoffChannel({
    ptyPid: () => ctx.ptyPid(),
    sessionStarted: ctx.sessionStarted?.bind(ctx),
    closed: delivery ? () => ctx.deliveries.targetClosed(record.id, delivery) : undefined,
    kind, cwd: record.cwd, instructions: ctx.texts()["handoff.source.instructions"](kind),
    live: () => ctx.live(channel),
    error: error => handoffWriteReason(error, ctx.texts()),
    begin: async (conversation, options, repeat) => {
      const { requestId, day, filename, layout } = await writer(conversation).begin(options, repeat);
      return { requestId, day, projectPath: join(layout.projectArea, filename), vaultPath: join(layout.vaultArea, filename),
        program: layout.target.targetKind, cwd: layout.target.targetCwd };
    },
    complete: async (conversation, requestId, options, draft) => {
      const source = writer(conversation);
      const binding = await source.begin(options, requestId);
      const { layout, filename } = binding;
      let prior = store.handoffs.get(requestId);
      if (!prior || prior.sourceId !== record.id) throw Error();
      if (prior.status === "storing") {
        await source.complete(requestId, options, draft);
        prior = store.handoffs.get(requestId);
      }
      if (!prior || prior.status === "storing" || prior.nextTaskHash !== handoffHash(JSON.stringify(draft.nextTask))) throw Error();
      const path = prior.handoffPath;
      const vaultPath = join(layout.vaultArea, filename);
      const marker = "<!-- glasscockpit:" + handoffHash(requestId) + " -->";
      const validate = async () => {
        const verified = await source.begin(options, requestId);
        const policy = (await config()).policy;
        const guarded = await checkHandoffPath({ root: verified.layout.project, area: verified.layout.projectArea, path, kind: "file" }, policy);
        const data = await readFile(guarded, "utf8");
        const fields = readFrontmatter(data, ctx.parse).fields;
        if (!data.split("\n").includes(marker) || fields.status !== "offen" || fields.source !== kind ||
            fields.naechster_auftrag !== draft.nextTask || !channel.active(conversation)) throw Error("handoff-binding-changed");
      };
      const taken = async () => {
        await checkHandoffPath({ root, area: layout.vaultArea, path: vaultPath, kind: "file" }, (await config()).policy);
        const file = vault.getFileByPath(relative(root, vaultPath));
        if (!file) throw Error();
        await vault.process(file, data => {
          if (!data.split("\n").includes(marker)) throw Error();
          if (readFrontmatter(data, ctx.parse).fields.status === "aufgenommen") return data;
          const update = markTakenUp(data, isoDay(new Date()), ctx.texts());
          if (!update.ok) throw Error();
          return update.content;
        });
      };
      const prompt = ctx.texts()["handoff.transfer.prompt"](path, draft.nextTask, requestId);
      const status = await ctx.deliveries.deliver({ requestId, sourceId: record.id, kind: prior.targetKind,
        cwd: prior.targetCwd, sourceLive: () => channel.active(conversation), validate, taken, prompt });
      return { requestId, status, message: ctx.texts()[`handoff.transfer.${status}`] };
    },
    receive: async (conversation, hash) => {
      if (delivery && (provider.signals === "hook-file" || conversation === conversationId(store.get(record.id) ?? record)))
        await ctx.deliveries.receive(record.id, delivery, hash);
    },
  });
  return channel;
}
