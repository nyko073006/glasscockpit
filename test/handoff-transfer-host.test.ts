import { ON_WINDOWS } from "./helpers/platform";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { Launcher, type StartContext } from "../src/host/launcher";
import type { SessionRecord } from "../src/core/session-model";

const record: SessionRecord = { id: "11111111-1111-4111-8111-111111111111", name: "test", cwd: tmpdir(), createdAt: "2026-12-11", kind: "codex" };
const start: StartContext = { startKind: "new", fresh: true, resumeConversations: true, fullscreen: false, effort: "aus", skipPermissions: false };
const prompt = '-Übergabe "A B"\nZweite Zeile';

describe("Zielauftrag an den Launcher", () => {
  for (const kind of ["claude", "codex"] as const) {
    it.skipIf(ON_WINDOWS)(kind + " erhält den exakten Auftrag als letztes Datenargument", async () => {
      const launcher = new Launcher(() => {}, undefined, undefined, { platform: "darwin", env: () => ({ PATH: "/usr/bin", SHELL: "/bin/sh" }), exists: () => true });
      const plan = await launcher.plan({ ...record, kind }, { ...start, handoffPrompt: prompt } as StartContext);
      expect(plan.ok).toBe(true);
      if (plan.ok) expect(plan.spawn.args.slice(-2)).toEqual(["--", prompt]);
    });
    it(kind + " sperrt den ungeprüften Windows-Zielstart", async () => {
      const launcher = new Launcher(() => {}, undefined, undefined, { platform: "win32", env: () => ({}), exists: () => true });
      const plan = await launcher.plan({ ...record, kind }, { ...start, handoffPrompt: prompt } as StartContext);
      expect(plan).toMatchObject({ ok: false, message: expect.stringContaining("Windows") });
    });
  }
});

import { createConnection } from "node:net";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { emptyData } from "../src/core/session-model";
import { SessionStore } from "../src/core/session-store";
import { FakeTimers } from "./helpers/fakes";
import { handoffHash, HandoffDeliveryHost, openHandoffChannel, type HandoffDelivery } from "../src/host/handoff-transfer";

describe("Host-Bindung und einmaliger Versand", () => {
  for (const source of ["claude", "codex"] as const) {
    for (const kind of ["claude", "codex"] as const) {
      it(source + " übergibt an " + kind + " erst nach dem richtigen Auftrag im Ziel", async () => {
        const store = new SessionStore(emptyData(), async () => {}, new FakeTimers());
        const sourceId = source + "-quelle";
        await store.handoffs.begin(sourceId, "anfrage", "2026-12-11");
        await store.handoffs.ready("anfrage", kind, "/repo", "/repo/übergabe", "Folgeauftrag");
        let starts = 0, marks = 0;
        let beforeReceipt: string | undefined;
        const input: HandoffDelivery = { requestId: "anfrage", sourceId, cwd: "/repo", kind, prompt,
          validate: async () => {}, taken: async () => { marks++; } };
        const deliver = new HandoffDeliveryHost({ transfers: store.handoffs, uuid: () => "ziel", waitMs: 100,
          available: async program => program === kind, open: async (id, task) => {
            starts++;
            expect(await deliver.authorize(id, task)).toBe(true);
            await deliver.receive("anderer-tab", task, handoffHash(prompt));
            await deliver.receive(id, { ...task }, handoffHash(prompt));
            await deliver.receive(id, task, handoffHash("anderer Text"));
            beforeReceipt = store.handoffs.get("anfrage")?.status;
            expect(marks).toBe(0);
            await deliver.receive(id, task, handoffHash(prompt));
          } });
        expect(await Promise.all([deliver.deliver(input), deliver.deliver(input)])).toEqual(["confirmed", "confirmed"]);
        expect(beforeReceipt).toBe("awaiting-confirmation");
        expect(starts).toBe(1);
        expect(marks).toBe(1);
      });
    }
  }

  it("nutzt bei sicherem Fehlstart dasselbe Ziel und sendet nach ungewissem Start nie erneut", async () => {
    const store = new SessionStore(emptyData(), async () => {}, new FakeTimers());
    await store.handoffs.begin("quelle", "req", "2026-12-11");
    await store.handoffs.ready("req", "codex", "/repo", "/repo/datei", "weiter");
    let available = false, opens = 0, allocations = 0, marks = 0;
    const input: HandoffDelivery = { requestId: "req", sourceId: "quelle", cwd: "/repo", kind: "codex", prompt,
      validate: async () => {}, taken: async () => { marks++; throw Error("synthetisch"); } };
    const host = new HandoffDeliveryHost({ transfers: store.handoffs, uuid: () => String(++allocations),
      waitMs: 3, available: async () => available, open: async (id, task) => {
        expect(id).toBe("1");
        expect(await host.authorize(id, task)).toBe(true);
        if (++opens === 1) host.unsent(id, task);
      } });
    await expect(host.deliver(input)).rejects.toThrow("handoff-program-unavailable");
    expect(store.handoffs.get("req")?.status).toBe("ready");
    available = true;
    expect(await host.deliver(input)).toBe("reserved");
    expect(await host.deliver(input)).toBe("uncertain");
    expect(await host.deliver(input)).toBe("uncertain");
    expect(allocations).toBe(1);
    expect(opens).toBe(2);
    await host.receive("1", input, handoffHash(prompt));
    expect(await host.deliver(input)).toBe("mark-failed");
    expect(opens).toBe(2);
    expect(marks).toBe(2);
  });

  it.skipIf(process.platform !== "darwin")("Socket akzeptiert Werkzeugabschluss nur nach Beginn in der aktuellen Unterhaltung", async () => {
    const conversation = record.id;
    let live = true;
    const calls: string[] = [];
    const ch = await openHandoffChannel({ ptyPid: () => process.pid, kind: "claude", cwd: "/tmp", instructions: "Routine", live: () => live,
      error: () => "Abgelehnt", begin: async id => { calls.push(id); return { requestId: "req" }; },
      complete: async id => { calls.push(id); return "ok"; }, receive: async (id, hash) => { calls.push(id + ":" + hash); } });
    try {
      const conn = createConnection(ch.rpcPath);
      await once(conn, "connect");
      const iter = createInterface({ input: conn })[Symbol.asyncIterator]();
      let n = 0;
      const call = async (name: string, args: object) => {
        conn.write(JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) + "\n");
        return JSON.parse((await iter.next()).value!).result;
      };
      const hook = async (id: string, event: string) => {
        const socket = createConnection(ch.hookPath);
        socket.resume();
        const ended = once(socket, "close");
        socket.end(JSON.stringify({ event, cwd: "/tmp", session_id: id, source: "startup", hash: handoffHash(prompt) }) + "\n");
        await ended;
      };
      const args = { requestId: "req", markdown: "unveröffentlichter Inhalt", nextTask: "Auftrag", daily: ["a","b","c"] };
      expect((await call("handoff_begin", {})).isError).toBe(true);
      await hook(conversation, "SessionStart");
      expect((await call("handoff_complete", args)).isError).toBe(true);
      await call("handoff_begin", {});
      expect((await call("handoff_complete", args)).isError).toBeUndefined();
      await hook(conversation, "UserPromptSubmit");
      await hook("22222222-2222-4222-8222-222222222222", "SessionStart");
      const denied = await call("handoff_complete", args);
      expect(denied.isError).toBe(true);
      expect(JSON.stringify(denied)).not.toContain(args.markdown);
      live = false;
      expect((await call("handoff_begin", {})).isError).toBe(true);
      expect(calls).toEqual([conversation, conversation, conversation + ":" + handoffHash(prompt)]);
    } finally { await ch.close(); }
  });
});


it.skipIf(process.platform !== "darwin")("der bekannte Socketpfad gestattet einer fremden PTY keine Anfrage", async () => {
  const ch = await openHandoffChannel({
    kind: "codex", cwd: "/tmp", instructions: "Probe", live: () => true,
    ptyPid: () => 2147483647, error: () => "Fehler",
    begin: async () => { throw Error(); }, complete: async () => { throw Error(); }, receive: async () => { throw Error(); },
  });
  try {
    for (const path of [ch.hookPath, ch.rpcPath]) {
      const conn = createConnection(path);
      let response = "";
      conn.on("data", chunk => { response += chunk; });
      const closed = new Promise<void>(resolve => { conn.on("close", () => resolve()); conn.on("error", () => {}); });
      conn.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }) + "\n");
      await closed;
      expect(response).toBe("");
    }
  } finally { await ch.close(); }
});

it("nimmt nach bewiesenem Fehlstart auch nach Neuladen dasselbe reservierte Ziel", async () => {
  let data = emptyData();
  const load = () => new SessionStore(JSON.parse(JSON.stringify(data)), async state => { data = state; }, new FakeTimers());
  let store = load(), count = 0;
  await store.handoffs.begin("quelle", "req", "2026-12-11");
  await store.handoffs.ready("req", "codex", "/repo", "/repo/datei", "weiter");
  const input: HandoffDelivery = { requestId: "req", sourceId: "quelle", cwd: "/repo", kind: "codex",
    prompt, validate: async () => {}, taken: async () => {} };
  const makeHost = () => new HandoffDeliveryHost({ transfers: store.handoffs, uuid: () => "ziel", waitMs: 20,
    available: async () => true, open: async (id, task) => {
      count++;
      if (await host.authorize(id, task)) {
        if (count === 1) await host.unsent(id, task);
        else await host.receive(id, task, handoffHash(prompt));
      }
    } });
  let host = makeHost();
  expect(await host.deliver(input)).toBe("reserved");
  store = load();
  expect(store.handoffs.get("req")).toMatchObject({ status: "reserved", targetId: "ziel" });
  host = makeHost();
  expect(await host.deliver(input)).toBe("confirmed");
  expect(count).toBe(2);
});

it("Quittung während des Timeout-Speicherns bestätigt und markiert genau einmal", async () => {
  const store = new SessionStore(emptyData(), async () => {}, new FakeTimers());
  await store.handoffs.begin("quelle", "req", "2026-12-11");
  await store.handoffs.ready("req", "codex", "/repo", "/repo/datei", "weiter");
  let marks = 0;
  const input: HandoffDelivery = { requestId: "req", sourceId: "quelle", cwd: "/repo", kind: "codex",
    prompt, validate: async () => {}, taken: async () => { marks++; } };
  const host = new HandoffDeliveryHost({ transfers: store.handoffs, uuid: () => "ziel", waitMs: 1,
    available: async () => true, open: async (id, task) => { await host.authorize(id, task); } });
  const uncertain = store.handoffs.markUncertain.bind(store.handoffs);
  store.handoffs.markUncertain = async (req, id) => {
    await host.receive(id, input, handoffHash(prompt));
    return uncertain(req, id);
  };
  expect([await host.deliver(input), marks, store.handoffs.get("req")?.status]).toEqual(["confirmed", 1, "confirmed"]);
});

it("ungewisser Empfang sperrt nach PTY-Ende keinen normalen Neustart und spielt den Auftrag nicht erneut", async () => {
  const store = new SessionStore(emptyData(), async () => {}, new FakeTimers());
  await store.handoffs.begin("quelle", "req", "2026-12-11");
  await store.handoffs.ready("req", "codex", "/repo", "/repo/datei", "weiter");
  let opened = 0, marks = 0;
  const input: HandoffDelivery = { requestId: "req", sourceId: "quelle", cwd: "/repo", kind: "codex",
    prompt, validate: async () => {}, taken: async () => { marks++; } };
  const host = new HandoffDeliveryHost({ transfers: store.handoffs, uuid: () => "ziel", waitMs: 1,
    available: async () => true, open: async (id, task) => { opened++; await host.authorize(id, task); host.spawned(id, task); } });
  expect(await host.deliver(input)).toBe("uncertain");
  expect(host.ownsStart("ziel")).toBe(false);
  await host.targetClosed("ziel", input);
  await host.receive("ziel", input, handoffHash(prompt));
  expect(await host.deliver(input)).toBe("uncertain");
  expect([opened, marks, store.handoffs.get("req")?.status]).toEqual([1, 0, "uncertain"]);
});
