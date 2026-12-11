import { env } from "../env.js";
import { createFakeProvider } from "./fake.js";
import { createGeminiProvider } from "./gemini.js";
import type { AiProvider } from "./types.js";

let provider: AiProvider | null = null;

export function getAi(): AiProvider {
  if (!provider) {
    provider =
      env.AI_PROVIDER === "gemini" && env.GEMINI_API_KEY
        ? createGeminiProvider({
            apiKey: env.GEMINI_API_KEY,
            chatModel: env.GEMINI_CHAT_MODEL,
            embedModel: env.GEMINI_EMBED_MODEL,
          })
        : createFakeProvider();
  }
  return provider;
}

/** For tests. */
export function setAi(p: AiProvider | null) {
  provider = p;
}

export type { AiProvider, EmbedKind } from "./types.js";
