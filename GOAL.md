# Goal (locked by the user, 12 Dec 2026)

ECCode upgrades **any** coding agent, weak and free models included, to a full-stack senior developer:
plan, build, debug and secure software across backend, frontend, SQL and APIs, with minimal human input.

## The proof we accept

Claude Haiku 5.5 with ECCode reaches Claude Fable 5.2's level **on tasks where Haiku alone falls short**.

- A *gap task* is one where Haiku alone scores 90% or less and Fable scores 98% or more (2 probes each).
- "Fable's level" on a gap task: Haiku + ECCode within Fable's probe range.
- A task where Haiku alone is already near 100% proves nothing either way; there ECCode must only stay cheap
  (at most 1.5x plain cost).

## Rules for getting there

1. **No API money** without the user's yes on a stated amount. Model work runs as Haiku and Fable sub-agents
   on plan usage (as in PROTOCOL A92/A93).
2. Small tasks, few probes, short reports.
3. Work on branch `claude/compassionate-archimedes-t73c3q` only: no force push, no merge to main, no branch
   deletes, no secrets in the repository.
4. Every measurement's rule is written in `runner/PROTOCOL.md` before the measurement.

Where things stand: [STATUS.md](STATUS.md). Every rule and result: [runner/PROTOCOL.md](runner/PROTOCOL.md).
