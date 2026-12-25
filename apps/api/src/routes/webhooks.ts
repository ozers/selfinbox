import { Hono, type Context } from "hono";
import { isTrustedTopic } from "../lib/sns-topic.js";
import { isAwsSnsUrl, verifySnsMessage, type SnsMessage } from "../lib/sns-verify.js";
import { handleDeliveryNotification } from "../services/delivery.js";
import { handleInboundNotification } from "../services/inbound.js";

const webhooks = new Hono();

type Handler = (message: unknown) => Promise<void>;

webhooks.post("/ses/inbound", (c) => handleSnsRequest(c, "inbound", handleInboundNotification));
webhooks.post("/ses/bounce", (c) => handleSnsRequest(c, "bounce", handleDeliveryNotification));

function parseJson<T>(text: string | undefined): T | null {
  try {
    return JSON.parse(text ?? "") as T;
  } catch {
    return null;
  }
}

async function handleSnsRequest(c: Context, tag: string, handler: Handler) {
  // SNS posts JSON as text/plain.
  const body = parseJson<SnsMessage>(await c.req.text());
  if (!body) return c.json({ error: "Invalid JSON" }, 400);

  try {
    await verifySnsMessage(body);
  } catch (err) {
    console.warn(`[webhook/${tag}] rejected unverified message:`, (err as Error).message);
    return c.json({ error: "Invalid SNS signature" }, 403);
  }

  // May throw when STS is unreachable; the 500 makes SNS retry.
  if (!(await isTrustedTopic(body.TopicArn))) {
    console.warn(`[webhook/${tag}] rejected message from untrusted topic ${body.TopicArn}`);
    return c.json({ error: "Untrusted topic" }, 403);
  }

  switch (body.Type) {
    case "SubscriptionConfirmation":
      return confirmSubscription(c, tag, body.SubscribeURL);
    case "UnsubscribeConfirmation":
      // Its SubscribeURL would re-subscribe us, undoing the operator's change.
      console.warn(`[webhook/${tag}] unsubscribed from ${body.TopicArn}`);
      return c.json({ message: "OK" });
    default:
      return processNotification(c, tag, body.Message, handler);
  }
}

async function confirmSubscription(c: Context, tag: string, url: string | undefined) {
  if (!url || !isAwsSnsUrl(url)) return c.json({ error: "Invalid SubscribeURL" }, 400);
  const res = await fetch(url);
  if (!res.ok) {
    console.error(`[webhook/${tag}] subscription confirmation failed: HTTP ${res.status}`);
    return c.json({ error: "Confirmation failed" }, 502);
  }
  console.log(`[webhook/${tag}] SNS subscription confirmed`);
  return c.json({ message: "OK" });
}

async function processNotification(c: Context, tag: string, payload: string | undefined, handler: Handler) {
  const message = parseJson<unknown>(payload);
  if (!message) {
    // SES posts a plain-text test message when a topic is attached. A retry
    // can't fix an unparseable payload either way, so acknowledge it.
    console.warn(`[webhook/${tag}] ignoring non-JSON notification`);
    return c.json({ message: "OK" });
  }
  try {
    await handler(message);
    return c.json({ message: "OK" });
  } catch (err) {
    // Likely transient (S3, DB). Writes are idempotent, so let SNS retry.
    console.error(`[webhook/${tag}] processing failed, letting SNS retry:`, err);
    return c.json({ error: "Processing failed" }, 500);
  }
}

export default webhooks;
