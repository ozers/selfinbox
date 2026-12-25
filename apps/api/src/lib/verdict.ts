export interface AuthResults {
  spam: string | null;
  virus: string | null;
  spf: string | null;
  dkim: string | null;
  dmarc: string | null;
}

export interface ReceiptVerdict {
  isSpam: boolean;
  hasVirus: boolean;
  results: AuthResults;
}

function status(verdict: any): string | null {
  return typeof verdict?.status === "string" ? verdict.status.toUpperCase() : null;
}

/**
 * Turn the scan results SES attaches to a receipt into a filing decision.
 *
 * Only a definite FAIL counts; GRAY and PROCESSING_FAILED mean SES couldn't
 * tell, and hiding legitimate mail is worse than showing a stray spam. A DMARC
 * failure counts when the sender's own policy asks receivers to act on it.
 */
export function evaluateReceipt(receipt: any): ReceiptVerdict {
  const results: AuthResults = {
    spam: status(receipt?.spamVerdict),
    virus: status(receipt?.virusVerdict),
    spf: status(receipt?.spfVerdict),
    dkim: status(receipt?.dkimVerdict),
    dmarc: status(receipt?.dmarcVerdict),
  };
  const hasVirus = results.virus === "FAIL";
  const policy = String(receipt?.dmarcPolicy ?? "").toLowerCase();
  const forged = results.dmarc === "FAIL" && (policy === "reject" || policy === "quarantine");
  return { isSpam: results.spam === "FAIL" || forged || hasVirus, hasVirus, results };
}
