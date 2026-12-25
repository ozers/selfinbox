import { useState } from "react"
import { Link } from "react-router-dom"
import { AuthHeading } from "@/components/ui/auth-parts"
import { Button } from "@/components/ui/button"
import { FormField } from "@/components/ui/form-field"
import { Input } from "@/components/ui/input"
import { PasswordInput } from "@/components/ui/password-input"
import { PasswordStrength } from "@/components/ui/password-strength"
import { useAuth } from "@/lib/auth"
import { useServerConfig } from "@/lib/hooks"
import { errorMessage, isValidEmail } from "@/lib/utils"

const MIN_PASSWORD_LENGTH = 8

// Registering signs the user in, and the guest route then sends them to their inbox.
export default function RegisterPage() {
  const { register } = useAuth()
  const { registrationEnabled, loading: configLoading } = useServerConfig()
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [errors, setErrors] = useState<{ name?: string; email?: string; password?: string; form?: string }>({})
  const [saving, setSaving] = useState(false)

  if (configLoading) return null
  if (!registrationEnabled) {
    return (
      <>
        <AuthHeading title="Sign-up is closed">Ask the person who runs this server to create an account for you.</AuthHeading>
        <Link to="/login" className="link text-sm">Back to sign in</Link>
      </>
    )
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    const found = {
      name: name.trim() ? undefined : "Name is required",
      email: isValidEmail(email.trim()) ? undefined : "Enter a valid email address",
      password: password.length >= MIN_PASSWORD_LENGTH ? undefined : `Use at least ${MIN_PASSWORD_LENGTH} characters`,
    }
    setErrors(found)
    if (Object.values(found).some(Boolean)) return

    setSaving(true)
    try {
      await register(name.trim(), email.trim(), password)
    } catch (err) {
      setErrors({ form: errorMessage(err, "Couldn't create your account") })
      setSaving(false)
    }
  }

  return (
    <>
      <AuthHeading title="Create your account">We'll email you a link to verify your address.</AuthHeading>
      <form className="space-y-5" onSubmit={handleSubmit}>
        <FormField label="Name" htmlFor="name" error={errors.name}>
          <Input id="name" autoComplete="name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField label="Email" htmlFor="email" error={errors.email}>
          <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </FormField>
        <FormField label="Password" htmlFor="password" error={errors.password}>
          <PasswordInput id="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <PasswordStrength password={password} />
        </FormField>
        {errors.form && <p role="alert" className="text-sm text-status-error">{errors.form}</p>}
        <Button type="submit" className="w-full" disabled={saving}>
          {saving ? "Creating account..." : "Create account"}
        </Button>
      </form>
      <p className="mt-6 text-sm">Already have an account? <Link to="/login" className="link">Sign in</Link></p>
    </>
  )
}
