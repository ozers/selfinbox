import { useEffect, useRef, useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { AuthHeading } from "@/components/ui/auth-parts"
import { Button, buttonClass } from "@/components/ui/button"
import { PageLoader } from "@/components/ui/page-state"
import { useToast } from "@/components/ui/toast"
import { api } from "@/lib/api"
import { useAuth } from "@/lib/auth"
import { accountApi } from "@/lib/hooks"
import { errorMessage } from "@/lib/utils"

export default function VerifyEmailPage() {
  const [params] = useSearchParams()
  const token = params.get("token")
  const { user, refreshUser } = useAuth()
  const { toast } = useToast()
  const [status, setStatus] = useState<"loading" | "success" | "error">(token ? "loading" : "error")
  const [resend, setResend] = useState<"idle" | "sending" | "sent">("idle")

  // Tokens are single-use, so StrictMode's second effect run would see a 400.
  const requested = useRef(false)
  useEffect(() => {
    if (!token || requested.current) return
    requested.current = true
    api.post("/auth/verify-email", { token })
      .then(() => {
        setStatus("success")
        void refreshUser()
      })
      .catch(() => setStatus("error"))
  }, [token, refreshUser])

  async function handleResend() {
    setResend("sending")
    try {
      await accountApi.resendVerification()
      setResend("sent")
    } catch (err) {
      toast({ type: "error", title: errorMessage(err, "Couldn't send the verification email") })
      setResend("idle")
    }
  }

  if (status === "loading") return <PageLoader />
  const next = <Link to={user ? "/inbox" : "/login"} className={buttonClass()}>{user ? "Go to your inbox" : "Sign in"}</Link>

  if (status === "success" || user?.emailVerifiedAt) {
    return (
      <>
        <AuthHeading title="Your email is verified">You can add domains and send mail now.</AuthHeading>
        {next}
      </>
    )
  }
  return (
    <>
      <AuthHeading title="That link doesn't work">
        {token ? "It has expired or was already used." : "Part of the link is missing."} {user ? "We can send you a new one." : "Sign in to get a new one."}
      </AuthHeading>
      {user ? (
        <Button onClick={handleResend} disabled={resend !== "idle"}>
          {resend === "sent" ? `Sent to ${user.email}` : resend === "sending" ? "Sending..." : "Send a new link"}
        </Button>
      ) : next}
    </>
  )
}
