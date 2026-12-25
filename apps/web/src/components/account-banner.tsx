import { useState } from "react"
import { AlertTriangle, MailWarning } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useToast } from "@/components/ui/toast"
import { accountApi } from "@/lib/hooks"
import { errorMessage } from "@/lib/utils"
import type { User } from "@/lib/types"

/** Tells the user why sending is blocked, before they write an email that would be refused. */
export function AccountBanner({ user }: { user: User }) {
  const { toast } = useToast()
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle")

  async function resend() {
    setState("sending")
    try {
      await accountApi.resendVerification()
      setState("sent")
    } catch (err) {
      setState("idle")
      toast({ type: "error", title: errorMessage(err, "Couldn't send the verification email") })
    }
  }

  if (user.suspendedAt) {
    return (
      <div role="alert" className="flex flex-shrink-0 items-start gap-3 border-b border-status-error px-4 py-3 text-sm">
        <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-status-error" />
        <p className="text-foreground">
          <span className="font-semibold">Sending is suspended.</span> Several recipients marked your mail as spam. You still receive mail; ask the person who runs this server to lift the suspension.
        </p>
      </div>
    )
  }
  if (user.emailVerifiedAt) return null
  return (
    <div className="flex flex-shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-panel px-4 py-2.5 text-sm">
      <MailWarning className="h-4 w-4 flex-shrink-0 text-status-pending" />
      <p className="min-w-0 flex-1 text-foreground">
        {state === "sent"
          ? `Verification email sent to ${user.email}. Check your spam folder too.`
          : `Verify ${user.email} to add domains and send email.`}
      </p>
      {state !== "sent" && (
        <Button size="sm" variant="outline" onClick={resend} disabled={state === "sending"}>
          {state === "sending" ? "Sending..." : "Resend email"}
        </Button>
      )}
    </div>
  )
}
