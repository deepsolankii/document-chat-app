import { Router } from "express";
import multer from "multer";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db/client.js";
import { env } from "../env.js";
import { AppError, notFound } from "../lib/errors.js";
import { currentUserId, requireUser } from "../auth/middleware.js";
import { detectFile, fixFilename, titleFromFilename } from "../documents/files.js";
import { resumeStalled, startProcessing } from "../documents/process.js";
import {
  assertOwnDocument,
  countDocuments,
  deleteDocument,
  getDocument,
  listDocuments,
} from "../documents/repo.js";

const { documents, documentVersions: versions, documentFiles } = schema;
const idParam = z.object({ id: z.string().uuid("Document not found") });

export function documentsRouter() {
  const r = Router();
  r.use(requireUser);
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
  });

  const readUpload = (file: Express.Multer.File | undefined) => {
    if (!file) throw new AppError(400, "no_file", "Choose a file to upload.");
    const filename = fixFilename(file.originalname);
    const { mime } = detectFile(filename, file.buffer);
    return { filename, mime, bytes: file.buffer };
  };

  r.get("/", async (req, res) => {
    const userId = currentUserId(req);
    await resumeStalled(userId);
    res.json({ documents: await listDocuments(userId) });
  });

  r.get("/:id", async (req, res) => {
    const userId = currentUserId(req);
    const { id } = idParam.parse(req.params);
    await resumeStalled(userId);
    res.json({ document: await getDocument(userId, id) });
  });

  r.post("/", upload.single("file"), async (req, res) => {
    const userId = currentUserId(req);
    const { filename, mime, bytes } = readUpload(req.file);
    if ((await countDocuments(userId)) >= env.MAX_DOCS_PER_USER) {
      throw new AppError(
        409,
        "doc_limit",
        `You can keep up to ${env.MAX_DOCS_PER_USER} documents. Delete one to upload another.`,
      );
    }
    const title = z.string().trim().min(1).max(200).optional().parse(req.body?.title) ?? titleFromFilename(filename);
    const versionId = await db.transaction(async (tx) => {
      const [doc] = await tx.insert(documents).values({ userId, title }).returning();
      const [v] = await tx
        .insert(versions)
        .values({ documentId: doc!.id, userId, versionNo: 1, filename, mime, sizeBytes: bytes.length })
        .returning();
      await tx.insert(documentFiles).values({ versionId: v!.id, userId, data: bytes });
      return v!.id;
    });
    startProcessing(versionId);
    const [created] = await db.select({ documentId: versions.documentId }).from(versions).where(eq(versions.id, versionId));
    res.status(201).json({ document: await getDocument(userId, created!.documentId) });
  });

  // Upload a newer version of an existing document. Answers keep coming from the current
  // version until the new one is fully processed, then switch over in one transaction.
  r.post("/:id/versions", upload.single("file"), async (req, res) => {
    const userId = currentUserId(req);
    const { id } = idParam.parse(req.params);
    await assertOwnDocument(userId, id);
    const { filename, mime, bytes } = readUpload(req.file);
    const versionId = await db.transaction(async (tx) => {
      await tx.execute(sql`select id from ${documents} where id = ${id} for update`);
      const [last] = await tx
        .select({ n: versions.versionNo })
        .from(versions)
        .where(eq(versions.documentId, id))
        .orderBy(desc(versions.versionNo))
        .limit(1);
      const [v] = await tx
        .insert(versions)
        .values({ documentId: id, userId, versionNo: (last?.n ?? 0) + 1, filename, mime, sizeBytes: bytes.length })
        .returning();
      await tx.insert(documentFiles).values({ versionId: v!.id, userId, data: bytes });
      return v!.id;
    });
    startProcessing(versionId);
    res.status(201).json({ document: await getDocument(userId, id) });
  });

  r.delete("/:id", async (req, res) => {
    const userId = currentUserId(req);
    const { id } = idParam.parse(req.params);
    await deleteDocument(userId, id);
    res.status(204).end();
  });

  // The original file, only to its owner. ?version=N picks a version (default: current).
  r.get("/:id/file", async (req, res) => {
    const userId = currentUserId(req);
    const { id } = idParam.parse(req.params);
    const versionNo = z.coerce.number().int().positive().optional().parse(req.query.version);
    const [row] = await db
      .select({ filename: versions.filename, mime: versions.mime, data: documentFiles.data })
      .from(versions)
      .innerJoin(documentFiles, eq(documentFiles.versionId, versions.id))
      .where(
        and(
          eq(versions.documentId, id),
          eq(versions.userId, userId),
          eq(documentFiles.userId, userId),
          versionNo ? eq(versions.versionNo, versionNo) : eq(versions.isCurrent, true),
        ),
      )
      .limit(1);
    if (!row) throw notFound("File not found. Older versions are deleted once a newer one is ready.");
    res.setHeader("Content-Type", row.mime);
    res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(row.filename)}`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(row.data);
  });

  return r;
}
