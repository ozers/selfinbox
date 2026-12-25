import { Hono } from "hono";
import type { AppVariables } from "../lib/context.js";
import sql from "../db.js";
import { authMiddleware } from "../middleware/auth.js";

const usage = new Hono<{ Variables: AppVariables }>();

usage.use("*", authMiddleware);

const DAYS = 30;

// GET /api/usage — everything the dashboard and sidebar count, aggregated in
// the database so neither has to load the mailbox.
usage.get("/", async (c) => {
  const userId = c.get("userId");
  const [daily, [totals]] = await Promise.all([
    sql`
      SELECT day::date AS day,
        COUNT(e.id) FILTER (WHERE e.direction = 'outbound')::int AS sent,
        COUNT(e.id) FILTER (WHERE e.direction = 'inbound' AND NOT e.is_spam)::int AS received
      FROM generate_series(date_trunc('day', NOW()) - make_interval(days => ${DAYS - 1}), date_trunc('day', NOW()), '1 day') AS day
      LEFT JOIN emails e ON e.user_id = ${userId} AND e.created_at >= day AND e.created_at < day + INTERVAL '1 day'
      GROUP BY day ORDER BY day
    `,
    sql`
      SELECT
        (SELECT COUNT(*) FROM domains WHERE user_id = ${userId})::int AS domains,
        (SELECT COUNT(*) FROM email_addresses a JOIN domains d ON a.domain_id = d.id WHERE d.user_id = ${userId})::int AS addresses,
        COUNT(*) FILTER (WHERE direction = 'inbound' AND NOT is_read AND NOT is_spam)::int AS unread,
        COUNT(*) FILTER (WHERE is_spam AND NOT is_read)::int AS spam,
        COUNT(*) FILTER (
          WHERE delivery_status IN ('bounced', 'soft_bounced', 'complained')
            AND created_at >= NOW() - make_interval(days => ${DAYS})
        )::int AS undelivered
      FROM emails WHERE user_id = ${userId}
    `,
  ]);

  const sentByDay = daily.map((row) => row.sent as number);
  const receivedByDay = daily.map((row) => row.received as number);
  const sum = (values: number[]) => values.reduce((total, n) => total + n, 0);
  return c.json({
    emailsSent: sum(sentByDay),
    emailsReceived: sum(receivedByDay),
    sentByDay,
    receivedByDay,
    ...totals,
  });
});

export default usage;
