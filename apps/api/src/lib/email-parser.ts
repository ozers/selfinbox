import { simpleParser, type AddressObject, type Attachment, type Headers } from "mailparser";

export interface ParsedEmail {
  from: string;
  fromName: string;
  replyTo: string | null;
  to: string[];
  cc: string[];
  subject: string;
  messageId: string | null;
  bodyText: string;
  bodyHtml: string;
  headers: Headers;
  attachments: Attachment[];
}

// Postgres text columns reject NUL. Left in, one such mail would fail to insert
// on every SNS retry and then be lost.
const clean = (value: string | undefined | false) => (value || "").replaceAll("\0", "");

function addresses(field: AddressObject | AddressObject[] | undefined): string[] {
  return [field ?? []]
    .flat()
    .flatMap((group) => group.value.map((entry) => clean(entry.address)))
    .filter(Boolean);
}

/** Parse raw MIME bytes. Pass the Buffer, not a string: decoding as UTF-8 first corrupts other charsets. */
export async function parseRawEmail(raw: Buffer | string): Promise<ParsedEmail> {
  const parsed = await simpleParser(raw);
  const sender = parsed.from?.value?.[0];
  return {
    from: clean(sender?.address) || clean(parsed.from?.text),
    fromName: clean(sender?.name),
    replyTo: addresses(parsed.replyTo)[0] ?? null,
    to: addresses(parsed.to),
    cc: addresses(parsed.cc),
    subject: clean(parsed.subject) || "(no subject)",
    messageId: clean(parsed.messageId) || null,
    bodyText: clean(parsed.text),
    bodyHtml: clean(parsed.html) || clean(parsed.textAsHtml),
    headers: parsed.headers,
    attachments: parsed.attachments ?? [],
  };
}
