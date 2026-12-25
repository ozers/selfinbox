import { Link } from "react-router-dom"
import { Check } from "lucide-react"
import { EnvelopeArt } from "@/components/brand"
import { Button, buttonClass } from "@/components/ui/button"
import { useDemoLinks } from "@/lib/hooks"
import type { Domain } from "@/lib/types"
import { cn } from "@/lib/utils"

/** Stands in for an inbox that never had mail: what's left to do before some arrives. */
export function Welcome({ domains, onCompose }: { domains: Domain[]; onCompose: () => void }) {
  const { domainsPath, setupPath } = useDemoLinks()
  const pending = domains.find((d) => d.status !== "active")
  const active = domains.find((d) => d.status === "active")
  const withAddress = domains.find((d) => d.addresses.length > 0)
  const first = domains[0]

  const steps = [
    { label: "Add your domain", detail: "One you own and can edit the DNS of.", done: domains.length > 0, action: { label: "Add domain", to: setupPath } },
    {
      label: "Create an address",
      detail: "Such as hello@ your domain, or a catch-all for everything.",
      done: withAddress !== undefined,
      action: first && { label: "Create address", to: `${domainsPath}/${first.id}` },
    },
    {
      label: "Publish the DNS records",
      detail: pending ? `${pending.dnsRecords.filter((r) => r.verified).length} of ${pending.dnsRecords.length} found for ${pending.domain}. ${pending.status === "failed" ? "Automatic checks have stopped; check again from the domain page." : "We keep checking."}` : "They route mail here and prove you own the domain.",
      done: active !== undefined,
      action: pending && { label: "See records", to: `${domainsPath}/${pending.id}` },
    },
  ]
  const next = steps.findIndex((s) => !s.done)
  const ready = next === -1

  return (
    <div className="grid min-h-full lg:grid-cols-2">
      <div className="flex flex-col justify-center px-6 py-10 sm:px-12">
        <h1 className="display max-w-md text-4xl">{ready ? "Ready for your first email" : "Let's get mail flowing"}</h1>
        {ready ? (
          <>
            <p className="mt-4 max-w-md leading-relaxed text-muted-foreground">
              Send something to <strong className="text-foreground">{withAddress!.addresses.map((a) => (a.isCatchall ? `anything@${withAddress!.domain}` : a.address))[0]}</strong> from another account. It shows up here within a minute.
            </p>
            <div className="mt-6"><Button variant="signal" onClick={onCompose}>Write an email</Button></div>
          </>
        ) : (
          <ol className="mt-8 max-w-md space-y-6">
            {steps.map((step, i) => (
              <li key={step.label} className="flex gap-4">
                <span className={cn("flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-sm font-bold", step.done ? "bg-primary text-primary-foreground" : i === next ? "bg-signal text-signal-foreground" : "bg-muted text-muted-foreground")}>
                  {step.done ? <Check className="h-4 w-4" aria-label="Done" /> : i + 1}
                </span>
                <div className={cn("min-w-0 pt-0.5", !step.done && i !== next && "text-muted-foreground")}>
                  <p className="font-semibold">{step.label}</p>
                  {!step.done && <p className="mt-0.5 text-sm text-muted-foreground">{step.detail}</p>}
                  {i === next && step.action && <Link to={step.action.to} className={buttonClass({ size: "sm", className: "mt-3" })}>{step.action.label}</Link>}
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
      <div className="hidden items-center overflow-hidden bg-signal lg:flex"><EnvelopeArt className="w-full translate-x-8 scale-110" /></div>
    </div>
  )
}
