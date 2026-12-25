import { SESClient } from "@aws-sdk/client-ses";
import { S3Client } from "@aws-sdk/client-s3";
import { GetCallerIdentityCommand, STSClient } from "@aws-sdk/client-sts";

const region = process.env.AWS_REGION || "eu-west-1";

export const ses = new SESClient({ region });
export const s3 = new S3Client({ region });
const sts = new STSClient({ region });

export const S3_INBOUND_BUCKET = process.env.S3_INBOUND_BUCKET || "selfinbox-inbound";
export const SES_REGION = region;

let accountId: string | undefined;

/** The AWS account our own credentials belong to. Needs no IAM permission. */
export async function getAwsAccountId(): Promise<string> {
  if (!accountId) {
    const identity = await sts.send(new GetCallerIdentityCommand({}));
    if (!identity.Account) throw new Error("STS returned no account id");
    accountId = identity.Account;
  }
  return accountId;
}
