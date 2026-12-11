import { renderTable, type Block } from "./blocks.js";

export type ChunkDraft = {
  heading: string | null;
  content: string;
  page: number | null;
  tokenCount: number;
};

export const CHUNK_TARGET_CHARS = 2400; // ~600 tokens
export const CHUNK_MAX_CHARS = 3600; // ~900 tokens
export const OVERLAP_CHARS = 300;

export const estimateTokens = (s: string) => Math.ceil(s.length / 4);

function splitSentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+(?=[A-Z0-9"(])/);
}

/** Last sentence(s) of a text, up to OVERLAP_CHARS, used to give the next chunk context. */
function tailOverlap(text: string): string {
  const sentences = splitSentences(text);
  let out = "";
  for (let i = sentences.length - 1; i >= 0; i--) {
    const next = sentences[i] + (out ? " " + out : "");
    if (next.length > OVERLAP_CHARS) break;
    out = next;
  }
  return out;
}

/** Splits an oversized paragraph on sentence boundaries (or hard, as a last resort). */
function splitLongText(text: string): string[] {
  const parts: string[] = [];
  let cur = "";
  for (const s of splitSentences(text)) {
    if (cur && cur.length + s.length + 1 > CHUNK_TARGET_CHARS) {
      parts.push(cur);
      cur = "";
    }
    if (s.length > CHUNK_MAX_CHARS) {
      for (let i = 0; i < s.length; i += CHUNK_TARGET_CHARS) parts.push(s.slice(i, i + CHUNK_TARGET_CHARS));
      continue;
    }
    cur = cur ? `${cur} ${s}` : s;
  }
  if (cur) parts.push(cur);
  return parts;
}

/** Splits a table that is too big by rows, repeating the header row in every part. */
export function splitTable(header: string[], rows: string[][]): string[] {
  const whole = renderTable(header, rows);
  if (whole.length <= CHUNK_MAX_CHARS) return [whole];
  const parts: string[] = [];
  let group: string[][] = [];
  for (const row of rows) {
    const candidate = renderTable(header, [...group, row]);
    if (group.length && candidate.length > CHUNK_TARGET_CHARS) {
      parts.push(renderTable(header, group));
      group = [];
    }
    group.push(row);
  }
  if (group.length) parts.push(renderTable(header, group));
  return parts;
}

/**
 * Chunks one unit (a PDF page, or a whole non-paged document). Chunks never cross a page, so
 * every citation has an exact page. Headings carry over from earlier pages.
 */
export function chunkBlocks(
  blocks: Block[],
  opts: { page: number | null; heading?: string | null },
): { chunks: ChunkDraft[]; heading: string | null } {
  const chunks: ChunkDraft[] = [];
  let heading = opts.heading ?? null;
  let buf: string[] = [];
  let bufLen = 0;
  let lastText = ""; // prose of the last flushed chunk, for overlap

  const flush = (withOverlap: boolean) => {
    const content = buf.join("\n\n").trim();
    if (content) {
      chunks.push({ heading, content, page: opts.page, tokenCount: estimateTokens(content) });
      lastText = content;
    }
    buf = [];
    bufLen = 0;
    if (withOverlap && lastText && !lastText.startsWith("|")) {
      const o = tailOverlap(lastText);
      if (o) {
        buf.push(o);
        bufLen = o.length;
      }
    }
  };
  const push = (s: string) => {
    buf.push(s);
    bufLen += s.length + 2;
  };
  const onlyOverlap = () => buf.length === 1 && lastText.endsWith(buf[0]!);

  for (const b of blocks) {
    if (b.kind === "heading") {
      // A new section starts a new chunk unless the current one is still small.
      if (bufLen > CHUNK_TARGET_CHARS / 3) flush(false);
      else if (onlyOverlap()) {
        buf = [];
        bufLen = 0;
      }
      heading = b.text.slice(0, 200);
      continue;
    }
    if (b.kind === "table") {
      // Tables are never split across chunks unless they are too big on their own.
      const parts = splitTable(b.header, b.rows);
      for (const part of parts) {
        if (bufLen && bufLen + part.length > CHUNK_MAX_CHARS) flush(false);
        if (onlyOverlap()) {
          buf = [];
          bufLen = 0;
        }
        push(part);
        if (parts.length > 1) flush(false);
      }
      continue;
    }
    const pieces = b.text.length > CHUNK_TARGET_CHARS ? splitLongText(b.text) : [b.text];
    for (const piece of pieces) {
      if (bufLen && bufLen + piece.length > CHUNK_TARGET_CHARS) flush(true);
      push(piece);
    }
  }
  if (!onlyOverlap()) flush(false);
  return { chunks, heading };
}
