# Recovery: rebuild SGNL from the backups

> **Every `bin/` command needs the instance:** `--instance <name>` as the
> first argument (e.g. `bin/sgnl-id --instance <name> show anna`). No tool
> falls back to one, and an environment variable doesn't choose one; the
> names are the `SGNL_ORG_SLUG` of `instances/<name>/` and `instances/*/`. Kamal runs
> through `bin/sgnl-env --instance <name> kamal ...` or `bin/sgnl-deploy`.
> Dev environments: `bin/sgnl-dev ...` (always `dev`).

**Status: rehearsed end to end on 2026-11-30** (a throwaway arm64 VM on the
operator's Mac, from a blank home folder and the sheet's values only; every
app came back with its data, the MCP smoke test passed). Not rehearsed:
opening the PDF itself, prod's amd64 images, `host/harden.sh`, DNS, the
backup timer. Fixes it found are in phases 4 and 5 below.

**A rehearsal must never reach the internet from the restored apps**: they
hold the real keys. Unblocked, the mail server could send its queue
through SES and renew its certificate through the Cloudflare DNS token, the
apps' notification mail would go out, and the backup timer would write to
the real backups. (In the rehearsal the blocked attempts were the login
server's mail check and the proxy asking for a certificate.) No DNS change, no backup install, no `git push`, no hooks.

Written for an agent (or a person) holding the recovery sheet
(a password-protected PDF, made by `bin/sgnl-recovery-sheet`):
repository, R2 key, restic password, and phase 1 ready to run. Do the phases in order. Each ends with a **Check**;
don't go on until it passes. Stop and ask the owner when a step says so.

SGNL shares its server with `cotenant` (a separate app with its own backups).
This file rebuilds SGNL only.

## 0. The owner provides (human steps)

1. **Server:** Hetzner Cloud → new server, Ubuntu 24.04, x86, at least
   16 vCPU / 32 GB RAM / 150 GB disk (current: same). Add the agent
   Mac's SSH public key for root.
2. **A Mac** for the agent (the scripts are written for macOS), with
   Docker Desktop running and Homebrew. Nothing from the old laptop.
3. From the recovery sheet: the R2 key, the restic password and the
   instance key, plus the server IP.

## 1. Open the backups and fetch the bootstrap bundle

```bash
mkdir -m 700 ~/sgnl-recovery && cd ~/sgnl-recovery
export RESTIC_REPOSITORY="s3:https://<account-id>.eu.r2.cloudflarestorage.com/example-sgnl-backups"
export AWS_ACCESS_KEY_ID=...  AWS_SECRET_ACCESS_KEY=...   # R2 key from the sheet
read -rs RESTIC_PASSWORD; export RESTIC_PASSWORD           # restic password from the sheet
R() { docker run --rm -i -e RESTIC_REPOSITORY -e RESTIC_PASSWORD \
        -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY restic/restic:0.19.1 --no-lock "$@"; }
R snapshots --host bootstrap --latest 3
R snapshots --host sgnl --latest 3
R dump --host bootstrap latest /sgnl-bootstrap.tar | tar -x
cat sgnl-bootstrap/MANIFEST.txt
git clone sgnl-bootstrap/repo.bundle sgnl
```

**Check:** both snapshot lists are non-empty; `MANIFEST.txt` shows a
recent date. If the newest `sgnl` snapshot is old, ask the owner which
one to use.

## 2. Repo, secrets, Terraform state

The server secrets are in the instance repo, encrypted
(`instances/<name>/secrets.sops.yaml`, SOPS + age); the instance key from
the sheet opens them. The sheet's block (phase 1) already cloned the
instance repo and wrote the key to `~/.cache/sgnl/<name>.instance-key`
(600). Tools: `brew install sops age`.

```bash
cd ~/sgnl-recovery/sgnl
git checkout main     # the bundle checks out whatever branch was current
# The instance (this company's values, its own repo inside this one),
# if the sheet's block didn't clone it:
[ -d instances/<name> ] || git clone ../sgnl-bootstrap/instance.bundle instances/<name>
git -C instances/<name> checkout main
bin/sgnl-secret --instance <name> --store            # sops:secrets.sops.yaml
bin/sgnl-secret --instance <name> --list | wc -l     # every name (49 at the switch)
cp ../sgnl-bootstrap/aws/terraform.tf* aws/
git config core.hooksPath .githooks
git -C instances/<name> config core.hooksPath ../.githooks
# Commits must not carry a private email (the push guard refuses them):
git config user.email <your GitHub no-reply address>
```

The key file counts as unlocked for 12 h (like `bin/sgnl-unlock`): after
that, `bin/sgnl-secret` removes it and says "locked"; write it again from
the sheet.

Bundles carry no secrets (since 2026-11-30): without the instance key
from the sheet, nothing opens. An older sheet without the key is no use;
make a new one (`bin/sgnl-recovery-sheet`).

Tools: Ruby + `gem install kamal:2.12.0 dotenv`, `stalwart-cli` ≥ 2.0 (Stalwart 1.x; `docs/DEPLOY.md` §0). Terraform runs in Docker (`aws/tf`).

**Check:** `bin/sgnl-secret --instance <name> --list` shows every name (no "locked", no sops error); `git log -1` and
`git -C instances/<name> log -1` match the manifest's two commits;
`instances/<name>/sgnl.env` exists.

## 3. Server and DNS

1. Set `SGNL_HOST` in `instances/<name>/sgnl.env` to the new IP, commit (in `instances/<name>/`).
2. Host hardening: `docs/SECURITY.md` §2, `host/harden.sh` (dry run,
   then `--apply`).
3. DNS: point every A record in `docs/DNS.md` ("Subdomains") at the new
   IP, in Cloudflare (owner's login, or the API token
   `example-sgnl-cloudflare-api-token`). **Don't touch MX, SPF,
   DKIM or DMARC.**
4. AWS needs no change: the SES forwarder relays to the hostname
   `mail.sgnl.example.com` (`aws/variables.tf`), which follows DNS.

**Check:** `dig +short id.sgnl.example.com` returns the new IP;
`ssh root@<ip> true` works.

## 4. Restore the data onto the server

Before any app starts on an empty volume (Stalwart especially: it must
not accept mail into an empty store).

```bash
# restic.env only (no timer yet: bin/sgnl-backup-install comes in phase 6),
# the values through stdin, never on a command line:
{ echo "RESTIC_REPOSITORY=s3:https://$SGNL_R2_ENDPOINT/$SGNL_BACKUP_BUCKET"   # from instances/<name>/sgnl.env
  echo "AWS_ACCESS_KEY_ID=$(bin/sgnl-secret --instance <name> backup-s3-access-key-id)"
  echo "AWS_SECRET_ACCESS_KEY=$(bin/sgnl-secret --instance <name> backup-s3-secret-access-key)"
  echo "RESTIC_PASSWORD=$(bin/sgnl-secret --instance <name> restic-password)"
} | ssh root@<ip> 'install -d -m 700 /opt/sgnl/backup && umask 077 && cat > /opt/sgnl/backup/restic.env'
# --no-lock: a restore only reads; without it restic writes a lock into the repo.
ssh root@<ip> 'docker run --rm --env-file /opt/sgnl/backup/restic.env \
  -v /opt/sgnl/backup:/restore restic/restic:0.19.1 \
  --no-lock restore latest --host sgnl --target /restore/r'
```

Then every volume in the backup (each folder in `staging/`: today
`sgnl_stalwart_v1`, `sgnl_forgejo_data`, `sgnl_vaultwarden_data`,
`sgnl_opencloud_config`, `sgnl_opencloud_data`, `sgnl_listmonk_data`,
`sgnl_listmonk_uploads`, `sgnl_bulwark_data`, `sgnl_id_data`,
`sgnl_mcp_audit`):

```bash
ssh root@<ip> 'apt-get install -y rsync; for vol in $(ls /opt/sgnl/backup/r/staging); do
  docker volume create $vol >/dev/null &&
  rsync -aHAX --delete /opt/sgnl/backup/r/staging/$vol/ /var/lib/docker/volumes/$vol/_data/; done'
```

Ownership is kept by rsync (`-a`, numeric ids from the backup). Stalwart's
config: `rsync -a /opt/sgnl/backup/r/config/stalwart/ /opt/sgnl/stalwart/`.

**Check:** each volume's size is close to its staging copy
(`du -sh`).

## 5. Deploy, in the order of docs/DEPLOY.md

Follow `docs/DEPLOY.md` §1–6c with these differences:

- **Login server**: its data (`sgnl_id_data`) is one of the volumes
  above; deploy it as in §1 (placeholder, then `bin/sgnl-deploy id`)
  with the same `id-storage-encryption-key` as before, or it can't read
  the encrypted parts. Users, groups, passwords and passkeys come back
  with the volume; don't create groups or re-run the first-login or
  invite steps. listmonk keeps everything (settings,
  lists, subscribers, users) in its SQLite file in `sgnl_listmonk_data`,
  restored with the volumes above: just deploy it.
- **Stalwart's base image is not in any public registry**: prod's
  `STALWART_IMAGE` (`docker/stalwart/Dockerfile`) is
  `localhost:5555/stalwart-sgnl:<tag>`, built from the fork
  (github.com/<owner>/stalwart, branch `sgnl`) on the operator's Mac. On a
  new Mac, build and push it first as in `docs/DEPLOY.md` ("Stalwart runs our fork", 30-60 min),
  before `bin/sgnl-deploy stalwart`. (The rehearsal used the copy on the
  operator's Mac: not tested from nothing.)
- **Stalwart 1.x needs the login server reachable over HTTPS when it
  starts** (the root placeholder and its certificate, §1): otherwise its
  login directory fails to start and every mail request answers 500 until
  a restart (seen in the rehearsal). After phase 5, restart it once
  (`docker restart` its container) and check
  `curl -s https://mail.sgnl.example.com/api/discover/x@example.com` shows the issuer.
- **Stalwart 1.x** starts on the restored `sgnl_stalwart_v1`;
  `bin/stalwart-apply` (and `stalwart/plan-oidc.ndjson`) is safe to re-run.
- **AWS needs nothing:** the SES pipeline, campaigns configuration set and
  its SNS subscription to listmonk live in AWS and point at host names,
  not the server's IP (Terraform state is in the bundle for later
  changes).
- **Skip every "first time" step** (creating admins, Vaultwarden signups,
  Forgejo setup, Stalwart bootstrap): the restored data already has them.
- `bin/sgnl-deploy id` is safe to re-run (its config is code).
- **MCP gateway** (`docs/DEPLOY.md` §6c): no data, nothing to restore; just
  `bin/sgnl-deploy mcp` once the login server, Stalwart and OpenCloud
  are up. People's AI apps reconnect by themselves (or log in again).

**Check:** `docs/DEPLOY.md` §7 sanity pass; log in at
`https://id.sgnl.example.com/realms/example/settings`, `https://drive.sgnl.example.com`,
`https://mail.sgnl.example.com`; the owner sees their mail, files
and vault.

## 6. Back to normal

0. The owner's tools again: `bw config server https://vault.sgnl.example.com`,
   `bw login --apikey` (the owner's API key, for the team sync), and the
   owner's locked copy of the instance key on their Mac
   (`bin/sgnl-keys`), so `bin/sgnl-unlock` works.
1. `bin/sgnl-backup-install` (timer back on), then
   `bin/sgnl-backup-install --run`. `bin/sgnl-freebusy-install` (the
   free/busy timer back on).
2. All restore drills: `ls bin/sgnl-backup-restore-test*` (Stalwart,
   login server, listmonk, Forgejo, Vaultwarden, OpenCloud).
   `bin/sgnl-vault-sync` once (Vaultwarden organisation, groups,
   collections).
3. Inbound mail since the snapshot is in S3 for 30 days (`incoming/`):
   replay it (`aws/README.md`).
4. If the sheet was handed around: change the restic password
   (`restic key add`, then `restic key remove` the old one; store it with
   `bin/sgnl-secret --set restic-password` and commit the instance repo,
   Apple Passwords, then `bin/sgnl-backup-install`) and the R2 key (new token in
   Cloudflare, same update path); make a new sheet with
   `bin/sgnl-recovery-sheet`.
5. Move the repo out of `~/sgnl-recovery` (e.g. to `~/Work/sgnl`), then
   delete `~/sgnl-recovery/sgnl-bootstrap`.

## Known gaps (fix after the drill)

- Tooling is written for macOS; a first install from Linux was tested on 2026-12-15 (this rebuild was not; CI only checks that
  the example instance renders).
- Phases 4–5 were rehearsed on an arm64 VM with the dev overlays
  (`-d dev`) for the architecture and certificates; on a real server,
  prod's own configs and ACME. The Collabora proof key isn't in the
  backups: `bin/sgnl-collabora-proof-key` makes a new one (fine).
