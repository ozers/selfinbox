import { useState } from "react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { AuthHeading } from "@/components/ui/auth-parts"
import { Button, buttonClass } from "@/components/ui/button"
import { FormField } from "@/components/ui/form-field"
import { PasswordInput } from "@/components/ui/password-input"
import { PasswordStrength } from "@/components/ui/password-strength"
import { useToast } from "@/components/ui/toast"
import { api } from "@/lib/api"
import { errorMessage } from "@/lib/utils"

export default function ResetPasswordPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { toast } = useToast()
  const token = params.get("token")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  if (!token) {
    return (
      <>
        <AuthHeading title="This link is incomplete">Open the whole link from the email, or ask for a new one.</AuthHeading>
        <Link to="/forgot-password" className={buttonClass()}>Get a new link</Link>
      </>
    )
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (password.length < 8) return setError("Use at least 8 characters")
    setSaving(true)
    try {
      await api.post("/auth/reset-password", { token, newPassword: password })
      toast({ type: "success", title: "Password changed", description: "Sign in with the new one." })
      navigate("/login")
    } catch (err) {
      setError(errorMessage(err, "Couldn't change your password"))
      setSaving(false)
    }
  }

  return (
    <>
      <AuthHeading title="Choose a new password" />
      <form className="space-y-5" onSubmit={handleSubmit}>
        <FormField label="New password" htmlFor="password" error={error}>
          <PasswordInput id="password" autoComplete="new-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
          <PasswordStrength password={password} />
        </FormField>
        <Button type="submit" className="w-full" disabled={saving}>{saving ? "Saving..." : "Change password"}</Button>
      </form>
      <p className="mt-6 text-sm"><Link to="/login" className="link">Back to sign in</Link></p>
    </>
  )
}
