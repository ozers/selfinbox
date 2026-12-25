import { serve } from "@hono/node-server";

// Checked before the app is loaded: its modules throw on missing values, and a
// stack trace is a worse message than this list.
function missing(keys: string[]): string[] {
  return keys.filter((key) => !process.env[key]);
}

const fatal = missing(["DATABASE_URL", "JWT_SECRET"]);
if (fatal.length > 0) {
  console.error(`[boot] Missing required environment variables: ${fatal.join(", ")}`);
  console.error("[boot] Edit apps/api/.env and fill them in, then restart.");
  process.exit(1);
}

const incomplete = missing(["FROM_EMAIL", "AWS_REGION", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "S3_INBOUND_BUCKET"]);
if (incomplete.length > 0) {
  console.warn(`[boot] AWS / SES config incomplete, sending and receiving will fail: ${incomplete.join(", ")}`);
}
if (!process.env.SNS_FEEDBACK_TOPIC_ARN) {
  console.warn("[boot] SNS_FEEDBACK_TOPIC_ARN not set: new domains won't report bounces or deliveries. Re-run scripts/setup-aws.sh.");
}

const { default: app } = await import("./app.js");
const { initDb } = await import("./db.js");
const { startDnsPoller } = await import("./lib/dns-poller.js");
const { enableDeliveryTrackingForAll } = await import("./services/domains.js");

try {
  await initDb();
} catch (err) {
  console.error("Failed to initialize database:", err);
  process.exit(1);
}

const port = Number(process.env.PORT) || 3001;
serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, () => {
  console.log(`Selfinbox API running on http://0.0.0.0:${port}`);
});
startDnsPoller();
enableDeliveryTrackingForAll().catch((err) => console.error("[boot] delivery tracking setup failed:", err));
