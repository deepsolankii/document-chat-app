"use client";

import type { ChatEvent, MessageDto } from "@app/shared";
import { useEffect, useRef, useState } from "react";
import { RequestError } from "@/lib/api";
import { streamChat } from "@/lib/stream";
import { Answer } from "./Answer";

type Props = {
  conversationId: string | null;
  messages: MessageDto[];
  setMessages: (fn: (prev: MessageDto[]) => MessageDto[]) => void;
  ensureConversation: () => Promise<string>;
  onAnswered: () => void;
  hasReadyDocs: boolean;
  pendingQuestion: string | null;
  clearPending: () => void;
};

export function ChatPanel({
  conversationId,
  messages,
  setMessages,
  ensureConversation,
  onAnswered,
  hasReadyDocs,
  pendingQuestion,
  clearPending,
}: Props) {
  const [input, setInput] = useState("");
  const [streamText, setStreamText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Which chat the answer in flight belongs to. If the user opens another chat meanwhile, the
  // answer is still saved on the server but must not be drawn into the chat now on screen.
  const [streamFor, setStreamFor] = useState<string | null>(null);
  const activeRef = useRef(conversationId);
  activeRef.current = conversationId;
  const bottom = useRef<HTMLDivElement>(null);
  const busy = streamText !== null;
  const showStream = busy && (streamFor === null || streamFor === conversationId);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, streamText]);

  useEffect(() => {
    if (pendingQuestion && !busy) {
      clearPending();
      void ask(pendingQuestion);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingQuestion]);

  async function ask(question: string) {
    const content = question.trim();
    if (!content || busy) return;
    setError(null);
    setInput("");
    setStreamText("");
    setStreamFor(null);
    try {
      const id = conversationId ?? (await ensureConversation());
      activeRef.current = activeRef.current ?? id;
      setStreamFor(id);
      const here = () => activeRef.current === id;
      await streamChat(id, { content }, (e: ChatEvent) => {
        if (e.type === "user") {
          if (here()) setMessages((prev) => [...prev, e.message]);
        } else if (e.type === "delta") setStreamText((t) => (t ?? "") + e.text);
        else if (e.type === "final") {
          if (here()) setMessages((prev) => [...prev, e.message]);
          setStreamText(null);
        } else if (e.type === "error" && here()) setError(e.message);
      });
      onAnswered();
    } catch (err) {
      setError(err instanceof RequestError ? err.message : "The connection dropped. Please try again.");
      setInput(content);
    } finally {
      setStreamText(null);
      setStreamFor(null);
    }
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-6 px-4 py-6">
          {messages.length === 0 && !showStream && (
            <div className="py-16 text-center text-stone-500">
              <p className="text-lg font-medium text-stone-700">Ask anything about your documents</p>
              <p className="mt-1 text-sm">
                {hasReadyDocs
                  ? "Answers come only from your files, with the page each fact came from."
                  : "Upload a document on the left first. It takes a few seconds to read."}
              </p>
            </div>
          )}
          {messages.map((m) =>
            m.role === "user" ? (
              <div key={m.id} className="flex justify-end">
                <p className="max-w-[85%] rounded-2xl bg-stone-800 px-4 py-2 whitespace-pre-wrap text-white">{m.content}</p>
              </div>
            ) : (
              <div key={m.id} className="rounded-2xl bg-white px-4 py-3 shadow-sm ring-1 ring-stone-200">
                <Answer message={m} />
              </div>
            ),
          )}
          {showStream && (
            <div className="rounded-2xl bg-white px-4 py-3 shadow-sm ring-1 ring-stone-200">
              {streamText ? (
                <Answer message={{ content: streamText, citations: [], notFound: false }} streaming />
              ) : (
                <p className="text-sm text-stone-500">Searching your documents…</p>
              )}
            </div>
          )}
          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
          <div ref={bottom} />
        </div>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(input);
        }}
        className="border-t border-stone-200 bg-white p-3"
      >
        <div className="mx-auto flex max-w-3xl gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void ask(input);
              }
            }}
            rows={1}
            maxLength={2000}
            placeholder={hasReadyDocs ? "Ask a question about your documents" : "Upload a document to start"}
            disabled={!hasReadyDocs || busy}
            className="max-h-40 min-h-[42px] flex-1 resize-none rounded-xl border border-stone-300 px-3 py-2 outline-none focus:border-emerald-600 disabled:bg-stone-100"
          />
          <button
            type="submit"
            disabled={!hasReadyDocs || busy || !input.trim()}
            className="rounded-xl bg-emerald-700 px-4 font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            Ask
          </button>
        </div>
      </form>
    </section>
  );
}
