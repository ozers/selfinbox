import dns from "node:dns/promises";

const resolver = new dns.Resolver({ timeout: 4000, tries: 2 });
resolver.setServers(["8.8.8.8", "1.1.1.1"]);

export interface ExpectedRecord {
  id: string;
  type: string;
  name: string;
  value: string;
}

const sameHost = (a: string, b: string) =>
  a.replace(/\.$/, "").toLowerCase() === b.replace(/\.$/, "").toLowerCase();

/**
 * SPF and DMARC are matched by meaning, not text. A domain may only have one of
 * each, so someone who already sends through another provider merges ours into
 * theirs — an exact match would leave that domain pending forever.
 */
export function txtMatches(expected: string, published: string[]): boolean {
  if (/^v=spf1\b/i.test(expected)) {
    return published.some((txt) => /^v=spf1\b/i.test(txt) && /\binclude:amazonses\.com(\s|$)/i.test(txt));
  }
  if (/^v=DMARC1\b/i.test(expected)) {
    return published.some((txt) => /^v=DMARC1\s*;/i.test(txt));
  }
  return published.includes(expected);
}

async function isPublished(record: ExpectedRecord): Promise<boolean> {
  try {
    switch (record.type) {
      case "MX": {
        const host = record.value.replace(/^\d+\s+/, "");
        return (await resolver.resolveMx(record.name)).some((mx) => sameHost(mx.exchange, host));
      }
      case "TXT":
        return txtMatches(record.value, (await resolver.resolveTxt(record.name)).map((chunks) => chunks.join("")));
      case "CNAME":
        return (await resolver.resolveCname(record.name)).some((target) => sameHost(target, record.value));
      default:
        return false;
    }
  } catch {
    return false; // NXDOMAIN, no data, or a resolver timeout: not verified yet
  }
}

export function verifyDomainDns(records: ExpectedRecord[]): Promise<{ id: string; verified: boolean }[]> {
  return Promise.all(records.map(async (record) => ({ id: record.id, verified: await isPublished(record) })));
}
