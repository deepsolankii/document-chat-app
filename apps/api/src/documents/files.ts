import path from "node:path";
import { SUPPORTED_MIME, type FileKind } from "@app/shared";
import { AppError } from "../lib/errors.js";

const BY_EXT: Record<string, keyof typeof SUPPORTED_MIME> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".markdown": "text/markdown",
};

/** Decides the file type from its extension, then checks the bytes agree. */
export function detectFile(filename: string, bytes: Buffer): { mime: string; kind: FileKind } {
  const mime = BY_EXT[path.extname(filename).toLowerCase()];
  if (!mime) throw new AppError(415, "unsupported_type", "Upload a PDF, Word (.docx), .txt or .md file.");
  const kind = SUPPORTED_MIME[mime];
  const head = bytes.subarray(0, 5).toString("latin1");
  if (kind === "pdf" && !head.startsWith("%PDF")) throw new AppError(415, "bad_file", "That file is not a valid PDF.");
  if (kind === "docx" && !head.startsWith("PK")) throw new AppError(415, "bad_file", "That file is not a valid .docx.");
  if ((kind === "txt" || kind === "md") && bytes.subarray(0, 8000).includes(0)) {
    throw new AppError(415, "bad_file", "That file doesn't look like plain text.");
  }
  if (bytes.length === 0) throw new AppError(400, "empty_file", "That file is empty.");
  return { mime, kind };
}

export function titleFromFilename(filename: string) {
  return path.basename(filename, path.extname(filename)).replace(/[_-]+/g, " ").trim().slice(0, 200) || "Untitled";
}

/** multer gives latin1-decoded names; browsers send UTF-8. */
export function fixFilename(name: string) {
  const fixed = Buffer.from(name, "latin1").toString("utf8");
  return (fixed.includes("�") ? name : fixed).replace(/[\r\n"]/g, "").slice(0, 255);
}
