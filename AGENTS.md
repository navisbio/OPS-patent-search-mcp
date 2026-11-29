# Agent Instructions

This project uses **bd** (beads) for issue tracking. Run `bd onboard` to get started.

## Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work atomically
bd close <id>         # Complete work
```

## Non-Interactive Shell Commands

**ALWAYS use non-interactive flags** with file operations to avoid hanging on confirmation prompts.

Shell commands like `cp`, `mv`, and `rm` may be aliased to include `-i` (interactive) mode on some systems, causing the agent to hang indefinitely waiting for y/n input.

**Use these forms instead:**
```bash
# Force overwrite without prompting
cp -f source dest           # NOT: cp source dest
mv -f source dest           # NOT: mv source dest
rm -f file                  # NOT: rm file

# For recursive operations
rm -rf directory            # NOT: rm -r directory
cp -rf source dest          # NOT: cp -r source dest
```

**Other commands that may prompt:**
- `scp` - use `-o BatchMode=yes` for non-interactive
- `ssh` - use `-o BatchMode=yes` to fail instead of prompting
- `apt-get` - use `-y` flag
- `brew` - use `HOMEBREW_NO_AUTO_UPDATE=1` env var

<!-- BEGIN BEADS INTEGRATION v:1 profile:minimal hash:ca08a54f -->
## Beads Issue Tracker

This project uses **bd (beads)** for issue tracking. Run `bd prime` to see full workflow context and commands.

### Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work
bd close <id>         # Complete work
```

### Rules

- Use `bd` for ALL task tracking — do NOT use TodoWrite, TaskCreate, or markdown TODO lists
- Run `bd prime` for detailed command reference and session close protocol
- Use `bd remember` for persistent knowledge — do NOT use MEMORY.md files
- Keep beads data local. Never sync it to this public Git remote. A separate private remote must be explicitly configured and approved before any beads sync.
- Make implementation changes on a separate branch and submit a PR; do not push changes directly to main.

## Session Completion

**When ending a work session**, you MUST complete ALL steps below. Work is NOT complete until `git push` succeeds.

**MANDATORY WORKFLOW:**

1. **File issues for remaining work** - Create issues for anything that needs follow-up
2. **Run quality gates** (if code changed) - Tests, linters, builds
3. **Update issue status** - Close finished work, update in-progress items
4. **PUSH TO REMOTE** - This is MANDATORY:
   ```bash
   git pull --rebase
   git push
   git status  # MUST show "up to date with origin"
   ```
5. **Clean up** - Clear stashes, prune remote branches
6. **Verify** - All changes committed AND pushed
7. **Hand off** - Provide context for next session

**CRITICAL RULES:**
- Work is NOT complete until `git push` succeeds
- NEVER stop before pushing - that leaves work stranded locally
- NEVER say "ready to push when you are" - YOU must push
- If push fails, resolve and retry until it succeeds
<!-- END BEADS INTEGRATION -->


## What must never be committed

This is a **public** repository. The following stay local and are enforced by
both `.gitignore` and a `pre-commit` hook in `.githooks/`:

| Path | Why |
|---|---|
| `.env` | EPO OPS credentials |
| `.claude/` | local permission grants and machine paths |
| `.beads/`, `.dolt/` | issue tracker database — never synced to this remote |
| `docs/` | internal write-ups and client-adjacent analyses |
| `smoketest/results/` | full evaluator transcripts naming real companies |
| `*.mcpb`, `dist/`, `server/` | build output |

`.claude-plugin/` is **not** in this list — it ships with the plugin.

The hook also scans staged content for credential-shaped strings and for
client-identifying terms, so scenario prompts and examples stay generic. The
term list itself is **not** in the repo — a curated list of client names would
be the disclosure. Put it in `.githooks/client-terms.local` (gitignored), one
regex per line; without that file the term check is inactive and the hook says
so. Enable the hook once per clone with `npm run hooks`, which runs:

```bash
git config core.hooksPath .githooks
```

It is deliberately not a `prepare` script: npm asks everyone who installs the
published package to approve install scripts.

A deliberate exception for one commit: `ALLOW_SENSITIVE=1 git commit ...`
