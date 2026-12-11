import { Router } from "express";
import { and, asc, desc, eq } from "drizzle-orm";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { createConversationSchema, sendMessageSchema, type ChatEvent, type MessageDto } from "@app/shared";
import { db, schema } from "../db/client.js";
import { env } from "../env.js";
import { AppError, notFound } from "../lib/errors.js";
import { currentUserId, requireUser } from "../auth/middleware.js";
import { answerQuestion } from "../chat/answer.js";

const { conversations, messages } = schema;
const idParam = z.object({ id: z.string().uuid("Conversation not found") });
const DEFAULT_TITLE = "New chat";

const toDto = (m: typeof messages.$inferSelect): MessageDto => ({
  id: m.id,
  role: m.role,
  content: m.content,
  citations: m.citations,
  notFound: m.notFound,
  createdAt: m.createdAt.toISOString(),
});

async function ownConversation(userId: string, id: string) {
  const [c] = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, userId)));
  if (!c) throw notFound("Conversation not found");
  return c;
}

export function conversationsRouter() {
  const r = Router();
  r.use(requireUser);

  r.get("/", async (req, res) => {
    const userId = currentUserId(req);
    const rows = await db
      .select()
      .from(conversations)
      .where(eq(conversations.userId, userId))
      .orderBy(desc(conversations.createdAt))
      .limit(100);
    res.json({ conversations: rows.map((c) => ({ id: c.id, title: c.title, createdAt: c.createdAt.toISOString() })) });
  });

  r.post("/", async (req, res) => {
    const userId = currentUserId(req);
    const { title } = createConversationSchema.parse(req.body ?? {});
    const [c] = await db.insert(conversations).values({ userId, title: title ?? DEFAULT_TITLE }).returning();
    res.status(201).json({ conversation: { id: c!.id, title: c!.title, createdAt: c!.createdAt.toISOString() } });
  });

  r.get("/:id", async (req, res) => {
    const userId = currentUserId(req);
    const { id } = idParam.parse(req.params);
    const c = await ownConversation(userId, id);
    const rows = await db
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, id), eq(messages.userId, userId)))
      .orderBy(asc(messages.createdAt));
    res.json({
      conversation: { id: c.id, title: c.title, createdAt: c.createdAt.toISOString() },
      messages: rows.map(toDto),
    });
  });

  r.delete("/:id", async (req, res) => {
    const userId = currentUserId(req);
    const { id } = idParam.parse(req.params);
    const deleted = await db
      .delete(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
      .returning({ id: conversations.id });
    if (!deleted.length) throw notFound("Conversation not found");
    res.status(204).end();
  });

  const chatLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: env.NODE_ENV === "test" ? 1000 : 15,
    keyGenerator: (req) => req.user?.id ?? "anon",
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: { code: "rate_limited", message: "You're asking very fast. Wait a minute and try again." } },
  });

  // Answers stream back as Server-Sent Events: user, delta..., then final (or error).
  r.post("/:id/messages", chatLimiter, async (req, res) => {
    const userId = currentUserId(req);
    const { id } = idParam.parse(req.params);
    const input = sendMessageSchema.parse(req.body);
    const convo = await ownConversation(userId, id);

    const history = (
      await db
        .select({ role: messages.role, content: messages.content })
        .from(messages)
        .where(and(eq(messages.conversationId, id), eq(messages.userId, userId)))
        .orderBy(desc(messages.createdAt))
        .limit(6)
    ).reverse();

    const [userMsg] = await db
      .insert(messages)
      .values({ conversationId: id, userId, role: "user", content: input.content })
      .returning();
    if (convo.title === DEFAULT_TITLE) {
      await db
        .update(conversations)
        .set({ title: input.content.slice(0, 60) })
        .where(and(eq(conversations.id, id), eq(conversations.userId, userId)));
    }

    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();
    const send = (e: ChatEvent) => res.write(`data: ${JSON.stringify(e)}\n\n`);
    send({ type: "user", message: toDto(userMsg!) });
    // Proxies (Next's rewrite proxy, Vercel) drop a stream that's silent for ~30 s, and the model can
    // think that long before its first word. An SSE comment every 10 s keeps the line open.
    const heartbeat = setInterval(() => res.write(": ping\n\n"), 10_000);

    try {
      const answer = await answerQuestion({
        userId,
        question: input.content,
        history,
        documentIds: input.documentIds,
        onDelta: (text) => send({ type: "delta", text }),
      });
      const [saved] = await db
        .insert(messages)
        .values({
          conversationId: id,
          userId,
          role: "assistant",
          content: answer.content,
          citations: answer.citations,
          notFound: answer.notFound,
        })
        .returning();
      send({ type: "final", message: toDto(saved!) });
    } catch (err) {
      const e = err instanceof AppError ? err : new AppError(500, "internal", "Something went wrong answering that.");
      if (!(err instanceof AppError)) console.error(err);
      send({ type: "error", code: e.code, message: e.message });
    } finally {
      clearInterval(heartbeat);
      res.end();
    }
  });

  return r;
}
