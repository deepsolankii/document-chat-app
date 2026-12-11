# AI notes

How AI was used to build this, and where it was wrong.

## Setup

- Claude Code did most of the typing, steered by [`CLAUDE.md`](../CLAUDE.md) (hard rules on isolation, versioning, untrusted text, citations and deletion).
- I wrote the build plan first (stack, data model, pipeline, build order, cut order) and had the AI work through it one step at a time, committing after each working step.
- Every change touching auth, isolation, versioning or deletion had to come with a test.

## Places the AI was wrong, and how I caught it

Each of these was caught by a test or by checking the output, not by reading the code.

1. **Arrays in SQL templates.** To filter retrieval by a list of document ids, the AI put a JavaScript array straight into a Drizzle `sql` template, expecting one Postgres array. Drizzle spreads an array into a list of separate parameters, so the query broke as soon as more than one id was passed. The isolation tests caught it. The fix passes the list as one JSON parameter and unpacks it in SQL with `jsonb_array_elements_text`.
2. **Full-text search that matched almost nothing.** The first keyword search built its query from the question with English stemming applied twice and every term required, so a question worded differently from the document found no chunks. The fix stems the terms once, ORs them, and scores chunks by how many of the terms they contain.
3. **Citing the table header instead of the row.** In the chat test for a PDF table, the answer cited the right chunk but quoted only the table's header row, so the number the user asked about wasn't in the quote. The fix picks the quote from sentences and from table rows paired with their header, and the test now checks that the quote contains the figure.
4. **A wrong test, not wrong code.** The AI's test for chunk overlap assumed the next chunk starts with the previous chunk's last sentence. The chunker keeps up to 300 characters of whole sentences, so the overlap can start a sentence earlier. Running the test showed the assumption was wrong, and the test now checks that the last sentence appears near the start of the next chunk.
5. **A TypeScript narrowing trap.** In the fake embedding provider, `vector.every((x) => x === 0)` was inferred as a type predicate, which narrowed the array to `0[]` and broke the next line. Rewritten as `if (!vector.some(Boolean))`.
6. **An ignore rule that didn't ignore.** The `.gitignore` entry for eval results was written relative to the repo root, but the results live under `apps/api/eval/results/`, so one result file got committed. Spotted in `git status`, removed, and the pattern fixed.
