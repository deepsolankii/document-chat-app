# AI notes

How AI was used to build this, and where it was wrong.

## Setup

- Claude Code did most of the typing, steered by [`CLAUDE.md`](../CLAUDE.md) (hard rules on isolation, versioning, untrusted text, citations and deletion).
- I wrote the build plan first (stack, data model, pipeline, build order, cut order) and had the AI work through it one step at a time, committing after each working step.
- Every change touching auth, isolation, versioning or deletion had to come with a test.

## Places the AI was wrong, and how I caught it

(Filled in as the build goes.)
