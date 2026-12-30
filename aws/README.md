# AWS SES inbound + outbound — Terraform

Provisions:
- SES domain identity + DKIM in the **sending** region (outbound —
  matches `../.kamal/secrets`' `AWS_SES_SMTP_USERNAME`/`PASSWORD`).
- An SES receipt rule set + rule in the **receiving** region: writes raw
  inbound messages to S3, then invokes a Lambda that relays them into
  Stalwart over authenticated SMTP submission.
- The S3 bucket, IAM roles, a Secrets Manager *container* for the relay
  password (value set manually, see below), and a CloudWatch alarm + SNS
  email subscription so a stuck forwarder actually reaches you.

This needs real AWS credentials — **not
root's**. See `bootstrap/README.md` first: it walks root through
creating a properly-scoped IAM user (`example-sgnl-terraform`, policy in
`bootstrap/terraform-policy.json`) via CloudShell, so a root access key
never has to exist. Everything below assumes that's done and the
key is in the vault (`bin/sgnl-secret`) (`bootstrap/README.md` step 3), where `./tf` and
`./awscli` pick it up.

## Before `terraform apply`

1. `cd lambda/forwarder && npm install` — installs `nodemailer`, whose
   compiled `node_modules/` gets zipped into the Lambda package by
   Terraform's `archive_file` data source. Skip this and `apply` ships a
   function that can't `import nodemailer`.
2. `cp terraform.tfvars.example terraform.tfvars`, fill in
   `notification_email` at minimum.

Everything runs in one region, `eu-central-1` (SES supports receiving
there). The `example.com` identity, its DKIM and the custom MAIL
FROM existed before this project and stay outside Terraform; see the
comment at the top of `ses.tf`.

Commands below use `./tf` and `./awscli` — wrappers around the official
`hashicorp/terraform` / `amazon/aws-cli` Docker images (see `./tf`,
`./awscli`), so neither needs to be installed locally. Swap in bare
`terraform`/`aws` if you have them installed natively instead.

## After `terraform apply`

1. Nothing to copy into DNS yet. `mx_target` is only needed at the MX
   switch (`../docs/DEPLOY.md` step 3).
2. The Lambda logs in to Stalwart as `ses-relay@example.com` with
   an **app password**. `../bin/stalwart-relay-app-password` creates it in
   Stalwart, stores it in the vault (`bin/sgnl-secret`)
   (`example-sgnl-ses-relay-app-password`) and writes it into
   Secrets Manager. Terraform never sees it, and the operator key can
   write the secret but not read it back. Re-run the script to rotate:
   it hands the new one to the Lambda before deleting the old one.
3. Once DNS has propagated, send yourself a test email from an external
   address. Watch it land:
   ```bash
   ./awscli logs tail /aws/lambda/example-sgnl-ses-forwarder --follow --region eu-central-1
   ```

## Replaying failed messages

Lambda retries a failed relay twice (async invocation), then parks the
original SES event in the `example-sgnl-ses-forwarder-dlq` SQS queue, and the
`example-sgnl-ses-forwarder-dlq` alarm emails you. The raw message itself is
still in S3 the whole time; the DLQ entry just records which one. Once
Stalwart is reachable again, from the repo root:

```bash
bin/sgnl-mail-replay --instance <name> --status   # how many wait
bin/sgnl-mail-replay --instance <name>            # deliver them
```

An admin can do the same from their AI app: the MCP gateway's admin tools
`mail_inbound_waiting` and `mail_inbound_replay`.

Both only start the `example-sgnl-ses-replayer` function (the forwarder's
package, entered at `index.replay`; logic in `lambda/forwarder/replay.mjs`,
tests: `node --test` there). It takes each entry, relays it the way the
forwarder would have, and deletes the entry only after Stalwart took the
message. Everything else stays in the queue for the next run, and the
answer is counts only:

- **delivered**: in the mailbox, gone from the queue.
- **failed**: still waiting, with the reason (mail server unreachable,
  relay login refused, "try later", original no longer in S3). If Stalwart
  can't be reached or refuses the login, the run stops at the first
  message instead of failing through the whole queue.
- **refused**: Stalwart refuses every recipient for good (5xx, e.g. a
  mistyped address on our domain). These would fail the same way every
  time; `--drop-refused` removes them from the queue (the original stays
  in S3 for its 30 days). While one waits, the DLQ alarm stays on and
  can't announce a new failure.

Entries are kept 14 days (the SQS maximum); run the replay before that.
A message can arrive twice if its entry was parked after Stalwart had
already taken it (a timeout at the wrong moment); none is lost.

The function takes no message id and no address from its caller: what to
relay, and to whom, comes from the queue alone. That is why the gateway
gets its own AWS key that may invoke this one function and nothing else
(`bootstrap/README.md`, "The gateway's replay key"), and not the right to
invoke the forwarder, which relays whatever event it is handed.

## Verified on a live account

The whole path runs in production: SES receiving, the S3 write, the
forwarder in Lambda on real SES events, its retries, and the relay into
Stalwart on 465 (Node verifies Stalwart's certificate, so the Let's
Encrypt cert on `mail.sgnl` must be issued before the first relay can
succeed).
