import { useEffect, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { ArrowLeft, ChevronDown, ChevronUp, Forward, MailOpen, Reply, ReplyAll, ShieldAlert, ShieldCheck, Trash2, type LucideIcon } from "lucide-react"
import { AttachmentList } from "@/components/mail/attachment-list"
import { DeliveryPanel } from "@/components/mail/delivery-badge"
import { EmailBody } from "@/components/mail/email-body"
import { RespondForm, replyAllCc, type RespondMode } from "@/components/mail/respond-form"
import { Badge } from "@/components/ui/badge"
import { Button, buttonClass } from "@/components/ui/button"
import { PageError, PageLoader } from "@/components/ui/page-state"
import { useEmail, useMailActions, type EmailChanges } from "@/lib/hooks"
import { useShortcuts } from "@/lib/shortcuts"
import type { AuthResults, Domain, Email } from "@/lib/types"
import { domainOf } from "@/lib/utils"

interface ReadingPaneProps {
  emailId: string
  domains: Domain[]
  listPath: string
  onPrevious?: () => void
  onNext?: () => void
  onUpdate: (ids: string[], changes: EmailChanges) => void
  onDelete: (ids: string[]) => void
}

export function ReadingPane({ emailId, domains, listPath, onPrevious, onNext, onUpdate, onDelete }: ReadingPaneProps) {
  const { email, loading, error, refetch } = useEmail(emailId)
  const actions = useMailActions()
  const [respondMode, setRespondMode] = useState<RespondMode | null>(null)

  // Opening an email reads it, once: "Mark as unread" must not be undone by the
  // effect running again.
  const marked = useRef(false)
  useEffect(() => {
    if (!email || marked.current) return
    marked.current = true
    if (!email.isRead) actions.update([email.id], { isRead: true }).catch(() => {})
  }, [email, actions])

  const inbound = email?.direction === "inbound"
  const ownAddresses = new Set(domains.flatMap((d) => d.addresses.map((a) => a.address)))
  const canReplyAll = email !== null && replyAllCc(email, ownAddresses).length > 0
  const markUnread = () => email && inbound && onUpdate([email.id], { isRead: false })
  const toggleSpam = () => email && inbound && onUpdate([email.id], { isSpam: !email.isSpam })
  const remove = () => email && onDelete([email.id])

  useShortcuts({
    r: () => setRespondMode("reply"),
    a: () => setRespondMode(canReplyAll ? "reply-all" : "reply"),
    f: () => setRespondMode("forward"),
    u: markUnread,
    "!": toggleSpam,
    "#": remove,
  })

  if (loading) return <PageLoader />
  if (!email) return <PageError error={error} notFound="This email isn't here" onRetry={refetch} backTo={listPath} backLabel="Back to the list" />

  const domain = domains.find((d) => d.domain === domainOf(email.address))

  return (
    <article>
      <div role="toolbar" aria-label="Email actions" className="sticky top-0 z-10 flex h-[4.25rem] items-center gap-1 border-b border-border bg-background px-2 sm:px-6">
        <Link to={listPath} aria-label="Back to the list" className={buttonClass({ variant: "ghost", size: "icon", className: "lg:hidden" })}><ArrowLeft className="h-5 w-5" /></Link>
        <Button size="sm" onClick={() => setRespondMode("reply")}><Reply className="h-4 w-4" /> Reply</Button>
        {canReplyAll && <Action icon={ReplyAll} label="Reply all" onClick={() => setRespondMode("reply-all")} />}
        <Action icon={Forward} label="Forward" onClick={() => setRespondMode("forward")} />
        <span className="flex-1" />
        {inbound && <Action icon={MailOpen} label="Mark as unread" onClick={markUnread} />}
        {inbound && <Action icon={email.isSpam ? ShieldCheck : ShieldAlert} label={email.isSpam ? "Not spam" : "Move to spam"} onClick={toggleSpam} />}
        <Action icon={Trash2} label="Delete" onClick={remove} />
        <span className="ml-2 hidden border-l border-border pl-2 sm:flex">
          <Action icon={ChevronUp} label="Previous email" onClick={onPrevious} />
          <Action icon={ChevronDown} label="Next email" onClick={onNext} />
        </span>
      </div>

      <div className="max-w-3xl space-y-6 px-4 py-6 sm:px-8 sm:py-8">
        <EmailHeader email={email} />

        {email.isSpam && (
          <Warning title="This email is in spam.">Don't open its links or attachments unless you know the sender.</Warning>
        )}
        {email.hasQuarantined && (
          <Warning title="It has an unsafe attachment.">A file was flagged as a program, a virus, or something other than what it claims to be.</Warning>
        )}
        <DeliveryPanel email={email} trackingOff={domain?.deliveryTracking === false} />

        <EmailBody email={email} />
        <AttachmentList attachments={email.attachments} emailId={email.id} />

        {respondMode && (
          <RespondForm key={respondMode} email={email} mode={respondMode} ownAddresses={ownAddresses} onDone={() => setRespondMode(null)} />
        )}
      </div>
    </article>
  )
}

function Action({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick?: () => void }) {
  return <Button variant="ghost" size="icon" onClick={onClick} disabled={!onClick} aria-label={label} title={label}><Icon className="h-4 w-4" /></Button>
}

function Warning({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-3 rounded-md border border-status-error px-4 py-3 text-sm">
      <ShieldAlert className="mt-0.5 h-4 w-4 flex-shrink-0 text-status-error" />
      <span><strong className="text-status-error">{title}</strong> {children}</span>
    </p>
  )
}

const CHECKS: Array<{ key: keyof AuthResults; label: string }> = [
  { key: "spf", label: "SPF" },
  { key: "dkim", label: "DKIM" },
  { key: "dmarc", label: "DMARC" },
  { key: "spam", label: "Spam scan" },
  { key: "virus", label: "Virus scan" },
]

function checkVariant(result: string): "success" | "destructive" | "outline" {
  if (result === "PASS") return "success"
  return result === "FAIL" ? "destructive" : "outline"
}

function EmailHeader({ email }: { email: Email }) {
  const recipients = email.to.join(", ") || email.deliveredTo || email.address
  const details: Array<[string, string | null]> = [
    ["Cc", email.cc.join(", ")],
    ["Reply to", email.replyTo !== email.from ? email.replyTo : null],
    ["Delivered to", email.deliveredTo],
    ["Message ID", email.messageId],
  ]
  return (
    <header>
      <h1 className="display break-words text-2xl sm:text-3xl">{email.subject}</h1>
      <div className="mt-5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
        {/* The address stays visible next to the name: names are trivial to fake. */}
        <p className="min-w-0 break-words">
          {email.fromName && <strong>{email.fromName} </strong>}
          <span className={email.fromName ? "text-muted-foreground" : "font-bold"}>{email.from}</span>
        </p>
        <time dateTime={email.createdAt} className="text-[13px] text-muted-foreground">
          {new Date(email.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
        </time>
      </div>
      <details className="group mt-1 text-sm text-muted-foreground">
        <summary className="flex w-fit max-w-full list-none items-center gap-1 hover:text-foreground [&::-webkit-details-marker]:hidden">
          <span className="truncate">To {recipients}{email.cc.length > 0 && ` and ${email.cc.length} in Cc`}</span>
          <ChevronDown className="h-4 w-4 flex-shrink-0 transition-transform group-open:rotate-180" aria-label="Details" />
        </summary>
        <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 rounded-md bg-panel p-4 text-[13px]">
          <dt>To</dt>
          <dd className="break-words text-foreground">{recipients}</dd>
          {details.map(([label, value]) => value && (
            <div key={label} className="contents">
              <dt>{label}</dt>
              <dd className="break-all text-foreground">{value}</dd>
            </div>
          ))}
          {email.authResults && (
            <>
              <dt>Checks</dt>
              <dd className="flex flex-wrap gap-1.5">
                {CHECKS.map(({ key, label }) => {
                  const result = email.authResults![key]
                  return result && <Badge key={key} variant={checkVariant(result)}>{label}: {result.toLowerCase().replaceAll("_", " ")}</Badge>
                })}
              </dd>
            </>
          )}
        </dl>
      </details>
    </header>
  )
}
