import { useState } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { KeyRound, Pause, Pencil, Play, Plus, RefreshCw, Trash2 } from "lucide-react"
import { AddressForm, type AddressValues } from "@/components/address-form"
import { DnsRecordList } from "@/components/dns-record-list"
import { Badge } from "@/components/ui/badge"
import { Button, buttonClass } from "@/components/ui/button"
import { Dialog } from "@/components/ui/dialog"
import { PageError, PageHeader, PageLoader } from "@/components/ui/page-state"
import { Switch } from "@/components/ui/switch"
import { useToast } from "@/components/ui/toast"
import { domainApi, useDemoLinks, useDomain } from "@/lib/hooks"
import { cn, errorMessage } from "@/lib/utils"
import type { Domain, EmailAddress, SavedAddress } from "@/lib/types"

const iconButtonClass = "rounded-md p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"

export default function DomainDetailPage() {
  const { id } = useParams()
  const { domain, loading, error, refetch, setDomain } = useDomain(id)
  const { isDemo, domainsPath } = useDemoLinks()

  if (loading) return <PageLoader />
  if (!domain) return <PageError error={error} notFound="Domain not found." onRetry={refetch} backTo={domainsPath} backLabel="Back to Domains" />

  return (
    <>
      <PageHeader title={domain.domain} back={{ to: domainsPath, label: "Domains" }}>
        {domain.smtpAvailable && !isDemo && (
          <Link to={`${domainsPath}/${domain.id}/smtp`} className={buttonClass({ variant: "outline" })}><KeyRound className="h-4 w-4" /> SMTP credentials</Link>
        )}
      </PageHeader>
      <div className="space-y-12">
        <AddressSection domain={domain} readOnly={isDemo} onChange={refetch} />
        <DnsSection domain={domain} readOnly={isDemo} onChecked={setDomain} />
        {!isDemo && <DeleteDomainSection domain={domain} domainsPath={domainsPath} />}
      </div>
    </>
  )
}

function SectionHeader({ title, description, children }: { title: string; description?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="display text-xl">{title}</h2>
        {description && <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {children}
    </div>
  )
}

function dnsSummary(domain: Domain): string {
  const missing = domain.dnsRecords.filter((r) => !r.verified).length
  // The server gives up on a domain after 30 days.
  if (domain.status === "failed") {
    return missing === 0
      ? "All records are found, but Amazon SES hasn't confirmed the domain and automatic checks have stopped. Use \"Check now\" to try again."
      : `${missing} of ${domain.dnsRecords.length} still missing. Automatic checks have stopped, so add them at your DNS provider and then use "Check now".`
  }
  if (domain.status !== "active") {
    return missing === 0
      ? "All records are found. Amazon SES is still confirming the domain."
      : `${missing} of ${domain.dnsRecords.length} still missing. Add them at your DNS provider; we check on our own and switch the domain on when they're found.`
  }
  if (missing === 0) return "Everything is in place. This domain sends and receives."
  return `${missing} ${missing === 1 ? "record is" : "records are"} missing. Mail may stop arriving or land in spam until ${missing === 1 ? "it's" : "they're"} back.`
}

function DnsSection({ domain, readOnly, onChecked }: { domain: Domain; readOnly: boolean; onChecked: (domain: Domain) => void }) {
  const { toast } = useToast()
  const [checking, setChecking] = useState(false)

  async function recheck() {
    setChecking(true)
    try {
      const updated = await domainApi.verify(domain.id)
      onChecked(updated)
      const stillMissing = updated.dnsRecords.filter((r) => !r.verified).length
      if (stillMissing > 0) {
        toast({ type: "info", title: `${stillMissing} of ${updated.dnsRecords.length} records not found yet`, description: "DNS changes can take a while to spread." })
      } else if (updated.status !== "active") {
        toast({ type: "info", title: "All records found", description: `Amazon SES is still confirming the domain. ${updated.status === "failed" ? "Check again in a few minutes." : "We'll keep checking."}` })
      } else {
        toast({ type: "success", title: "All records verified" })
      }
    } catch (err) {
      toast({ type: "error", title: errorMessage(err, "Failed to check DNS records") })
    } finally {
      setChecking(false)
    }
  }

  return (
    <section>
      <SectionHeader title="DNS records" description={dnsSummary(domain)}>
        {!readOnly && (
          <Button variant="outline" size="sm" onClick={recheck} disabled={checking}>
            <RefreshCw className={cn("h-3.5 w-3.5", checking && "animate-spin")} /> {checking ? "Checking..." : "Check now"}
          </Button>
        )}
      </SectionHeader>
      <DnsRecordList records={domain.dnsRecords} />
    </section>
  )
}

function AddressSection({ domain, readOnly, onChange }: { domain: Domain; readOnly: boolean; onChange: () => void }) {
  const { toast } = useToast()
  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<EmailAddress | null>(null)
  const [busy, setBusy] = useState(false)
  const catchall = domain.addresses.find((a) => a.isCatchall)

  // Wraps every one-click action: report the outcome, then reload the domain.
  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true)
    try {
      await action()
      toast({ type: "success", title: success })
      onChange()
    } catch (err) {
      toast({ type: "error", title: errorMessage(err, "Something went wrong") })
    } finally {
      setBusy(false)
    }
  }

  function reportSaved(saved: SavedAddress, title: string) {
    if (saved.confirmationSent === false) {
      toast({ type: "warning", title, description: `But the confirmation email to ${saved.forwardingTo} couldn't be sent. Use "Resend" to try again.` })
    } else {
      toast({ type: "success", title, description: saved.confirmationSent ? `Confirmation link sent to ${saved.forwardingTo}.` : undefined })
    }
    setAdding(false)
    setEditingId(null)
    onChange()
  }

  const create = async (values: AddressValues) => reportSaved(await domainApi.createAddress(domain.id, values), "Address created")
  const update = (addressId: string) => async ({ displayName, forwardingTo }: AddressValues) =>
    reportSaved(await domainApi.updateAddress(domain.id, addressId, { displayName, forwardingTo }), "Address saved")

  return (
    <section>
      <SectionHeader title="Addresses">
        {!readOnly && !adding && <Button size="sm" onClick={() => setAdding(true)}><Plus className="h-3.5 w-3.5" /> Add address</Button>}
      </SectionHeader>

      {adding && (
        <div className="mb-4 rounded-md bg-panel p-5">
          <AddressForm domain={domain.domain} submitLabel="Create address" onSubmit={create} onCancel={() => setAdding(false)} />
        </div>
      )}

      {domain.addresses.length === 0 && !adding && (
        <p className="border-t border-border py-6 text-sm text-muted-foreground">
          No addresses yet. Mail to this domain is dropped until you add one or turn on catch-all.
        </p>
      )}

      <ul className="divide-y divide-border border-y border-border empty:hidden">
        {domain.addresses.map((address) => (
          <li key={address.id} className="py-3.5">
            {editingId === address.id ? (
              <AddressForm
                editing
                domain={domain.domain}
                initial={{ displayName: address.displayName ?? "", forwardingTo: address.forwardingTo ?? "" }}
                submitLabel="Save"
                onSubmit={update(address.id)}
                onCancel={() => setEditingId(null)}
              />
            ) : (
              <AddressRow
                address={address}
                readOnly={readOnly}
                busy={busy}
                onEdit={() => setEditingId(address.id)}
                onDelete={() => setDeleting(address)}
                onToggle={() =>
                  run(
                    () => domainApi.updateAddress(domain.id, address.id, { isActive: !address.isActive }),
                    address.isActive ? "Address paused" : "Address resumed",
                  )
                }
                onResend={() => run(() => domainApi.resendConfirmation(domain.id, address.id), `Confirmation link sent to ${address.forwardingTo}`)}
              />
            )}
          </li>
        ))}
      </ul>

      {!readOnly && (
        <div className="flex items-center justify-between gap-4 py-4">
          <div>
            <h3 className="text-sm font-semibold">Catch-all</h3>
            <p className="mt-0.5 text-sm text-muted-foreground">Receive mail sent to any address at {domain.domain}, even ones you haven't created.</p>
          </div>
          <Switch
            checked={!!catchall}
            disabled={busy}
            aria-label="Catch-all"
            onChange={() => {
              if (catchall) setDeleting(catchall)
              else void run(() => domainApi.createAddress(domain.id, { isCatchall: true }), "Catch-all enabled")
            }}
          />
        </div>
      )}

      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={deleting?.isCatchall ? "Turn off catch-all?" : `Delete ${deleting?.address}?`}
        description={
          deleting?.isCatchall
            ? "Mail to addresses you haven't created will be dropped. Mail you've already received stays."
            : "New mail to this address will no longer reach it. Mail you've already received stays."
        }
        confirmLabel={deleting?.isCatchall ? "Turn off" : "Delete"}
        confirmVariant="destructive"
        onConfirm={() => {
          const target = deleting!
          setDeleting(null)
          void run(() => domainApi.deleteAddress(domain.id, target.id), target.isCatchall ? "Catch-all disabled" : "Address deleted")
        }}
      />
    </section>
  )
}

interface AddressRowProps {
  address: EmailAddress
  readOnly: boolean
  busy: boolean
  onEdit: () => void
  onDelete: () => void
  onToggle: () => void
  onResend: () => void
}

function AddressRow({ address, readOnly, busy, onEdit, onDelete, onToggle, onResend }: AddressRowProps) {
  const awaitingConfirmation = address.forwardingTo && !address.forwardingVerifiedAt
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="break-words text-[15px]">
          <span className="break-all font-semibold">{address.isCatchall ? "Catch-all" : address.address}</span>
          {address.displayName && <span className="text-muted-foreground"> as {address.displayName}</span>}
        </p>
        {address.forwardingTo && (
          <p className="mt-0.5 break-words text-sm text-muted-foreground">
            {awaitingConfirmation ? `Waiting for ${address.forwardingTo} to confirm forwarding` : `Forwards to ${address.forwardingTo}`}
            {awaitingConfirmation && !readOnly && (
              <button type="button" onClick={onResend} disabled={busy} className="ml-2 link text-foreground">Resend</button>
            )}
          </p>
        )}
        {!address.isActive && <p className="mt-0.5 text-sm text-muted-foreground">Still receives mail, but can't send or forward.</p>}
      </div>
      <div className="flex flex-shrink-0 items-center gap-1">
        {!address.isActive && <Badge variant="warning" className="mr-1">Paused</Badge>}
        {!readOnly && (
          <>
            <button type="button" onClick={onToggle} disabled={busy} className={iconButtonClass} aria-label={`${address.isActive ? "Pause" : "Resume"} ${address.address}`}>
              {address.isActive ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-4 w-4" />}
            </button>
            <button type="button" onClick={onEdit} className={iconButtonClass} aria-label={`Edit ${address.address}`}>
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={onDelete} className={`${iconButtonClass} hover:text-status-error`} aria-label={`Delete ${address.address}`}>
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>
    </div>
  )
}

function DeleteDomainSection({ domain, domainsPath }: { domain: Domain; domainsPath: string }) {
  const { toast } = useToast()
  const navigate = useNavigate()
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)

  async function handleDelete() {
    setDeleting(true)
    try {
      await domainApi.remove(domain.id)
      toast({ type: "success", title: "Domain deleted", description: `${domain.domain} has been removed.` })
      navigate(domainsPath)
    } catch (err) {
      toast({ type: "error", title: errorMessage(err, "Failed to delete domain") })
      setDeleting(false)
      setConfirming(false)
    }
  }

  return (
    <section className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-8">
      <div>
        <h2 className="display text-xl">Delete this domain</h2>
        <p className="mt-1.5 text-sm text-muted-foreground">Removes its addresses and every email sent or received on them.</p>
      </div>
      <Button variant="destructive" onClick={() => setConfirming(true)}>Delete domain</Button>
      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title={`Delete ${domain.domain}?`}
        description="All of its addresses, emails and attachments will be permanently deleted, and mail to this domain will stop arriving. This can't be undone."
        confirmLabel="Delete everything"
        confirmVariant="destructive"
        onConfirm={handleDelete}
        loading={deleting}
      />
    </section>
  )
}
