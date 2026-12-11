import { z } from "zod";

// ---------- Auth ----------
export const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(8, "Use at least 8 characters").max(200),
});
export type Credentials = z.infer<typeof credentialsSchema>;

export type PublicUser = { id: string; email: string };

// ---------- Documents ----------
export const SUPPORTED_MIME = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "text/plain": "txt",
  "text/markdown": "md",
} as const;
export type FileKind = (typeof SUPPORTED_MIME)[keyof typeof SUPPORTED_MIME];

export const versionStatusSchema = z.enum(["queued", "processing", "ready", "failed"]);
export type VersionStatus = z.infer<typeof versionStatusSchema>;

export type DocumentVersionDto = {
  id: string;
  versionNo: number;
  filename: string;
  mime: string;
  sizeBytes: number;
  status: VersionStatus;
  isCurrent: boolean;
  pageCount: number | null;
  processedPages: number;
  error: string | null;
  createdAt: string;
};

export type DocumentDto = {
  id: string;
  title: string;
  createdAt: string;
  summary: string | null;
  suggestedQuestions: string[];
  current: DocumentVersionDto | null; // the version answers come from
  latest: DocumentVersionDto; // newest upload, may still be processing
  versions: DocumentVersionDto[];
};

// ---------- Chat ----------
export const createConversationSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
});

export const sendMessageSchema = z.object({
  content: z.string().trim().min(1, "Ask a question").max(2000),
  documentIds: z.array(z.string().uuid()).max(50).optional(), // limit search to these docs
});
export type SendMessageInput = z.infer<typeof sendMessageSchema>;

export type Citation = {
  id: string; // S1, S2 ... as used in the answer text
  chunkId: string;
  documentId: string;
  documentTitle: string;
  versionId: string;
  versionNo: number;
  page: number | null;
  heading: string | null;
  quote: string;
};

export type MessageDto = {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: Citation[];
  notFound: boolean;
  createdAt: string;
};

export type ConversationDto = { id: string; title: string; createdAt: string };

// Server-sent events on POST /conversations/:id/messages
export type ChatEvent =
  | { type: "user"; message: MessageDto }
  | { type: "delta"; text: string }
  | { type: "final"; message: MessageDto }
  | { type: "error"; code: string; message: string };

export const NOT_FOUND_ANSWER = "I couldn't find that in your documents.";

export type ApiError = { error: { code: string; message: string } };
