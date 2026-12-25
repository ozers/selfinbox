import sql from "../db.js";
import { checkDomain } from "../services/domains.js";

const EXPIRE_AFTER_DAYS = 30;

async function pollPendingDomains(): Promise<void> {
  await sql`
    UPDATE domains SET status = 'failed'
    WHERE status = 'pending' AND created_at < NOW() - make_interval(days => ${EXPIRE_AFTER_DAYS})
  `;
  const pending = await sql`SELECT id, domain, status FROM domains WHERE status = 'pending'`;
  for (const domain of pending) {
    try {
      if (await checkDomain(domain as any)) console.log(`[dns-poller] ${domain.domain} is now active`);
    } catch (err) {
      console.error(`[dns-poller] checking ${domain.domain} failed:`, (err as Error).message);
    }
  }
}

export function startDnsPoller(intervalMs = 30_000): void {
  // Re-armed after each run so slow DNS can't stack up overlapping polls.
  const run = () =>
    pollPendingDomains()
      .catch((err) => console.error("[dns-poller] run failed:", err))
      .finally(() => setTimeout(run, intervalMs));
  void run();
}
