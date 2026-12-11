import { describe, expect, it } from "vitest";
import request from "supertest";
import { app, newUser } from "./helpers.js";

describe("auth", () => {
  it("signs up, reads /me, logs out and loses access", async () => {
    const { agent, email } = await newUser("auth");
    const me = await agent.get("/api/auth/me");
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(email);

    await agent.post("/api/auth/logout").expect(204);
    await agent.get("/api/auth/me").expect(401);
  });

  it("sets an httpOnly, SameSite cookie", async () => {
    const res = await request(app)
      .post("/api/auth/signup")
      .send({ email: `cookie-${Date.now()}@example.com`, password: "long enough pw" });
    const cookie = String(res.headers["set-cookie"]);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it("rejects a duplicate email and a wrong password with the same login message", async () => {
    const { email } = await newUser("dup");
    await request(app).post("/api/auth/signup").send({ email, password: "another password" }).expect(409);

    const wrong = await request(app).post("/api/auth/login").send({ email, password: "wrong password" });
    const unknown = await request(app)
      .post("/api/auth/login")
      .send({ email: "nobody@example.com", password: "whatever123" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
  });

  it("logs in with the right password", async () => {
    const { email } = await newUser("login");
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ email, password: "correct horse battery" }).expect(200);
    await agent.get("/api/auth/me").expect(200);
  });

  it("validates input", async () => {
    const res = await request(app).post("/api/auth/signup").send({ email: "not-an-email", password: "x" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
  });

  it("rejects a forged cookie", async () => {
    await request(app).get("/api/auth/me").set("Cookie", "sid=forged-token").expect(401);
  });
});
