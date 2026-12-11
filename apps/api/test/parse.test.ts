import { describe, expect, it } from "vitest";
import { extractPage, modelMarkdownLooksFaithful, parsePdf } from "../src/ingest/pdf.js";
import { htmlToMarkdown } from "../src/ingest/docx.js";
import { markdownToBlocks } from "../src/ingest/blocks.js";
import { revenueReportPdf } from "./fixtures/pdf.js";

describe("parsePdf", () => {
  it("keeps page numbers, finds headings and rebuilds tables row by row", async () => {
    const pages = await parsePdf(await revenueReportPdf());
    expect(pages).toHaveLength(2);
    const [p1, p2] = pages;
    expect(p1!.pageNo).toBe(1);
    expect(p1!.hasTable).toBe(true);
    expect(p1!.markdown).toContain("## Quarterly Revenue Report");
    expect(p1!.markdown).toContain("| Region | Q1 2026 | Q2 2026 | Q3 2026 |");
    expect(p1!.markdown).toContain("| East | 1,530 | 1,490 | 1,602 |");
    expect(p2!.hasTable).toBe(false);
    expect(p2!.markdown).toContain("Hiring in the West region is paused until March 2027.");

    const table = markdownToBlocks(p1!.markdown).find((b) => b.kind === "table");
    expect(table && table.kind === "table" && table.rows).toHaveLength(4);
  });

  it("can cut a single page out for the model", async () => {
    const one = await extractPage(await revenueReportPdf(), 2);
    const pages = await parsePdf(one);
    expect(pages).toHaveLength(1);
    expect(pages[0]!.markdown).toContain("Outlook");
  });
});

describe("modelMarkdownLooksFaithful", () => {
  const pageText = "Region Q1 North 1,200 South 980";
  it("accepts a transcription whose numbers are all on the page", () => {
    expect(modelMarkdownLooksFaithful("| Region | Q1 |\n|---|---|\n| North | 1,200 |\n| South | 980 |", pageText)).toBe(true);
  });
  it("rejects one that invents numbers", () => {
    expect(modelMarkdownLooksFaithful("| Region | Q1 |\n|---|---|\n| North | 1,900 |\n| South | 455 |", pageText)).toBe(false);
  });
});

describe("htmlToMarkdown (docx)", () => {
  it("keeps headings, lists and tables", () => {
    const md = htmlToMarkdown(
      "<h1>Policy</h1><p>Intro &amp; scope.</p><ul><li>One</li></ul><table><tr><td><p>Plan</p></td><td><p>Price</p></td></tr><tr><td><p>Pro</p></td><td><p>$20</p></td></tr></table><p>After.</p>",
    );
    expect(md).toContain("# Policy");
    expect(md).toContain("Intro & scope.");
    expect(md).toContain("- One");
    expect(md).toContain("| Plan | Price |");
    expect(md).toContain("| Pro | $20 |");
    expect(md.indexOf("After.")).toBeGreaterThan(md.indexOf("| Pro |"));
  });
});
