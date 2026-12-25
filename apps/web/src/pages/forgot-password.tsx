import { useState } from "react"
import { Link } from "react-router-dom"
import { AuthHeading } from "@/components/ui/auth-parts"
import { Button } from "@/components/ui/button"
import { FormField } from "@/components/ui/form-field"
import { Input } from "@/components/ui/input"
import { api } from "@/lib/api"
import { errorMessage, isValidEmail } from "@/lib/utils"

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle")

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (!isValidEmail(email.trim())) return setError("Enter your email address")
    setError(null)
    setState("sending")
    try {
      await api.post("/auth/forgot-password", { email: email.trim() })
      setState("sent")
    } catch (err) {
      // The API answers the same whether or not the account exists, so an error
      // here is a real one (rate limit, network) and safe to show.
      setError(errorMessage(err, "Couldn't send the reset link"))
      setState("idle")
    }
  }

  return (
    <>
      {state === "sent" ? (
        <AuthHeading title="Check your email">
          If <strong className="break-all text-foreground">{email.trim()}</strong> has an account here, a reset link is on its way. Look in spam too.
        </AuthHeading>
      ) : (
        <>
          <AuthHeading title="Reset your password">We'll email you a link to choose a new one.</AuthHeading>
          <form className="space-y-5" onSubmit={handleSubmit}>
            <FormField label="Email" htmlFor="email" error={error}>
              <Input id="email" type="email" autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
            </FormField>
            <Button type="submit" className="w-full" disabled={state === "sending"}>{state === "sending" ? "Sending..." : "Send reset link"}</Button>
          </form>
        </>
      )}
      <p className="mt-6 text-sm"><Link to="/login" className="link">Back to sign in</Link></p>
    </>
  )
}
