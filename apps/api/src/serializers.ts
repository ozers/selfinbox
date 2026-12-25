import { parseAttachmentMeta, type AttachmentMeta } from "./lib/attachments.js";
import { smtpRelay } from "./lib/config.js";

export function serializeUser(row: any) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    emailVerifiedAt: row.email_verified_at || null,
    suspendedAt: row.suspended_at || null,
    createdAt: row.created_at,
  };
}

function serializeDnsRecord(row: any) {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    value: row.value,
    verified: !!row.verified,
  };
}

export function serializeAddress(row: any) {
  return {
    id: row.id,
    address: row.address,
    displayName: row.display_name || null,
    forwardingTo: row.forwarding_to || null,
    forwardingVerifiedAt: row.forwarding_verified_at || null,
    isCatchall: !!row.is_catchall,
    isActive: !!row.is_active,
  };
}

export function serializeDomain(row: any, cloudflareAvailable: boolean) {
  return {
    id: row.id,
    domain: row.domain,
    status: row.status,
    createdAt: row.created_at,
    deliveryTracking: !!row.delivery_tracking,
    smtpAvailable: smtpRelay() !== null,
    cloudflareAvailable,
    addresses: (row.addresses || []).map(serializeAddress),
    dnsRecords: (row.dns_records || []).map(serializeDnsRecord),
  };
}

// Deliberately omits s3Key and sha256: the API is the only path to the bytes.
function serializeAttachment(att: AttachmentMeta) {
  return {
    idx: att.idx,
    filename: att.filename,
    contentType: att.contentType,
    declaredType: att.declaredType,
    size: att.size,
    contentId: att.contentId ?? null,
    isInline: !!att.isInline,
    quarantined: !!att.quarantined,
    quarantineReason: att.quarantineReason ?? null,
  };
}

function serializeEmailBase(row: any) {
  return {
    id: row.id,
    direction: row.direction,
    from: row.from_addr,
    fromName: row.from_name || null,
    to: JSON.parse(row.to_addrs || "[]"),
    subject: row.subject,
    isRead: !!row.is_read,
    isSpam: !!row.is_spam,
    createdAt: row.created_at,
    address: row.address,
    deliveredTo: row.delivered_to || null,
    hasQuarantined: !!row.has_quarantined,
    deliveryStatus: row.delivery_status || null,
    forwardStatus: row.forward_status || null,
  };
}

/** List row: no bodies, so a page of large newsletters stays small. */
export function serializeEmailSummary(row: any) {
  return { ...serializeEmailBase(row), snippet: row.snippet, attachmentCount: Number(row.attachment_count) };
}

export function serializeEmail(row: any) {
  return {
    ...serializeEmailBase(row),
    cc: JSON.parse(row.cc_addrs || "[]"),
    replyTo: row.reply_to || null,
    bodyText: row.body_text,
    bodyHtml: row.body_html,
    attachments: parseAttachmentMeta(row.attachments_meta).map(serializeAttachment),
    deliveryDetail: row.delivery_detail || null,
    deliveryUpdatedAt: row.delivery_updated_at || null,
    forwardDetail: row.forward_detail || null,
    authResults: row.auth_results || null,
    messageId: row.rfc_message_id || null,
  };
}

/** Relay settings without the password, which is only ever shown when generated. */
export function serializeSmtp(domain: string, hasPassword: boolean) {
  const relay = smtpRelay()!;
  return { ...relay, username: `postmaster@${domain}`, encryption: "STARTTLS", hasPassword };
}
