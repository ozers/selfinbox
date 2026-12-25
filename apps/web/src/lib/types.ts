export interface User {
  id: string
  name: string
  email: string
  suspendedAt: string | null
  emailVerifiedAt: string | null
  createdAt: string
}

export interface Domain {
  id: string
  domain: string
  status: "active" | "pending" | "failed"
  createdAt: string
  /** Whether SES reports deliveries and bounces for this domain. */
  deliveryTracking: boolean
  smtpAvailable: boolean
  cloudflareAvailable: boolean
  addresses: EmailAddress[]
  dnsRecords: DnsRecord[]
}

export interface DnsRecord {
  id: string
  type: string
  name: string
  value: string
  verified: boolean
}

export interface EmailAddress {
  id: string
  address: string
  displayName: string | null
  forwardingTo: string | null
  /** ISO timestamp when the destination confirmed via double-opt-in. */
  forwardingVerifiedAt: string | null
  isCatchall: boolean
  /** Paused addresses still receive, but don't send or forward. */
  isActive: boolean
}

/** Create/update response: whether the confirmation mail went out, null if none was needed. */
export interface SavedAddress extends EmailAddress {
  confirmationSent: boolean | null
}

export interface EmailAttachment {
  idx: number
  filename: string
  contentType: string
  declaredType: string
  size: number
  contentId: string | null
  isInline: boolean
  quarantined: boolean
  quarantineReason: string | null
}

export type DeliveryStatus = "sending" | "sent" | "delivered" | "soft_bounced" | "complained" | "bounced"
export type ForwardStatus = "forwarded" | "delivered" | "skipped" | "failed"

interface EmailBase {
  id: string
  direction: "inbound" | "outbound"
  from: string
  fromName: string | null
  to: string[]
  subject: string
  isRead: boolean
  isSpam: boolean
  createdAt: string
  address: string
  /** The mailbox behind a catch-all match. */
  deliveredTo: string | null
  hasQuarantined: boolean
  /** Outbound only. */
  deliveryStatus: DeliveryStatus | null
  /** Inbound only: what happened to the forwarded copy. */
  forwardStatus: ForwardStatus | null
}

export interface EmailSummary extends EmailBase {
  snippet: string
  attachmentCount: number
}

export interface AuthResults {
  spam: string | null
  virus: string | null
  spf: string | null
  dkim: string | null
  dmarc: string | null
}

export interface Email extends EmailBase {
  cc: string[]
  replyTo: string | null
  bodyText: string
  bodyHtml: string
  attachments: EmailAttachment[]
  deliveryDetail: string | null
  deliveryUpdatedAt: string | null
  forwardDetail: string | null
  authResults: AuthResults | null
  messageId: string | null
}

export interface EmailPage {
  emails: EmailSummary[]
  nextCursor: string | null
}

export interface EmailFilters {
  domain?: string
  address?: string
  folder?: string
  status?: string
  search?: string
}

export interface SmtpCredentials {
  host: string
  port: number
  username: string
  encryption: string
  /** True when a password exists. The plaintext is never sent by GET. */
  hasPassword: boolean
}

export interface SmtpCredentialsReveal extends SmtpCredentials {
  /** Returned once, when generated. */
  password: string
}

export interface Usage {
  /** Last 30 days, oldest first. */
  sentByDay: number[]
  receivedByDay: number[]
  emailsSent: number
  emailsReceived: number
  domains: number
  addresses: number
  unread: number
  spam: number
  /** Bounced or reported mail in the last 30 days. */
  undelivered: number
}
