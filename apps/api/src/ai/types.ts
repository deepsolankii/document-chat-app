export type EmbedKind = "document" | "query";

/**
 * Everything the app needs from a model provider. Only files in src/ai/ know which provider
 * is behind it, so a paid provider could replace Gemini without touching the rest.
 */
export interface AiProvider {
  readonly name: "gemini" | "fake";
  readonly embedModel: string;
  /** Unit-length vectors of EMBED_DIM dimensions, one per input text, in order. */
  embed(texts: string[], kind: EmbedKind): Promise<number[][]>;
  /** Streams the answer text. */
  streamText(input: { system: string; prompt: string }): AsyncIterable<string>;
  /** One JSON object matching the given JSON schema. */
  generateJson<T>(input: { system: string; prompt: string; schema: Record<string, unknown> }): Promise<T>;
  /** Converts a one-page PDF (a table-heavy page) to Markdown, keeping tables as Markdown tables. */
  pdfPageToMarkdown(onePagePdf: Uint8Array): Promise<string>;
}
