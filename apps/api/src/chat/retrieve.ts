import { sql } from "drizzle-orm";
import { getAi } from "../ai/index.js";
import { db } from "../db/client.js";
import { env } from "../env.js";

export type Retrieved = {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  versionId: string;
  versionNo: number;
  page: number | null;
  heading: string | null;
  content: string;
  similarity: number | null; // cosine similarity, if found by vector search
  termCoverage: number; // share of the question's search terms found in this chunk (0..1)
  score: number; // reciprocal rank fusion score
};

const CANDIDATES = 30;
const RRF_K = 60;

/** Reciprocal rank fusion: merges ranked lists without having to compare their scores. */
export function rrf(lists: string[][], k = RRF_K): Map<string, number> {
  const scores = new Map<string, number>();
  for (const list of lists) {
    list.forEach((id, rank) => scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank + 1)));
  }
  return scores;
}

/**
 * Hybrid search over ONE user's CURRENT document versions: pgvector cosine similarity plus
 * Postgres full-text search (which catches exact terms, numbers and clause ids that embeddings
 * miss), merged with reciprocal rank fusion.
 */
export async function retrieve(
  userId: string,
  query: string,
  opts: { documentIds?: string[]; k?: number } = {},
): Promise<Retrieved[]> {
  const k = opts.k ?? env.RETRIEVE_TOP_K;
  const [queryVector] = await getAi().embed([query], "query");
  const vec = JSON.stringify(queryVector);
  // Arrays go in as one JSON parameter (drizzle would otherwise spread them into a list).
  const docFilter = opts.documentIds?.length
    ? sql`and c.document_id in (select jsonb_array_elements_text(${JSON.stringify(opts.documentIds)}::jsonb)::uuid)`
    : sql``;
  // The ownership and current-version filters are in every query, not added by callers.
  const scope = sql`c.user_id = ${userId} and v.user_id = ${userId} and v.is_current = true ${docFilter}`;

  return db.transaction(async (tx) => {
    // HNSW filters after the index scan; widen the scan so a user's few chunks aren't missed.
    await tx.execute(sql`set local hnsw.ef_search = 200`);
    const vectorHits = await tx.execute<{ id: string; sim: number }>(sql`
      select c.id, 1 - (c.embedding <=> ${vec}::vector) as sim
      from chunks c join document_versions v on v.id = c.version_id
      where ${scope} and c.embedding is not null
      order by c.embedding <=> ${vec}::vector
      limit ${CANDIDATES}`);

    const lexemes = await tx.execute<{ terms: string[] }>(
      sql`select coalesce(array_agg(lexeme), '{}') as terms from unnest(to_tsvector('english', ${query}))`,
    );
    const terms = lexemes.rows[0]?.terms ?? [];
    const termsJson = JSON.stringify(terms);
    // OR over the question's stemmed terms ('simple' so the stems aren't stemmed again);
    // coverage = how many of those terms a chunk contains.
    const textHits = terms.length
      ? await tx.execute<{ id: string; coverage: number }>(sql`
          with t as (select jsonb_array_elements_text(${termsJson}::jsonb) as term),
               q as (select to_tsquery('simple', string_agg(quote_literal(term), ' | ')) as tsq from t)
          select c.id,
                 (select count(*) from t where c.content_tsv @@ to_tsquery('simple', quote_literal(t.term)))::float
                   / ${terms.length} as coverage
          from chunks c join document_versions v on v.id = c.version_id, q
          where ${scope} and c.content_tsv @@ q.tsq
          order by ts_rank_cd(c.content_tsv, q.tsq, 32) desc
          limit ${CANDIDATES}`)
      : { rows: [] as { id: string; coverage: number }[] };

    const fused = rrf([vectorHits.rows.map((r) => r.id), textHits.rows.map((r) => r.id)]);
    const top = [...fused.entries()].sort((a, b) => b[1] - a[1]).slice(0, k);
    if (!top.length) return [];

    const ids = top.map(([id]) => id);
    const rows = await tx.execute<{
      id: string;
      document_id: string;
      title: string;
      version_id: string;
      version_no: number;
      page_start: number | null;
      heading: string | null;
      content: string;
    }>(sql`
      select c.id, c.document_id, d.title, c.version_id, v.version_no, c.page_start, c.heading, c.content
      from chunks c
      join document_versions v on v.id = c.version_id
      join documents d on d.id = c.document_id and d.user_id = ${userId}
      where ${scope} and c.id in (select jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)::uuid)`);

    const sims = new Map(vectorHits.rows.map((r) => [r.id, Number(r.sim)]));
    const cover = new Map(textHits.rows.map((r) => [r.id, Number(r.coverage)]));
    const byId = new Map(rows.rows.map((r) => [r.id, r]));
    return top.flatMap(([id, score]) => {
      const r = byId.get(id);
      if (!r) return [];
      return [
        {
          chunkId: r.id,
          documentId: r.document_id,
          documentTitle: r.title,
          versionId: r.version_id,
          versionNo: r.version_no,
          page: r.page_start,
          heading: r.heading,
          content: r.content,
          similarity: sims.get(id) ?? null,
          termCoverage: cover.get(id) ?? 0,
          score,
        },
      ];
    });
  });
}

/**
 * True when nothing retrieved is plausibly relevant, so we can say "not found" without
 * spending a model call: no chunk is semantically close AND none contains most of the
 * question's terms.
 */
export function nothingRelevant(hits: Retrieved[], minSimilarity = env.MIN_SIMILARITY) {
  if (!hits.length) return true;
  const bestSim = Math.max(...hits.map((h) => h.similarity ?? 0));
  const bestCoverage = Math.max(...hits.map((h) => h.termCoverage));
  return bestSim < minSimilarity && bestCoverage < 0.5;
}
