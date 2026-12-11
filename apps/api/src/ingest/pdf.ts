import { extractTextItems, getDocumentProxy } from "unpdf";
import { PDFDocument } from "pdf-lib";
import { renderTable } from "./blocks.js";

type Item = { str: string; x: number; y: number; width: number; fontSize: number };
export type PdfLine = { cells: string[]; text: string; y: number; fontSize: number };
export type PdfPage = {
  pageNo: number; // 1-based
  lines: PdfLine[];
  /** Markdown built from the text layer: tables as Markdown tables, big text as headings. */
  markdown: string;
  /** True when the page has a table that the text layer probably flattens. */
  hasTable: boolean;
  charCount: number;
};

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};

/** Groups text items into lines (same baseline) and lines into cells (big horizontal gaps). */
export function itemsToLines(items: Item[]): PdfLine[] {
  const clean = items.filter((i) => i.str.trim());
  // Top of page first (PDF y grows upwards), then left to right.
  clean.sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Item[][] = [];
  for (const it of clean) {
    const last = lines[lines.length - 1];
    const tol = Math.max(2, (it.fontSize || 10) * 0.4);
    if (last && Math.abs(last[0]!.y - it.y) <= tol) last.push(it);
    else lines.push([it]);
  }
  return lines.map((ln) => {
    ln.sort((a, b) => a.x - b.x);
    const fontSize = median(ln.map((i) => i.fontSize || 10));
    const cells: string[] = [];
    let cur = "";
    let prevEnd = -Infinity;
    for (const it of ln) {
      const gap = it.x - prevEnd;
      if (cur && gap > fontSize * 1.2) {
        cells.push(cur.trim());
        cur = "";
      }
      cur += (cur && gap > fontSize * 0.15 && !cur.endsWith(" ") ? " " : "") + it.str;
      prevEnd = it.x + it.width;
    }
    if (cur.trim()) cells.push(cur.trim());
    return { cells, text: cells.join(" "), y: ln[0]!.y, fontSize };
  });
}

/** Runs of 3+ consecutive lines with 2+ cells and a similar cell count look like a table. */
function findTableRuns(lines: PdfLine[]): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  let start = -1;
  for (let i = 0; i <= lines.length; i++) {
    const l = lines[i];
    const prev = lines[i - 1];
    const ok = l && l.cells.length >= 2 && (start < 0 || !prev || Math.abs(l.cells.length - prev.cells.length) <= 1);
    if (ok && start < 0) start = i;
    if (!ok && start >= 0) {
      if (i - start >= 3) runs.push([start, i]);
      start = l && l.cells.length >= 2 ? i : -1;
    }
  }
  return runs;
}

export function linesToMarkdown(lines: PdfLine[]): { markdown: string; hasTable: boolean } {
  const bodySize = median(lines.map((l) => l.fontSize));
  const gaps = lines.slice(1).map((l, i) => lines[i]!.y - l.y).filter((g) => g > 0);
  const lineGap = median(gaps) || bodySize * 1.2;
  const runs = findTableRuns(lines);
  const out: string[] = [];
  let hasTable = false;
  let i = 0;
  while (i < lines.length) {
    const run = runs.find(([s]) => s === i);
    if (run) {
      const rows = lines.slice(run[0], run[1]).map((l) => l.cells);
      if (rows.some((r) => r.length >= 3)) hasTable = true;
      out.push("", renderTable(rows[0]!, rows.slice(1)), "");
      i = run[1];
      continue;
    }
    const l = lines[i]!;
    const prev = lines[i - 1];
    if (prev && prev.y - l.y > lineGap * 1.6) out.push("");
    const isHeading = l.fontSize >= bodySize * 1.25 && l.text.length < 100;
    if (isHeading) out.push("", `## ${l.text}`, "");
    else out.push(l.text);
    i++;
  }
  return { markdown: out.join("\n").replace(/\n{3,}/g, "\n\n").trim(), hasTable };
}

export async function parsePdf(bytes: Uint8Array): Promise<PdfPage[]> {
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { items } = await extractTextItems(pdf);
  return items.map((pageItems, idx) => {
    const lines = itemsToLines(pageItems as Item[]);
    const { markdown, hasTable } = linesToMarkdown(lines);
    return { pageNo: idx + 1, lines, markdown, hasTable, charCount: lines.reduce((n, l) => n + l.text.length, 0) };
  });
}

export async function countPdfPages(bytes: Uint8Array): Promise<number> {
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  return pdf.numPages;
}

/** A new PDF that holds just one page, to send a single table page to the model. */
export async function extractPage(bytes: Uint8Array, pageNo: number): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const out = await PDFDocument.create();
  const [page] = await out.copyPages(src, [pageNo - 1]);
  out.addPage(page!);
  return out.save();
}

/**
 * A model's Markdown for a page is only trusted if it doesn't invent numbers: nearly every
 * number in it must also appear in the page's own text layer.
 */
export function modelMarkdownLooksFaithful(modelMd: string, pageText: string): boolean {
  if (modelMd.trim().length < Math.min(40, pageText.length / 4)) return false;
  const nums = (s: string): string[] => s.match(/\d[\d,.]*\d|\d/g) ?? [];
  const source = new Set(nums(pageText.replace(/\s+/g, "")).concat(nums(pageText)));
  const produced = nums(modelMd);
  if (!produced.length) return true;
  const found = produced.filter((n) => source.has(n) || pageText.includes(n)).length;
  return found / produced.length >= 0.95;
}
