---
name: Git push/fetch blocked in main agent
description: The main agent cannot run any network git op (push/fetch/clone) even inside an assigned Project Task; these must run on an isolated task agent.
---

# Git push/fetch is system-blocked in the main agent

**Rule:** The main agent environment hard-blocks destructive/network git operations
— `git push` (incl. `--force-with-lease`) AND even `git fetch` from an external
remote (it writes pack objects). The guard fires with:
"Destructive git operations are not allowed in the main agent. Use the project_tasks
skill to propose a new background Project Task that will perform this git operation."

**Why it bites:** Proposing the Project Task is necessary but NOT sufficient. If the
user assigns that task to the **main agent**, the guard still fires — the operation
only succeeds when the task runs on an **isolated task agent**. So a "push local
branch to GitHub main" task must be delegated to the isolated task agent, never run
by the main agent.

**How to apply:** When the user wants a git push to an external remote (e.g. GitHub),
create the Project Task AND tell the user it must be delegated to the isolated task
agent option — not "run it yourself (main agent)". Do not attempt the fetch/push from
the main agent; it will fail before doing anything.

**Repo context (this project):** GitHub remote is `bfiveash22/ffpma-alliov1`. The
configured `origin` remote URL is corrupted (terminal bracketed-paste artifacts +
embedded PAT) and unusable; a clean authenticated URL must be constructed from the
`GH_PUSH_TOKEN` secret instead.
