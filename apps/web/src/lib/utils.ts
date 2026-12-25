import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// Extracts a human-readable message from an unknown catch value —
// API errors arrive as Error instances with a server-provided message.
export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback
}

// The address to reply or forward from. Mail caught by a catch-all is stored
// under `*@domain`, which can't send, so answer from the mailbox it was sent to.
export function replySender(email: { address: string; deliveredTo: string | null; to: string[]; cc: string[] }): string {
  if (!email.address.startsWith("*@")) return email.address
  if (email.deliveredTo) return email.deliveredTo
  // Mail stored before the recipient was recorded: guess from the headers.
  const suffix = email.address.slice(1).toLowerCase()
  const match = [...email.to, ...email.cc].find((a) => a.toLowerCase().endsWith(suffix))
  if (!match) throw new Error("Couldn't tell which address this email was sent to")
  return match
}

// Single source of truth for client-side email format checks.
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Split "a@x.com, b@y.com" into addresses. */
export function parseAddressList(value: string): string[] {
  return value.split(/[,;\s]+/).filter(Boolean)
}

export function withSubjectPrefix(prefix: "Re" | "Fwd", subject: string): string {
  return subject.toLowerCase().startsWith(`${prefix.toLowerCase()}:`) ? subject : `${prefix}: ${subject}`
}

export function isValidEmail(value: string): boolean {
  return EMAIL_REGEX.test(value)
}

// Domain part of an address, for grouping and colouring. Falls back to the
// whole string so a malformed address still hashes to a stable bucket.
export function domainOf(address: string): string {
  return address.split("@")[1] ?? address
}

const SERIES_COUNT = 8

// Maps each domain to one of --series-1..8 (defined in index.css) by creation
// order, not by hashing the name: with a handful of domains a hash collides far
// more often than it feels like it should — six names into eight buckets share
// a colour ~92% of the time. Creation order is immutable, so a domain keeps its
// colour for good and a newly added one takes the next slot. Past eight domains
// colours repeat, which is the point at which the address text carries it.
export function domainColorMap(domains: Array<{ domain: string; createdAt: string }>): Map<string, string> {
  return new Map(
    [...domains]
      .sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt))
      .map((d, i) => [d.domain, `var(--series-${(i % SERIES_COUNT) + 1})`])
  )
}

const DAY_MS = 86_400_000

// Whole calendar days between a date and today, in the reader's time zone.
function daysAgo(date: Date): number {
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  return Math.round((midnight(new Date()) - midnight(date)) / DAY_MS)
}

/** Heading for a stretch of the mail list: "Today", "Yesterday", "This week", "December 2026". */
export function dayGroup(date: Date): string {
  const days = daysAgo(date)
  if (days <= 0) return "Today"
  if (days === 1) return "Yesterday"
  if (days < 7) return "Last 7 days"
  return date.toLocaleDateString(undefined, { month: "long", year: "numeric" })
}

/** The shortest unambiguous time for a list row, given the heading above it. */
export function formatListTime(date: Date): string {
  const days = daysAgo(date)
  if (days <= 1) return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
  if (days < 7) return date.toLocaleDateString(undefined, { weekday: "short" })
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" })
}
