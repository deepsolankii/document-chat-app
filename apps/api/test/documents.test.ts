import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "../src/db/client.js";
import { newUser, uploadText, waitForDocument } from "./helpers.js";
import { makePdf, prose, revenueReportPdf } from "./fixtures/pdf.js";

const count = async (table: "chunks" | "document_files" | "document_versions", documentId: string) => {
  const col = table === "document_files" ? sql`version_id in (select id from document_versions where document_id = ${documentId})` : sql`document_id = ${documentId}`;
  const res = await db.execute(sql`select count(*)::int as n from ${sql.raw(table)} where ${col}`);
  return (res.rows[0] as { n: number }).n;
};

describe("documents", () => {
  it("processes a PDF into chunks that keep their page numbers and tables", async () => {
    const { agent } = await newUser("pdf");
    const up = await agent.post("/api/documents").attach("file", await revenueReportPdf(), "Revenue Report.pdf");
    expect(up.status).toBe(201);
    expect(up.body.document.title).toBe("Revenue Report");
    const doc = await waitForDocument(agent, up.body.document.id);
    expect(doc.latest.status).toBe("ready");
    expect(doc.current?.pageCount).toBe(2);
    expect(doc.summary).toBeTruthy();

    const rows = await db.select().from(schema.chunks).where(eq(schema.chunks.documentId, doc.id));
    expect(rows.length).toBeGreaterThan(0);
    const tableChunk = rows.find((c) => c.content.includes("| East | 1,530 |"));
    expect(tableChunk?.pageStart).toBe(1);
    expect(rows.find((c) => c.content.includes("March 2027"))?.pageStart).toBe(2);
    expect(rows.every((c) => c.embedding?.length === 768)).toBe(true);
  });

  it("rejects unsupported and disguised files", async () => {
    const { agent } = await newUser("types");
    const exe = await agent.post("/api/documents").attach("file", Buffer.from("MZ..."), "virus.exe");
    expect(exe.status).toBe(415);
    const fakePdf = await agent.post("/api/documents").attach("file", Buffer.from("hello"), "notes.pdf");
    expect(fakePdf.status).toBe(415);
  });

  it("fails a scanned PDF with a clear message", async () => {
    const { agent } = await newUser("scan");
    const empty = await makePdf([[], []]);
    const up = await agent.post("/api/documents").attach("file", empty, "scan.pdf");
    const doc = await waitForDocument(agent, up.body.document.id);
    expect(doc.latest.status).toBe("failed");
    expect(doc.latest.error).toMatch(/scanned/i);
  });

  it("switches to a new version and removes the old version's chunks and file", async () => {
    const { agent } = await newUser("ver");
    const v1 = await uploadText(agent, "policy.txt", "The refund window is 14 days from delivery.");
    await waitForDocument(agent, v1.id);

    const up2 = await agent
      .post(`/api/documents/${v1.id}/versions`)
      .attach("file", Buffer.from("The refund window is 30 days from delivery."), "policy-v2.txt");
    expect(up2.status).toBe(201);
    const doc = await waitForDocument(agent, v1.id);
    expect(doc.current?.versionNo).toBe(2);
    expect(doc.versions.map((v) => [v.versionNo, v.isCurrent])).toEqual([
      [2, true],
      [1, false],
    ]);

    const rows = await db.select().from(schema.chunks).where(eq(schema.chunks.documentId, v1.id));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((c) => c.versionId === doc.current!.id)).toBe(true);
    expect(rows.some((c) => c.content.includes("14 days"))).toBe(false);
    expect(await count("document_files", v1.id)).toBe(1);

    const oldFile = await agent.get(`/api/documents/${v1.id}/file?version=1`);
    expect(oldFile.status).toBe(404);
    const current = await agent.get(`/api/documents/${v1.id}/file`);
    expect(current.status).toBe(200);
    expect(current.text ?? current.body.toString()).toContain("30 days");
  });

  it("hard-deletes the document, every version, the file and all chunks", async () => {
    const { agent } = await newUser("del");
    const doc = await uploadText(agent, "secret.txt", "Project Falcon launches on 3 March.");
    await waitForDocument(agent, doc.id);
    expect(await count("chunks", doc.id)).toBeGreaterThan(0);

    await agent.delete(`/api/documents/${doc.id}`).expect(204);
    expect(await count("chunks", doc.id)).toBe(0);
    expect(await count("document_versions", doc.id)).toBe(0);
    expect(await count("document_files", doc.id)).toBe(0);
    const leftovers = await db.execute(sql`select count(*)::int as n from chunks where content like '%Project Falcon%'`);
    expect((leftovers.rows[0] as { n: number }).n).toBe(0);
    await agent.get(`/api/documents/${doc.id}`).expect(404);
  });

  it("limits how many pages a PDF may have", async () => {
    const { agent } = await newUser("pages");
    const pages = Array.from({ length: 31 }, (_, i) => prose([`Page ${i + 1} has some text on it for testing.`]));
    const up = await agent.post("/api/documents").attach("file", await makePdf(pages), "long.pdf");
    const doc = await waitForDocument(agent, up.body.document.id);
    expect(doc.latest.status).toBe("failed");
    expect(doc.latest.error).toMatch(/31 pages/);
  });
});
