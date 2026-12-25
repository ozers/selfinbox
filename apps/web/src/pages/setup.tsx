import { useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { AlertTriangle, ArrowRight, Check, Loader2, RefreshCw, Zap } from "lucide-react"
import { Brand } from "@/components/brand"
import { SplitLayout } from "@/components/layouts/auth-layout"
import { AddressForm, type AddressValues } from "@/components/address-form"
import { DnsRecordList } from "@/components/dns-record-list"
import { Button, buttonClass } from "@/components/ui/button"
import { FormField } from "@/components/ui/form-field"
import { Input } from "@/components/ui/input"
import { PageError, PageLoader } from "@/components/ui/page-state"
import { useToast } from "@/components/ui/toast"
import { domainApi, useDomain } from "@/lib/hooks"
import { cn, errorMessage } from "@/lib/utils"
import type { Domain, SavedAddress } from "@/lib/types"

const STEPS = ["Domain", "DNS records", "Address"]
const MAIL_PROVIDERS = new Set(["gmail.com", "outlook.com", "yahoo.com", "hotmail.com", "icloud.com"])
const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/

// The domain and step live in the URL, so a reload or the back button continues
// where the user was instead of asking for a domain that already exists.
export default function SetupPage() {
  const [params, setParams] = useSearchParams()
  const domainId = params.get("domain") ?? undefined
  const { domain, loading, error, refetch, setDomain } = useDomain(domainId)
  const [created, setCreated] = useState<SavedAddress | null>(null)
  const onAddressStep = params.get("step") === "address"
  const step = !domainId ? 0 : onAddressStep ? 2 : 1

  function renderStep() {
    if (!domainId) return <DomainStep onCreated={(d) => setParams({ domain: d.id })} />
    if (loading) return <PageLoader />
    if (!domain) return <PageError error={error} notFound="Domain not found." onRetry={refetch} backTo="/domains" backLabel="Back to Domains" />
    if (created) return <DoneStep domain={domain} address={created} />
    if (onAddressStep) return <AddressStep domain={domain} onCreated={setCreated} onBack={() => setParams({ domain: domain.id })} />
    return <DnsStep domain={domain} onChecked={setDomain} onContinue={() => setParams({ domain: domain.id, step: "address" })} />
  }

  return (
    <SplitLayout side={<Steps current={created ? STEPS.length : step} />}>
      <div className="w-full max-w-2xl">{renderStep()}</div>
    </SplitLayout>
  )
}

function Steps({ current }: { current: number }) {
  return (
    <div className="flex h-full flex-col p-5 lg:p-10">
      <div className="flex items-center justify-between gap-3">
        <Link to="/inbox"><Brand /></Link>
        <Link to="/domains" className="text-sm font-semibold underline underline-offset-4">Finish later</Link>
      </div>
      <ol className="mt-5 flex gap-5 lg:my-auto lg:flex-col lg:gap-6">
        {STEPS.map((label, i) => (
          <li key={label} aria-current={i === current ? "step" : undefined} className={cn("flex items-center gap-2 lg:gap-4", i > current && "opacity-60")}>
            <span className={cn("flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full border-2 border-signal-foreground text-sm font-bold lg:h-10 lg:w-10 lg:text-base", i <= current && "bg-signal-foreground text-signal")}>
              {i < current ? <Check className="h-4 w-4" aria-label="Done" /> : i + 1}
            </span>
            <span className={cn("text-sm font-semibold lg:text-2xl lg:font-bold", i !== current && "max-sm:sr-only")}>{label}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

function StepTitle({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-6">
      <h1 className="display text-3xl">{title}</h1>
      <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">{children}</p>
    </div>
  )
}

function DomainStep({ onCreated }: { onCreated: (domain: Domain) => void }) {
  const [value, setValue] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    // People paste URLs; take the host out of them instead of complaining.
    const domain = value.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "")
    if (!DOMAIN_RE.test(domain)) return setError("Enter a domain like yourdomain.com.")
    if (MAIL_PROVIDERS.has(domain)) return setError("Use a domain you own. This one belongs to an email provider.")

    setSaving(true)
    try {
      onCreated(await domainApi.create(domain))
    } catch (err) {
      setError(errorMessage(err, "Couldn't add this domain"))
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <StepTitle title="What's your domain?">You need access to its DNS settings.</StepTitle>
      <FormField label="Domain" htmlFor="domain" error={error}>
        <Input
          id="domain"
          autoFocus
          placeholder="yourdomain.com"
          className="font-mono"
          value={value}
          onChange={(e) => {
            setValue(e.target.value)
            setError(null)
          }}
        />
      </FormField>
      <p className="mt-4 flex items-start gap-2.5 rounded-md bg-panel p-4 text-sm leading-relaxed">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-status-pending" />
        If this domain already receives mail somewhere else, such as Google Workspace, that mail will come here once you change its MX record. Use a subdomain to keep both.
      </p>
      <div className="mt-6 flex justify-end">
        <Button type="submit" disabled={saving}>{saving ? "Adding..." : <>Continue <ArrowRight className="h-4 w-4" /></>}</Button>
      </div>
    </form>
  )
}

function DnsStep({ domain, onChecked, onContinue }: { domain: Domain; onChecked: (domain: Domain) => void; onContinue: () => void }) {
  const { toast } = useToast()
  const [busy, setBusy] = useState<"checking" | "cloudflare" | null>(null)
  const verified = domain.dnsRecords.filter((r) => r.verified).length

  async function check() {
    setBusy("checking")
    try {
      onChecked(await domainApi.verify(domain.id))
    } catch (err) {
      toast({ type: "error", title: errorMessage(err, "Couldn't check the records") })
    } finally {
      setBusy(null)
    }
  }

  async function setupCloudflare() {
    setBusy("cloudflare")
    try {
      const { created, skipped, failed } = await domainApi.setupCloudflare(domain.id)
      const summary = `${created} added, ${skipped} already there`
      if (failed.length > 0) {
        toast({ type: "warning", title: "Some records need you", description: `${summary}. Add these yourself: ${failed.join(", ")}` })
      } else {
        toast({ type: "success", title: "Records added to Cloudflare", description: `${summary}.` })
      }
    } catch (err) {
      toast({ type: "error", title: errorMessage(err, "Couldn't set up Cloudflare") })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div>
      <StepTitle title="Add these DNS records">
        Create each record at the DNS provider for <span className="font-mono text-foreground">{domain.domain}</span>. Keep any records you already have, but only one SPF record can exist.
      </StepTitle>

      {domain.cloudflareAvailable && (
        <div className="mb-4 flex flex-col gap-3 rounded-md bg-panel p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">On Cloudflare? Add all records with the API token configured on this server.</p>
          <Button size="sm" onClick={setupCloudflare} disabled={busy !== null} className="flex-shrink-0">
            {busy === "cloudflare" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />} Add to Cloudflare
          </Button>
        </div>
      )}

      <DnsRecordList records={domain.dnsRecords} />

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {domain.status === "active" ? "Domain verified." : `${verified} of ${domain.dnsRecords.length} found.`}
        </p>
        <Button variant="outline" size="sm" onClick={check} disabled={busy !== null}>
          <RefreshCw className={cn("h-3.5 w-3.5", busy === "checking" && "animate-spin")} />
          {busy === "checking" ? "Checking..." : "Check now"}
        </Button>
      </div>

      <div className="mt-6 flex flex-col gap-3 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {domain.status === "active"
            ? "Everything is in place."
            : domain.status === "failed"
            ? "Automatic checks have stopped for this domain. Once the records are in place, use \"Check now\" to activate it."
            : "DNS changes can take up to 48 hours. You can continue now: we keep checking and activate the domain automatically."}
        </p>
        <Button onClick={onContinue} className="flex-shrink-0">Continue <ArrowRight className="h-4 w-4" /></Button>
      </div>
    </div>
  )
}

function AddressStep({ domain, onCreated, onBack }: { domain: Domain; onCreated: (address: SavedAddress) => void; onBack: () => void }) {
  const create = async (values: AddressValues) => onCreated(await domainApi.createAddress(domain.id, values))
  return (
    <div>
      <StepTitle title="Create your first address">You can add more later, or a catch-all for every address on the domain.</StepTitle>
      <AddressForm domain={domain.domain} submitLabel="Create address" onSubmit={create} onCancel={onBack} cancelLabel="Back" />
    </div>
  )
}

function DoneStep({ domain, address }: { domain: Domain; address: SavedAddress }) {
  const active = domain.status === "active"
  return (
    <div>
      <StepTitle title={`${address.address} is set up`}>
        {active ? "It can send and receive mail now."
          : domain.status === "failed" ? "It starts working once the domain is verified. Automatic checks have stopped, so use \"Check now\" on the domain page."
          : "It starts working as soon as your DNS records are found. We keep checking, and the domain page shows the progress."}
      </StepTitle>
      {address.confirmationSent && <p className="mb-6 text-[15px]">We sent a confirmation link to {address.forwardingTo}. Forwarding starts once it's opened.</p>}
      {address.confirmationSent === false && <p className="mb-6 text-[15px]">We couldn't email {address.forwardingTo} yet. Use "Resend" on the domain page to try again.</p>}
      <div className="flex flex-wrap gap-2">
        <Link to="/inbox" className={buttonClass({ variant: active ? "default" : "outline" })}>Go to inbox</Link>
        <Link to={`/domains/${domain.id}`} className={buttonClass({ variant: active ? "outline" : "default" })}>View domain</Link>
      </div>
    </div>
  )
}
