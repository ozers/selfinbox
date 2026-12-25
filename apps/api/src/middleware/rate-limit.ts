import type { Context, MiddlewareHandler } from "hono";

// In-memory sliding-window rate limiter. Fine for single-process self-host
// deploys (the project's stated topology). If you scale to multiple API
// pods, swap the store for Redis or rely on a Cloudflare / nginx layer in
// front — both are common with this app and would protect every replica.

type Bucket = { hits: number[]; };
const store = new Map<string, Bucket>();

// Sweep stale keys every minute so the map doesn't grow unbounded under
// scanner traffic. We rely on Node keeping the timer alive; in tests with
// fake timers this is a no-op.
const SWEEP_INTERVAL_MS = 60_000;
setInterval(() => {
  const cutoff = Date.now() - 60 * 60 * 1000; // anything older than 1h is dead
  for (const [key, bucket] of store) {
    bucket.hits = bucket.hits.filter((t) => t > cutoff);
    if (bucket.hits.length === 0) store.delete(key);
  }
}, SWEEP_INTERVAL_MS).unref?.();

// X-Forwarded-For is client-supplied up to the point where our own proxies
// append to it, so only entries counted from the right can be trusted.
//
//   TRUST_PROXY=<unset/0>  ignore the header, use the socket address (default)
//   TRUST_PROXY=true or 1  one proxy in front (Railway, a single nginx)
//   TRUST_PROXY=2          two, e.g. Cloudflare in front of Railway
export function trustedHops(value = process.env.TRUST_PROXY ?? ""): number {
  if (/^(true|yes)$/i.test(value)) return 1;
  const hops = Number.parseInt(value, 10);
  return Number.isInteger(hops) && hops > 0 ? hops : 0;
}

export function forwardedIp(header: string | undefined, hops: number): string | null {
  if (!header || hops === 0) return null;
  const chain = header.split(",").map((ip) => ip.trim()).filter(Boolean);
  return chain[Math.max(chain.length - hops, 0)] ?? null;
}

const TRUSTED_HOPS = trustedHops();

function clientIp(c: Context): string {
  const env = c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined;
  return forwardedIp(c.req.header("x-forwarded-for"), TRUSTED_HOPS) ?? env?.incoming?.socket?.remoteAddress ?? "unknown";
}

/** Count a hit against `key`. Returns 0 when allowed, else the seconds to wait. */
function hit(key: string, windowMs: number, max: number): number {
  const now = Date.now();
  const hits = (store.get(key)?.hits ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= max) return Math.ceil((windowMs - (now - hits[0]!)) / 1000);
  hits.push(now);
  store.set(key, { hits });
  return 0;
}

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  scope: string;
  /** Who the quota belongs to. Defaults to the client IP. */
  key?: (c: Context) => string | Promise<string>;
}

export function rateLimit({ windowMs, max, scope, key = clientIp }: RateLimitOptions): MiddlewareHandler {
  return async (c, next) => {
    const retryAfter = hit(`${scope}:${await key(c)}`, windowMs, max);
    if (retryAfter > 0) {
      c.header("Retry-After", String(retryAfter));
      return c.json({ error: "Too many requests. Try again later." }, 429);
    }
    return next();
  };
}
