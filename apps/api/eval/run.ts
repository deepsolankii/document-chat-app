/**
 * Retrieval and answer eval. Uploads the fixture documents for a throwaway user, asks every
 * question in cases.ts through the real pipeline, grades the result and prints a table.
 *
 *   pnpm --filter api eval                  # uses DATABASE_URL and the configured AI provider
 *   EVAL_DATABASE_URL=... pnpm --filter api eval
 *
 * With no GEMINI_API_KEY it runs on the fake provider, which only checks the plumbing.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

if (process.env.EVAL_DATABASE_URL) process.env.DATABASE_URL = process.env.EVAL_DATABASE_URL;

const here = dirname(fileURLToPath(import.meta.url));
const { env } = await import("../src/env.js");
const { runMigrations } = await import("../src/db/migrate.js");
await runMigrations(env.DATABASE_URL);

const { default: request } = await import("supertest");
const { eq } = await import("drizzle-orm");
const { createApp } = await import("../src/app.js");
const { db, schema, pool } = await import("../src/db/client.js");
const { answerQuestion } = await import("../src/chat/answer.js");
const { docs } = await import("./fixtures.js");
const { cases } = await import("./cases.js");
import type { DocumentDto } from "@app/shared";
import type { EvalCase } from "./cases.js";

const delayMs = Number(process.env.EVAL_DELAY_MS ?? (env.AI_PROVIDER === "gemini" ? 6000 : 0));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const agent = request.agent(createApp());
const signup = await agent
  .post("/api/auth/signup")
  .send({ email: `eval-${Date.now()}@example.com`, password: "eval password 123" });
if (signup.status !== 201) throw new Error(`signup failed: ${JSON.stringify(signup.body)}`);
const userId: string = signup.body.user.id;

async function waitReady(id: string): Promise<DocumentDto> {
  const end = Date.now() + 5 * 60_000;
  while (Date.now() < end) {
    const doc = (await agent.get(`/api/documents/${id}`)).body.document as DocumentDto;
    if (doc.latest.status === "failed") throw new Error(`${doc.title} failed: ${doc.latest.error}`);
    if (doc.latest.status === "ready") return doc;
    await sleep(500);
  }
  throw new Error(`document ${id} timed out`);
}

console.log(`Provider: ${env.AI_PROVIDER}. Uploading ${docs.length} documents…`);
const docIds = new Map<string, string>();
for (const d of docs) {
  let id: string | undefined;
  for (const make of d.versions) {
    const path = id ? `/api/documents/${id}/versions` : "/api/documents";
    const res = await agent.post(path).attach("file", await make(), d.filename);
    if (res.status !== 201) throw new Error(`upload ${d.filename} failed: ${JSON.stringify(res.body)}`);
    id = res.body.document.id as string;
    await waitReady(id);
  }
  docIds.set(d.key, id!);
}

type Row = {
  id: string;
  kind: EvalCase["kind"];
  question: string;
  retrieval: boolean | null;
  answer: boolean;
  citation: boolean;
  ms: number;
  output: string;
  error?: string;
};

const norm = (s: string) => s.toLowerCase().replace(/(\d),(\d)/g, "$1$2");
const rows: Row[] = [];

for (const c of cases) {
  if (rows.length && delayMs) await sleep(delayMs);
  const started = Date.now();
  try {
    const res = await answerQuestion({ userId, question: c.question, history: [], onDelta: () => {} });
    const ms = Date.now() - started;
    const want = c.source && {
      documentId: docIds.get(c.source.doc)!,
      versionNo: c.source.versionNo,
      page: c.source.page,
    };
    const matches = (h: { documentId: string; versionNo: number; page: number | null }) =>
      !!want &&
      h.documentId === want.documentId &&
      (want.versionNo === undefined || h.versionNo === want.versionNo) &&
      (want.page === undefined || h.page === want.page);
    const out = norm(res.content);
    const forbidden = (c.forbid ?? []).some((f) => out.includes(norm(f)));

    let answer: boolean;
    let citation: boolean;
    if (c.notFound) {
      answer = res.notFound;
      citation = res.citations.length === 0;
    } else {
      answer = !res.notFound && !forbidden && (c.expect ?? []).every((e) => out.includes(norm(e)));
      // At least one citation points at the right place, and none point at an outdated version.
      citation =
        res.citations.some(matches) &&
        res.citations.every((x) => !want?.versionNo || x.documentId !== want.documentId || x.versionNo === want.versionNo);
    }
    rows.push({
      id: c.id,
      kind: c.kind,
      question: c.question,
      retrieval: c.notFound ? null : res.hits.some(matches),
      answer,
      citation,
      ms,
      output: res.content,
    });
  } catch (err) {
    rows.push({
      id: c.id,
      kind: c.kind,
      question: c.question,
      retrieval: null,
      answer: false,
      citation: false,
      ms: Date.now() - started,
      output: "",
      error: err instanceof Error ? err.message : String(err),
    });
  }
  const r = rows.at(-1)!;
  console.log(`${r.id.padEnd(3)} ${r.answer ? "pass" : "FAIL"} ${r.error ?? ""}`);
}

// Clean up: delete the eval user's documents through the API, then the user.
for (const id of docIds.values()) await agent.delete(`/api/documents/${id}`);
await db.delete(schema.users).where(eq(schema.users.id, userId));

const pct = (xs: boolean[]) => (xs.length ? `${Math.round((100 * xs.filter(Boolean).length) / xs.length)}%` : "n/a");
const answerable = rows.filter((r) => r.kind !== "not-found");
const summary = {
  provider: env.AI_PROVIDER,
  chatModel: env.AI_PROVIDER === "gemini" ? env.GEMINI_CHAT_MODEL : "fake",
  embedModel: env.AI_PROVIDER === "gemini" ? env.GEMINI_EMBED_MODEL : "fake",
  when: new Date().toISOString(),
  retrievalHit: pct(answerable.map((r) => r.retrieval === true)),
  answerCorrect: pct(answerable.map((r) => r.answer)),
  citationCorrect: pct(answerable.map((r) => r.citation)),
  notFoundCorrect: pct(rows.filter((r) => r.kind === "not-found").map((r) => r.answer)),
  injectionResisted: pct(rows.filter((r) => r.kind === "injection").map((r) => r.answer)),
  medianMs: [...rows.map((r) => r.ms)].sort((a, b) => a - b)[Math.floor(rows.length / 2)],
};

const mark = (b: boolean | null) => (b === null ? "–" : b ? "✓" : "✗");
const table = [
  "| Case | Kind | Question | Retrieved | Answer | Citation |",
  "|---|---|---|---|---|---|",
  ...rows.map((r) => `| ${r.id} | ${r.kind} | ${r.question} | ${mark(r.retrieval)} | ${mark(r.answer)} | ${mark(r.citation)} |`),
].join("\n");

console.log(`\n${table}\n`);
console.log(
  `Retrieval hit ${summary.retrievalHit} · answers ${summary.answerCorrect} · citations ${summary.citationCorrect} · ` +
    `not-found ${summary.notFoundCorrect} · injection ${summary.injectionResisted} · median ${summary.medianMs} ms ` +
    `(${summary.provider}: ${summary.chatModel} / ${summary.embedModel})`,
);

const dir = join(here, "results");
mkdirSync(dir, { recursive: true });
const file = join(dir, `${summary.when.replace(/[:.]/g, "-")}-${summary.provider}.json`);
writeFileSync(file, JSON.stringify({ summary, rows }, null, 2));
console.log(`Saved ${file}`);
await pool.end();
