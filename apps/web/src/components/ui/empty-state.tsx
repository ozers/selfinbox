import { cn } from "@/lib/utils"

/** Says why a list is empty and what to do about it. */
export function EmptyState({ title, description, action, className }: {
  title: string
  description: string
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn("px-6 py-16 text-center", className)}>
      <h2 className="display text-lg">{title}</h2>
      <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}
