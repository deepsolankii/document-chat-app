import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { DocumentDto, DocumentVersionDto } from "@app/shared";
import { NOT_FOUND_ANSWER } from "@app/shared";
import { db, schema } from "../db/client.js";
import { notFound } from "../lib/errors.js";

const { documents, documentVersions: versions, messages } = schema;
type VersionRow = typeof versions.$inferSelect;

const toVersionDto = (v: VersionRow): DocumentVersionDto => ({
  id: v.id,
  versionNo: v.versionNo,
  filename: v.filename,
  mime: v.mime,
  sizeBytes: v.sizeBytes,
  status: v.status,
  isCurrent: v.isCurrent,
  pageCount: v.pageCount,
  processedPages: v.processedPages,
  error: v.error,
  createdAt: v.createdAt.toISOString(),
});

/** All of one user's documents (or just the given ones), with their versions. */
export async function listDocuments(userId: string, ids?: string[]): Promise<DocumentDto[]> {
  const docs = await db
    .select()
    .from(documents)
    .where(and(eq(documents.userId, userId), ids ? inArray(documents.id, ids) : undefined))
    .orderBy(desc(documents.createdAt));
  if (!docs.length) return [];
  const vs = await db
    .select()
    .from(versions)
    .where(and(eq(versions.userId, userId), inArray(versions.documentId, docs.map((d) => d.id))))
    .orderBy(asc(versions.versionNo));
  return docs.map((d) => {
    const mine = vs.filter((v) => v.documentId === d.id);
    const current = mine.find((v) => v.isCurrent) ?? null;
    const latest = mine[mine.length - 1]!;
    return {
      id: d.id,
      title: d.title,
      createdAt: d.createdAt.toISOString(),
      summary: current?.summary ?? null,
      suggestedQuestions: current?.suggestedQuestions ?? [],
      current: current ? toVersionDto(current) : null,
      latest: toVersionDto(latest),
      versions: mine.map(toVersionDto).reverse(),
    };
  });
}

export async function getDocument(userId: string, id: string): Promise<DocumentDto> {
  const [doc] = await listDocuments(userId, [id]);
  if (!doc) throw notFound("Document not found");
  return doc;
}

/** Throws 404 unless the document exists AND belongs to this user. */
export async function assertOwnDocument(userId: string, id: string) {
  const [doc] = await db
    .select({ id: documents.id, title: documents.title })
    .from(documents)
    .where(and(eq(documents.id, id), eq(documents.userId, userId)));
  if (!doc) throw notFound("Document not found");
  return doc;
}

export async function countDocuments(userId: string) {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(documents)
    .where(eq(documents.userId, userId));
  return row?.n ?? 0;
}

export const DELETED_SOURCE_ANSWER =
  "This answer was removed because a document it was based on has been deleted.";

/**
 * Hard delete: the document row cascades to every version, the stored files, and all chunks
 * and embeddings. Answers that quoted the document are scrubbed too, so its text doesn't
 * live on in chat history. One transaction: either all of it goes, or none of it.
 */
export async function deleteDocument(userId: string, id: string) {
  await db.transaction(async (tx) => {
    const deleted = await tx
      .delete(documents)
      .where(and(eq(documents.id, id), eq(documents.userId, userId)))
      .returning({ id: documents.id });
    if (!deleted.length) throw notFound("Document not found");
    await tx
      .update(messages)
      .set({ content: DELETED_SOURCE_ANSWER, citations: [], notFound: false })
      .where(
        and(
          eq(messages.userId, userId),
          eq(messages.role, "assistant"),
          sql`${messages.citations} @> ${JSON.stringify([{ documentId: id }])}::jsonb`,
        ),
      );
  });
}

export { NOT_FOUND_ANSWER };
