import crypto from "node:crypto";
import {
  DeleteIdentityCommand,
  GetIdentityVerificationAttributesCommand,
  SetIdentityNotificationTopicCommand,
  VerifyDomainDkimCommand,
  VerifyDomainIdentityCommand,
} from "@aws-sdk/client-ses";
import sql from "../db.js";
import { ses, SES_REGION } from "../lib/aws.js";
import { smtpRelay } from "../lib/config.js";
import { verifyDomainDns } from "../lib/dns-verify.js";
import { isOperator } from "../lib/operator.js";
import { encrypt } from "../lib/secret-box.js";
import { domainOf } from "../lib/validate.js";

export function generateSmtpPassword(): string {
  return `mrl_sk_${crypto.randomBytes(18).toString("base64url")}`;
}

/** Create or replace a domain's relay credentials and return the plaintext password. */
export async function rotateSmtpCredentials(domainId: string, domain: string): Promise<string | null> {
  const relay = smtpRelay();
  if (!relay) return null;
  const password = generateSmtpPassword();
  await sql.begin(async (tx) => {
    await tx`DELETE FROM smtp_credentials WHERE domain_id = ${domainId}`;
    await tx`
      INSERT INTO smtp_credentials (id, domain_id, host, port, username, password)
      VALUES (${crypto.randomUUID()}, ${domainId}, ${relay.host}, ${relay.port}, ${`postmaster@${domain}`}, ${encrypt(password)})
    `;
  });
  return password;
}

export async function createDomain(userId: string, domain: string): Promise<string> {
  const { VerificationToken: token } = await ses.send(new VerifyDomainIdentityCommand({ Domain: domain }));
  const { DkimTokens: dkimTokens = [] } = await ses.send(new VerifyDomainDkimCommand({ Domain: domain }));

  const records = [
    { type: "TXT", name: `_amazonses.${domain}`, value: token! },
    { type: "MX", name: domain, value: `10 inbound-smtp.${SES_REGION}.amazonaws.com` },
    { type: "TXT", name: domain, value: "v=spf1 include:amazonses.com ~all" },
    { type: "TXT", name: `_dmarc.${domain}`, value: `v=DMARC1; p=quarantine; rua=mailto:dmarc@${domain}` },
    ...dkimTokens.map((dkim) => ({
      type: "CNAME",
      name: `${dkim}._domainkey.${domain}`,
      value: `${dkim}.dkim.amazonses.com`,
    })),
  ];
  // SES identities are shared by the whole AWS account, so a domain the
  // operator verified (or a former user left pointed at SES) already looks
  // verified. Other users prove ownership with a record only they are given.
  if (!(await isOperator(userId))) {
    records.push({
      type: "TXT",
      name: `_selfinbox.${domain}`,
      value: `selfinbox-verify=${crypto.randomBytes(16).toString("hex")}`,
    });
  }

  const domainId = crypto.randomUUID();
  await sql.begin(async (tx) => {
    await tx`
      INSERT INTO domains (id, user_id, domain, ses_verification_token, ses_dkim_tokens)
      VALUES (${domainId}, ${userId}, ${domain}, ${token!}, ${JSON.stringify(dkimTokens)})
    `;
    await tx`
      INSERT INTO dns_records ${tx(records.map((r) => ({ id: crypto.randomUUID(), domain_id: domainId, ...r })))}
    `;
  });
  return domainId;
}

/** Re-check DNS and SES, and activate the domain once everything is in place. */
export async function checkDomain(domain: { id: string; domain: string; status: string }): Promise<boolean> {
  const records = await sql`SELECT id, type, name, value FROM dns_records WHERE domain_id = ${domain.id}`;
  const results = await verifyDomainDns(records as any[]);
  await Promise.all(results.map((r) => sql`UPDATE dns_records SET verified = ${r.verified} WHERE id = ${r.id}`));
  if (domain.status === "active") {
    await enableDeliveryTracking(domain);
    return true;
  }
  if (results.length === 0 || !results.every((r) => r.verified)) return false;

  const { VerificationAttributes: attributes } = await ses.send(
    new GetIdentityVerificationAttributesCommand({ Identities: [domain.domain] }),
  );
  if (attributes?.[domain.domain]?.VerificationStatus !== "Success") return false;

  await sql`UPDATE domains SET status = 'active' WHERE id = ${domain.id}`;
  await enableDeliveryTracking(domain);
  return true;
}

/**
 * Ask SES to publish bounces, complaints and deliveries for this domain to our
 * topic. Without this, sent mail never moves past "sent". Best effort: older
 * deployments lack the permission until setup-aws.sh is re-run.
 */
export async function enableDeliveryTracking(domain: { id: string; domain: string }): Promise<void> {
  const topic = process.env.SNS_FEEDBACK_TOPIC_ARN;
  if (!topic) return;
  try {
    for (const type of ["Bounce", "Complaint", "Delivery"] as const) {
      await ses.send(
        new SetIdentityNotificationTopicCommand({ Identity: domain.domain, NotificationType: type, SnsTopic: topic }),
      );
    }
    await sql`UPDATE domains SET delivery_tracking = true WHERE id = ${domain.id}`;
  } catch (err) {
    console.error(`[domains] couldn't enable delivery tracking for ${domain.domain}:`, (err as Error).message);
  }
}

export async function enableDeliveryTrackingForAll(): Promise<void> {
  const pending = await sql`SELECT id, domain FROM domains WHERE status = 'active' AND NOT delivery_tracking`;
  for (const domain of pending) await enableDeliveryTracking(domain as any);
}

/**
 * Drop the SES identity behind a removed domain. Skipped for domains that never
 * became active: the identity may be someone else's, and a user could otherwise
 * delete the operator's by adding and removing the domain.
 */
export async function releaseIdentity(domain: { domain: string; status: string }): Promise<void> {
  const systemDomain = domainOf(process.env.FROM_EMAIL ?? "");
  if (domain.status !== "active" || domain.domain === systemDomain) return;
  try {
    await ses.send(new DeleteIdentityCommand({ Identity: domain.domain }));
  } catch (err) {
    console.error(`[domains] SES identity for ${domain.domain} not removed:`, (err as Error).message);
  }
}
