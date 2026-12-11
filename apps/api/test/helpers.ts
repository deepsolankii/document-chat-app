import request from "supertest";
import { createApp } from "../src/app.js";

export const app = createApp();

let counter = 0;
/** Signs up a fresh user and returns a supertest agent that carries their session cookie. */
export async function newUser(prefix = "user") {
  const agent = request.agent(app);
  const email = `${prefix}-${Date.now()}-${counter++}@example.com`;
  const res = await agent.post("/api/auth/signup").send({ email, password: "correct horse battery" });
  if (res.status !== 201) throw new Error(`signup failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { agent, email, id: res.body.user.id as string };
}

import type { DocumentDto } from "@app/shared";
import type TestAgent from "supertest/lib/agent.js";

type Agent = InstanceType<typeof TestAgent>;

export async function uploadText(agent: Agent, filename: string, text: string) {
  const res = await agent.post("/api/documents").attach("file", Buffer.from(text), filename);
  if (res.status !== 201) throw new Error(`upload failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.document as DocumentDto;
}

/** Polls until the newest version is ready or failed. */
export async function waitForDocument(agent: Agent, id: string, timeoutMs = 15_000): Promise<DocumentDto> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const res = await agent.get(`/api/documents/${id}`);
    const doc = res.body.document as DocumentDto;
    if (doc && (doc.latest.status === "ready" || doc.latest.status === "failed")) return doc;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("document did not finish processing in time");
}

import type { ChatEvent } from "@app/shared";

export async function newConversation(agent: Agent) {
  const res = await agent.post("/api/conversations").send({});
  if (res.status !== 201) throw new Error(`conversation failed: ${res.status}`);
  return res.body.conversation.id as string;
}

/** Sends a question and parses the Server-Sent Events stream. */
export async function ask(agent: Agent, conversationId: string, content: string, documentIds?: string[]) {
  const res = await agent
    .post(`/api/conversations/${conversationId}/messages`)
    .send({ content, documentIds })
    .buffer(true)
    .parse((r, cb) => {
      let data = "";
      r.on("data", (c: Buffer) => (data += c.toString()));
      r.on("end", () => cb(null, data));
    });
  const events: ChatEvent[] = String(res.body)
    .split("\n\n")
    .filter((l) => l.startsWith("data: "))
    .map((l) => JSON.parse(l.slice(6)));
  const final = events.find((e) => e.type === "final");
  return { status: res.status, events, final: final?.type === "final" ? final.message : null, raw: res };
}
