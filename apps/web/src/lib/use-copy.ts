import { useCallback, useEffect, useRef, useState } from "react"
import { useToast } from "@/components/ui/toast"

const FEEDBACK_MS = 2000

/** Copy to the clipboard. `copiedField` names what was just copied, for a moment, so its button can say so. */
export function useCopy() {
  const { toast } = useToast()
  const [copiedField, setCopiedField] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  const copy = useCallback(async (value: string, { field }: { field: string }) => {
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      // No clipboard without HTTPS, which self-hosters often start without.
      toast({ type: "error", title: "Couldn't copy", description: "Select the text and copy it yourself." })
      return
    }
    setCopiedField(field)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopiedField(null), FEEDBACK_MS)
  }, [toast])

  return { copy, copiedField }
}
