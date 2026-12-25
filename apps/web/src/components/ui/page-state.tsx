import { Link } from "react-router-dom"
import { ArrowLeft, Loader2 } from "lucide-react"
import { Button } from "./button"
import { EmptyState } from "./empty-state"

export function PageLoader() {
  return (
    <div role="status" aria-label="Loading" className="animate-appear-late flex justify-center py-20">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  )
}

/** The title row of a regular page, with an optional way back and actions. */
export function PageHeader({ title, back, children }: { title: React.ReactNode; back?: { to: string; label: string }; children?: React.ReactNode }) {
  return (
    <header className="mb-8">
      {back && (
        <Link to={back.to} className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="display min-w-0 break-words text-3xl">{title}</h1>
        {children && <div className="flex flex-wrap gap-2">{children}</div>}
      </div>
    </header>
  )
}

// A page whose record didn't load. The API answers 404 with its own message, so
// a server or network failure is told apart by offering a retry.
export function PageError({ error, notFound, onRetry, backTo, backLabel }: {
  error: string | null
  notFound: string
  onRetry: () => void
  backTo: string
  backLabel: string
}) {
  const missing = !error || /not found/i.test(error)
  return (
    <EmptyState
      title={missing ? notFound : "That didn't load"}
      description={missing ? "It may have been deleted, or the link is wrong." : error}
      action={
        <div className="flex items-center justify-center gap-4">
          {!missing && <Button size="sm" onClick={onRetry}>Try again</Button>}
          <Link to={backTo} className="link text-sm">{backLabel}</Link>
        </div>
      }
    />
  )
}
