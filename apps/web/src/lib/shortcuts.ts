import { useEffect, useRef } from "react"

const TYPING = 'input:not([type="checkbox"]), textarea, select, dialog'

/** Single-key shortcuts. They stay quiet while the user is typing or a dialog is open. */
export function useShortcuts(shortcuts: Record<string, () => void>) {
  const latest = useRef(shortcuts)
  useEffect(() => {
    latest.current = shortcuts
  })
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
      if ((event.target as Element).closest?.(TYPING) || document.querySelector("dialog[open]")) return
      const action = latest.current[event.key]
      if (!action) return
      event.preventDefault()
      action()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [])
}

export const SHORTCUTS: Array<[keys: string, action: string]> = [
  ["J / K", "Next or previous email"],
  ["C", "Write an email"],
  ["R / A", "Reply or reply to all"],
  ["F", "Forward"],
  ["U", "Mark as unread"],
  ["X", "Select"],
  ["!", "Move to spam or back"],
  ["#", "Delete"],
  ["/", "Search"],
  ["?", "Show these shortcuts"],
]
