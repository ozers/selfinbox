import { useState } from "react"
import { useNavigate, useOutletContext, useParams, useSearchParams } from "react-router-dom"
import type { AppLayoutContext } from "@/components/layouts/app-layout"
import { MailList } from "@/components/mail/mail-list"
import { ReadingPane } from "@/components/mail/reading-pane"
import { Welcome } from "@/components/mail/welcome"
import { Dialog } from "@/components/ui/dialog"
import { useToast } from "@/components/ui/toast"
import { useDemoLinks, useDomains, useEmails, useMailActions, type EmailChanges } from "@/lib/hooks"
import { SHORTCUTS, useShortcuts } from "@/lib/shortcuts"
import { cn, errorMessage } from "@/lib/utils"

const plural = (count: number) => (count === 1 ? "Email" : `${count} emails`)
// Matches the `lg` breakpoint, where the list and the open email share the screen.
const isWide = () => window.matchMedia("(min-width: 1024px)").matches

/** The list and the open email. Both live in the URL, so back, reload and links keep them. */
export default function MailPage() {
  const { emailId } = useParams()
  const navigate = useNavigate()
  const { toast } = useToast()
  const { compose } = useOutletContext<AppLayoutContext>()
  const { inboxPath } = useDemoLinks()
  const [params, setParams] = useSearchParams()
  const { domains, loading: domainsLoading } = useDomains()
  const actions = useMailActions()

  const folder = params.get("folder") ?? ""
  const filters = {
    // The inbox holds received mail; "all" is the API's unfiltered list.
    folder: folder === "all" ? "" : folder || "inbound",
    status: params.get("status") ?? "",
    domain: params.get("domain") ?? "",
    address: params.get("address") ?? "",
    search: params.get("q") ?? "",
  }
  const list = useEmails(filters)

  // Tied to the list it was made in: another folder starts with nothing selected.
  const view = JSON.stringify(filters)
  const [selection, setSelection] = useState<{ view: string; ids: string[] }>({ view, ids: [] })
  const listed = new Set(list.emails.map((e) => e.id))
  const selected = selection.view === view ? selection.ids.filter((id) => listed.has(id)) : []
  const select = (ids: string[]) => setSelection({ view, ids })

  const [deletingIds, setDeletingIds] = useState<string[] | null>(null)
  const [deleting, setDeleting] = useState(false)

  const query = params.size > 0 ? `?${params}` : ""
  const pathTo = (id?: string) => `${inboxPath}${id ? `/${id}` : ""}${query}`
  const index = list.emails.findIndex((e) => e.id === emailId)

  function step(offset: number) {
    const target = list.emails[index === -1 ? 0 : index + offset]
    if (target) navigate(pathTo(target.id), { replace: emailId !== undefined })
  }

  // The open email is about to leave the list: move on to its neighbour, or back
  // to the list where there's no room for both.
  function leave(ids: string[]) {
    if (!emailId || !ids.includes(emailId)) return
    const stays = (e: { id: string }) => !ids.includes(e.id)
    const next = index === -1 ? undefined : (list.emails.slice(index).find(stays) ?? list.emails.slice(0, index).findLast(stays))
    navigate(pathTo(isWide() ? next?.id : undefined), { replace: true })
  }

  async function update(ids: string[], changes: EmailChanges) {
    try {
      await actions.update(ids, changes)
    } catch (err) {
      toast({ type: "error", title: errorMessage(err, "Couldn't update") })
      return
    }
    select([])
    const { isSpam } = changes
    if (isSpam === undefined) return
    leave(ids)
    toast({
      type: "success",
      title: `${plural(ids.length)} moved to ${isSpam ? "spam" : "inbox"}`,
      action: { label: "Undo", onClick: () => void actions.update(ids, { isSpam: !isSpam }).catch(() => toast({ type: "error", title: "Couldn't undo" })) },
    })
  }

  async function confirmDelete() {
    const ids = deletingIds!
    setDeleting(true)
    try {
      await actions.remove(ids)
      leave(ids)
      select([])
      toast({ type: "success", title: `${plural(ids.length)} deleted` })
    } catch (err) {
      toast({ type: "error", title: errorMessage(err, "Couldn't delete") })
    } finally {
      setDeleting(false)
      setDeletingIds(null)
    }
  }

  function setFilters(changes: Record<string, string>) {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    setParams(next, { replace: true })
  }

  const toggleSelected = (id: string) => select(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id])

  useShortcuts({
    j: () => step(1),
    k: () => step(-1),
    x: () => emailId && listed.has(emailId) && toggleSelected(emailId),
    "/": () => document.getElementById("mail-search")?.focus(),
    Escape: () => (selected.length > 0 ? select([]) : emailId && navigate(pathTo())),
  })

  if (list.loading && domainsLoading) return null
  const nothingYet = !emailId && !list.loading && !list.error && !domainsLoading && list.emails.length === 0 && params.size === 0
  if (nothingYet) return <Welcome domains={domains} onCompose={compose} />

  return (
    <div className="flex h-full">
      <section
        aria-label="Emails"
        className={cn("min-w-0 flex-1 flex-col border-border lg:flex lg:w-[25rem] lg:flex-none lg:border-r xl:w-[27rem]", emailId ? "hidden" : "flex")}
      >
        <MailList
          list={list}
          folder={folder}
          filters={filters}
          domains={domains}
          openId={emailId}
          pathTo={pathTo}
          selected={selected}
          onSelect={select}
          onFilter={setFilters}
          onUpdate={update}
          onDelete={setDeletingIds}
        />
      </section>

      <section aria-label="Open email" className={cn("min-w-0 flex-1 overflow-y-auto", !emailId && "hidden lg:block")}>
        {emailId ? (
          <ReadingPane
            key={emailId}
            emailId={emailId}
            domains={domains}
            listPath={pathTo()}
            onPrevious={index > 0 ? () => step(-1) : undefined}
            onNext={index !== -1 && index < list.emails.length - 1 ? () => step(1) : undefined}
            onUpdate={update}
            onDelete={setDeletingIds}
          />
        ) : (
          <NothingOpen />
        )}
      </section>

      <Dialog
        open={deletingIds !== null}
        onClose={() => setDeletingIds(null)}
        title={deletingIds?.length === 1 ? "Delete this email?" : `Delete ${deletingIds?.length} emails?`}
        description="This also removes the attachments. There's no trash to restore from."
        confirmLabel="Delete"
        confirmVariant="destructive"
        onConfirm={confirmDelete}
        loading={deleting}
      />
    </div>
  )
}

function NothingOpen() {
  return (
    <div className="flex h-full items-center justify-center p-8">
      <div>
        <p className="display text-lg">Pick an email to read it here</p>
        <dl className="mt-4 grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
          {SHORTCUTS.slice(0, 3).map(([keys, action]) => (
            <div key={keys} className="contents">
              <dt><kbd className="rounded border border-border bg-muted px-2 py-0.5 font-sans text-[13px] font-semibold text-foreground">{keys}</kbd></dt>
              <dd>{action}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  )
}
