/** A document as a flat list of blocks. Every parser produces this; the chunker consumes it. */
export type Block =
  | { kind: "heading"; text: string }
  | { kind: "text"; text: string }
  | { kind: "table"; header: string[]; rows: string[][] };

const isTableLine = (l: string) => /^\s*\|.*\|\s*$/.test(l);
const isSeparatorRow = (cells: string[]) => cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c.trim()));

export function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.trim());
}

/** Parses Markdown (ours or a model's) into blocks. Tables stay whole. */
export function markdownToBlocks(md: string): Block[] {
  const blocks: Block[] = [];
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  let para: string[] = [];
  const flush = () => {
    const text = para.join("\n").trim();
    if (text) blocks.push({ kind: "text", text });
    para = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const heading = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ kind: "heading", text: heading[1]! });
      continue;
    }
    if (isTableLine(line)) {
      flush();
      const rows: string[][] = [];
      while (i < lines.length && isTableLine(lines[i]!)) {
        const cells = splitRow(lines[i]!);
        if (!isSeparatorRow(cells)) rows.push(cells);
        i++;
      }
      i--;
      if (rows.length === 1) blocks.push({ kind: "text", text: rows[0]!.join(" | ") });
      else if (rows.length > 1) blocks.push({ kind: "table", header: rows[0]!, rows: rows.slice(1) });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    para.push(line.trimEnd());
  }
  flush();
  return blocks;
}

export function renderTable(header: string[], rows: string[][]): string {
  const width = Math.max(header.length, ...rows.map((r) => r.length));
  const pad = (r: string[]) => Array.from({ length: width }, (_, i) => (r[i] ?? "").replace(/\|/g, "\\|"));
  const line = (r: string[]) => `| ${pad(r).join(" | ")} |`;
  return [line(header), line(header.map(() => "---")), ...rows.map(line)].join("\n");
}
