---
name: write-handoff
description: Write or update a short HANDOFF.md so the next session can start without rereading everything
icon: 📝
placeholder: Optional: what to stress
data: none
mode: ask
---
1. Read the existing `HANDOFF.md` (if any) and run `git status` and `git log -5 --oneline` if this is a git repo.
2. Write `HANDOFF.md` with these sections only: **State** (what works now), **Done today**, **Next** (numbered, each one a concrete command or file), **Do not touch** (things that must stay as they are), **Open questions for the owner**. Keep it under 40 lines. Facts only, no history.
3. Finish with `<done>`.
