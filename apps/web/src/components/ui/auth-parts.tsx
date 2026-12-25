/** Heading of a screen outside the app: sign-in, reset, confirmations. */
export function AuthHeading({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <header className="mb-7">
      <h1 className="display text-3xl">{title}</h1>
      {children && <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">{children}</p>}
    </header>
  )
}
