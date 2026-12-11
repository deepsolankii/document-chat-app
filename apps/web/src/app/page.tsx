"use client";

import type { ConversationDto, DocumentDto, MessageDto, PublicUser } from "@app/shared";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ChatPanel } from "@/components/ChatPanel";
import { DocumentsPanel } from "@/components/DocumentsPanel";
import { api, RequestError } from "@/lib/api";
import { isBusy } from "@/lib/format";

export default function Home() {
  const router = useRouter();
  const [user, setUser] = useState<PublicUser | null>(null);
  const [demoAi, setDemoAi] = useState(false);
  const [documents, setDocuments] = useState<DocumentDto[]>([]);
  const [conversations, setConversations] = useState<ConversationDto[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const loadDocuments = useCallback(async () => {
    const { documents } = await api<{ documents: DocumentDto[] }>("/documents");
    setDocuments(documents);
  }, []);
  const loadConversations = useCallback(async () => {
    const { conversations } = await api<{ conversations: ConversationDto[] }>("/conversations");
    setConversations(conversations);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const { user } = await api<{ user: PublicUser }>("/auth/me");
        setUser(user);
        const health = await api<{ ai: string }>("/health");
        setDemoAi(health.ai === "fake");
        await Promise.all([loadDocuments(), loadConversations()]);
      } catch (err) {
        if (err instanceof RequestError && err.status === 401) router.replace("/login");
      }
    })();
  }, [loadDocuments, loadConversations, router]);

  // Poll while any upload is still being read, so status and the summary appear by themselves.
  const processing = documents.some((d) => isBusy(d.latest));
  useEffect(() => {
    if (!processing) return;
    const t = setInterval(() => void loadDocuments().catch(() => {}), 2500);
    return () => clearInterval(t);
  }, [processing, loadDocuments]);

  async function openConversation(id: string) {
    setActiveId(id);
    setMenuOpen(false);
    const res = await api<{ messages: MessageDto[] }>(`/conversations/${id}`);
    setMessages(res.messages);
  }

  async function ensureConversation() {
    const { conversation } = await api<{ conversation: ConversationDto }>("/conversations", {
      method: "POST",
      body: JSON.stringify({}),
    });
    setConversations((c) => [conversation, ...c]);
    setActiveId(conversation.id);
    return conversation.id;
  }

  function newChat() {
    setActiveId(null);
    setMessages([]);
    setMenuOpen(false);
  }

  async function deleteConversation(id: string) {
    if (!confirm("Delete this chat?")) return;
    await api(`/conversations/${id}`, { method: "DELETE" });
    setConversations((c) => c.filter((x) => x.id !== id));
    if (id === activeId) newChat();
  }

  async function logout() {
    await api("/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  if (!user) return <main className="flex min-h-screen items-center justify-center text-stone-500">Loading…</main>;

  const hasReadyDocs = documents.some((d) => d.current?.status === "ready");

  return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center gap-3 border-b border-stone-200 bg-white px-4 py-2.5">
        <button onClick={() => setMenuOpen(!menuOpen)} className="rounded-md px-2 py-1 text-sm hover:bg-stone-100 md:hidden">
          Menu
        </button>
        <span className="font-semibold">DocChat</span>
        <span className="hidden text-xs text-stone-500 sm:inline">Please don&apos;t upload sensitive files. This demo runs on a free AI tier.</span>
        <span className="ml-auto truncate text-sm text-stone-500">{user.email}</span>
        <button onClick={logout} className="rounded-md px-2 py-1 text-sm hover:bg-stone-100">
          Log out
        </button>
      </header>
      {demoAi && (
        <div className="bg-amber-50 px-4 py-1.5 text-center text-xs text-amber-900">
          Demo mode: no AI key is set, so answers quote the closest passage instead of writing a real answer.
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <aside
          className={`${menuOpen ? "flex" : "hidden"} absolute inset-y-0 left-0 z-10 mt-[49px] w-80 flex-col border-r border-stone-200 bg-stone-50 md:static md:mt-0 md:flex`}
        >
          <div className="border-b border-stone-200 p-3">
            <button
              onClick={newChat}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-stone-100"
            >
              New chat
            </button>
            <ul className="mt-2 max-h-48 space-y-0.5 overflow-y-auto">
              {conversations.map((c) => (
                <li key={c.id} className="group flex items-center">
                  <button
                    onClick={() => void openConversation(c.id)}
                    className={`min-w-0 flex-1 truncate rounded-md px-2 py-1 text-left text-sm ${
                      c.id === activeId ? "bg-stone-200 font-medium" : "hover:bg-stone-100"
                    }`}
                  >
                    {c.title}
                  </button>
                  <button
                    onClick={() => void deleteConversation(c.id)}
                    aria-label={`Delete chat ${c.title}`}
                    className="ml-1 hidden rounded px-1.5 text-xs text-stone-400 group-hover:block hover:text-red-700"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <DocumentsPanel
            documents={documents}
            onChange={setDocuments}
            onAsk={(q) => {
              setPending(q);
              setMenuOpen(false);
            }}
            canAsk={hasReadyDocs}
          />
        </aside>
        <main className="flex min-w-0 flex-1 flex-col">
          <ChatPanel
            conversationId={activeId}
            messages={messages}
            setMessages={setMessages}
            ensureConversation={ensureConversation}
            onAnswered={() => void loadConversations().catch(() => {})}
            hasReadyDocs={hasReadyDocs}
            pendingQuestion={pending}
            clearPending={() => setPending(null)}
          />
        </main>
      </div>
    </div>
  );
}
