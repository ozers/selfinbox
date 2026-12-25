import { useState, useEffect, useCallback, useRef } from "react"
import { api } from "./api"
import { errorMessage } from "./utils"
import { useMockEnabled, useMockData } from "@/lib/mock-data"
import type { Domain, Email, EmailFilters, EmailPage, SavedAddress, SmtpCredentials, SmtpCredentialsReveal, Usage } from "./types"

const noop = () => {}

// ── Demo-aware navigation ──────────────────────────────────────────

// Inside /demo/* every internal link must stay under /demo, otherwise
// ProtectedRoute bounces visitors to /login. This centralizes the
// prefixing that every page needs.
export function useDemoLinks() {
  const isDemo = useMockEnabled()
  const prefix = isDemo ? "/demo" : ""
  return {
    isDemo,
    inboxPath: `${prefix}/inbox`,
    domainsPath: `${prefix}/domains`,
    // The setup wizard doesn't exist in the demo; the closest page is Domains.
    setupPath: isDemo ? "/demo/domains" : "/setup",
  }
}

// ── Generic fetch hook ─────────────────────────────────────────────

interface FetchState<T> {
  path: string
  data: T | null
  error: string | null
}

// Fetches `path` and again whenever `revision` changes or refetch() is called.
// Results are tagged with their path, so a slow response for a previous page
// can't show up under the current one. An empty path disables the request.
function useFetch<T>(path: string, revision = "") {
  const [state, setState] = useState<FetchState<T>>({ path: "", data: null, error: null })
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!path) return
    let stale = false
    api
      .get<T>(path)
      .then((data) => {
        if (!stale) setState({ path, data, error: null })
      })
      .catch((err) => {
        if (stale) return
        const error = errorMessage(err, "Request failed")
        // A failed background refresh keeps what's already on screen.
        setState((prev) => ({ path, data: prev.path === path ? prev.data : null, error }))
      })
    return () => {
      stale = true
    }
  }, [path, revision, version])

  const refetch = useCallback(() => setVersion((v) => v + 1), [])
  const setData = useCallback((data: T) => setState({ path, data, error: null }), [path])
  const current = state.path === path
  return {
    data: current ? state.data : null,
    error: current ? state.error : null,
    loading: path !== "" && !current,
    refetch,
    setData,
  }
}

// ── Domains ────────────────────────────────────────────────────────

export function useDomains(revision?: string) {
  const mockEnabled = useMockEnabled()
  const mock = useMockData()
  const { data, loading, error, refetch } = useFetch<Domain[]>(mockEnabled ? "" : "/domains", revision)
  return { domains: mockEnabled ? mock.domains : (data ?? []), loading, error, refetch }
}

export function useDomain(id: string | undefined) {
  const mockEnabled = useMockEnabled()
  const mock = useMockData()
  const { data, loading, error, refetch, setData } = useFetch<Domain>(!mockEnabled && id ? `/domains/${id}` : "")
  return { domain: mockEnabled ? mock.domain(id) : data, loading, error, refetch, setDomain: setData }
}

export interface AddressChanges {
  displayName?: string
  forwardingTo?: string | null
  isActive?: boolean
}

export const domainApi = {
  create: (domain: string) => api.post<Domain>("/domains", { domain }),
  remove: (id: string) => api.delete(`/domains/${id}`),
  verify: (id: string) => api.post<Domain>(`/domains/${id}/verify`),
  setupCloudflare: (id: string) =>
    api.post<{ created: number; skipped: number; failed: string[] }>(`/domains/${id}/cloudflare/setup`),
  createAddress: (id: string, address: { prefix?: string; isCatchall?: boolean } & AddressChanges) =>
    api.post<SavedAddress>(`/domains/${id}/addresses`, address),
  updateAddress: (id: string, addressId: string, changes: AddressChanges) =>
    api.put<SavedAddress>(`/domains/${id}/addresses/${addressId}`, changes),
  deleteAddress: (id: string, addressId: string) => api.delete(`/domains/${id}/addresses/${addressId}`),
  resendConfirmation: (id: string, addressId: string) =>
    api.post(`/domains/${id}/addresses/${addressId}/resend-confirmation`),
  regenerateSmtp: (id: string) => api.post<SmtpCredentialsReveal>(`/domains/${id}/smtp/regenerate`),
}

export function useSmtpCredentials(domainId: string | undefined) {
  const { data, loading, error, refetch } = useFetch<SmtpCredentials>(domainId ? `/domains/${domainId}/smtp` : "")
  return { credentials: data, loading, error, refetch }
}

// ── Emails ─────────────────────────────────────────────────────────

const REFRESH_INTERVAL_MS = 60_000

interface EmailListState extends EmailPage {
  query: string
  error: string | null
}

// Runs `refetch` every minute, but not while the tab is hidden.
function useRefresh(enabled: boolean, refetch: () => void) {
  useEffect(() => {
    if (!enabled) return
    const id = setInterval(() => {
      if (document.visibilityState === "visible") refetch()
    }, REFRESH_INTERVAL_MS)
    return () => clearInterval(id)
  }, [enabled, refetch])
}

// Put a fresh first page in front of the pages already loaded, so a refresh
// doesn't collapse a list the user has scrolled down. Only if the two overlap:
// otherwise there's mail between them that would never load.
function mergeFirstPage(prev: EmailListState, query: string, page: EmailPage): EmailListState {
  const lastFresh = page.emails.at(-1)
  const newestKnown = prev.query === query ? prev.emails[0] : undefined
  const overlaps = page.nextCursor && lastFresh && newestKnown && newestKnown.createdAt >= lastFresh.createdAt
  const older = overlaps ? prev.emails.filter((e) => e.createdAt < lastFresh.createdAt) : []
  return {
    query,
    emails: [...page.emails, ...older],
    nextCursor: older.length > 0 ? prev.nextCursor : page.nextCursor,
    error: null,
  }
}

export function useEmails(filters: EmailFilters = {}) {
  const mockEnabled = useMockEnabled()
  const mock = useMockData()
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value)
  const query = params.toString()

  const [state, setState] = useState<EmailListState>({ query: "\0", emails: [], nextCursor: null, error: null })
  const [version, setVersion] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)

  useEffect(() => {
    if (mockEnabled) return
    let stale = false
    api
      .get<EmailPage>(`/emails?${query}`)
      .then((page) => {
        if (!stale) setState((prev) => mergeFirstPage(prev, query, page))
      })
      .catch((err) => {
        if (stale) return
        const error = errorMessage(err, "Failed to load emails")
        setState((prev) => (prev.query === query ? { ...prev, error } : { query, emails: [], nextCursor: null, error }))
      })
    return () => {
      stale = true
    }
  }, [mockEnabled, query, version])

  const refetch = useCallback(() => setVersion((v) => v + 1), [])

  // Apply changes made in the list or the reading pane at once, then let the
  // server have the last word where the filters decide what still belongs here.
  useMailChanges((change) => {
    if (change.type === "sent") return refetch()
    const ids = new Set(change.ids)
    const spamFolder = filters.folder === "spam"
    setState((prev) => ({
      ...prev,
      emails: prev.emails.flatMap((e) => {
        if (!ids.has(e.id)) return [e]
        if (change.type === "removed") return []
        const updated = applyChanges(e, change.changes)
        return updated.isSpam === spamFolder ? [updated] : []
      }),
    }))
    if (change.type === "updated" && change.changes.isSpam !== undefined) refetch()
  })

  useRefresh(!mockEnabled, refetch)

  if (mockEnabled) {
    return { emails: mock.emails(filters), hasMore: false, loading: false, loadingMore: false, error: null, refetch: noop, loadMore: noop }
  }

  const current = state.query === query
  const loadMore = async () => {
    const cursor = state.nextCursor
    if (!current || !cursor || loadingMore) return
    setLoadingMore(true)
    try {
      const next = new URLSearchParams(query)
      next.set("cursor", cursor)
      const page = await api.get<EmailPage>(`/emails?${next}`)
      setState((prev) => {
        // A refresh meanwhile may have moved the end of the list.
        if (prev.query !== query || prev.nextCursor !== cursor) return prev
        const known = new Set(prev.emails.map((e) => e.id))
        return { ...prev, emails: [...prev.emails, ...page.emails.filter((e) => !known.has(e.id))], nextCursor: page.nextCursor }
      })
    } catch (err) {
      setState((prev) => ({ ...prev, error: errorMessage(err, "Failed to load more emails") }))
    } finally {
      setLoadingMore(false)
    }
  }

  return {
    emails: current ? state.emails : [],
    hasMore: current && state.nextCursor !== null,
    loading: !current,
    loadingMore,
    error: current ? state.error : null,
    refetch,
    loadMore,
  }
}

export function useEmail(id: string | undefined) {
  const mockEnabled = useMockEnabled()
  const mock = useMockData()
  const { data, loading, error, refetch, setData } = useFetch<Email>(!mockEnabled && id ? `/emails/${id}` : "")

  useMailChanges((change) => {
    if (data && change.type === "updated" && change.ids.includes(data.id)) setData(applyChanges(data, change.changes))
  })

  return { email: mockEnabled ? mock.email(id) : data, loading, error, refetch }
}

export interface OutgoingEmail {
  from: string
  to: string[]
  cc?: string[]
  subject: string
  bodyText: string
  /** Id of the email being answered or forwarded. */
  inReplyTo?: string
  forwardOf?: string
}

export interface EmailChanges {
  isRead?: boolean
  isSpam?: boolean
}

// Sent mail can't be spam, as on the server.
function applyChanges<T extends { direction: string; isRead: boolean; isSpam: boolean }>(email: T, { isRead, isSpam }: EmailChanges): T {
  return {
    ...email,
    isRead: isRead ?? email.isRead,
    isSpam: email.direction === "inbound" ? (isSpam ?? email.isSpam) : email.isSpam,
  }
}

type MailChange = { type: "sent" } | { type: "removed"; ids: string[] } | { type: "updated"; ids: string[]; changes: EmailChanges }

// Keeps the list, the open email and the sidebar counts in step, whichever of
// them the change was made from.
const MAIL_CHANGED = "selfinbox:mail-changed"

function announce(change: MailChange) {
  window.dispatchEvent(new CustomEvent(MAIL_CHANGED, { detail: change }))
}

function useMailChanges(onChange: (change: MailChange) => void) {
  const latest = useRef(onChange)
  useEffect(() => {
    latest.current = onChange
  })
  useEffect(() => {
    const listener = (event: Event) => latest.current((event as CustomEvent<MailChange>).detail)
    window.addEventListener(MAIL_CHANGED, listener)
    return () => window.removeEventListener(MAIL_CHANGED, listener)
  }, [])
}

// The most ids the API takes at once (MAX_BULK in routes/emails.ts).
const MAX_BULK = 200

async function inChunks(ids: string[], run: (chunk: string[]) => Promise<void>) {
  for (let i = 0; i < ids.length; i += MAX_BULK) await run(ids.slice(i, i + MAX_BULK))
}

const emailApi = {
  async send(email: OutgoingEmail) {
    try {
      await api.post<Email>("/emails/send", email)
    } finally {
      // Also after an error: an unconfirmed email is listed under Sent.
      announce({ type: "sent" })
    }
  },
  update: (ids: string[], changes: EmailChanges) =>
    inChunks(ids, async (chunk) => {
      await api.put("/emails", { ids: chunk, ...changes })
      announce({ type: "updated", ids: chunk, changes })
    }),
  remove: (ids: string[]) =>
    inChunks(ids, async (chunk) => {
      await api.post("/emails/delete", { ids: chunk })
      announce({ type: "removed", ids: chunk })
    }),
}

/** Changes to mail. In the demo they only last until the page is reloaded. */
export function useMailActions() {
  const mockEnabled = useMockEnabled()
  const mock = useMockData()
  return mockEnabled ? mock.actions : emailApi
}

export const fetchAttachment = (id: string, idx: number, inline = false) =>
  api.blob(`/emails/${id}/attachments/${idx}${inline ? "?inline=1" : ""}`)

// ── Usage ──────────────────────────────────────────────────────────

const EMPTY_USAGE: Usage = {
  sentByDay: [], receivedByDay: [], emailsSent: 0, emailsReceived: 0,
  domains: 0, addresses: 0, unread: 0, spam: 0, undelivered: 0,
}

export function useUsage(revision?: string) {
  const mockEnabled = useMockEnabled()
  const mock = useMockData()
  const { data, loading, error, refetch } = useFetch<Usage>(mockEnabled ? "" : "/usage", revision)

  useMailChanges(refetch)
  useRefresh(!mockEnabled, refetch)

  return { usage: mockEnabled ? mock.usage : (data ?? EMPTY_USAGE), loading, error }
}

// ── Account ────────────────────────────────────────────────────────

export function useServerConfig() {
  const { data, loading } = useFetch<{ registrationEnabled: boolean }>("/auth/config")
  return { registrationEnabled: data?.registrationEnabled ?? false, loading }
}

export const accountApi = {
  updatePassword: (currentPassword: string, newPassword: string) =>
    api.put("/auth/password", { currentPassword, newPassword }),
  remove: (currentPassword: string) => api.delete("/auth/me", { currentPassword }),
  resendVerification: () => api.post("/auth/resend-verification"),
}
