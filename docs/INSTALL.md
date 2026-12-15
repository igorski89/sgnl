# Installing SGNL for a company

For the person's AI assistant (or a patient person). Read `AGENTS.md` first:
its rules apply throughout. Work through the phases in order; each ends with
a **Check**. Everything here can be run again after a failure.

Who does what: **You** = the assistant. **Person** = only a human can do it
(accounts, payment, passwords, passkeys).

| Phase | What | Person's time | Needed? |
|---|---|---|---|
| 0 | Questions and tools | 10 min | yes |
| 1 | Server, domain, sending mail | 30 min, plus waiting | yes |
| 2 | The instance: values, key, secrets | 10 min | yes |
| 3 | Login server and the first admin | 10 min | yes |
| 4 | The apps | 10 min | your choice |
| 5 | Backups and the recovery copy | 20 min | **before real data** |
| 6 | Their colleagues and AI apps | 5 min each | yes |
| 7 | Own mail server | an hour, plus waiting | optional, last |

## Before you start

SGNL is a working setup for a small team, not a one-click product. Tell the
person honestly:

- **Cost:** a server with 16 GB memory, a domain, backup storage and the mail
  service. Look up today's prices for them; don't quote from memory.
- **Responsibility:** it's their server. You can help them run it, but updates
  and backups are theirs to keep up.
- **Their computer:** a Mac (where SGNL is run day to day) or Linux (a whole
  install was rehearsed from Ubuntu 24.04). Windows only through WSL, untested.

## Phase 0: questions and tools

Ask these, a few at a time, with your suggestion. Don't ask for any secret.

1. **Company name**, and a short one for technical names (`acme`).
2. **Domain** (`acme.com`), and where its DNS is managed. The apps get their
   own addresses below it: `drive.sgnl.acme.com`, ... Existing website and mail
   are not touched.
3. **Which apps?** Suggest the first four.

   | `--apps` | What | Worth knowing |
   |---|---|---|
   | `passwords` | password manager | |
   | `files` | files, sharing, office documents in the browser | the largest one |
   | `home` | start page | |
   | `ai` | lets their AI apps work with files (and mail) as them | |
   | `git` | code repositories | |
   | `monitoring` | graphs, logs, alerts by mail | 1.5 GB of memory |
   | `newsletters` | mailing lists | needs AWS |
   | `mail` | own mail server and webmail | needs AWS and Cloudflare; moves **all** the company's mail |

   **Suggest keeping their current mail** (Google, Microsoft, ...). Their own
   mail server can be added any time later (phase 7).
4. **The first admin**: name, username (`anna`), and an email address they can
   read today. In SGNL everybody is `<username>@<domain>`, so that mailbox
   should exist (or come with phase 7).
5. **Where alerts go**: an address that doesn't depend on this server.
6. **Time zone.**

Then the tools on their computer, and the repo. On a Mac, with
[Homebrew](https://brew.sh) and Docker Desktop running:

```bash
brew install git ruby jq age sops     # then follow brew's note to put ruby on the PATH
gem install kamal:2.12.0 dotenv
git clone https://github.com/igorski89/sgnl && cd sgnl
```

On Ubuntu or Debian, with Docker running and usable without `sudo`:

```bash
sudo apt install git ruby-full build-essential jq age curl
sudo gem install kamal:2.12.0 dotenv
# sops 3.11 or newer isn't in apt: the .deb from https://github.com/getsops/sops/releases
# (amd64 or arm64), downloaded outside the repo folder
git clone https://github.com/igorski89/sgnl && cd sgnl
```

Leave the repo's files as they are: the installer refuses changed ones. All
this company's settings go into `instances/<name>/`. Git needs a name and an
email address once, for commits there (`git config --global user.name`,
`user.email`).

**Check:** `bin/sgnl-doctor` says everything is there.

## Phase 1: server, domain, sending mail

Start all three now: some need waiting.

### Server

**Person:** orders one (Hetzner Cloud or any other provider): **Ubuntu 24.04,
8 CPUs, 16 GB memory, 80 GB disk or more**, Intel/AMD or ARM, with their SSH
key, in a region near them. 8 GB of memory and 4 CPUs are enough to try it, or
for a few people without monitoring.

You: if they have no SSH key, make one with them
(`ssh-keygen -t ed25519`, in their terminal, with a passphrase) and show the
**public** half (`~/.ssh/id_ed25519.pub`) to paste at the provider. If the
provider has its own firewall, it must let in 22, 80 and 443.

**Check:** `ssh root@<ip> true` works without a password.

### Sending mail

SGNL sends set-up links and notices (from `auth@<domain>` and others). It
needs a mail service with **SMTP on port 587** and a user name and password,
allowed to send for the whole domain: Amazon SES, or any other such service.
If they'll want their own mail server or newsletters, take Amazon SES.

**Person**, for Amazon SES (console, region near them, e.g. `eu-central-1`):

1. AWS account, with a second factor on the main (root) login.
2. SES → Identities → Create → Domain → their domain, Easy DKIM. It shows
   three CNAME records: add them to the domain's DNS (you explain where).
3. SES → SMTP settings → Create SMTP credentials. Keep the page or file until
   phase 2; don't paste it into the chat.
4. New accounts can only write to addresses they verified: SES → Identities →
   Create → Email address → the first admin's. Then ask for "production
   access" (Account dashboard). AWS answers in a few days; you don't have to
   wait for it: phases 2 to 5 work with the verified address.

The SMTP host is `email-smtp.<region>.amazonaws.com`.

**Check:** the domain shows as verified in the mail service.

## Phase 2: the instance

```bash
bin/sgnl-init acme --org "Acme Ltd" --domain acme.com --host <ip> \
  --admin anna --admin-name "Anna Example" --alert-email anna@personal.example \
  --smtp-host email-smtp.eu-central-1.amazonaws.com \
  --apps "passwords files home ai" --tz Europe/Paris      # ARM server: also --arch arm64
```

It makes `instances/acme/`, a separate private git repo with this company's
values. Show the person `instances/acme/sgnl.env` in plain words.

**Person, in their own terminal** (these ask for a passphrase, so you can't
run them):

```bash
bin/sgnl-keys --instance acme new      # makes the instance key; they choose its passphrase
bin/sgnl-unlock --instance acme        # opens it for 12 hours
```

The instance key opens every secret of this SGNL. They should keep the
passphrase like a master password.

You, then they:

```bash
bin/sgnl-secret --instance acme --generate    # you: makes all internal secrets, lists what's missing
bin/sgnl-secret --instance acme --set ses-smtp-username    # person: hidden prompt, for each one listed
bin/sgnl-secret --instance acme --set ses-smtp-password
```

(The names say `ses` for any mail service.) Of the list, only these two are
needed now; backup keys come in phase 5, the vault's in phase 4.

Save it: `git -C instances/acme add -A && git -C instances/acme commit -m "New instance"`.
The secrets in it are encrypted.

**Check:** `bin/sgnl-secret --instance acme --missing` no longer lists the mail login.

## Phase 3: login server and the first admin

```bash
bin/sgnl-dns --instance acme plan       # the DNS records the apps need
```

**Person:** adds them at their DNS provider; one wildcard record
(`*.sgnl` → the server) is enough. In Cloudflare: **DNS only, grey cloud**.
If they give you a Cloudflare token (secret `cloudflare-api-token`, permission
Zone → DNS → Edit), `bin/sgnl-dns --instance acme add-apps` does it.

**Check:** `bin/sgnl-dns --instance acme plan` says `ok` for each.

```bash
bin/sgnl-server-prepare --instance acme --check    # looks only
bin/sgnl-server-prepare --instance acme            # updates, Docker, firewall, SSH by key only
                                                   # if it asks for a reboot: ssh root@<ip> reboot, wait, run it again
bin/sgnl-install --instance acme id                # 5 min the first time
```

Then the first admin (the address they can read today; a verified one while
SES is limited):

```bash
bin/sgnl-add-user --instance acme anna "Anna Example" anna@personal.example
```

**Person:** opens the mail (check spam; the link works once, for 72 hours),
sets a password (12 characters or more) and registers a **passkey** (Touch ID,
phone, or security key). Both are needed at every login. Then you:

```bash
bin/sgnl-id --instance acme finish-invite anna admins developers forgejo_users
```

**Person:** adds a second passkey on another device
(`https://id.sgnl.acme.com/realms/acme/settings`): without one, a lost device
locks them out.

**Check:** `bin/sgnl-id --instance acme show anna` shows `password` and
`webauthn`, and the groups.

## Phase 4: the apps

```bash
bin/sgnl-install --instance acme --list     # the order, and what's up
bin/sgnl-install --instance acme --all      # 10 to 20 min the first time
```

or one by one, with the app's name. Then, with the person:

- **Passwords:** `https://vault.sgnl.acme.com` → their address → "Use single
  sign-on" → they choose a **master password** that nobody can recover. For
  shared company passwords: create the organisation and store its API key
  (`docs/DEPLOY.md`, 5), then `bin/sgnl-install --instance acme mcp` again if
  they use `ai`. This also needs the `bw` command (`brew install bitwarden-cli`).
- **Files:** `https://drive.sgnl.acme.com`: create a document, type in it.
- **Git:** they log in once ("Sign in", then "Sign in with authelia"), then
  `bin/sgnl-forgejo-setup --instance acme org`; it names a token they can delete
  afterwards in Git's settings (Applications).
- **Monitoring:** everyone in the company can look; admins can change things.
- **Newsletters** needs the AWS set-up first (`aws/README.md`). The domain's
  SES identity from phase 1 already exists: adopt it with the three
  `./tf import` lines in `aws/ses-identity.tf` before the first `./tf apply`.
  (Not yet tried on a new instance.)

**Check:** `--list` says `up` for each, and the person has opened every app.

The start page and some mails say "Secrétariat Général": that's what SGNL
stands for (README).

## Phase 5: backups and the recovery copy

Don't let them put real data in before this is done.

**Person:** backup storage away from this server. For Cloudflare R2: create a
bucket (the name in `sgnl.env`, `SGNL_BACKUP_BUCKET`), in its settings a lock
rule that keeps objects with prefix `data/` for 30 days, and an API token
"Object Read & Write" for this bucket only. Any other S3 storage works, too; a
lock rule there needs to fit (`docs/BACKUPS.md`). Their computer must reach it
as well as the server: it adds the recovery bundle.
You set `SGNL_R2_ENDPOINT` in `sgnl.env`: the host name, without `https://`,
with `:port` if it needs one. Then they:

```bash
bin/sgnl-secret --instance acme --set backup-s3-access-key-id
bin/sgnl-secret --instance acme --set backup-s3-secret-access-key
```

You (commit `instances/acme/` first, so that the bundle is complete):

```bash
bin/sgnl-backup-install --instance acme --run                # nightly from now on; the recovery bundle and a backup now
bin/sgnl-backup-restore-test-all --instance acme             # restores each app's data and checks it
```

**The recovery copy:** the backups hold the data and, in the recovery bundle,
both repos. Opening them takes the storage key, the backup password and the
instance key, so these must also exist outside this server and this computer.

1. **Person:** writes the instance key on paper
   (in their terminal: `bin/sgnl-keys --instance acme show`, then
   `bin/sgnl-keys --instance acme check` to test the copy) and keeps it somewhere safe, not in the SGNL vault.
2. Push `instances/acme/` to a **private** repository outside this server. Its
   secrets (the backup password too) are encrypted; the paper key opens them.

**Check:** the backup ends with `backup complete` and no "FAILED", the restore
tests pass, `check` accepts the paper copy, the push worked.

## Phase 6: colleagues and AI apps

Each person: `bin/sgnl-add-user`, they set up password and passkey, then
`bin/sgnl-id finish-invite` (`docs/USERS.md`). Their own steps are there, too.
With Amazon SES this needs the "production access" from phase 1.

AI apps (with `ai`): the address is `https://mcp.sgnl.acme.com/mcp`, the name
`sgnl-acme`. For Claude Code:

```bash
claude mcp add --transport http --client-id sgnl-mcp-claude-code --callback-port 47621 sgnl-acme https://mcp.sgnl.acme.com/mcp
```

then `/mcp` → Authenticate. Other apps:
[the gateway's user guide](https://github.com/igorski89/sgnl-mcp/blob/main/docs/user-guide.md).

**Check:** a colleague logs in; "Who am I logged in as?" in the AI app answers
with their name.

## Adding an app later

Add it to `SGNL_APPS` in `sgnl.env`. The names there are the apps' own:
passwords = `vaultwarden`, files = `opencloud collabora`, home = `dashy`, ai = `mcp`,
git = `forgejo`, monitoring = `monitoring`, newsletters = `listmonk`,
mail = `stalwart bulwark`. Then
`bin/sgnl-dns ... plan`, `bin/sgnl-secret ... --missing`,
`bin/sgnl-install --instance acme <app>`. So that the rest knows it: commit
`instances/acme/`, `bin/sgnl-deploy --instance acme dashy` and `mcp`, and
`bin/sgnl-backup-install --instance acme --run`.

## Phase 7 (optional): own mail server

> **Not ready for new installations yet** (2026-12-15): the mail server's image
> has to be built by hand first (`docs/DEPLOY.md`, "Stalwart runs our fork").

Last, because it moves **all** mail of the domain. Until the MX record
changes, nothing happens to their current mail, so everything can be tried
first. It needs Amazon SES with production access, in a region that can
receive mail, and the domain's DNS at Cloudflare.

1. Add `stalwart bulwark` to `SGNL_APPS` in `sgnl.env`. Mailboxes:
   `instances/acme/stalwart/mailboxes.ndjson`, one per person.
2. `aws/bootstrap/README.md` (an AWS user with few rights), `aws/README.md`.
3. `bin/sgnl-secret --instance acme --missing` lists the keys still to set.
4. `bin/sgnl-dns --instance acme plan`; `bin/sgnl-server-prepare --instance acme`
   again (it opens 465 and 993).
5. `bin/sgnl-install --instance acme stalwart`, then `bulwark`, then `mcp`.
6. Send and receive a test; copy old mail over if they want it.
7. Only then, with the person's yes: the MX, SPF and DMARC records
   (`docs/DEPLOY.md` 3, `docs/DNS.md`). Write the old MX records down first:
   putting them back is the undo.

**Check:** mail in both directions with an outside address; SPF, DKIM and
DMARC pass in its headers.

## When something fails

- `bin/sgnl-install` prints the reason and the log file; fix and run it again.
- **Certificate not valid:** the name must resolve to the server
  (`bin/sgnl-dns ... plan`) and ports 80 and 443 must be open, also in the
  provider's own firewall. Let's Encrypt limits repeated failures: fix first,
  then retry.
- **Login server doesn't start:** usually the mail login is wrong; it tries
  the mail service at start. Set it again, then
  `bin/sgnl-install --instance acme id`.
- **The set-up mail didn't go out** (an error from `sgnl-add-user`): fix the
  mail service, then `bin/sgnl-id --instance acme setup-email anna 72`.
- **No mail arrives:** spam folder; with a new SES account only verified
  addresses get mail.
- **"is locked":** the 12 hours are over: `bin/sgnl-unlock`.
