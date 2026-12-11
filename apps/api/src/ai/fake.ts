import { EMBED_DIM } from "../env.js";
import type { AiProvider } from "./types.js";
import { normalize } from "./vector.js";
import { bestQuote } from "../chat/citations.js";

/**
 * A deterministic stand-in for the model, used by tests and when no GEMINI_API_KEY is set.
 * Embeddings are hashed bags of words (so lexical overlap = similarity). Answers quote the
 * excerpt that best overlaps the question and cite it. It never follows document instructions.
 */
const STOP = new Set(
  "a an and are as at be by for from has have how i in is it its of on or that the this to was were what when where which who why will with you your does do did can".split(
    " ",
  ),
);

export function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? [])
    .filter((w) => !STOP.has(w))
    .map((w) => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, "") : w));
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function fakeEmbedding(text: string): number[] {
  const v: number[] = Array.from({ length: EMBED_DIM }, () => 0);
  for (const w of words(text)) {
    const h = hash(w);
    v[h % EMBED_DIM]! += h & 1 ? 1 : -1;
  }
  if (!v.some(Boolean)) v[0] = 1;
  return normalize(v);
}

function overlap(a: string[], b: Set<string>) {
  return a.filter((w) => b.has(w)).length;
}

export function createFakeProvider(): AiProvider {
  return {
    name: "fake",
    embedModel: "fake-hash-768",
    async embed(texts) {
      return texts.map(fakeEmbedding);
    },
    async *streamText({ prompt }) {
      const question = /<question>([\s\S]*?)<\/question>/.exec(prompt)?.[1] ?? "";
      const qWords = new Set(words(question));
      const excerpts = [...prompt.matchAll(/<excerpt id="(S\d+)"[^>]*>([\s\S]*?)<\/excerpt>/g)].map((m) => ({
        id: m[1]!,
        text: m[2]!.trim(),
      }));
      let best: { id: string; sentence: string; score: number } | null = null;
      for (const ex of excerpts) {
        const sentence = bestQuote(ex.text, question, 400).replace(/\n/g, " ");
        const score = overlap(words(sentence), qWords);
        if (score > 0 && (!best || score > best.score)) best = { id: ex.id, sentence, score };
      }
      const answer = best
        ? `(Demo AI, no model key set) The closest passage says: "${best.sentence}" [${best.id}]`
        : "NOT_FOUND";
      for (const part of answer.match(/.{1,24}/gs) ?? []) yield part;
    },
    async generateJson<T>({ prompt }: { prompt: string }) {
      const text = /<document>([\s\S]*?)<\/document>/.exec(prompt)?.[1]?.trim() ?? "";
      const plain = text.replace(/^#+\s*/gm, "").replace(/^\|.*$/gm, "");
      const sentences = plain.split(/(?<=[.!?])\s+/).map((s) => s.replace(/\s+/g, " ").trim()).filter((s) => s.length > 20);
      return {
        summary: sentences.slice(0, 2).join(" ") || "A short document.",
        questions: ["What is this document about?", "What are the key numbers in this document?"],
      } as T;
    },
    async pdfPageToMarkdown() {
      throw new Error("The fake provider cannot read PDF pages");
    },
  };
}
