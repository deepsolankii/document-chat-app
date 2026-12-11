import { describe, expect, it } from "vitest";
import { markdownToBlocks } from "../src/ingest/blocks.js";
import { chunkBlocks, CHUNK_MAX_CHARS, splitTable } from "../src/ingest/chunk.js";

const para = (n: number) =>
  Array.from({ length: n }, (_, i) => `Sentence number ${i} talks about the quarterly revenue.`).join(" ");

describe("markdownToBlocks", () => {
  it("keeps tables whole and drops separator rows", () => {
    const blocks = markdownToBlocks("# Results\n\nIntro text.\n\n| Region | Q1 |\n| --- | --- |\n| North | 10 |\n| South | 12 |\n");
    expect(blocks.map((b) => b.kind)).toEqual(["heading", "text", "table"]);
    const table = blocks[2];
    expect(table?.kind === "table" && table.rows).toEqual([
      ["North", "10"],
      ["South", "12"],
    ]);
  });
});

describe("chunkBlocks", () => {
  it("keeps the page and the current heading on every chunk", () => {
    const { chunks } = chunkBlocks(markdownToBlocks(`## Pricing\n\n${para(5)}`), { page: 4 });
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toMatchObject({ page: 4, heading: "Pricing" });
  });

  it("carries a heading over from the previous page", () => {
    const { chunks } = chunkBlocks(markdownToBlocks(para(3)), { page: 2, heading: "Termination" });
    expect(chunks[0]?.heading).toBe("Termination");
  });

  it("splits long prose into bounded chunks with overlap", () => {
    const { chunks } = chunkBlocks(markdownToBlocks(para(150)), { page: 1 });
    expect(chunks.length).toBeGreaterThan(2);
    for (const c of chunks) expect(c.content.length).toBeLessThanOrEqual(CHUNK_MAX_CHARS);
    // the second chunk starts with the end of the first
    const lastSentence = chunks[0]!.content.split(". ").pop()!;
    expect(chunks[1]!.content.slice(0, 400)).toContain(lastSentence);
  });

  it("never splits a table that fits, even mid-chunk", () => {
    const table = "| Item | Price |\n| --- | --- |\n" + Array.from({ length: 20 }, (_, i) => `| Item ${i} | ${i * 10} |`).join("\n");
    const { chunks } = chunkBlocks(markdownToBlocks(`${para(35)}\n\n${table}\n\n${para(5)}`), { page: 1 });
    const withTable = chunks.filter((c) => c.content.includes("| Item 0 |"));
    expect(withTable).toHaveLength(1);
    expect(withTable[0]!.content).toContain("| Item 19 |");
  });

  it("splits a huge table by rows and repeats the header row", () => {
    const rows = Array.from({ length: 300 }, (_, i) => [`Product ${i}`, `${i}.00`, "in stock"]);
    const parts = splitTable(["Product", "Price", "Status"], rows);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) {
      expect(p.startsWith("| Product | Price | Status |")).toBe(true);
      expect(p.length).toBeLessThanOrEqual(CHUNK_MAX_CHARS);
    }
    const all = parts.join("\n");
    expect(all).toContain("| Product 0 |");
    expect(all).toContain("| Product 299 |");
  });
});
