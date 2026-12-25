import { Link, Outlet } from "react-router-dom"
import { Brand, EnvelopeArt } from "@/components/brand"

/** A post-yellow panel beside the content, for screens outside the app itself. */
export function SplitLayout({ side, children }: { side: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col lg:grid lg:grid-cols-[2fr_3fr]">
      <div className="overflow-hidden bg-signal text-signal-foreground lg:sticky lg:top-0 lg:h-dvh">{side}</div>
      <main className="flex min-w-0 flex-1 flex-col px-5 py-10 sm:px-12 lg:justify-center lg:px-16">{children}</main>
    </div>
  )
}

export function AuthLayout() {
  return (
    <SplitLayout
      side={
        <div className="flex h-full flex-col p-5 lg:p-10">
          <Link to="/" className="w-fit"><Brand /></Link>
          <div className="hidden flex-1 items-center lg:flex"><EnvelopeArt className="w-full max-w-xl translate-x-10 scale-125" /></div>
        </div>
      }
    >
      <div className="w-full max-w-sm"><Outlet /></div>
    </SplitLayout>
  )
}
