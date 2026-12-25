import { cn } from "@/lib/utils"

interface SwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  "aria-label": string
}

export function Switch({ checked, onChange, ...rest }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        "inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full border-2 px-0.5 transition-colors disabled:opacity-50",
        checked ? "border-signal-foreground bg-signal dark:border-signal" : "border-muted-foreground",
      )}
      {...rest}
    >
      <span className={cn("h-4 w-4 rounded-full transition-transform", checked ? "translate-x-5 bg-signal-foreground" : "bg-muted-foreground")} />
    </button>
  )
}
