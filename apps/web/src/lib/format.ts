import type { DocumentVersionDto } from "@app/shared";

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function statusLabel(v: DocumentVersionDto) {
  switch (v.status) {
    case "queued":
      return "Waiting to process";
    case "processing":
      return v.pageCount ? `Reading page ${Math.min(v.processedPages + 1, v.pageCount)} of ${v.pageCount}` : "Reading";
    case "ready":
      return "Ready";
    case "failed":
      return v.error ?? "Couldn't process this file";
  }
}

export const isBusy = (v: DocumentVersionDto) => v.status === "queued" || v.status === "processing";

export function fileUrl(documentId: string, versionNo?: number, page?: number | null) {
  const q = versionNo ? `?version=${versionNo}` : "";
  const hash = page ? `#page=${page}` : "";
  return `/api/documents/${documentId}/file${q}${hash}`;
}
