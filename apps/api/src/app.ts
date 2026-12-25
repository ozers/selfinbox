import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { HttpError } from "./lib/http.js";
import { securityHeaders } from "./middleware/security-headers.js";
import auth from "./routes/auth.js";
import domains from "./routes/domains.js";
import emails from "./routes/emails.js";
import usage from "./routes/usage.js";
import webhooks from "./routes/webhooks.js";

const publicDir = join(dirname(fileURLToPath(import.meta.url)), "../public");
const MAX_BODY_BYTES = 1024 * 1024; // SNS notifications top out at 256 KB

const app = new Hono();

app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message }, err.status);
  console.error(`[api] ${c.req.method} ${c.req.path} failed:`, err);
  return c.json({ error: "Something went wrong on the server." }, 500);
});

app.use("*", securityHeaders());

// Only needed when the SPA is served from another origin (or by Vite in dev).
const corsOrigins = (process.env.WEB_ORIGIN ?? "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  "/api/*",
  cors({
    origin: corsOrigins,
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
    // Carries the replacement session token after a credential change. Browsers
    // hide response headers from scripts unless they're exposed.
    exposeHeaders: ["X-New-Token"],
  }),
  bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json({ error: "Request body too large" }, 413) }),
);

app.route("/api/auth", auth);
app.route("/api/domains", domains);
app.route("/api/emails", emails);
app.route("/api/usage", usage);
app.route("/api/webhooks", webhooks);

app.get("/health", (c) => c.json({ status: "ok" }));
app.get("/api/health", (c) => c.json({ status: "ok" }));

// Without this, unknown API paths would fall through to the SPA and answer 200.
app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));

app.use("*", serveStatic({ root: publicDir }));
app.get("*", (c) => {
  try {
    return c.html(readFileSync(join(publicDir, "index.html"), "utf-8"));
  } catch {
    return c.text("Not found", 404);
  }
});

export default app;
