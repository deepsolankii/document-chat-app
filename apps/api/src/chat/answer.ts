import { NOT_FOUND_ANSWER } from "@app/shared";
import { getAi } from "../ai/index.js";
import { validateAnswer, type ValidatedAnswer } from "./citations.js";
import { buildPrompt, NOT_FOUND_TOKEN, retrievalQuery, SYSTEM_PROMPT, type HistoryTurn } from "./prompt.js";
import { nothingRelevant, retrieve, type Retrieved } from "./retrieve.js";

/**
 * Retrieves, asks the model, streams text through onDelta, and returns the validated answer.
 * The not-found token is held back so the user never sees it flash on screen.
 */
export async function answerQuestion(input: {
  userId: string;
  question: string;
  history: HistoryTurn[];
  documentIds?: string[];
  onDelta: (text: string) => void;
}): Promise<ValidatedAnswer & { hits: Retrieved[] }> {
  const hits = await retrieve(input.userId, retrievalQuery(input.question, input.history), {
    documentIds: input.documentIds,
  });
  if (nothingRelevant(hits)) return { content: NOT_FOUND_ANSWER, citations: [], notFound: true, hits };

  let raw = "";
  let sent = 0;
  let holding = true;
  for await (const piece of getAi().streamText({
    system: SYSTEM_PROMPT,
    prompt: buildPrompt(input.question, hits, input.history),
  })) {
    raw += piece;
    if (holding) {
      const head = raw.trimStart();
      if (NOT_FOUND_TOKEN.startsWith(head.slice(0, NOT_FOUND_TOKEN.length)) && head.length < NOT_FOUND_TOKEN.length) continue;
      if (head.startsWith(NOT_FOUND_TOKEN)) continue; // never shown
      holding = false;
    }
    input.onDelta(raw.slice(sent));
    sent = raw.length;
  }
  return { ...validateAnswer(raw, hits), hits };
}
