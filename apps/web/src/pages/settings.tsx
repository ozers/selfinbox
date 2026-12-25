import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog } from "@/components/ui/dialog"
import { FormField } from "@/components/ui/form-field"
import { Input } from "@/components/ui/input"
import { PageHeader } from "@/components/ui/page-state"
import { PasswordInput } from "@/components/ui/password-input"
import { PasswordStrength } from "@/components/ui/password-strength"
import { useToast } from "@/components/ui/toast"
import { useAuth } from "@/lib/auth"
import { accountApi } from "@/lib/hooks"
import { errorMessage, isValidEmail } from "@/lib/utils"
import type { User } from "@/lib/types"

type Errors = Record<string, string | undefined>
const hasErrors = (errors: Errors) => Object.values(errors).some(Boolean)

export default function SettingsPage() {
  const { user } = useAuth()
  if (!user) return null

  return (
    <>
      <PageHeader title="Settings" />
      <div className="space-y-10">
        <ProfileSection key={user.email} user={user} />
        <PasswordSection />
        <DeleteAccountSection />
      </div>
    </>
  )
}

function Section({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-x-10 gap-y-5 border-t border-border pt-8 md:grid-cols-[14rem_minmax(0,1fr)]">
      <div>
        <h2 className="display text-lg">{title}</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{description}</p>
      </div>
      <div className="max-w-md">{children}</div>
    </section>
  )
}

function ProfileSection({ user }: { user: User }) {
  const { updateUser } = useAuth()
  const { toast } = useToast()
  const [name, setName] = useState(user.name)
  const [email, setEmail] = useState(user.email)
  const [password, setPassword] = useState("")
  const [errors, setErrors] = useState<Errors>({})
  const [saving, setSaving] = useState(false)
  const emailChanged = email.trim().toLowerCase() !== user.email.toLowerCase()

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    const found: Errors = {
      name: name.trim() ? undefined : "Name is required",
      email: isValidEmail(email.trim()) ? undefined : "Enter a valid email address",
      password: emailChanged && !password ? "Enter your password to change your email" : undefined,
    }
    setErrors(found)
    if (hasErrors(found)) return

    setSaving(true)
    try {
      await updateUser(emailChanged ? { name: name.trim(), email: email.trim(), currentPassword: password } : { name: name.trim() })
      toast({
        type: "success",
        title: "Profile updated",
        description: emailChanged ? `Open the link we sent to ${email.trim()} to verify it.` : undefined,
      })
    } catch (err) {
      setErrors({ form: errorMessage(err, "Couldn't update your profile") })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Section title="Profile" description="Used to sign in and to reset your password. Keep it on an address that isn't hosted here.">
      <form onSubmit={handleSubmit} className="space-y-4">
        <FormField label="Name" htmlFor="name" error={errors.name}>
          <Input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField
          label={<>Email {!emailChanged && <Badge variant={user.emailVerifiedAt ? "success" : "warning"} className="ml-2">{user.emailVerifiedAt ? "Verified" : "Not verified"}</Badge>}</>}
          htmlFor="email"
          error={errors.email}
        >
          <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </FormField>
        {emailChanged && (
          <FormField label="Current password" htmlFor="profile-password" error={errors.password} hint="You'll be signed out on your other devices.">
            <PasswordInput id="profile-password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </FormField>
        )}
        {errors.form && <p role="alert" className="text-sm text-status-error">{errors.form}</p>}
        <div>
          <Button type="submit" disabled={saving}>{saving ? "Saving..." : "Save changes"}</Button>
        </div>
      </form>
    </Section>
  )
}

function PasswordSection() {
  const { toast } = useToast()
  const [current, setCurrent] = useState("")
  const [next, setNext] = useState("")
  const [confirm, setConfirm] = useState("")
  const [errors, setErrors] = useState<Errors>({})
  const [saving, setSaving] = useState(false)

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    const found: Errors = {
      current: current ? undefined : "Enter your current password",
      next: next.length >= 8 ? undefined : "Use at least 8 characters",
      confirm: confirm === next ? undefined : "Passwords don't match",
    }
    setErrors(found)
    if (hasErrors(found)) return

    setSaving(true)
    try {
      await accountApi.updatePassword(current, next)
      setCurrent("")
      setNext("")
      setConfirm("")
      toast({ type: "success", title: "Password updated", description: "Your other devices have been signed out." })
    } catch (err) {
      setErrors({ form: errorMessage(err, "Couldn't update your password") })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Section title="Password" description="Changing it signs you out on your other devices.">
      <form onSubmit={handleSubmit} className="space-y-4">
        <FormField label="Current password" htmlFor="current-password" error={errors.current}>
          <PasswordInput id="current-password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </FormField>
        <FormField label="New password" htmlFor="new-password" error={errors.next}>
          <PasswordInput id="new-password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
          <PasswordStrength password={next} />
        </FormField>
        <FormField label="Confirm new password" htmlFor="confirm-password" error={errors.confirm}>
          <PasswordInput id="confirm-password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </FormField>
        {errors.form && <p role="alert" className="text-sm text-status-error">{errors.form}</p>}
        <div>
          <Button type="submit" disabled={saving}>{saving ? "Updating..." : "Update password"}</Button>
        </div>
      </form>
    </Section>
  )
}

function DeleteAccountSection() {
  const { logout } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  function close() {
    setOpen(false)
    setPassword("")
    setError(null)
  }

  async function handleDelete() {
    if (!password) return setError("Enter your password")
    setDeleting(true)
    try {
      await accountApi.remove(password)
      logout()
      navigate("/login")
    } catch (err) {
      setError(errorMessage(err, "Couldn't delete your account"))
      setDeleting(false)
    }
  }

  return (
    <Section title="Delete account" description="Removes your domains, addresses and every stored email.">
      <Button variant="destructive" onClick={() => setOpen(true)}>Delete my account</Button>
      <Dialog
        open={open}
        onClose={close}
        title="Delete your account?"
        description="Your domains stop receiving mail, and all emails and attachments are permanently deleted. This can't be undone."
        confirmLabel="Delete my account"
        confirmVariant="destructive"
        onConfirm={handleDelete}
        loading={deleting}
      >
        <FormField label="Current password" htmlFor="delete-password" error={error}>
          <PasswordInput id="delete-password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
        </FormField>
      </Dialog>
    </Section>
  )
}
