import { useState } from "react"
import { Link } from "react-router-dom"
import { AuthHeading } from "@/components/ui/auth-parts"
import { Button } from "@/components/ui/button"
import { FormField } from "@/components/ui/form-field"
import { Input } from "@/components/ui/input"
import { PasswordInput } from "@/components/ui/password-input"
import { useAuth } from "@/lib/auth"
import { useServerConfig } from "@/lib/hooks"
import { errorMessage, isValidEmail } from "@/lib/utils"

// Signing in re-renders the guest route, which then sends the user to their inbox.
export default function LoginPage() {
  const { login } = useAuth()
  const { registrationEnabled } = useServerConfig()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({})
  const [saving, setSaving] = useState(false)

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    const found = {
      email: isValidEmail(email.trim()) ? undefined : "Enter your email address",
      password: password ? undefined : "Enter your password",
    }
    setErrors(found)
    if (found.email || found.password) return

    setSaving(true)
    try {
      await login(email.trim(), password)
    } catch (err) {
      setErrors({ form: errorMessage(err, "Couldn't sign you in") })
      setSaving(false)
    }
  }

  return (
    <>
      <AuthHeading title="Sign in to your mail" />
      <form className="space-y-5" onSubmit={handleSubmit}>
        <FormField label="Email" htmlFor="email" error={errors.email}>
          <Input id="email" type="email" autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        </FormField>
        <FormField label="Password" htmlFor="password" error={errors.password}>
          <PasswordInput id="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </FormField>
        {errors.form && <p role="alert" className="text-sm text-status-error">{errors.form}</p>}
        <Button type="submit" className="w-full" disabled={saving}>{saving ? "Signing in..." : "Sign in"}</Button>
      </form>
      <p className="mt-6 flex flex-wrap justify-between gap-3 text-sm">
        <Link to="/forgot-password" className="link">Forgot your password?</Link>
        {registrationEnabled && <Link to="/register" className="link">Create an account</Link>}
      </p>
    </>
  )
}
