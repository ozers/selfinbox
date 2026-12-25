import { useEffect, useRef } from "react"
import { Button } from "./button"

interface DialogProps {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  children?: React.ReactNode
  confirmLabel?: string
  confirmVariant?: "default" | "destructive"
  /** Without it, the dialog only informs and offers "Close". */
  onConfirm?: () => void
  loading?: boolean
}

export function Dialog(props: DialogProps) {
  return props.open ? <OpenDialog {...props} /> : null
}

// The native element brings the focus trap, Escape and an inert page behind it.
function OpenDialog({ onClose, title, description, children, confirmLabel, confirmVariant, onConfirm, loading }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onMouseDown={(e) => {
        if (e.target === ref.current) onClose() // the backdrop
      }}
      className="animate-enter m-auto w-[calc(100%-2rem)] max-w-md rounded-lg border border-border bg-card p-0 text-foreground shadow-2xl"
    >
      <form
        className="p-6"
        onSubmit={(e) => {
          e.preventDefault()
          onConfirm?.()
        }}
      >
        <h2 className="display text-xl break-words">{title}</h2>
        {description && <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</p>}
        {children && <div className="mt-5">{children}</div>}
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>{onConfirm ? "Cancel" : "Close"}</Button>
          {onConfirm && (
            <Button type="submit" variant={confirmVariant} disabled={loading}>
              {loading ? "Working..." : confirmLabel ?? "Confirm"}
            </Button>
          )}
        </div>
      </form>
    </dialog>
  )
}
