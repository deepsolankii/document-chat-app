import type { Request, RequestHandler } from "express";
import { AppError } from "../lib/errors.js";
import { findSessionUser, SESSION_COOKIE } from "./sessions.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: { id: string; email: string };
    }
  }
}

/** Loads the user from the session cookie, or rejects with 401. */
export const requireUser: RequestHandler = async (req, _res, next) => {
  const token = req.cookies?.[SESSION_COOKIE];
  const user = typeof token === "string" && token ? await findSessionUser(token) : null;
  if (!user) throw new AppError(401, "unauthenticated", "Please log in.");
  req.user = user;
  next();
};

/** The only way route code gets a user id: from the session, never from the request. */
export function currentUserId(req: Request): string {
  if (!req.user) throw new AppError(401, "unauthenticated", "Please log in.");
  return req.user.id;
}
