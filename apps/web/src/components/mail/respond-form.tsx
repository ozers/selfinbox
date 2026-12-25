import { useEffect, useRef, useState } from "react"
import { Paperclip, Send } from "lucide-react"
import { Button } from "@/components/ui/button"
import { FormField } from "@/components/ui/form-field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/components/ui/toast"
import { useMailActions, type OutgoingEmail } from "@/lib/hooks"
import type { Email } from "@/lib/types"
import { errorMessage, isValidEmail, parseAddressList, replySender, withSubjectPrefix } from "@/lib/utils"

export type RespondMode = "reply" | "reply-all" | "forward"

/** Who a reply goes to. Replying to your own sent mail follows up with its recipients. */
function replyRecipients(email: Email): string[] {
  return email.direction === "outbound" ? email.to : [email.replyTo ?? email.from]
}

/** Everyone else on the email, without the user's own addresses. */
// eslint-disable-next-line react-refresh/only-export-components -- shared with the toolbar
export function replyAllCc(email: Email, own: Set<string>): string[] {
  const skip = new Set([...own, ...replyRecipients(email), email.from, email.address, email.deliveredTo ?? ""].map((a) => a.toLowerCase()))
  const others = [...email.to, ...email.cc].filter((address) => !skip.has(address.toLowerCase()))
  return [...new Set(others)]
}

function forwardedText(email: Email, note: string): string {
  const header = [
    "---------- Forwarded message ----------",
    `From: ${email.fromName ? `${email.fromName} <${email.from}>` : email.from}`,
    `Date: ${new Date(email.createdAt).toLocaleString()}`,
    `Subject: ${email.subject}`,
    `To: ${email.to.join(", ")}`,
  ].join("\n")
  return [note, header, email.bodyText].filter(Boolean).join("\n\n")
}

interface Fields {
  to: string
  cc: string
  text: string
}

// Unsent answers, so moving to another email and back doesn't lose one.
const unsent = new Map<string, Fields>()

const COPY: Record<RespondMode, { title: string; submit: string; sent: string; placeholder: string }> = {
  reply: { title: "Reply", submit: "Send reply", sent: "Reply sent", placeholder: "Write your reply" },
  "reply-all": { title: "Reply to all", submit: "Send to all", sent: "Reply sent", placeholder: "Write your reply" },
  forward: { title: "Forward", submit: "Forward", sent: "Email forwarded", placeholder: "Add a message (optional)" },
}

export function RespondForm({ email, mode, ownAddresses, onDone }: { email: Email; mode: RespondMode; ownAddresses: Set<string>; onDone: () => void }) {
  const { toast } = useToast()
  const { send } = useMailActions()
  const isReply = mode !== "forward"
  const copy = COPY[mode]
  const key = `${email.id}/${mode}`
  const [fields, setFields] = useState<Fields>(
    () => unsent.get(key) ?? {
      to: isReply ? replyRecipients(email).join(", ") : "",
      cc: mode === "reply-all" ? replyAllCc(email, ownAddresses).join(", ") : "",
      text: "",
    },
  )
  const [errors, setErrors] = useState<{ to?: string; cc?: string; text?: string; form?: string }>({})
  const [sending, setSending] = useState(false)
  const forwardable = email.attachments.filter((a) => !a.quarantined).length
  const form = useRef<HTMLFormElement>(null)

  // It opens below the email, which can be longer than the screen.
  useEffect(() => form.current?.scrollIntoView({ block: "nearest" }), [])

  const set = (name: keyof Fields) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const next = { ...fields, [name]: event.target.value }
    setFields(next)
    unsent.set(key, next)
  }

  function close() {
    unsent.delete(key)
    onDone()
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (sending) return // the keyboard shortcut works while the button is disabled
    const to = parseAddressList(fields.to)
    const cc = parseAddressList(fields.cc)
    const text = fields.text.trim()
    const invalid = (list: string[]) => {
      const bad = list.find((address) => !isValidEmail(address))
      return bad && `"${bad}" isn't a valid address`
    }
    const found = {
      to: to.length === 0 ? "Add a recipient" : invalid(to),
      cc: invalid(cc),
      text: isReply && !text ? "Write a message first" : undefined,
    }
    setErrors(found)
    if (found.to || found.cc || found.text) return

    setSending(true)
    try {
      const base = { from: replySender(email), to, ...(cc.length > 0 && { cc }) }
      const message: OutgoingEmail = isReply
        ? { ...base, subject: withSubjectPrefix("Re", email.subject), bodyText: text, inReplyTo: email.id }
        : { ...base, subject: withSubjectPrefix("Fwd", email.subject), bodyText: forwardedText(email, text), forwardOf: email.id }
      await send(message)
      toast({ type: "success", title: copy.sent })
      close()
    } catch (err) {
      const reason = errorMessage(err, "Something went wrong, so it wasn't sent.")
      setErrors({ form: reason })
      // Another email was opened while sending: nobody would see the message here.
      if (!form.current) toast({ type: "error", title: `Problem sending your answer to "${email.subject}"`, description: reason })
      setSending(false)
    }
  }

  return (
    <form
      ref={form}
      onSubmit={handleSubmit}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.requestSubmit()
      }}
      aria-label={copy.title}
      className="scroll-mb-8 space-y-4 border-t-2 border-foreground pt-5"
    >
      <h2 className="display text-lg">{copy.title}</h2>
      <FormField label="To" htmlFor="respond-to" error={errors.to}>
        <Input id="respond-to" value={fields.to} autoFocus={!isReply} onChange={set("to")} />
      </FormField>
      {mode === "reply-all" && (
        <FormField label="Cc" htmlFor="respond-cc" error={errors.cc}>
          <Input id="respond-cc" value={fields.cc} onChange={set("cc")} />
        </FormField>
      )}
      <FormField label="Message" htmlFor="respond-text" error={errors.text}>
        <Textarea id="respond-text" rows={7} autoFocus={isReply} placeholder={copy.placeholder} value={fields.text} onChange={set("text")} />
      </FormField>
      {errors.form && <p role="alert" className="text-sm text-status-error">{errors.form}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={sending}><Send className="h-4 w-4" /> {sending ? "Sending..." : copy.submit}</Button>
        <Button variant="ghost" onClick={close}>Discard</Button>
        {!isReply && forwardable > 0 && (
          <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
            <Paperclip className="h-3.5 w-3.5" /> {forwardable} attachment{forwardable === 1 ? "" : "s"} included
          </span>
        )}
      </div>
    </form>
  )
}
