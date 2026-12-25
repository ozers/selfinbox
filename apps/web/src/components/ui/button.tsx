import type { ButtonHTMLAttributes, Ref } from "react"
import { cn } from "@/lib/utils"

const variants = {
  default: "bg-primary text-primary-foreground hover:opacity-85",
  signal: "bg-signal text-signal-foreground hover:brightness-95",
  outline: "border border-border bg-card text-foreground hover:bg-muted",
  ghost: "text-muted-foreground hover:bg-muted hover:text-foreground",
  destructive: "bg-destructive text-white hover:opacity-85 dark:text-signal-foreground",
}

const sizes = {
  default: "h-10 px-4 text-sm",
  sm: "h-8 px-3 text-[13px]",
  icon: "h-9 w-9",
}

export interface ButtonStyle {
  variant?: keyof typeof variants
  size?: keyof typeof sizes
  className?: string
}

/** The look of a button, for links that act like one. */
export function buttonClass({ variant = "default", size = "default", className }: ButtonStyle = {}): string {
  return cn(
    "inline-flex flex-shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md font-semibold transition-[background-color,opacity,filter] disabled:pointer-events-none disabled:opacity-50",
    variants[variant],
    sizes[size],
    className,
  )
}

export function Button({
  variant,
  size,
  className,
  type = "button",
  ...props
}: ButtonStyle & ButtonHTMLAttributes<HTMLButtonElement> & { ref?: Ref<HTMLButtonElement> }) {
  return <button type={type} className={buttonClass({ variant, size, className })} {...props} />
}
