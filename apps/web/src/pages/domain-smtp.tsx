import { useState } from "react"
import { useParams } from "react-router-dom"
import { Check, Copy } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog } from "@/components/ui/dialog"
import { PageError, PageHeader, PageLoader } from "@/components/ui/page-state"
import { useToast } from "@/components/ui/toast"
import { domainApi, useDomain, useSmtpCredentials } from "@/lib/hooks"
import type { SmtpCredentials } from "@/lib/types"
import { useCopy } from "@/lib/use-copy"
import { errorMessage } from "@/lib/utils"

const guides = ({ host, port, username, encryption }: SmtpCredentials) => [
  {
    title: "Gmail",
    steps: [
      "Open Settings, then Accounts and Import.",
      'Under "Send mail as", choose "Add another email address" and enter your name and address.',
      `SMTP server ${host}, port ${port}, username ${username}, with the password from this page.`,
      `Choose ${encryption}, add the account, and open the confirmation link Gmail sends.`,
    ],
  },
  {
    title: "Apple Mail",
    steps: [
      "Open Mail, then Settings, Accounts, and pick your account.",
      "Under Server Settings, find the outgoing mail server.",
      `Host name ${host}, port ${port}, user name ${username}, with the password from this page.`,
      `Turn on ${encryption} and save.`,
    ],
  },
  {
    title: "Thunderbird",
    steps: [
      "Open Account Settings, then Outgoing Server (SMTP), and choose Add.",
      `Server ${host}, port ${port}, connection security ${encryption}.`,
      `Authentication "Normal password", user name ${username}.`,
      "Set it as the outgoing server of your account.",
    ],
  },
]

export default function DomainSmtpPage() {
  const { id } = useParams()
  const { toast } = useToast()
  const { domain } = useDomain(id)
  const { credentials, loading, error, refetch } = useSmtpCredentials(id)
  const { copy, copiedField } = useCopy()
  const [confirming, setConfirming] = useState(false)
  const [generating, setGenerating] = useState(false)
  // Sent once, when generated, and never stored: leaving the page forgets it.
  const [password, setPassword] = useState<string | null>(null)

  async function generate() {
    setGenerating(true)
    try {
      setPassword((await domainApi.regenerateSmtp(id!)).password)
      refetch()
    } catch (err) {
      toast({ type: "error", title: errorMessage(err, "Couldn't generate a password") })
    } finally {
      setGenerating(false)
      setConfirming(false)
    }
  }

  if (loading) return <PageLoader />
  if (!credentials) {
    return <PageError error={error} notFound="SMTP isn't available on this server" onRetry={refetch} backTo={`/domains/${id}`} backLabel="Back to the domain" />
  }

  const fields = [
    ["Server", credentials.host],
    ["Port", String(credentials.port)],
    ["Username", credentials.username],
    ["Encryption", credentials.encryption],
    ...(password ? [["Password", password]] : []),
  ]

  return (
    <>
      <PageHeader title="SMTP credentials" back={{ to: `/domains/${id}`, label: domain?.domain ?? "Domain" }}>
        <Button variant={credentials.hasPassword ? "outline" : "default"} onClick={() => (credentials.hasPassword ? setConfirming(true) : void generate())} disabled={generating}>
          {credentials.hasPassword ? "New password" : "Generate password"}
        </Button>
      </PageHeader>

      <dl className="divide-y divide-border border-y border-border">
        {fields.map(([label, value]) => (
          <div key={label} className="flex items-center gap-4 py-2">
            <dt className="w-24 flex-shrink-0 text-sm text-muted-foreground">{label}</dt>
            <dd className="min-w-0 flex-1 break-all font-mono text-sm">{value}</dd>
            <Button variant="ghost" size="icon" onClick={() => void copy(value, { field: label })} aria-label={`Copy ${label.toLowerCase()}`}>
              {copiedField === label ? <Check className="h-4 w-4 text-status-active" /> : <Copy className="h-4 w-4" />}
            </Button>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-sm text-muted-foreground">
        {password ? "Copy the password now. It won't be shown again." : credentials.hasPassword ? "The password was shown when it was made. Generate a new one if you've lost it." : "Generate a password to start using SMTP."}
      </p>

      <h2 className="display mt-12 text-xl">Set up your mail app</h2>
      <div className="mt-4 divide-y divide-border border-y border-border">
        {guides(credentials).map((guide) => (
          <details key={guide.title} className="py-4">
            <summary className="font-semibold">{guide.title}</summary>
            <ol className="mt-3 list-decimal space-y-2 pl-9 text-sm leading-relaxed text-muted-foreground">
              {guide.steps.map((step) => <li key={step}>{step}</li>)}
            </ol>
          </details>
        ))}
      </div>

      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Make a new password?"
        description="The current one stops working at once, in every app that uses it."
        confirmLabel="Make new password"
        confirmVariant="destructive"
        onConfirm={generate}
        loading={generating}
      />
    </>
  )
}
