// node --test (no AWS, no SMTP): the queue and the relay are fakes.
import test from "node:test";
import assert from "node:assert/strict";
import { drain, reasonOf } from "./replay.mjs";

const event = (id) => JSON.stringify({ requestPayload: { Records: [{ ses: { mail: { messageId: id } } }] } });
const smtpError = (code, extra = {}) => Object.assign(new Error(code), { code, ...extra });

// A fake SQS queue: received entries are hidden until released or removed.
function fakeQueue(ids, forward, { ms = () => 60000, bodies = {}, batch: size = 10 } = {}) {
  const queue = ids.map((id) => ({ id, handle: `h-${id}`, body: bodies[id] ?? event(id) }));
  const hidden = new Set();
  const calls = { forwarded: [], removed: [], logs: [] };
  const io = {
    receive: async () => {
      const batch = queue.filter((e) => !hidden.has(e.handle)).slice(0, size);
      batch.forEach((e) => hidden.add(e.handle));
      return batch;
    },
    remove: async (h) => {
      calls.removed.push(h);
      queue.splice(queue.findIndex((e) => e.handle === h), 1);
      hidden.delete(h);
    },
    release: async (h) => void hidden.delete(h),
    depth: async () => ({ waiting: queue.filter((e) => !hidden.has(e.handle)).length, in_flight: hidden.size }),
    forward: async (record) => {
      calls.forwarded.push(record.ses.mail.messageId);
      await forward(record.ses.mail.messageId);
    },
    remainingMs: ms,
    log: (l) => calls.logs.push(l),
  };
  return { io, calls, queue };
}

test("delivers everything and empties the queue, more than one batch", async () => {
  const ids = Array.from({ length: 23 }, (_, i) => `m${i}`);
  const { io, calls } = fakeQueue(ids, async () => {});
  const out = await drain(io);
  assert.deepEqual(
    { d: out.delivered, f: out.failed, r: out.refused, w: out.waiting, i: out.in_flight, s: out.stopped, m: out.more },
    { d: 23, f: 0, r: 0, w: 0, i: 0, s: null, m: false },
  );
  assert.equal(calls.removed.length, 23);
});

test("a failed entry stays, is tried once, and the others still go", async () => {
  const { io, calls, queue } = fakeQueue(["a", "bad", "c"], async (id) => {
    if (id === "bad") throw Object.assign(new Error("gone"), { name: "NoSuchKey" });
  });
  const out = await drain(io);
  assert.equal(out.delivered, 2);
  assert.equal(out.failed, 1);
  assert.deepEqual(out.reasons, { missing: 1 });
  assert.deepEqual(queue.map((e) => e.id), ["bad"]);
  assert.equal(out.waiting, 1);
  assert.equal(out.in_flight, 0);
  assert.equal(calls.forwarded.filter((id) => id === "bad").length, 1);
});

test("mail server still down: stops at once, nothing removed, all visible again", async () => {
  const { io, calls } = fakeQueue(["a", "b", "c"], async () => {
    throw smtpError("ECONNECTION");
  });
  const out = await drain(io);
  assert.equal(out.stopped, "unreachable");
  assert.equal(out.more, false);
  assert.equal(out.delivered, 0);
  assert.deepEqual(calls.forwarded, ["a"]);
  assert.deepEqual(calls.removed, []);
  assert.equal(out.waiting, 3);
  assert.equal(out.in_flight, 0);
});

test("relay login refused stops the run too", async () => {
  const { io } = fakeQueue(["a", "b"], async () => {
    throw smtpError("EAUTH");
  });
  const out = await drain(io);
  assert.equal(out.stopped, "login");
  assert.equal(out.waiting, 2);
});

test("permanently refused mail is counted apart and kept, unless asked to drop it", async () => {
  const refuse = async (id) => {
    if (id === "x") throw smtpError("EENVELOPE", { rejectedErrors: [{ responseCode: 550 }] });
  };
  let q = fakeQueue(["x", "ok"], refuse);
  let out = await drain(q.io);
  assert.deepEqual({ d: out.delivered, r: out.refused, f: out.failed, w: out.waiting }, { d: 1, r: 1, f: 0, w: 1 });
  q = fakeQueue(["x", "ok"], refuse);
  out = await drain(q.io, { dropRefused: true });
  assert.deepEqual({ d: out.delivered, r: out.refused, f: out.failed, w: out.waiting }, { d: 1, r: 1, f: 0, w: 0 });
});

test("a temporary refusal (4xx) is a failure to retry, never dropped", async () => {
  const { io } = fakeQueue(["x"], async () => {
    throw smtpError("EENVELOPE", { rejectedErrors: [{ responseCode: 550 }, { responseCode: 451 }] });
  });
  const out = await drain(io, { dropRefused: true });
  assert.deepEqual(out.reasons, { temporary: 1 });
  assert.equal(out.waiting, 1);
});

test("out of time: says more, releases what it did not start", async () => {
  let left = 100000;
  const { io } = fakeQueue(["a", "b", "c"], async () => void (left = 1000), { ms: () => left });
  const out = await drain(io);
  assert.deepEqual({ d: out.delivered, s: out.stopped, m: out.more, w: out.waiting, i: out.in_flight }, { d: 1, s: "time", m: true, w: 2, i: 0 });
});

test("an entry that is not a forwarder event is kept and never forwarded", async () => {
  const { io, calls } = fakeQueue(["junk", "ok"], async () => {}, { bodies: { junk: "not json" } });
  const out = await drain(io);
  assert.deepEqual(calls.forwarded, ["ok"]);
  assert.deepEqual({ d: out.delivered, f: out.failed, w: out.waiting }, { d: 1, f: 1, w: 1 });
});

test("the answer and the reasons carry no addresses", async () => {
  const { io } = fakeQueue(["a"], async () => {
    throw smtpError("EENVELOPE", { message: "550 someone@example.com unknown", rejectedErrors: [{ responseCode: 550, recipient: "someone@example.com" }] });
  });
  assert.ok(!JSON.stringify(await drain(io)).includes("@"));
  assert.equal(reasonOf(new Error("temporary rejection relaying x, retrying")), "temporary");
  assert.equal(reasonOf(new Error("boom")), "other");
});

test("SQS hands out one entry at a time, the bad one first: the good one is still delivered", async () => {
  const { io, queue } = fakeQueue(["bad", "good"], async (id) => {
    if (id === "bad") throw Object.assign(new Error("gone"), { name: "AccessDenied" });
  }, { batch: 1 });
  const out = await drain(io);
  assert.deepEqual({ d: out.delivered, f: out.failed, w: out.waiting, i: out.in_flight }, { d: 1, f: 1, w: 1, i: 0 });
  assert.deepEqual(queue.map((e) => e.id), ["bad"]);
});
