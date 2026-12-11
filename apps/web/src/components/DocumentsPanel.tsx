"use client";

import type { DocumentDto } from "@app/shared";
import { useRef, useState } from "react";
import { api, RequestError } from "@/lib/api";
import { fileUrl, formatBytes, isBusy, statusLabel } from "@/lib/format";

const ACCEPT = ".pdf,.docx,.txt,.md";

type Props = {
  documents: DocumentDto[];
  onChange: (docs: DocumentDto[]) => void;
  onAsk: (question: string) => void;
  canAsk: boolean;
};

export function DocumentsPanel({ documents, onChange, onAsk, canAsk }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  async function upload(file: File, documentId?: string) {
    setError(null);
    setUploading(true);
    const form = new FormData();
    form.append("file", file);
    try {
      const { document } = await api<{ document: DocumentDto }>(
        documentId ? `/documents/${documentId}/versions` : "/documents",
        { method: "POST", body: form },
      );
      onChange(documentId ? documents.map((d) => (d.id === document.id ? document : d)) : [document, ...documents]);
      setOpen(document.id);
    } catch (err) {
      setError(err instanceof RequestError ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  async function remove(doc: DocumentDto) {
    if (!confirm(`Delete "${doc.title}" and all its versions? Answers that cited it will be removed too.`)) return;
    try {
      await api(`/documents/${doc.id}`, { method: "DELETE" });
      onChange(documents.filter((d) => d.id !== doc.id));
    } catch (err) {
      setError(err instanceof RequestError ? err.message : "Couldn't delete that.");
    }
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between px-4 pt-4">
        <h2 className="text-xs font-semibold tracking-wide text-stone-500 uppercase">Documents</h2>
        <button
          onClick={() => input.current?.click()}
          disabled={uploading}
          className="rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
        >
          {uploading ? "Uploading…" : "Upload"}
        </button>
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void upload(f);
          }}
        />
      </div>
      <p className="px-4 pt-1 text-xs text-stone-500">PDF, Word, text or Markdown, up to 4 MB.</p>
      {error && (
        <p role="alert" className="mx-4 mt-2 rounded-md bg-red-50 px-2 py-1.5 text-xs text-red-700">
          {error}
        </p>
      )}
      <ul className="mt-2 min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-4">
        {documents.length === 0 && (
          <li className="px-2 py-6 text-center text-sm text-stone-500">Upload a document to start asking questions.</li>
        )}
        {documents.map((doc) => (
          <DocumentItem
            key={doc.id}
            doc={doc}
            open={open === doc.id}
            onToggle={() => setOpen(open === doc.id ? null : doc.id)}
            onNewVersion={(f) => upload(f, doc.id)}
            onDelete={() => remove(doc)}
            onAsk={onAsk}
            canAsk={canAsk}
            uploading={uploading}
          />
        ))}
      </ul>
    </section>
  );
}

function DocumentItem({
  doc,
  open,
  onToggle,
  onNewVersion,
  onDelete,
  onAsk,
  canAsk,
  uploading,
}: {
  doc: DocumentDto;
  open: boolean;
  onToggle: () => void;
  onNewVersion: (f: File) => void;
  onDelete: () => void;
  onAsk: (q: string) => void;
  canAsk: boolean;
  uploading: boolean;
}) {
  const versionInput = useRef<HTMLInputElement>(null);
  const latest = doc.latest;
  const pending = !!doc.current && latest.id !== doc.current.id;
  const dot =
    latest.status === "ready"
      ? "bg-emerald-500"
      : latest.status === "failed"
        ? "bg-red-500"
        : "animate-pulse bg-amber-400";

  return (
    <li className="rounded-lg border border-transparent hover:border-stone-200">
      <button onClick={onToggle} className="flex w-full items-start gap-2 rounded-lg px-2 py-2 text-left hover:bg-white">
        <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dot}`} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{doc.title}</span>
          <span className="block truncate text-xs text-stone-500">
            v{doc.current?.versionNo ?? latest.versionNo}
            {pending && latest.status !== "failed" && ` · v${latest.versionNo} ${statusLabel(latest).toLowerCase()}`}
            {pending && latest.status === "failed" && ` · v${latest.versionNo} failed`}
            {!pending && latest.status !== "ready" && ` · ${statusLabel(latest)}`}
          </span>
        </span>
      </button>
      {open && (
        <div className="space-y-3 px-3 pb-3 text-sm">
          {latest.status === "failed" && <p className="rounded-md bg-red-50 px-2 py-1.5 text-xs text-red-700">{latest.error}</p>}
          {doc.summary && <p className="text-stone-700">{doc.summary}</p>}
          {doc.suggestedQuestions.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs font-medium text-stone-500">Try asking</p>
              {doc.suggestedQuestions.map((q) => (
                <button
                  key={q}
                  disabled={!canAsk}
                  onClick={() => onAsk(q)}
                  className="block w-full rounded-md bg-emerald-50 px-2 py-1.5 text-left text-xs text-emerald-900 hover:bg-emerald-100 disabled:opacity-60"
                >
                  {q}
                </button>
              ))}
            </div>
          )}
          <div>
            <p className="text-xs font-medium text-stone-500">Versions</p>
            <ul className="mt-1 space-y-1">
              {doc.versions.map((v) => (
                <li key={v.id} className="flex items-center justify-between gap-2 text-xs">
                  <a
                    href={fileUrl(doc.id, v.versionNo)}
                    target="_blank"
                    rel="noreferrer"
                    className="min-w-0 truncate text-stone-700 hover:underline"
                    title={v.filename}
                  >
                    v{v.versionNo} · {v.filename} · {formatBytes(v.sizeBytes)}
                  </a>
                  <span className={v.isCurrent ? "font-medium text-emerald-700" : "text-stone-500"}>
                    {v.isCurrent ? "In use" : isBusy(v) ? "Processing" : v.status === "failed" ? "Failed" : "Older"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => versionInput.current?.click()}
              disabled={uploading || isBusy(latest)}
              className="rounded-md border border-stone-300 px-2 py-1 text-xs hover:bg-white disabled:opacity-50"
            >
              Upload new version
            </button>
            <input
              ref={versionInput}
              type="file"
              accept={ACCEPT}
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) onNewVersion(f);
              }}
            />
            <button onClick={onDelete} className="rounded-md px-2 py-1 text-xs text-red-700 hover:bg-red-50">
              Delete
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
