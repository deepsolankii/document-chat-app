import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DB_POOL_MAX: z.coerce.number().default(5),

  GEMINI_API_KEY: z.string().optional(),
  AI_PROVIDER: z.enum(["gemini", "fake"]).optional(),
  GEMINI_CHAT_MODEL: z.string().default("gemini-3.5-flash-lite"),
  GEMINI_EMBED_MODEL: z.string().default("gemini-embedding-001"),

  SESSION_DAYS: z.coerce.number().default(7),
  COOKIE_SECURE: z.enum(["true", "false"]).optional(),

  MAX_UPLOAD_MB: z.coerce.number().default(4),
  MAX_PAGES: z.coerce.number().default(30),
  MAX_DOCS_PER_USER: z.coerce.number().default(10),
  // Below this cosine similarity, with no keyword match either, we answer "not found"
  // without calling the model.
  MIN_SIMILARITY: z.coerce.number().default(0.5),
  RETRIEVE_TOP_K: z.coerce.number().default(8),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment:", z.prettifyError(parsed.error));
  throw new Error("Invalid environment variables");
}

const raw = parsed.data;
export const env = {
  ...raw,
  AI_PROVIDER: raw.AI_PROVIDER ?? (raw.GEMINI_API_KEY ? "gemini" : "fake"),
  COOKIE_SECURE: raw.COOKIE_SECURE ? raw.COOKIE_SECURE === "true" : raw.NODE_ENV === "production",
} as const;

export const EMBED_DIM = 768;
