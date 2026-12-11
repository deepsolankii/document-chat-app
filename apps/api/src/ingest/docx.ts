import mammoth from "mammoth";
import { renderTable } from "./blocks.js";

const decode = (s: string) =>
  s
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, "&");
const stripTags = (s: string) => decode(s.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();

/** Converts mammoth's simple HTML into Markdown, keeping headings, lists and tables. */
export function htmlToMarkdown(html: string): string {
  const out: string[] = [];
  const tableRe = /<table[\s\S]*?<\/table>/gi;
  let last = 0;
  const pushProse = (fragment: string) => {
    const re = /<(h[1-6]|p|li)[^>]*>([\s\S]*?)<\/\1>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(fragment))) {
      const tag = m[1]!.toLowerCase();
      const text = stripTags(m[2]!);
      if (!text) continue;
      if (tag.startsWith("h")) out.push(`${"#".repeat(Number(tag[1]))} ${text}`, "");
      else if (tag === "li") out.push(`- ${text}`);
      else out.push(text, "");
    }
  };
  let t: RegExpExecArray | null;
  while ((t = tableRe.exec(html))) {
    pushProse(html.slice(last, t.index));
    const rows = [...t[0].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) =>
      [...r[1]!.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => stripTags(c[1]!)),
    );
    if (rows.length > 1) out.push("", renderTable(rows[0]!, rows.slice(1)), "");
    else if (rows.length === 1) out.push(rows[0]!.join(" | "), "");
    last = t.index + t[0].length;
  }
  pushProse(html.slice(last));
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export async function parseDocx(bytes: Buffer): Promise<string> {
  const { value } = await mammoth.convertToHtml({ buffer: bytes });
  return htmlToMarkdown(value);
}
