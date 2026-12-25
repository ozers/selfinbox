import { createContext, useContext, useMemo, useState } from "react"
import type { Domain, Email, EmailFilters, EmailSummary, Usage, User } from "./types"

// Frontend-only mock data for the public /demo route. Lets visitors see the
// inbox without needing to sign up or run the API. The
// existing hooks (useAuth, useDomains, useEmails, useUsage) check this
// context first and return mocks when enabled, otherwise hit the API.

// ── Static demo dataset (matches seed-demo.mjs so /demo mirrors the real app) ──

const DOMAIN = "ozersubasi.com"
const USER_ID = "demo-user"
const DOMAIN_ID = "demo-domain"

const NOW = Date.now()
const hoursAgo = (h: number) => new Date(NOW - h * 60 * 60 * 1000).toISOString()

const ADDRESSES = [
  { id: "a-hi",      local: "hi",      displayName: "Ozer Subasi" },
  { id: "a-hello",   local: "hello",   displayName: "Hello" },
  { id: "a-support", local: "support", displayName: "Support" },
  { id: "a-press",   local: "press",   displayName: "Press" },
  { id: "a-noreply", local: "noreply", displayName: null },
]

const MOCK_USER: User = {
  id: USER_ID,
  name: "Ozer Subasi",
  email: "hi@ozersubasi.com",
  suspendedAt: null,
  emailVerifiedAt: hoursAgo(24 * 21),
  createdAt: hoursAgo(24 * 21),
}

const MOCK_DOMAIN: Domain = {
  id: DOMAIN_ID,
  domain: DOMAIN,
  status: "active",
  createdAt: hoursAgo(24 * 21),
  deliveryTracking: true,
  smtpAvailable: false,
  cloudflareAvailable: false,
  addresses: ADDRESSES.map((a) => ({
    id: a.id,
    address: `${a.local}@${DOMAIN}`,
    displayName: a.displayName,
    forwardingTo: null,
    forwardingVerifiedAt: null,
    isCatchall: false,
    isActive: true,
  })),
  dnsRecords: [
    { id: "d1", type: "MX",    name: DOMAIN,                  value: "10 inbound-smtp.eu-west-1.amazonaws.com",         verified: true },
    { id: "d2", type: "TXT",   name: DOMAIN,                  value: "v=spf1 include:amazonses.com ~all",                verified: true },
    { id: "d3", type: "CNAME", name: `dkim1._domainkey.${DOMAIN}`, value: "dkim1.dkim.amazonses.com",                verified: true },
    { id: "d4", type: "CNAME", name: `dkim2._domainkey.${DOMAIN}`, value: "dkim2.dkim.amazonses.com",                verified: true },
    { id: "d5", type: "CNAME", name: `dkim3._domainkey.${DOMAIN}`, value: "dkim3.dkim.amazonses.com",                verified: true },
    { id: "d6", type: "TXT",   name: `_dmarc.${DOMAIN}`,      value: "v=DMARC1; p=none; rua=mailto:dmarc@" + DOMAIN,     verified: true },
  ],
}

const MOCK_DOMAINS: Domain[] = [MOCK_DOMAIN]

// Inbound + outbound mix, spread across the last two weeks.
const INBOUND: Array<{ from: string; subject: string; to: string; ageHours: number; isRead: boolean }> = [
  { from: "Sarah Chen <sarah@northwind.co>",     subject: "Hey Ozer — quick question about Selfinbox",     to: "hi",      ageHours: 2,   isRead: false },
  { from: "billing@stripe.com",                   subject: "Your receipt from Stripe — $19.00",             to: "hi",      ageHours: 6,   isRead: true  },
  { from: "Alex Park <alex@partner.dev>",         subject: "Re: integration timeline",                       to: "hi",      ageHours: 8,   isRead: false },
  { from: "notifications@github.com",             subject: "[ozers/selfinbox] PR #42 ready for review",     to: "hi",      ageHours: 10,  isRead: true  },
  { from: "Maya R. <maya.r@studio.design>",       subject: "Brand assets for ozersubasi.com — final round", to: "hello",   ageHours: 24,  isRead: true  },
  { from: "no-reply@calendar.app",                subject: "Reminder: Sync with Ozer at 3pm",               to: "hi",      ageHours: 28,  isRead: true  },
  { from: "Daniel L. <dlam@northcrest.dev>",      subject: "Following up on our chat last week",            to: "hi",      ageHours: 36,  isRead: false },
  { from: "team@figma.com",                       subject: "Maya commented on your file",                    to: "hello",   ageHours: 48,  isRead: true  },
  { from: "security@cloudguard.io",               subject: "New sign-in to your account",                    to: "hi",      ageHours: 60,  isRead: true  },
  { from: "Newsletter <hello@indiehacker.news>",  subject: "Issue #128 — building in public",                to: "hi",      ageHours: 96,  isRead: true  },
  { from: "Recruiter <talent@nimbushq.com>",      subject: "Hi Ozer, opportunity at Nimbus",                 to: "hi",      ageHours: 120, isRead: false },
  { from: "Customer <questions@acmehq.com>",      subject: "Cannot reset my password — help?",               to: "support", ageHours: 168, isRead: true  },
]

const OUTBOUND: Array<{ fromLocal: string; to: string; subject: string; ageHours: number }> = [
  { fromLocal: "hi",      to: "sarah@northwind.co",   subject: "Re: Hey Ozer — quick question about Selfinbox", ageHours: 1   },
  { fromLocal: "hi",      to: "alex@partner.dev",     subject: "Integration timeline + scope",                   ageHours: 24  },
  { fromLocal: "support", to: "questions@acmehq.com", subject: "Re: Cannot reset my password — help?",           ageHours: 48  },
  { fromLocal: "hi",      to: "dlam@northcrest.dev",  subject: "Re: Following up on our chat last week",         ageHours: 72  },
  { fromLocal: "press",   to: "editor@launchweek.io", subject: "Selfinbox launch — press kit attached",          ageHours: 100 },
]

const BODIES: Record<string, string> = {
  "Hey Ozer — quick question about Selfinbox":
    "Hi Ozer,\n\nWe run four small brands, each on its own domain, and we're paying per seat for mailboxes that get ten messages a week. Can one Selfinbox server handle all four domains, with a different person answering each?\n\nAlso, what happens to a message if our server is down when it arrives?\n\nThanks,\nSarah",
  "Re: Hey Ozer — quick question about Selfinbox":
    "Hi Sarah,\n\nYes. One server takes as many domains as you like, and each person can have their own account.\n\nIf the server is down, nothing is lost: Amazon SES stores the message in your S3 bucket first and keeps retrying the notification until the server answers.\n\nOzer",
  "Re: integration timeline":
    "Works for me. Let's freeze the webhook format this week and test against the staging domain on Monday.\n\nCan you send me the final list of addresses before then?\n\nAlex",
  "Cannot reset my password — help?":
    "Hello,\n\nI asked for a reset link twice and nothing arrived. I checked spam too. Could you look into it?\n\nThanks",
  "Your receipt from Stripe — $19.00": "Receipt for your payment\n\nAmount paid: $19.00\nPayment method: card on file\n\nThis is a sample email.",
}

function bodyFor(subject: string) {
  return BODIES[subject] ?? `Hi,\n\nQuick note about "${subject}".\n\nLet me know if you have any questions.`
}

type MockEmail = Email & EmailSummary

const COMMON = {
  cc: [],
  bodyHtml: "",
  replyTo: null,
  attachments: [],
  attachmentCount: 0,
  hasQuarantined: false,
  deliveredTo: null,
  forwardStatus: null,
  forwardDetail: null,
  messageId: null,
}

// "Sarah Chen <sarah@northwind.co>" → name and address, as the API returns them.
function splitSender(sender: string) {
  const match = /^(.*) <(.+)>$/.exec(sender)
  return match ? { fromName: match[1], from: match[2] } : { fromName: null, from: sender }
}

const PASSED = { spam: "PASS", virus: "PASS", spf: "PASS", dkim: "PASS", dmarc: "PASS" }

const MOCK_EMAILS: MockEmail[] = ([
  ...INBOUND.map((e, i): MockEmail => ({
    ...COMMON,
    ...splitSender(e.from),
    id: `in-${i}`,
    direction: "inbound",
    to: [`${e.to}@${DOMAIN}`],
    subject: e.subject,
    bodyText: bodyFor(e.subject),
    snippet: bodyFor(e.subject),
    isRead: e.isRead,
    isSpam: false,
    createdAt: hoursAgo(e.ageHours),
    address: `${e.to}@${DOMAIN}`,
    deliveryStatus: null,
    deliveryDetail: null,
    deliveryUpdatedAt: null,
    authResults: PASSED,
  })),
  {
    ...COMMON,
    id: "spam-0",
    direction: "inbound",
    from: "winner@lucky-prizes.biz",
    fromName: "Prize Department",
    to: [`hi@${DOMAIN}`],
    subject: "You have been selected!!!",
    bodyText: "Claim your prize today by replying with your details.",
    snippet: "Claim your prize today by replying with your details.",
    isRead: false,
    isSpam: true,
    createdAt: hoursAgo(20),
    address: `hi@${DOMAIN}`,
    deliveryStatus: null,
    deliveryDetail: null,
    deliveryUpdatedAt: null,
    authResults: { spam: "FAIL", virus: "PASS", spf: "FAIL", dkim: "GRAY", dmarc: "FAIL" },
  },
  ...OUTBOUND.map((e, i): MockEmail => {
    const bounced = e.to === "editor@launchweek.io"
    return {
      ...COMMON,
      id: `out-${i}`,
      direction: "outbound",
      from: `${e.fromLocal}@${DOMAIN}`,
      fromName: null,
      to: [e.to],
      subject: e.subject,
      bodyText: bodyFor(e.subject),
      snippet: bodyFor(e.subject),
      isRead: true,
      isSpam: false,
      createdAt: hoursAgo(e.ageHours),
      address: `${e.fromLocal}@${DOMAIN}`,
      deliveryStatus: bounced ? "bounced" : "delivered",
      deliveryDetail: bounced ? `${e.to}: smtp; 550 5.1.1 No such user` : null,
      deliveryUpdatedAt: hoursAgo(e.ageHours),
      authResults: null,
    }
  }),
] satisfies MockEmail[]).sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))

function countByDay(items: Array<{ ageHours: number }>): number[] {
  const days = new Array<number>(30).fill(0)
  for (const { ageHours } of items) days[29 - Math.floor(ageHours / 24)]++
  return days
}

function mockUsage(emails: MockEmail[]): Usage {
  return {
    sentByDay: countByDay(OUTBOUND),
    receivedByDay: countByDay(INBOUND),
    emailsSent: OUTBOUND.length,
    emailsReceived: INBOUND.length,
    domains: 1,
    addresses: ADDRESSES.length,
    unread: emails.filter((e) => !e.isRead && !e.isSpam && e.direction === "inbound").length,
    spam: emails.filter((e) => e.isSpam).length,
    undelivered: emails.filter((e) => UNDELIVERED.includes(e.deliveryStatus ?? "")).length,
  }
}

const UNDELIVERED = ["bounced", "soft_bounced", "complained"]

function matchesFolder(email: Email, folder: string | undefined): boolean {
  if (folder === "spam") return email.isSpam
  if (email.isSpam) return false
  return folder === "inbound" || folder === "outbound" ? email.direction === folder : true
}

function matchesStatus(email: Email, status: string | undefined): boolean {
  switch (status) {
    case "unread": return !email.isRead
    case "read": return email.isRead
    case "failed": return UNDELIVERED.includes(email.deliveryStatus ?? "")
    default: return true
  }
}

// Mirrors the filtering GET /emails does, so /demo/inbox reacts to filter clicks.
function filterMockEmails(emails: MockEmail[], { domain, address, folder, status, search }: EmailFilters): EmailSummary[] {
  const term = search?.toLowerCase()
  return emails.filter((e) =>
    (!domain || e.address.endsWith(`@${domain}`)) &&
    (!address || e.address === address) &&
    matchesFolder(e, folder) &&
    matchesStatus(e, status) &&
    (!term || [e.subject, e.from, e.fromName ?? "", ...e.to].some((text) => text.toLowerCase().includes(term))),
  )
}

const MockContext = createContext<{ emails: MockEmail[]; setEmails: React.Dispatch<React.SetStateAction<MockEmail[]>> } | null>(null)

export function MockDataProvider({ children }: { children: React.ReactNode }) {
  const [emails, setEmails] = useState(MOCK_EMAILS)
  const value = useMemo(() => ({ emails, setEmails }), [emails])
  return <MockContext.Provider value={value}>{children}</MockContext.Provider>
}

export const useMockEnabled = () => useContext(MockContext) !== null

export function useMockData() {
  const context = useContext(MockContext)
  return useMemo(() => {
    const emails = context?.emails ?? []
    return {
      user: MOCK_USER,
      domains: MOCK_DOMAINS,
      domain: (id?: string) => (id === DOMAIN_ID ? MOCK_DOMAIN : null),
      emails: (filters: EmailFilters) => filterMockEmails(emails, filters),
      email: (id?: string): Email | null => emails.find((e) => e.id === id) ?? null,
      usage: mockUsage(emails),
      actions: {
        send: async () => {
          throw new Error("The demo doesn't send mail.")
        },
        update: async (ids: string[], { isRead, isSpam }: { isRead?: boolean; isSpam?: boolean }) =>
          context?.setEmails((prev) =>
            prev.map((e) => (ids.includes(e.id) ? { ...e, isRead: isRead ?? e.isRead, isSpam: e.direction === "inbound" ? (isSpam ?? e.isSpam) : false } : e)),
          ),
        remove: async (ids: string[]) => context?.setEmails((prev) => prev.filter((e) => !ids.includes(e.id))),
      },
    }
  }, [context])
}
