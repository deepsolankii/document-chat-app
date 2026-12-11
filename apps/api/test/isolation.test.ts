import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { app, newUser, uploadText, waitForDocument } from "./helpers.js";

/**
 * "My documents are private." User B must never be able to see, read, change or delete
 * anything of user A's, by any route, even knowing the ids.
 */
describe("isolation between users", () => {
  let alice: Awaited<ReturnType<typeof newUser>>;
  let bob: Awaited<ReturnType<typeof newUser>>;
  let aliceDocId: string;

  beforeAll(async () => {
    alice = await newUser("alice");
    bob = await newUser("bob");
    const doc = await uploadText(alice.agent, "alice-salary.txt", "Alice's salary is 9,000,000 rupees a year.");
    aliceDocId = doc.id;
    await waitForDocument(alice.agent, aliceDocId);
  });

  it("does not list another user's documents", async () => {
    const res = await bob.agent.get("/api/documents").expect(200);
    expect(res.body.documents).toEqual([]);
  });

  it("returns 404 (not 403) for another user's document, so ids aren't confirmed", async () => {
    await bob.agent.get(`/api/documents/${aliceDocId}`).expect(404);
    await bob.agent.get(`/api/documents/${aliceDocId}/file`).expect(404);
    await bob.agent.get(`/api/documents/${aliceDocId}/file?version=1`).expect(404);
  });

  it("cannot upload a new version onto another user's document", async () => {
    await bob.agent
      .post(`/api/documents/${aliceDocId}/versions`)
      .attach("file", Buffer.from("Alice's salary is 1 rupee."), "evil.txt")
      .expect(404);
    const doc = await waitForDocument(alice.agent, aliceDocId);
    expect(doc.versions).toHaveLength(1);
  });

  it("cannot delete another user's document", async () => {
    await bob.agent.delete(`/api/documents/${aliceDocId}`).expect(404);
    await alice.agent.get(`/api/documents/${aliceDocId}`).expect(200);
  });

  it("requires a session for every document route", async () => {
    await request(app).get("/api/documents").expect(401);
    await request(app).get(`/api/documents/${aliceDocId}`).expect(401);
    await request(app).get(`/api/documents/${aliceDocId}/file`).expect(401);
    await request(app).delete(`/api/documents/${aliceDocId}`).expect(401);
  });
});
