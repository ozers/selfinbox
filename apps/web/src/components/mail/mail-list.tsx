import { useEffect, useMemo, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { Loader2, MailOpen, Mail, Paperclip, RefreshCw, Search, ShieldAlert, ShieldCheck, Trash2, X } from "lucide-react"
import { DeliveryBadge } from "@/components/mail/delivery-badge"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { PageLoader } from "@/components/ui/page-state"
import type { EmailChanges, useEmails } from "@/lib/hooks"
import type { Domain, EmailFilters, EmailSummary } from "@/lib/types"
import { cn, dayGroup, domainColorMap, domainOf, formatListTime } from "@/lib/utils"

const SEARCH_DELAY_MS = 300
const TITLES: Record<string, string> = { outbound: "Sent", spam: "Spam", all: "All mail" }

interface MailListProps {
  list: ReturnType<typeof useEmails>
  folder: string
  filters: EmailFilters
  domains: Domain[]
  openId?: string
  pathTo: (id?: string) => string
  selected: string[]
  onSelect: (ids: string[]) => void
  onFilter: (changes: Record<string, string>) => void
  onUpdate: (ids: string[], changes: EmailChanges) => void
  onDelete: (ids: string[]) => void
}

export function MailList({ list, folder, filters, domains, openId, pathTo, selected, onSelect, onFilter, onUpdate, onDelete }: MailListProps) {
  const { status, address, domain, search } = filters
  // Sent mail is never unread; what matters there is whether it arrived.
  const toggle = folder === "outbound" ? { status: "failed", label: "Not delivered" } : { status: "unread", label: "Unread" }

  return (
    <>
      <div className="flex-shrink-0 space-y-3 border-b border-border px-4 pb-3 pt-4">
        {selected.length > 0 ? (
          <SelectionBar emails={list.emails} selected={selected} inSpam={folder === "spam"} onSelect={onSelect} onUpdate={onUpdate} onDelete={onDelete} />
        ) : (
          <div className="flex h-9 items-center gap-1">
            <h1 className="display min-w-0 flex-1 truncate text-2xl" title={address || domain}>{address || domain || (TITLES[folder] ?? "Inbox")}</h1>
            <button
              type="button"
              aria-pressed={status === toggle.status}
              onClick={() => onFilter({ status: status === toggle.status ? "" : toggle.status })}
              className={cn(
                "h-8 rounded-md border px-3 text-[13px] font-semibold",
                status === toggle.status ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted",
              )}
            >
              {toggle.label}
            </button>
            <Button variant="ghost" size="icon" onClick={list.refetch} aria-label="Refresh" title="Refresh"><RefreshCw className="h-4 w-4" /></Button>
          </div>
        )}
        <SearchBox value={search ?? ""} onSearch={(q) => onFilter({ q })} />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {folder === "spam" && list.emails.length > 0 && (
          <p className="border-b border-border px-4 py-3 text-[13px] leading-relaxed text-muted-foreground">
            Flagged as spam, malware or a forged sender. None of it is forwarded.
          </p>
        )}
        {list.error && list.emails.length > 0 && <p role="alert" className="px-4 py-3 text-[13px] text-status-error">Couldn't refresh: {list.error}</p>}
        <Rows list={list} filters={filters} domains={domains} openId={openId} pathTo={pathTo} selected={selected} onSelect={onSelect} folder={folder} />
      </div>
    </>
  )
}

function SelectionBar({ emails, selected, inSpam, onSelect, onUpdate, onDelete }: {
  emails: EmailSummary[]
  selected: string[]
  inSpam: boolean
} & Pick<MailListProps, "onSelect" | "onUpdate" | "onDelete">) {
  const all = selected.length === emails.length
  const chosen = emails.filter((e) => selected.includes(e.id))
  const received = chosen.filter((e) => e.direction === "inbound").map((e) => e.id)
  const anyUnread = chosen.some((e) => e.direction === "inbound" && !e.isRead)
  return (
    <div role="toolbar" aria-label="Selected emails" className="flex h-9 items-center gap-1">
      <input
        type="checkbox"
        aria-label="Select all"
        checked={all}
        ref={(el) => {
          if (el) el.indeterminate = !all
        }}
        onChange={() => onSelect(all ? [] : emails.map((e) => e.id))}
        className="mr-2 h-4 w-4 accent-primary"
      />
      <span className="min-w-0 flex-1 truncate text-sm font-semibold">{selected.length} selected</span>
      {received.length > 0 && (
        <>
          <Button variant="ghost" size="icon" onClick={() => onUpdate(received, { isRead: anyUnread })} aria-label={anyUnread ? "Mark as read" : "Mark as unread"} title={anyUnread ? "Mark as read" : "Mark as unread"}>
            {anyUnread ? <MailOpen className="h-4 w-4" /> : <Mail className="h-4 w-4" />}
          </Button>
          <Button variant="ghost" size="icon" onClick={() => onUpdate(received, { isSpam: !inSpam })} aria-label={inSpam ? "Not spam" : "Move to spam"} title={inSpam ? "Not spam" : "Move to spam"}>
            {inSpam ? <ShieldCheck className="h-4 w-4" /> : <ShieldAlert className="h-4 w-4" />}
          </Button>
        </>
      )}
      <Button variant="ghost" size="icon" onClick={() => onDelete(selected)} aria-label="Delete" title="Delete"><Trash2 className="h-4 w-4" /></Button>
      <Button variant="ghost" size="icon" onClick={() => onSelect([])} aria-label="Clear selection" title="Clear selection"><X className="h-4 w-4" /></Button>
    </div>
  )
}

function SearchBox({ value, onSearch }: { value: string; onSearch: (value: string) => void }) {
  const [text, setText] = useState(value)
  const [submitted, setSubmitted] = useState(value)
  const [lastValue, setLastValue] = useState(value)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  // The filters can change while the timer runs, and the page can be left.
  const latestSearch = useRef(onSearch)
  useEffect(() => {
    latestSearch.current = onSearch
  })
  useEffect(() => () => clearTimeout(timer.current), [])

  // Follow the URL when something else changes it (sidebar links, back button),
  // but not when it merely catches up with what was typed here.
  if (value !== lastValue) {
    setLastValue(value)
    if (value !== submitted) {
      setSubmitted(value)
      setText(value)
    }
  }

  function handleChange(next: string) {
    setText(next)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      setSubmitted(next.trim())
      latestSearch.current(next.trim())
    }, SEARCH_DELAY_MS)
  }

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <input
        id="mail-search"
        type="search"
        aria-label="Search emails"
        placeholder="Search people, subjects and text"
        value={text}
        onChange={(e) => handleChange(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && e.currentTarget.blur()}
        className="h-9 w-full rounded-md bg-muted pl-9 pr-3 text-base outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-foreground sm:text-sm"
      />
    </div>
  )
}

function Rows({ list, folder, filters, domains, openId, pathTo, selected, onSelect }: Pick<MailListProps, "list" | "folder" | "filters" | "domains" | "openId" | "pathTo" | "selected" | "onSelect">) {
  const anchor = useRef<string | null>(null)
  const { emails } = list
  const colors = useMemo(() => (domains.length > 1 ? domainColorMap(domains) : null), [domains])
  const showAddress = !filters.address && domains.flatMap((d) => d.addresses).length > 1

  if (list.loading) return <PageLoader />
  if (emails.length === 0) {
    if (list.error) {
      return <EmptyState title="Your mail didn't load" description={list.error} action={<Button size="sm" onClick={list.refetch}>Try again</Button>} />
    }
    if (filters.search) return <EmptyState title="No matches" description={`Nothing here contains "${filters.search}".`} />
    if (filters.status === "unread") return <EmptyState title="All read" description="New mail shows up here on its own." />
    if (filters.status === "failed") return <EmptyState title="Everything arrived" description="No sent email has bounced or been reported as spam." />
    if (folder === "spam") return <EmptyState title="No spam" description="Suspicious mail lands here instead of your inbox." />
    return <EmptyState title="Nothing here yet" description="Mail shows up here on its own, there's no need to reload." />
  }

  // Shift extends the selection from the last box that was clicked.
  function toggle(id: string, extend: boolean) {
    const from = emails.findIndex((e) => e.id === anchor.current)
    const to = emails.findIndex((e) => e.id === id)
    anchor.current = id
    if (extend && from !== -1) {
      const range = emails.slice(Math.min(from, to), Math.max(from, to) + 1).map((e) => e.id)
      onSelect([...new Set([...selected, ...range])])
    } else {
      onSelect(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id])
    }
  }

  // Newest first, so every group is one unbroken run.
  const groups = new Map<string, EmailSummary[]>()
  for (const email of emails) {
    const label = dayGroup(new Date(email.createdAt))
    groups.set(label, [...(groups.get(label) ?? []), email])
  }

  return (
    <>
      {[...groups].map(([label, group]) => (
        <section key={label} aria-label={label}>
          <h2 className="px-4 pb-1 pt-5 text-[13px] font-semibold text-muted-foreground">{label}</h2>
          <ul>
            {group.map((email) => (
              <Row
                key={email.id}
                email={email}
                to={pathTo(email.id)}
                open={email.id === openId}
                checked={selected.includes(email.id)}
                selecting={selected.length > 0}
                onToggle={(extend) => toggle(email.id, extend)}
                address={showAddress ? (email.deliveredTo ?? email.address) : null}
                color={colors?.get(domainOf(email.address))}
              />
            ))}
          </ul>
        </section>
      ))}
      {list.hasMore && (
        <div className="p-4 text-center">
          <Button variant="outline" onClick={list.loadMore} disabled={list.loadingMore}>
            {list.loadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
            {list.loadingMore ? "Loading..." : "Load older emails"}
          </Button>
        </div>
      )}
    </>
  )
}

const PROBLEM_STATUSES = new Set(["sending", "soft_bounced", "bounced", "complained"])

function Row({ email, to, open, checked, selecting, onToggle, address, color }: {
  email: EmailSummary
  to: string
  open: boolean
  checked: boolean
  selecting: boolean
  onToggle: (extend: boolean) => void
  address: string | null
  color?: string
}) {
  const unread = email.direction === "inbound" && !email.isRead
  const partner = email.direction === "inbound" ? (email.fromName || email.from) : `To ${email.to.join(", ")}`
  const problem = email.deliveryStatus && PROBLEM_STATUSES.has(email.deliveryStatus) ? email.deliveryStatus : null
  const date = new Date(email.createdAt)
  const row = useRef<HTMLLIElement>(null)

  useEffect(() => {
    if (open) row.current?.scrollIntoView({ block: "nearest" })
  }, [open])

  return (
    <li
      ref={row}
      className={cn("group relative flex", open ? "bg-selected" : checked ? "bg-muted" : "hover:bg-panel")}
    >
      {/* The unread dot turns into a checkbox on hover, focus, touch and while selecting. */}
      <label className="relative flex w-10 flex-shrink-0 cursor-pointer justify-center pt-4">
        <input
          type="checkbox"
          aria-label={`Select ${email.subject}`}
          checked={checked}
          onChange={(e) => onToggle((e.nativeEvent as MouseEvent).shiftKey)}
          className={cn("peer h-4 w-4 cursor-pointer accent-primary", !selecting && "opacity-0 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100")}
        />
        {unread && !selecting && (
          <span className="pointer-events-none absolute top-[1.2rem] h-2.5 w-2.5 rounded-full bg-primary group-hover:opacity-0 peer-focus-visible:opacity-0 pointer-coarse:hidden" />
        )}
      </label>
      <Link to={to} aria-current={open ? "true" : undefined} className="min-w-0 flex-1 py-3 pr-4 text-sm -outline-offset-2">
        <span className="flex items-baseline gap-3">
          <span className={cn("min-w-0 flex-1 truncate", unread && "font-bold")} title={email.from}>
            {unread && <span className="sr-only">Unread. </span>}
            {partner}
          </span>
          {unread && <span className="hidden h-2 w-2 flex-shrink-0 self-center rounded-full bg-primary pointer-coarse:block" />}
          <time dateTime={email.createdAt} title={date.toLocaleString()} className="flex-shrink-0 text-[13px] tabular-nums text-muted-foreground">{formatListTime(date)}</time>
        </span>
        <span className={cn("block truncate", unread && "font-bold")}>{email.subject}</span>
        <span className="block truncate text-muted-foreground">{email.snippet || "No text"}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground empty:hidden">
          {address && <span className="max-w-full truncate" style={color && !open ? { color } : undefined}>{address}</span>}
          {email.attachmentCount > 0 && !email.hasQuarantined && (
            <span className="inline-flex items-center gap-1"><Paperclip className="h-3.5 w-3.5" aria-label="Attachments" /> {email.attachmentCount}</span>
          )}
          {email.hasQuarantined && <span className="inline-flex items-center gap-1 font-semibold text-status-error"><ShieldAlert className="h-3.5 w-3.5" /> Unsafe attachment</span>}
          {problem && <DeliveryBadge status={problem} />}
          {email.forwardStatus === "failed" && <span className="font-semibold text-status-error">Forwarding failed</span>}
        </span>
      </Link>
    </li>
  )
}
