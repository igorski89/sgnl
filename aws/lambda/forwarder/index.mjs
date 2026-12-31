import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
import {
  SecretsManagerClient,
  GetSecretValueCommand,
} from "@aws-sdk/client-secrets-manager";
import {
  SQSClient,
  ReceiveMessageCommand,
  DeleteMessageCommand,
  ChangeMessageVisibilityCommand,
  GetQueueAttributesCommand,
} from "@aws-sdk/client-sqs";
import nodemailer from "nodemailer";
import { drain } from "./replay.mjs";

// Relays SES-received mail into Stalwart over authenticated SMTP
// submission (handler), and replays what an outage left waiting in the
// dead-letter queue (replay, a second function from this same package).
//
// Design choice: never silently drop a message on a bad spam/virus
// verdict - tag it with the verdict as headers and still deliver, so a
// false positive doesn't just vanish a real client email with no trace.
// Filter on those headers in Stalwart's own Sieve rules downstream if
// you want that instead.

const s3 = new S3Client({});
const secretsManager = new SecretsManagerClient({});
const sqs = new SQSClient({});

const BUCKET = process.env.INBOUND_BUCKET;
const PREFIX = process.env.INBOUND_PREFIX ?? "incoming/";
const STALWART_HOST = process.env.STALWART_HOST;
const STALWART_PORT = Number(process.env.STALWART_PORT ?? 465);
const RELAY_USERNAME = process.env.RELAY_USERNAME;
const RELAY_SECRET_ARN = process.env.RELAY_SECRET_ARN;
const DLQ_URL = process.env.DLQ_URL;
// The name this relay gives in EHLO. Without one, nodemailer uses the
// machine's host name, which in Lambda is a link-local IP: the mail server's
// spam filter scores a bare-IP HELO (HELO_BAREIP, HELO_IP_A: 4 of the 5
// points that make a message spam) on every inbound mail.
const HELO_NAME = process.env.RELAY_HELO_NAME || undefined;

let cachedPassword;
async function relayPassword() {
  if (!cachedPassword) {
    const res = await secretsManager.send(
      new GetSecretValueCommand({ SecretId: RELAY_SECRET_ARN }),
    );
    cachedPassword = res.SecretString;
  }
  return cachedPassword;
}

async function streamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function withVerdictHeaders(raw, receipt) {
  // The DMARC verdict is the message's very first line on purpose: the
  // mail server's spam rule SGNL_SES_DMARC_PASS (../../../stalwart/plan.ndjson)
  // trusts it only there. A sender can write a header of the same name,
  // but never above this block.
  const lines = [
    `X-SES-DMARC-Verdict: ${receipt.dmarcVerdict?.status ?? "UNKNOWN"}`,
    `X-SES-Spam-Verdict: ${receipt.spamVerdict?.status ?? "UNKNOWN"}`,
    `X-SES-Virus-Verdict: ${receipt.virusVerdict?.status ?? "UNKNOWN"}`,
    `X-SES-SPF-Verdict: ${receipt.spfVerdict?.status ?? "UNKNOWN"}`,
    `X-SES-DKIM-Verdict: ${receipt.dkimVerdict?.status ?? "UNKNOWN"}`,
  ];
  return Buffer.concat([Buffer.from(lines.join("\r\n") + "\r\n"), raw]);
}

async function makeTransport(options = {}) {
  return nodemailer.createTransport({
    ...options,
    name: HELO_NAME,
    host: STALWART_HOST,
    port: STALWART_PORT,
    // Implicit TLS on 465 (Stalwart 0.16's default submission listener):
    // TLS from the first byte, so there's no STARTTLS step to strip.
    secure: true,
    auth: { user: RELAY_USERNAME, pass: await relayPassword() },
  });
}

// Relays one SES record. Throws when it should be tried again; the caller
// decides how (Lambda's async retry for handler, the queue for replay).
async function forwardRecord(record, options = {}) {
  let transport = await makeTransport(options);
  const { mail, receipt } = record.ses;
  const messageId = mail.messageId;

  const obj = await s3.send(
    new GetObjectCommand({ Bucket: BUCKET, Key: `${PREFIX}${messageId}` }),
  );
  const raw = withVerdictHeaders(await streamToBuffer(obj.Body), receipt);

  // receipt.recipients, NOT mail.destination: destination is parsed
  // from the To/Cc headers, so it misses Bcc'd recipients and includes
  // external addresses (a client Cc'ing a colleague) - relaying those
  // through the authenticated submission port would make Stalwart send
  // them back out via SES. recipients is the envelope RCPT TO list that
  // matched our receipt rule, i.e. exactly our own addresses.
  const recipients = receipt.recipients;

  // One SMTP transaction for all recipients, so a retry doesn't
  // re-deliver to recipients that already succeeded in an earlier loop
  // iteration. Throwing here fails the Lambda invocation and lets
  // Lambda's async retry handle it; after retries are exhausted the
  // event lands in the DLQ (see ../../lambda.tf). The raw message is
  // already durable in S3 regardless, so a transient Stalwart outage
  // never bounces the message back to the original sender - it just
  // arrives late.
  const message = { envelope: { from: mail.source, to: recipients }, raw };
  let info;
  try {
    info = await transport.sendMail(message);
  } catch (err) {
    // A warm Lambda keeps the password it read first; after a rotation
    // (bin/stalwart-relay-app-password, or a new mail server) that one is
    // refused. Read the secret again and try once more.
    if (err.code !== "EAUTH") throw err;
    console.warn(`login refused relaying ${messageId}: reading the password again`);
    cachedPassword = undefined;
    transport = await makeTransport(options);
    info = await transport.sendMail(message);
  }

  // nodemailer only throws if *every* recipient is rejected; partial
  // rejections come back here. Temporary (4xx) ones are worth a retry
  // even at the cost of a duplicate for the accepted recipients;
  // permanent (5xx, e.g. unknown mailbox) ones would just fail again.
  const rejected = info.rejectedErrors ?? [];
  for (const err of rejected) {
    console.error(
      `rejected ${messageId} -> ${err.recipient}: ${err.responseCode} ${err.response}`,
    );
  }
  if (rejected.some((err) => err.responseCode >= 400 && err.responseCode < 500)) {
    throw new Error(`temporary rejection relaying ${messageId}, retrying`);
  }
  console.log(`relayed ${messageId} -> ${info.accepted.join(", ")}`);
}

export const handler = async (event) => {
  for (const record of event.Records ?? []) await forwardRecord(record);
};

// The replayer function (handler = index.replay): drains the dead-letter
// queue through forwardRecord. It reads which messages to relay, and to
// whom, only from the queue - its caller can pass nothing but "status",
// "replay" and "drop_refused", so being allowed to invoke it is not being
// allowed to send stored mail anywhere. Logic and answer: replay.mjs.
async function queueDepth() {
  const res = await sqs.send(
    new GetQueueAttributesCommand({
      QueueUrl: DLQ_URL,
      AttributeNames: ["ApproximateNumberOfMessages", "ApproximateNumberOfMessagesNotVisible"],
    }),
  );
  return {
    waiting: Number(res.Attributes?.ApproximateNumberOfMessages ?? 0),
    in_flight: Number(res.Attributes?.ApproximateNumberOfMessagesNotVisible ?? 0),
  };
}

export const replay = async (event, context) => {
  if (event?.action === "status") return queueDepth();
  if (event?.action !== "replay") throw new Error('action must be "status" or "replay"');

  // Short SMTP timeouts: a mail server that is still down should end the
  // run in seconds, not hold it until Lambda kills it.
  const smtp = { connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000 };
  return drain(
    {
      receive: async () => {
        const res = await sqs.send(
          new ReceiveMessageCommand({
            QueueUrl: DLQ_URL,
            MaxNumberOfMessages: 10,
            // Long poll: a short one can answer "empty" for a queue that isn't.
            WaitTimeSeconds: 2,
            // Longer than this function runs: nobody else picks an entry up
            // while it's being relayed here.
            VisibilityTimeout: 120,
          }),
        );
        return (res.Messages ?? []).map((m) => ({ id: m.MessageId, handle: m.ReceiptHandle, body: m.Body }));
      },
      remove: (handle) => sqs.send(new DeleteMessageCommand({ QueueUrl: DLQ_URL, ReceiptHandle: handle })),
      release: (handle) =>
        sqs.send(
          new ChangeMessageVisibilityCommand({ QueueUrl: DLQ_URL, ReceiptHandle: handle, VisibilityTimeout: 0 }),
        ),
      depth: queueDepth,
      forward: (record) => forwardRecord(record, smtp),
      remainingMs: () => context.getRemainingTimeInMillis(),
      log: (line) => console.log(line),
    },
    { dropRefused: event.drop_refused === true },
  );
};
