import { useEffect, useState } from "react"
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom"
import {
  AlertTriangle, Files, Globe, Inbox, Keyboard, LogOut, Menu, Moon, PenLine, Send, Settings, ShieldAlert, Sun, X, type LucideIcon,
} from "lucide-react"
import { AccountBanner } from "@/components/account-banner"
import { Brand } from "@/components/brand"
import { ComposePanel } from "@/components/mail/compose-panel"
import { Button } from "@/components/ui/button"
import { Dialog } from "@/components/ui/dialog"
import { useAuth } from "@/lib/auth"
import { useDemoLinks, useDomains, useUsage } from "@/lib/hooks"
import { SHORTCUTS, useShortcuts } from "@/lib/shortcuts"
import { useTheme } from "@/lib/theme"
import { cn } from "@/lib/utils"

export interface AppLayoutContext {
  compose: () => void
}

export function AppLayout() {
  const location = useLocation()
  const { user } = useAuth()
  const { isDemo, inboxPath } = useDemoLinks()
  // Refetched on navigation between pages, so the sidebar follows what the user just did.
  const section = location.pathname.startsWith(inboxPath) ? inboxPath : location.pathname
  const { usage } = useUsage(section)
  const { domains } = useDomains(section)
  const [menuOpen, setMenuOpen] = useState(false)
  const [composing, setComposing] = useState(false)
  const [showShortcuts, setShowShortcuts] = useState(false)

  const compose = () => {
    setMenuOpen(false)
    setComposing(true)
  }

  useShortcuts({ c: compose, "?": () => setShowShortcuts(true) })

  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false)
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [menuOpen])

  const senders = domains
    .filter((d) => d.status === "active")
    .flatMap((d) => d.addresses.filter((a) => a.isActive && !a.isCatchall))

  return (
    <div className="flex h-dvh overflow-hidden">
      {menuOpen && <div className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={() => setMenuOpen(false)} />}

      {/* `invisible` also takes the closed menu out of the tab order. */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-shrink-0 flex-col bg-panel transition-[translate,visibility] duration-200 lg:visible lg:static lg:w-60 lg:translate-x-0",
          !menuOpen && "invisible -translate-x-full",
        )}
      >
        <div className="flex h-16 flex-shrink-0 items-center justify-between px-4">
          <Link to={inboxPath} onClick={() => setMenuOpen(false)}><Brand /></Link>
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMenuOpen(false)} aria-label="Close menu"><X className="h-5 w-5" /></Button>
        </div>
        <div className="px-3 pb-4">
          <Button variant="signal" className="w-full" onClick={compose}><PenLine className="h-4 w-4" /> New email</Button>
        </div>
        <Navigation usage={usage} domains={domains} onNavigate={() => setMenuOpen(false)} />
        <SidebarFooter onShowShortcuts={() => setShowShortcuts(true)} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 flex-shrink-0 items-center gap-1 bg-panel px-2 lg:hidden">
          <Button variant="ghost" size="icon" onClick={() => setMenuOpen(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></Button>
          <Link to={inboxPath} className="min-w-0 flex-1"><Brand /></Link>
          <Button variant="signal" size="icon" onClick={compose} aria-label="New email"><PenLine className="h-4 w-4" /></Button>
        </header>

        {!isDemo && user && <AccountBanner user={user} />}
        {isDemo && (
          <p className="flex-shrink-0 bg-signal px-4 py-2 text-[13px] text-signal-foreground">
            <strong>Demo.</strong> Sample mail, nothing is sent, and a reload resets it.{" "}
            <a href="https://github.com/ozers/selfinbox" target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-2">Host your own</a>
          </p>
        )}

        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          <Outlet context={{ compose } satisfies AppLayoutContext} />
        </main>
      </div>

      {composing && user && (
        <ComposePanel
          userId={user.id}
          senders={senders}
          defaultFrom={new URLSearchParams(location.search).get("address") ?? undefined}
          onClose={() => setComposing(false)}
        />
      )}

      <Dialog open={showShortcuts} onClose={() => setShowShortcuts(false)} title="Keyboard shortcuts">
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-5 gap-y-2.5 text-sm">
          {SHORTCUTS.map(([keys, action]) => (
            <div key={keys} className="contents">
              <dt><kbd className="rounded border border-border bg-muted px-2 py-0.5 font-sans text-[13px] font-semibold">{keys}</kbd></dt>
              <dd className="text-muted-foreground">{action}</dd>
            </div>
          ))}
        </dl>
      </Dialog>
    </div>
  )
}

/** Centred column for everything that isn't mail. */
export function PageLayout() {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-8 sm:py-10">
      <Outlet />
    </div>
  )
}

function NavLink({ to, icon: Icon, active, count, alert, children, onNavigate }: {
  to: string
  icon?: LucideIcon
  active: boolean
  count?: number
  alert?: boolean
  children: React.ReactNode
  onNavigate: () => void
}) {
  return (
    <Link
      to={to}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-9 items-center gap-3 rounded-md px-3 text-sm lg:h-8",
        active ? "bg-primary font-semibold text-primary-foreground" : "hover:bg-muted",
        alert && !active && "font-semibold text-status-error",
      )}
    >
      {Icon && <Icon className="h-4 w-4 flex-shrink-0" />}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {!!count && <span className="text-[13px] font-semibold tabular-nums">{count}</span>}
    </Link>
  )
}

function Navigation({ usage, domains, onNavigate }: {
  usage: ReturnType<typeof useUsage>["usage"]
  domains: ReturnType<typeof useDomains>["domains"]
  onNavigate: () => void
}) {
  const { pathname, search } = useLocation()
  const { isDemo, inboxPath, domainsPath } = useDemoLinks()
  const params = new URLSearchParams(search)
  const inMail = pathname === inboxPath || pathname.startsWith(`${inboxPath}/`)
  const domain = params.get("domain")
  const address = params.get("address")
  const folder = params.get("folder") ?? ""
  const failed = params.get("status") === "failed"
  const inFolder = (name: string) => inMail && !domain && !address && !failed && folder === name

  return (
    <nav aria-label="Main" className="min-h-0 flex-1 space-y-6 overflow-y-auto px-3 pb-4">
      <div className="space-y-0.5">
        <NavLink to={inboxPath} icon={Inbox} active={inFolder("")} count={usage.unread} onNavigate={onNavigate}>Inbox</NavLink>
        <NavLink to={`${inboxPath}?folder=outbound`} icon={Send} active={inFolder("outbound")} onNavigate={onNavigate}>Sent</NavLink>
        {(usage.undelivered > 0 || (inMail && failed)) && (
          <NavLink to={`${inboxPath}?folder=outbound&status=failed`} icon={AlertTriangle} active={inMail && failed} count={usage.undelivered} alert onNavigate={onNavigate}>
            Not delivered
          </NavLink>
        )}
        <NavLink to={`${inboxPath}?folder=spam`} icon={ShieldAlert} active={inFolder("spam")} count={usage.spam} onNavigate={onNavigate}>Spam</NavLink>
        <NavLink to={`${inboxPath}?folder=all`} icon={Files} active={inFolder("all")} onNavigate={onNavigate}>All mail</NavLink>
      </div>

      {domains.map((d) => (
        <div key={d.id} className="space-y-0.5">
          <NavLink to={`${inboxPath}?folder=all&domain=${encodeURIComponent(d.domain)}`} active={inMail && domain === d.domain} onNavigate={onNavigate}>
            <span className="font-semibold">{d.domain}</span>
          </NavLink>
          {d.addresses.filter((a) => !a.isCatchall).map((a) => (
            <NavLink
              key={a.id}
              to={`${inboxPath}?folder=all&address=${encodeURIComponent(a.address)}`}
              active={inMail && address === a.address}
              onNavigate={onNavigate}
            >
              <span className="pl-3">{a.address.split("@")[0]}</span>
            </NavLink>
          ))}
        </div>
      ))}

      <div className="space-y-0.5 border-t border-border pt-4">
        <NavLink to={domainsPath} icon={Globe} active={pathname.startsWith(domainsPath)} onNavigate={onNavigate}>Domains</NavLink>
        {!isDemo && <NavLink to="/settings" icon={Settings} active={pathname === "/settings"} onNavigate={onNavigate}>Settings</NavLink>}
      </div>
    </nav>
  )
}

function SidebarFooter({ onShowShortcuts }: { onShowShortcuts: () => void }) {
  const { theme, toggle } = useTheme()
  const { user, logout } = useAuth()
  const { isDemo } = useDemoLinks()
  const navigate = useNavigate()

  function leave() {
    logout()
    navigate(isDemo ? "/" : "/login")
  }

  return (
    <div className="flex flex-shrink-0 items-center gap-0.5 border-t border-border py-2 pl-6 pr-2">
      <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground" title={user?.email}>{user?.email}</span>
      <Button variant="ghost" size="icon" className="hidden lg:inline-flex" onClick={onShowShortcuts} aria-label="Keyboard shortcuts" title="Keyboard shortcuts"><Keyboard className="h-4 w-4" /></Button>
      <Button variant="ghost" size="icon" onClick={toggle} aria-label={theme === "dark" ? "Light mode" : "Dark mode"} title={theme === "dark" ? "Light mode" : "Dark mode"}>
        {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </Button>
      <Button variant="ghost" size="icon" onClick={leave} aria-label={isDemo ? "Leave demo" : "Log out"} title={isDemo ? "Leave demo" : "Log out"}><LogOut className="h-4 w-4" /></Button>
    </div>
  )
}
