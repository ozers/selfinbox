import { Link } from "react-router-dom"
import { ChevronRight, Plus } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button, buttonClass } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { PageHeader, PageLoader } from "@/components/ui/page-state"
import { useDemoLinks, useDomains, useUsage } from "@/lib/hooks"
import type { Domain } from "@/lib/types"

export default function DomainsPage() {
  const { domains, loading, error, refetch } = useDomains()
  const { isDemo, setupPath, domainsPath } = useDemoLinks()

  if (loading) return <PageLoader />
  if (error && domains.length === 0) {
    return <EmptyState title="Your domains didn't load" description={error} action={<Button size="sm" onClick={refetch}>Try again</Button>} />
  }

  return (
    <>
      <PageHeader title="Domains">
        {!isDemo && <Link to={setupPath} className={buttonClass()}><Plus className="h-4 w-4" /> Add domain</Link>}
      </PageHeader>
      {domains.length === 0 ? (
        <EmptyState title="No domains yet" description="Add one you own to send and receive mail on it." action={<Link to={setupPath} className={buttonClass()}>Add domain</Link>} />
      ) : (
        <>
          <ul className="divide-y divide-border border-y border-border">
            {domains.map((domain) => <li key={domain.id}><DomainRow domain={domain} to={`${domainsPath}/${domain.id}`} /></li>)}
          </ul>
          <UsageSummary />
        </>
      )}
    </>
  )
}

function DomainRow({ domain, to }: { domain: Domain; to: string }) {
  const missing = domain.dnsRecords.filter((r) => !r.verified).length
  const count = domain.addresses.filter((a) => !a.isCatchall).length
  const facts = [
    `${count} address${count === 1 ? "" : "es"}`,
    domain.addresses.some((a) => a.isCatchall) && "catch-all on",
    missing > 0 && `${missing} DNS record${missing === 1 ? "" : "s"} missing`,
  ].filter(Boolean)
  return (
    <Link to={to} className="flex items-center gap-4 px-2 py-5 hover:bg-panel">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-lg font-bold">{domain.domain}</span>
        <span className="block text-sm text-muted-foreground">{facts.join(", ")}</span>
      </span>
      {domain.status === "failed" ? <Badge variant="destructive">Not verified</Badge>
        : domain.status !== "active" ? <Badge variant="warning">Waiting for DNS</Badge>
        : missing > 0 ? <Badge variant="destructive">Needs attention</Badge>
        : <Badge variant="success">Working</Badge>}
      <ChevronRight className="h-5 w-5 flex-shrink-0 text-muted-foreground" />
    </Link>
  )
}

function UsageSummary() {
  const { usage, loading } = useUsage()
  if (loading) return null
  return (
    <section className="mt-12">
      <h2 className="display text-xl">Last 30 days</h2>
      <div className="mt-5 grid gap-x-10 gap-y-8 sm:grid-cols-2">
        <DailyBars label="received" total={usage.emailsReceived} days={usage.receivedByDay} />
        <DailyBars label="sent" total={usage.emailsSent} days={usage.sentByDay} />
      </div>
    </section>
  )
}

// One bar per day, oldest first. Each chart has its own scale: the point is the
// rhythm, and the total carries the size.
function DailyBars({ label, total, days }: { label: string; total: number; days: number[] }) {
  const max = Math.max(1, ...days)
  const dayName = (index: number) => {
    const date = new Date()
    date.setDate(date.getDate() - (days.length - 1 - index))
    return date.toLocaleDateString(undefined, { month: "short", day: "numeric" })
  }
  return (
    <figure>
      <figcaption><span className="display text-3xl tabular-nums">{total.toLocaleString()}</span> <span className="text-muted-foreground">{label}</span></figcaption>
      <div role="img" aria-label={`Emails ${label} per day, at most ${Math.max(0, ...days)}`} className="mt-3 flex h-20 items-end gap-0.5 border-b border-foreground">
        {days.map((count, i) => (
          <span key={i} title={`${dayName(i)}: ${count}`} className="flex h-full flex-1 items-end">
            <span className="w-full rounded-t-sm bg-foreground" style={{ height: `${(count / max) * 100}%` }} />
          </span>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[13px] text-muted-foreground"><span>{days.length > 0 && dayName(0)}</span><span>Today</span></div>
    </figure>
  )
}
