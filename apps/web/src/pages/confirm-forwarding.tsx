import { useState } from "react"
import { useSearchParams } from "react-router-dom"
import { AuthHeading } from "@/components/ui/auth-parts"
import { Button } from "@/components/ui/button"
import { api } from "@/lib/api"
import { errorMessage } from "@/lib/utils"

type State = { step: "ask" } | { step: "confirming" } | { step: "done"; address: string } | { step: "failed"; message: string }

// Asks for a click instead of confirming on load: mail scanners open every link
// in a message, and must not be able to consent for the recipient.
export default function ConfirmForwardingPage() {
  const [params] = useSearchParams()
  const token = params.get("token")
  const [state, setState] = useState<State>(token ? { step: "ask" } : { step: "failed", message: "This link is incomplete." })

  async function confirm() {
    setState({ step: "confirming" })
    try {
      const { address } = await api.post<{ address: string }>("/domains/forwarding/confirm", { token })
      setState({ step: "done", address })
    } catch (err) {
      setState({ step: "failed", message: errorMessage(err, "Something went wrong") })
    }
  }

  if (state.step === "done") {
    return (
      <AuthHeading title="Forwarding is on">
        Mail sent to <strong className="break-all text-foreground">{state.address.startsWith("*@") ? `any address at ${state.address.slice(2)}` : state.address}</strong> now reaches you too. You can close this page.
      </AuthHeading>
    )
  }
  if (state.step === "failed") {
    return <AuthHeading title="Forwarding isn't confirmed">{state.message} Ask the sender for a new link.</AuthHeading>
  }
  return (
    <>
      <AuthHeading title="Receive forwarded mail?">
        Someone wants to forward their mail to your address. Confirm only if you expected this. If you didn't, close the page and nothing is forwarded.
      </AuthHeading>
      <Button onClick={confirm} disabled={state.step === "confirming"}>{state.step === "confirming" ? "Confirming..." : "Confirm forwarding"}</Button>
    </>
  )
}
