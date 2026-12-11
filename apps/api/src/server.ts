import { createApp } from "./app.js";
import { env } from "./env.js";

const app = createApp();
app.listen(env.PORT, () => {
  console.log(`API listening on http://localhost:${env.PORT} (AI provider: ${env.AI_PROVIDER})`);
  if (env.AI_PROVIDER === "fake") {
    console.warn("No GEMINI_API_KEY set: using the FAKE AI provider. Answers are canned, not real.");
  }
});
