import { getAwsAccountId } from "./aws.js";

/**
 * A valid SNS signature only proves that *some* AWS account sent the message:
 * anyone can create a topic and subscribe our public webhook to it. So the
 * topic has to be on the allowlist or, when none is configured, belong to our
 * own AWS account.
 */
export async function isTrustedTopic(
  arn: string | undefined,
  allowlist = process.env.SNS_ALLOWED_TOPIC_ARNS ?? "",
  ownAccountId: () => Promise<string> = getAwsAccountId,
): Promise<boolean> {
  if (!arn) return false;
  const allowed = allowlist.split(",").map((s) => s.trim()).filter(Boolean);
  if (allowed.length > 0) return allowed.includes(arn);

  const [prefix, , service, , topicAccount] = arn.split(":");
  if (prefix !== "arn" || service !== "sns" || !topicAccount) return false;
  return topicAccount === (await ownAccountId());
}
