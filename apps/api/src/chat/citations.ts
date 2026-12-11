import type { Citation } from "@app/shared";
import { NOT_FOUND_ANSWER } from "@app/shared";
import { NOT_FOUND_TOKEN } from "./prompt.js";
import type { Retrieved } from "./retrieve.js";

const STOP = new Set(
  "a an and are as at be by for from has have in is it its of on or that the this to was were with which what who how when where".split(" "),
);
const words = (s: string) => new Set((s.toLowerCase().match(/[a-z0-9][a-z0-9.,%$-]*/g) ?? []).filter((w) => !STOP.has(w)));

/** The sentence (or table row, with its header) of a chunk that best supports the citing text. */
export function bestQuote(content: string, citingText: string, max = 320): string {
  const target = words(citingText);
  const isTable = (l: string) => l.trim().startsWith("|");
  const lines = content.split("\n");
  const candidates: string[] = [];
  lines.forEach((line, i) => {
    if (isTable(line)) {
      if (/^\|\s*-{2,}/.test(line.trim())) return;
      const headerIdx = lines.findIndex((l, j) => j <= i && isTable(l) && (j === 0 || !isTable(lines[j - 1]!)));
      const header = headerIdx >= 0 && headerIdx !== i ? lines[headerIdx]! + "\n" : "";
      candidates.push(header + line);
    } else {
      candidates.push(...line.split(/(?<=[.!?])\s+/).filter((s) => s.trim()));
    }
  });
  let best = candidates[0] ?? content;
  let bestScore = -1;
  for (const c of candidates) {
    let score = 0;
    for (const w of words(c)) if (target.has(w)) score += /\d/.test(w) ? 3 : 1;
    if (score > bestScore) {
      best = c;
      bestScore = score;
    }
  }
  best = best.trim();
  return best.length > max ? best.slice(0, max - 1) + "…" : best;
}

export type ValidatedAnswer = { content: string; citations: Citation[]; notFound: boolean };

/**
 * The server, not the model, decides what counts as a source. Every [S#] must point at an
 * excerpt we actually retrieved; unknown ids are removed. An answer left with no valid
 * citation is replaced by the not-found message: an uncited answer is a guess.
 */
export function validateAnswer(raw: string, hits: Retrieved[]): ValidatedAnswer {
  const text = raw.trim();
  if (!text || text.replace(/[^A-Z_]/g, "").startsWith(NOT_FOUND_TOKEN)) {
    return { content: NOT_FOUND_ANSWER, citations: [], notFound: true };
  }
  // Normalise "[S1, S2]" and "[S1; S3]" to "[S1][S2]".
  let content = text.replace(/\[(S\d+(?:\s*[,;]\s*S\d+)+)\]/g, (_, ids: string) =>
    ids
      .split(/[,;]/)
      .map((id) => `[${id.trim()}]`)
      .join(""),
  );
  const valid = new Set(hits.map((_, i) => `S${i + 1}`));
  content = content.replace(/\[(S\d+)\]/g, (m, id: string) => (valid.has(id) ? m : ""));

  const used = [...new Set([...content.matchAll(/\[(S\d+)\]/g)].map((m) => m[1]!))];
  if (!used.length) return { content: NOT_FOUND_ANSWER, citations: [], notFound: true };

  const sentences = content.split(/(?<=[.!?:])\s+|\n+/);
  const citations: Citation[] = used.map((id) => {
    const hit = hits[Number(id.slice(1)) - 1]!;
    const citing = sentences.filter((s) => s.includes(`[${id}]`)).join(" ");
    return {
      id,
      chunkId: hit.chunkId,
      documentId: hit.documentId,
      documentTitle: hit.documentTitle,
      versionId: hit.versionId,
      versionNo: hit.versionNo,
      page: hit.page,
      heading: hit.heading,
      quote: bestQuote(hit.content, citing.replace(/\[S\d+\]/g, "")),
    };
  });
  citations.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  return { content: content.replace(/[ \t]+([.,;:])/g, "$1").trim(), citations, notFound: false };
}
