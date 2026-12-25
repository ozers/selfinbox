import { createContext, useCallback, useContext, useEffect, useState } from "react"
import { AlertTriangle, CheckCircle, Info, X, XCircle } from "lucide-react"

interface Toast {
  id: number
  type: "success" | "error" | "warning" | "info"
  title: string
  description?: string
  action?: { label: string; onClick: () => void }
}

type ToastOptions = Omit<Toast, "id">

const ToastContext = createContext<{ toast: (options: ToastOptions) => void }>({ toast: () => {} })

const icons = { success: CheckCircle, error: XCircle, warning: AlertTriangle, info: Info }

let nextId = 0

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const toast = useCallback((options: ToastOptions) => setToasts((prev) => [...prev.slice(-2), { ...options, id: nextId++ }]), [])
  const dismiss = useCallback((id: number) => setToasts((prev) => prev.filter((t) => t.id !== id)), [])

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div role="status" className="pointer-events-none fixed inset-x-4 bottom-4 z-[100] flex flex-col items-center gap-2 lg:left-64 lg:right-auto lg:items-start">
        {toasts.map((t) => <ToastItem key={t.id} toast={t} onDismiss={dismiss} />)}
      </div>
    </ToastContext.Provider>
  )
}

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: (id: number) => void }) {
  const { id, type, title, description, action } = toast
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(id), type === "error" || action ? 8000 : 4000)
    return () => clearTimeout(timer)
  }, [id, type, action, onDismiss])

  const Icon = icons[type]
  return (
    <div className="animate-enter pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-lg bg-primary px-4 py-3 text-primary-foreground shadow-xl">
      <Icon className="mt-0.5 h-4 w-4 flex-shrink-0" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold">{title}</p>
        {description && <p className="mt-0.5 break-words opacity-80">{description}</p>}
      </div>
      {action && (
        <button
          type="button"
          className="text-sm font-bold underline underline-offset-4"
          onClick={() => {
            action.onClick()
            onDismiss(id)
          }}
        >
          {action.label}
        </button>
      )}
      <button type="button" onClick={() => onDismiss(id)} aria-label="Dismiss" className="opacity-70 hover:opacity-100">
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}

export const useToast = () => useContext(ToastContext)
