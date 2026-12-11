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
