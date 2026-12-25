import { useEffect, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { Send, Trash2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useToast } from "@/components/ui/toast"
import { clearDraft, loadDraft, saveDraft, type Draft } from "@/lib/draft"
import { useDemoLinks, useMailActions } from "@/lib/hooks"
import type { EmailAddress } from "@/lib/types"
import { errorMessage, isValidEmail, parseAddressList } from "@/lib/utils"

const fieldClass = "h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"

function Row({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 border-b border-border px-5 focus-within:border-foreground">
      <label htmlFor={htmlFor} className="w-14 flex-shrink-0 text-[13px] text-muted-foreground">{label}</label>
      {children}
    </div>
  )
}

function findProblem(draft: { from: string; to: string[]; cc: string[]; subject: string; body: string }): string | null {
  const invalid = [...draft.to, ...draft.cc].find((address) => !isValidEmail(address))
  if (!draft.from) return "Choose an address to send from."
  if (draft.to.length === 0) return "Add at least one recipient."
  if (invalid) return `"${invalid}" isn't a valid email address.`
  if (!draft.subject) return "Add a subject."
  if (!draft.body) return "Write a message first."
  return null
}

/** Composer that floats over any page. Closing it keeps the draft; only sending or discarding ends it. */
export function ComposePanel({ userId, senders, defaultFrom, onClose }: {
  userId: string
  senders: EmailAddress[]
  defaultFrom?: string
  onClose: () => void
}) {
  const { toast } = useToast()
  const { send } = useMailActions()
  const { domainsPath } = useDemoLinks()
  const [draft, setDraft] = useState<Draft>(() => loadDraft(userId) ?? { userId, from: defaultFrom ?? "", to: "", cc: "", subject: "", body: "" })
  const [showCc, setShowCc] = useState(draft.cc !== "")
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const panel = useRef<HTMLElement>(null)

  // The chosen sender may be gone, or not loaded yet when the composer opens.
  const from = (senders.find((s) => s.address === draft.from) ?? senders[0])?.address ?? ""

  useEffect(() => {
    if ([draft.to, draft.cc, draft.subject, draft.body].some((value) => value.trim() !== "")) saveDraft(draft)
    else clearDraft()
  }, [draft])

  const set = (name: keyof Draft) => (event: { target: { value: string } }) => setDraft((prev) => ({ ...prev, [name]: event.target.value }))

  function finish() {
    clearDraft()
    onClose()
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (sending) return // the keyboard shortcut works while the button is disabled
    const message = { from, to: parseAddressList(draft.to), cc: parseAddressList(draft.cc), subject: draft.subject.trim(), body: draft.body.trim() }
    const problem = findProblem(message)
    setError(problem)
    if (problem) return

    setSending(true)
    try {
      const { body, ...rest } = message
      await send({ ...rest, bodyText: body })
      toast({ type: "success", title: "Email sent" })
      finish()
    } catch (err) {
      const reason = errorMessage(err, "Something went wrong, so it wasn't sent.")
      setError(reason)
      // Closed while sending: nobody would see the message in the form.
      if (!panel.current) toast({ type: "error", title: `Problem sending "${message.subject}"`, description: reason })
      setSending(false)
    }
  }

  return (
    <section
      ref={panel}
      role="dialog"
      aria-label="New email"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose()
      }}
      className="animate-enter fixed inset-0 z-50 flex flex-col bg-card shadow-2xl sm:inset-auto sm:bottom-6 sm:right-6 sm:max-h-[calc(100dvh-3rem)] sm:w-[34rem] sm:rounded-lg sm:border sm:border-border"
    >
      <header className="flex flex-shrink-0 items-center justify-between gap-2 px-5 pb-1 pt-4">
        <h2 className="display truncate text-xl">New email</h2>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close and keep the draft" title="Close and keep the draft"><X className="h-5 w-5" /></Button>
      </header>

      {senders.length === 0 ? (
        <p className="px-5 pb-6 pt-2 text-sm leading-relaxed text-muted-foreground">
          You can write once you have an address on a verified domain. <Link to={domainsPath} onClick={onClose} className="link text-foreground">Go to Domains</Link>
        </p>
      ) : (
        <form
          onSubmit={handleSubmit}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.requestSubmit()
          }}
          className="flex min-h-0 flex-1 flex-col overflow-y-auto"
        >
          <Row label="From" htmlFor="compose-from">
            <select id="compose-from" value={from} onChange={set("from")} className={`${fieldClass} dark:bg-card`}>
              {senders.map((s) => <option key={s.id} value={s.address}>{s.displayName ? `${s.displayName} <${s.address}>` : s.address}</option>)}
            </select>
          </Row>
          <Row label="To" htmlFor="compose-to">
            <input id="compose-to" autoFocus autoComplete="off" value={draft.to} onChange={set("to")} placeholder="Separate addresses with commas" className={fieldClass} />
            {!showCc && <button type="button" onClick={() => setShowCc(true)} className="link text-[13px] text-muted-foreground">Cc</button>}
          </Row>
          {showCc && (
            <Row label="Cc" htmlFor="compose-cc">
              <input id="compose-cc" autoComplete="off" value={draft.cc} onChange={set("cc")} className={fieldClass} />
            </Row>
          )}
          <Row label="Subject" htmlFor="compose-subject">
            <input id="compose-subject" value={draft.subject} onChange={set("subject")} className={fieldClass} />
          </Row>
          <textarea
            aria-label="Message"
            rows={11}
            placeholder="Write your message"
            value={draft.body}
            onChange={set("body")}
            className="w-full flex-1 resize-none bg-transparent px-5 py-4 text-base leading-relaxed outline-none placeholder:text-muted-foreground sm:text-[15px]"
          />
          {error && <p role="alert" className="px-5 pb-1 text-sm text-status-error">{error}</p>}
          <div className="flex flex-shrink-0 items-center gap-2 px-5 pb-5 pt-2">
            <Button type="submit" variant="signal" disabled={sending}><Send className="h-4 w-4" /> {sending ? "Sending..." : "Send"}</Button>
            <Button variant="ghost" onClick={finish}><Trash2 className="h-4 w-4" /> Discard</Button>
          </div>
        </form>
      )}
    </section>
  )
}
