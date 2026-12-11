import type { FileKind } from "@app/shared";
import { AppError } from "../lib/errors.js";
import { env } from "../env.js";
import { parseDocx } from "../ingest/docx.js";
import { parsePdf } from "../ingest/pdf.js";

/** The parts we chunk separately: PDF pages, or a whole non-paged document. */
export type Unit = { page: number | null; markdown: string; hasTable: boolean; text: string };

export async function toUnits(kind: FileKind, bytes: Buffer): Promise<Unit[]> {
  if (kind === "pdf") {
    let pages;
    try {
      pages = await parsePdf(bytes);
    } catch {
      throw new AppError(422, "unreadable", "We couldn't read this PDF. It may be damaged or password-protected.");
    }
    if (pages.length > env.MAX_PAGES) {
      throw new AppError(422, "too_many_pages", `This PDF has ${pages.length} pages; the limit is ${env.MAX_PAGES}.`);
    }
    const chars = pages.reduce((n, p) => n + p.charCount, 0);
    if (pages.length && chars / pages.length < 25) {
      throw new AppError(
        422,
        "scanned_pdf",
        "This PDF looks scanned (it has no text layer). Scanned documents aren't supported yet.",
      );
    }
    return pages.map((p) => ({
      page: p.pageNo,
      markdown: p.markdown,
      hasTable: p.hasTable,
      text: p.lines.map((l) => l.text).join("\n"),
    }));
  }
  let markdown: string;
  if (kind === "docx") {
    try {
      markdown = await parseDocx(bytes);
    } catch {
      throw new AppError(422, "unreadable", "We couldn't read this Word file.");
    }
  } else {
    markdown = bytes.toString("utf8").replace(/^﻿/, "");
  }
  const maxChars = env.MAX_PAGES * 4000;
  if (markdown.length > maxChars) {
    throw new AppError(422, "too_long", `This document is too long (limit is about ${env.MAX_PAGES} pages of text).`);
  }
  return [{ page: null, markdown, hasTable: false, text: markdown }];
}
