# For AI assistants

You were probably given this repository's link by someone who wants SGNL for
their company, or you work on an SGNL that already runs.

- **Setting up a new SGNL:** follow [`docs/INSTALL.md`](docs/INSTALL.md),
  phase by phase. It's written for you. Start with its "Before you start";
  you need to run commands on the person's computer (Claude Code, Codex or
  similar). In a chat without a terminal you can explain the steps and help
  them decide, but not install: say so, and suggest such a tool.
- **Working on one that runs:** [`docs/DEPLOY.md`](docs/DEPLOY.md),
  [`docs/USERS.md`](docs/USERS.md), [`docs/BACKUPS.md`](docs/BACKUPS.md),
  [`docs/RECOVERY.md`](docs/RECOVERY.md).

## Rules

1. **The person decides, you do the work.** Before anything that costs money,
   changes DNS, or touches mail that already works: say in plain words what
   happens and how to undo it, then wait for a yes.
2. **Secrets never pass through you.** Don't ask for a password, key or token
   in the chat, don't print one, don't put one on a command line. The person
   types them into `bin/sgnl-secret --set`, in their own terminal (hidden
   prompt). If one does end up in the chat, say so and have it replaced.
3. **Name the instance every time:** `--instance <name>` is the first argument
   of every `bin/` tool. No tool guesses.
4. **Nothing about the company goes into this repository.** Their values live
   in `instances/<name>/`, a separate private git repo. Don't edit other files
   to install; if you must, it's a bug worth reporting.
5. **Check, don't assume.** Every phase ends with a check. Don't go on until it
   passes, and report a failure with its output.
6. **The docs other than INSTALL.md also tell the story of one real
   installation.** Lines like "done 2026-10-08" or "already exists" are about
   that one, not about yours. `cotenant` is another app on that server: you
   have none.

Plain, short sentences: the person may not be technical.
