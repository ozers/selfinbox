import { useState } from "react"
import { Button } from "@/components/ui/button"
import { FormField } from "@/components/ui/form-field"
import { Input } from "@/components/ui/input"
import { errorMessage, isValidEmail } from "@/lib/utils"

const PREFIX_RE = /^[a-z0-9](?:[a-z0-9._+-]*[a-z0-9])?$/i

export interface AddressValues {
  prefix: string
  displayName: string
  forwardingTo: string
}

interface AddressFormProps {
  domain: string
  initial?: Partial<AddressValues>
  /** Existing addresses can't be renamed, so their prefix isn't shown. */
  editing?: boolean
  submitLabel: string
  /** Throwing keeps the form open and shows the message. */
  onSubmit: (values: AddressValues) => Promise<void>
  onCancel?: () => void
  cancelLabel?: string
}

export function AddressForm({ domain, initial, editing, submitLabel, onSubmit, onCancel, cancelLabel = "Cancel" }: AddressFormProps) {
  const [values, setValues] = useState<AddressValues>({ prefix: "", displayName: "", forwardingTo: "", ...initial })
  const [errors, setErrors] = useState<{ prefix?: string; forwardingTo?: string; form?: string }>({})
  const [saving, setSaving] = useState(false)

  const set = (key: keyof AddressValues) => (event: React.ChangeEvent<HTMLInputElement>) => {
    setValues((prev) => ({ ...prev, [key]: event.target.value }))
    setErrors({})
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    const trimmed = {
      prefix: values.prefix.trim().toLowerCase(),
      displayName: values.displayName.trim(),
      forwardingTo: values.forwardingTo.trim(),
    }
    const found = {
      prefix: editing || PREFIX_RE.test(trimmed.prefix) ? undefined : "Use letters, numbers, dots, hyphens, underscores or plus signs.",
      forwardingTo: trimmed.forwardingTo && !isValidEmail(trimmed.forwardingTo) ? "Enter a valid email address." : undefined,
    }
    setErrors(found)
    if (found.prefix || found.forwardingTo) return

    setSaving(true)
    try {
      await onSubmit(trimmed)
    } catch (err) {
      setErrors({ form: errorMessage(err, "Couldn't save this address") })
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {!editing && (
        <FormField label="Address" htmlFor="address-prefix" error={errors.prefix}>
          <div className="flex">
            <Input id="address-prefix" autoFocus placeholder="hello" value={values.prefix} onChange={set("prefix")} className="rounded-r-none" />
            <span className="flex min-w-0 items-center truncate rounded-r-md border border-l-0 border-border bg-muted px-3 text-sm text-muted-foreground">@{domain}</span>
          </div>
        </FormField>
      )}
      <FormField label="Display name (optional)" htmlFor="address-name" hint="Recipients see this as the sender name.">
        <Input id="address-name" placeholder="Your name or company" value={values.displayName} onChange={set("displayName")} />
      </FormField>
      <FormField
        label="Forward to (optional)"
        htmlFor="address-forward"
        error={errors.forwardingTo}
        hint="We'll email this address a confirmation link. Forwarding starts once it's confirmed."
      >
        <Input id="address-forward" type="email" placeholder="you@gmail.com" value={values.forwardingTo} onChange={set("forwardingTo")} />
      </FormField>
      {errors.form && <p role="alert" className="text-sm text-status-error">{errors.form}</p>}
      <div className="flex flex-row-reverse justify-end gap-2">
        {onCancel && <Button type="button" variant="ghost" onClick={onCancel}>{cancelLabel}</Button>}
        <Button type="submit" disabled={saving}>{saving ? "Saving..." : submitLabel}</Button>
      </div>
    </form>
  )
}
