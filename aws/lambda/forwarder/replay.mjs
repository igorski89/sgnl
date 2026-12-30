// Replays the forwarder's dead-letter queue: every entry is one SES event
// the forwarder gave up on (see ../../lambda.tf). Kept apart from AWS and
// SMTP (everything it touches comes in as `io`) so replay.test.mjs can run
// it without either.
//
// An entry leaves the queue only after the mail server took the message.
// Everything else stays for the next run, and the answer says why in
// counts only: never a sender, a recipient or a subject.

// Why a relay failed, as one word. The first two mean "the mail server
// itself is not there yet", so the run stops instead of failing its way
// through the whole queue.
export function reasonOf(err) {
  const code = err?.code;
  if (code === "EAUTH") return "login";
  if (["ECONNECTION", "ETIMEDOUT", "ESOCKET", "EDNS", "ETLS", "ECONNREFUSED", "ECONNRESET"].includes(code)) {
    return "unreachable";
  }
  if (code === "EENVELOPE") {
    const codes = (err.rejectedErrors ?? []).map((e) => e.responseCode);
    if (codes.length && codes.every((c) => c >= 500)) return "refused";
    return "temporary";
  }
  if (/^temporary rejection/.test(err?.message ?? "")) return "temporary";
  // The raw message is gone from S3 (a missing key reads as AccessDenied
  // without s3:ListBucket).
  if (["NoSuchKey", "AccessDenied"].includes(err?.name)) return "missing";
  return "other";
}

function recordsOf(body) {
  try {
    const records = JSON.parse(body).requestPayload.Records;
    return Array.isArray(records) && records.length ? records : null;
  } catch {
    return null;
  }
}

// io: receive() -> [{id, handle, body}], remove(handle), release(handle),
// depth() -> {waiting, in_flight}, forward(record), remainingMs(), log(line).
// reserveMs: don't start another message with less time than this left.
export async function drain(io, { reserveMs = 40000, dropRefused = false } = {}) {
  const out = {
    delivered: 0,
    refused: 0,
    failed: 0,
    reasons: {},
    stopped: null,
    more: false,
  };
  // Entries this run tried and kept stay hidden until it ends: SQS hands
  // out any waiting entry, not the oldest, so one released at once would
  // come straight back and could hide the ones not tried yet.
  const kept = [];
  const keep = (entry, reason) => {
    kept.push(entry);
    if (reason === "refused") out.refused++;
    else {
      out.failed++;
      out.reasons[reason] = (out.reasons[reason] ?? 0) + 1;
    }
  };

  let empty = 0;
  run: for (;;) {
    const fresh = await io.receive();
    // One empty answer is not proof of an empty queue; two in a row are
    // good enough (and the counts at the end tell the caller the rest).
    if (!fresh.length) {
      if (++empty === 2) break;
      continue;
    }
    empty = 0;

    for (let i = 0; i < fresh.length; i++) {
      const entry = fresh[i];
      const rest = () => Promise.all(fresh.slice(i).map((e) => io.release(e.handle)));
      if (io.remainingMs() < reserveMs) {
        out.stopped = "time";
        out.more = true;
        await rest();
        break run;
      }
      const records = recordsOf(entry.body);
      if (!records) {
        io.log(`replay: entry ${entry.id} is not a forwarder event, kept`);
        keep(entry, "other");
        continue;
      }
      try {
        for (const record of records) await io.forward(record);
      } catch (err) {
        const reason = reasonOf(err);
        io.log(`replay: entry ${entry.id} kept (${reason}): ${err?.code ?? err?.name} ${err?.message}`);
        if (reason === "refused" && dropRefused) {
          await io.remove(entry.handle);
          out.refused++;
          continue;
        }
        if (reason === "unreachable" || reason === "login") {
          out.stopped = reason;
          keep(entry, reason);
          await Promise.all(fresh.slice(i + 1).map((e) => io.release(e.handle)));
          break run;
        }
        keep(entry, reason);
        continue;
      }
      await io.remove(entry.handle);
      out.delivered++;
    }
  }
  await Promise.all(kept.map((entry) => io.release(entry.handle)));
  return { ...out, ...(await io.depth()) };
}
