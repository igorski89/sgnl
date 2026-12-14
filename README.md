# SGNL

**Your company's own workspace, on one server you control.**
Mail, files and office documents, passwords, code, one login for all
of it, monitoring and encrypted backups. A self-hosted alternative to
Google Workspace or Microsoft 365, for a small team.

## The name

SGNL stands for **Secrétariat Général**. In French organisations, the
*secrétariat général* is the office that keeps the house running behind
the scenes: the correspondence, the records, the keys, the confidential
files. Nobody notices it when it works, and everything stops when it
doesn't. That is the job of this workspace.

It also reads as **signal**: clear information about what's going on,
instead of noise.

## Why it exists

SGNL started in October 2026 as a plan for a one-person consultancy
that didn't want to rent its workspace any more. Three ideas shaped it:

- **Cost that doesn't grow per person.** Mail, storage, office,
  passwords and login bought as separate subscriptions are "a few
  francs each" per user per month, and they add up quickly. On a server
  you already pay for, each extra person costs close to nothing.
- **Your data stays yours.** Mail, files and passwords live on your
  server, backed up encrypted to storage you own. No vendor can lock
  you out, read along, or change the terms.
- **Run by an agent, written down as code.** Every setting lives in this
  repository as configuration and small scripts, not in admin screens.
  So an AI agent (or a person) can read what is there, change it,
  and rebuild the whole thing from the backups if the server is lost.

It is deliberately boring: well-known open-source apps, one server,
no Kubernetes, nothing clever where something simple works.

## What you get

| | App | What it's for |
| --- | --- | --- |
| 🔑 | Authelia (our fork) | One login for everything, with passkeys |
| ✉️ | Stalwart + Bulwark | Your own mail server and webmail |
| 📁 | OpenCloud + Collabora | Files, sync, sharing, editing Word/Excel/PowerPoint in the browser |
| 🔒 | Vaultwarden | Password manager (works with the Bitwarden apps) |
| 🧑‍💻 | Forgejo | Git repositories, issues, pull requests |
| 📣 | listmonk | Mailing lists and campaigns, sent through Amazon SES |
| 🏠 | Dashy | A start page with every app, per person |
| 🤖 | MCP gateway ([sgnl-mcp](https://github.com/igorski89/sgnl-mcp)) | Lets AI apps (Claude, Codex) read and write your mail, calendar, contacts and files, with your own login |
| 📈 | Grafana + VictoriaMetrics | Monitoring, logs and alerts |
| 💾 | restic → Cloudflare R2 | Nightly encrypted backups, with restore drills |

## How it fits together

```mermaid
flowchart LR
  people(["You and your team<br/>browser, phone, mail apps"])
  ai(["AI apps<br/>Claude, Codex"])
  world(["Mail from and to<br/>the outside world"])
  subgraph server["One server, deployed with Kamal"]
    login["Login<br/>Authelia"]
    apps["Mail, files, office,<br/>passwords, git, start page"]
    mcp["MCP gateway"]
    mon["Monitoring<br/>Grafana"]
  end
  people --> login --> apps
  ai -->|"your login"| mcp --> apps
  login --> mon
  world <-->|"Amazon SES"| apps
  server -->|"nightly, encrypted"| backup[("Backups<br/>Cloudflare R2")]
```

Everyone signs in once, with a passkey, and every app trusts that
login. AI apps reach mail and files through the MCP gateway, with the
same login; before one sends mail or invitations, shares a file or saves into a
shared space, you confirm it in a dialog. Mail goes in and out through Amazon SES, so a message is
stored safely even while the server is down. Every night the data
goes, encrypted, to off-site storage.

## Set it up with your AI assistant

Give this page's link to an AI assistant that can run commands on your
computer (Claude Code, Codex, ...) and say:

> Help me set up SGNL for my company: https://github.com/igorski89/sgnl

It finds its instructions in [`AGENTS.md`](AGENTS.md) and
[`docs/INSTALL.md`](docs/INSTALL.md), asks you a few questions, and guides you
through the parts only you can do: ordering a server, the domain, a mail
service, your passwords and passkey. You choose the apps; **your current mail
(Google, Microsoft, ...) can stay where it is**, our own mail server is an
optional last step.

You need: a server with 16 GB of memory (Ubuntu 24.04), a domain, a mail
service that can send for it, some backup storage, and a Mac or Linux
computer to install from. Passwords and keys go into an encrypted file on your computer,
never into the chat.

Everything that belongs to your company (domain, server, people) lives in
`instances/<name>/`, its own private repository. This one names no real
company.

## The docs

1. [`docs/INSTALL.md`](docs/INSTALL.md): setting it up, phase by phase.
2. [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md): what runs and why it's built this way.
3. [`docs/USERS.md`](docs/USERS.md): adding and removing people.
4. [`docs/BACKUPS.md`](docs/BACKUPS.md) and [`docs/RECOVERY.md`](docs/RECOVERY.md): backups, and rebuilding after losing the server.
5. [`docs/SECURITY.md`](docs/SECURITY.md): what each part exposes and how it's protected.
6. [`docs/DEPLOY.md`](docs/DEPLOY.md): every app in detail, upgrades, gotchas.

Fair warning: this is a working setup for a small team, not a
one-click product. Expect to read the docs, or to have an agent read
them for you. You run the server, so updates and backups are yours to keep up.

## License

MIT, see [`LICENSE`](LICENSE).
