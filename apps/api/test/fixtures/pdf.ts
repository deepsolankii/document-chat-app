import { PDFDocument, StandardFonts } from "pdf-lib";

export type PdfText = { text: string; x: number; y: number; size?: number };

/** Builds a real PDF with a text layer: one array of positioned strings per page. */
export async function makePdf(pages: PdfText[][]): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const items of pages) {
    const page = doc.addPage([612, 792]);
    for (const it of items) page.drawText(it.text, { x: it.x, y: it.y, size: it.size ?? 11, font });
  }
  return Buffer.from(await doc.save());
}

/** Lays out paragraphs as lines from the top of the page. */
export function prose(lines: string[], startY = 720, x = 50): PdfText[] {
  return lines.map((text, i) => ({ text, x, y: startY - i * 16 }));
}

export function table(rows: string[][], startY: number, xs = [50, 220, 330, 440]): PdfText[] {
  return rows.flatMap((row, r) => row.map((text, c) => ({ text, x: xs[c]!, y: startY - r * 18 })));
}

export const revenueRows = [
  ["Region", "Q1 2026", "Q2 2026", "Q3 2026"],
  ["North", "1,200", "1,350", "1,410"],
  ["South", "980", "1,020", "1,115"],
  ["East", "1,530", "1,490", "1,602"],
  ["West", "770", "845", "901"],
];

export async function revenueReportPdf(): Promise<Buffer> {
  return makePdf([
    [
      { text: "Quarterly Revenue Report", x: 50, y: 740, size: 20 },
      ...prose(["Revenue by region in thousands of US dollars.", "Figures are unaudited."], 700),
      ...table(revenueRows, 640),
    ],
    prose([
      "Outlook",
      "The board expects East to remain the largest region in Q4 2026.",
      "Hiring in the West region is paused until March 2027.",
    ]),
  ]);
}
