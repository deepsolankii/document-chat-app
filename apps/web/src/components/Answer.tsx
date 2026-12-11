"use client";

import type { Citation, MessageDto } from "@app/shared";
import { Fragment, useState } from "react";
import { fileUrl } from "@/lib/format";

/** Renders answer text with [S1]-style markers turned into clickable source chips. */
export function Answer({ message, streaming }: { message: Pick<MessageDto, "content" | "citations" | "notFound">; streaming?: boolean }) {
  const [active, setActive] = useState<string | null>(null);
  const byId = new Map(message.citations.map((c) => [c.id, c]));
  const used = message.citations;
  const parts = message.content.split(/(\[S\d+\](?:\s*\[S\d+\])*)/g);

  return (
    <div>
      <div className={`whitespace-pre-wrap leading-relaxed ${message.notFound ? "text-stone-600 italic" : ""}`}>
        {parts.map((part, i) => {
          const ids = [...part.matchAll(/\[(S\d+)\]/g)].map((m) => m[1]!);
          if (!ids.length || !/^\[S\d+\]/.test(part)) return <Fragment key={i}>{part}</Fragment>;
          return (
            <Fragment key={i}>
              {ids.map((id) => {
                const n = used.findIndex((c) => c.id === id) + 1;
                if (!byId.has(id)) return null;
                return (
                  <button
                    key={id}
                    onClick={() => setActive(active === id ? null : id)}
                    className={`mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded px-1 align-text-top text-[11px] font-semibold ${
                      active === id ? "bg-emerald-700 text-white" : "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                    }`}
                    aria-label={`Source ${n}`}
                  >
                    {n}
                  </button>
                );
              })}
            </Fragment>
          );
        })}
        {streaming && <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-stone-400 align-middle" />}
      </div>
      {used.length > 0 && (
        <ol className="mt-3 space-y-2 border-t border-stone-200 pt-3">
          {used.map((c, i) => (
            <SourceItem key={c.id} citation={c} n={i + 1} active={active === c.id} onClick={() => setActive(c.id)} />
          ))}
        </ol>
      )}
    </div>
  );
}

function SourceItem({ citation: c, n, active, onClick }: { citation: Citation; n: number; active: boolean; onClick: () => void }) {
  return (
    <li
      onClick={onClick}
      className={`rounded-lg border px-3 py-2 text-sm transition ${active ? "border-emerald-600 bg-emerald-50" : "border-stone-200 bg-white"}`}
    >
      <div className="flex items-baseline gap-2">
        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded bg-emerald-100 px-1 text-[11px] font-semibold text-emerald-800">
          {n}
        </span>
        <a
          href={fileUrl(c.documentId, c.versionNo, c.page)}
          target="_blank"
          rel="noreferrer"
          className="min-w-0 truncate font-medium hover:underline"
        >
          {c.documentTitle}
        </a>
        <span className="shrink-0 text-xs text-stone-500">
          v{c.versionNo}
          {c.page ? ` · page ${c.page}` : ""}
        </span>
      </div>
      {c.heading && <p className="mt-1 truncate text-xs text-stone-500">{c.heading}</p>}
      <blockquote className="mt-1 border-l-2 border-stone-300 pl-2 text-xs whitespace-pre-wrap text-stone-700">
        {c.quote}
      </blockquote>
    </li>
  );
}
