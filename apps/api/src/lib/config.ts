/** Public base URL without a trailing slash. Used in emailed links and OAuth redirects. */
export function appUrl(): string {
  return (process.env.APP_URL || "http://localhost:3001").replace(/\/+$/, "");
}

/**
 * SES only accepts SMTP credentials derived from an IAM access key, so the
 * per-domain username/password pairs stored here work solely against a relay
 * the operator runs. Without one the feature is hidden rather than handing out
 * credentials that can never authenticate.
 */
export function smtpRelay(): { host: string; port: number } | null {
  const host = process.env.SMTP_HOST?.trim();
  if (!host || /^email-smtp\..*\.amazonaws\.com$/i.test(host)) return null;
  return { host, port: Number(process.env.SMTP_PORT_EXTERNAL) || 587 };
}
