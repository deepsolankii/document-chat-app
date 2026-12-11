import { waitUntil } from "@vercel/functions";

/**
 * Runs work after the response is sent. On Vercel, waitUntil keeps the function alive until
 * the promise settles (up to the function's max duration). Locally the promise simply runs
 * in the long-lived Express process.
 */
export function runInBackground(label: string, work: () => Promise<unknown>) {
  const p = work().catch((err) => console.error(`[background] ${label} failed`, err));
  try {
    waitUntil(p);
  } catch {
    // not on Vercel
  }
  return p;
}
