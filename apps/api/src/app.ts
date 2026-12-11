import express from "express";
import cookieParser from "cookie-parser";
import { env } from "./env.js";
import { errorHandler, notFoundHandler } from "./lib/errors.js";
import { authRouter } from "./routes/auth.js";
import { documentsRouter } from "./routes/documents.js";
import { conversationsRouter } from "./routes/conversations.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  // The web app proxies /api/* here. Accept both /api/x and /x so the API also works standalone.
  const router = express.Router();
  router.get("/health", (_req, res) => {
    res.json({ ok: true, ai: env.AI_PROVIDER });
  });

  router.use("/auth", authRouter());
  router.use("/documents", documentsRouter());
  router.use("/conversations", conversationsRouter());

  app.use("/api", router);
  app.use("/", router);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
