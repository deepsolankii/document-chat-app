import { Router } from "express";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { rateLimit } from "express-rate-limit";
import { credentialsSchema, type PublicUser } from "@app/shared";
import { db, schema } from "../db/client.js";
import { env } from "../env.js";
import { AppError } from "../lib/errors.js";
import { requireUser } from "../auth/middleware.js";
import { cookieOptions, createSession, deleteSession, SESSION_COOKIE } from "../auth/sessions.js";

// A real hash of a random password, used so that login takes the same time whether or not
// the email exists (no account enumeration by timing).
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password-" + Math.random(), 10);

export function authRouter() {
  const r = Router();
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: env.NODE_ENV === "test" ? 1000 : 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: { code: "rate_limited", message: "Too many attempts. Try again in a few minutes." } },
  });

  r.post("/signup", limiter, async (req, res) => {
    const { email, password } = credentialsSchema.parse(req.body);
    const passwordHash = await bcrypt.hash(password, 10);
    const inserted = await db
      .insert(schema.users)
      .values({ email, passwordHash })
      .onConflictDoNothing({ target: schema.users.email })
      .returning({ id: schema.users.id, email: schema.users.email });
    const user = inserted[0];
    if (!user) throw new AppError(409, "email_taken", "An account with that email already exists.");
    const { token, expiresAt } = await createSession(user.id);
    res.cookie(SESSION_COOKIE, token, cookieOptions(expiresAt));
    res.status(201).json({ user: user satisfies PublicUser });
  });

  r.post("/login", limiter, async (req, res) => {
    const { email, password } = credentialsSchema.parse(req.body);
    const [row] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
    const ok = await bcrypt.compare(password, row?.passwordHash ?? DUMMY_HASH);
    if (!row || !ok) throw new AppError(401, "bad_credentials", "Email or password is wrong.");
    const { token, expiresAt } = await createSession(row.id);
    res.cookie(SESSION_COOKIE, token, cookieOptions(expiresAt));
    res.json({ user: { id: row.id, email: row.email } satisfies PublicUser });
  });

  r.post("/logout", async (req, res) => {
    const token = req.cookies?.[SESSION_COOKIE];
    if (typeof token === "string" && token) await deleteSession(token);
    res.clearCookie(SESSION_COOKIE, cookieOptions());
    res.status(204).end();
  });

  r.get("/me", requireUser, (req, res) => {
    res.json({ user: req.user });
  });

  return r;
}
