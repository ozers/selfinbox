import { AlertTriangle, CheckCircle, Clock, Send, ShieldAlert, XCircle, type LucideIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import type { DeliveryStatus, Email, ForwardStatus } from "@/lib/types"

type Tone = "default" | "success" | "warning" | "destructive" | "outline"

interface StatusInfo {
  label: string
  description: string
  tone: Tone
  icon: LucideIcon
}

const DELIVERY: Record<DeliveryStatus, StatusInfo> = {
  sending: {
    label: "Unconfirmed",
    description: "Amazon SES never confirmed this email. It may or may not have been sent, so check with the recipient before sending it again.",
    tone: "warning",
    icon: Clock,
  },
  sent: {
    label: "Sent",
    description: "Amazon SES accepted this email. The recipient's server hasn't confirmed it yet.",
    tone: "outline",
    icon: Send,
  },
  delivered: {
    label: "Delivered",
    description: "The recipient's mail server accepted this email.",
    tone: "success",
    icon: CheckCircle,
  },
  soft_bounced: {
    label: "Not delivered yet",
    description: "The recipient's server turned it away for now, for example because the mailbox is full.",
    tone: "warning",
    icon: AlertTriangle,
  },
  complained: {
    label: "Marked as spam",
    description: "A recipient reported this email as spam. Repeated reports suspend sending.",
    tone: "destructive",
    icon: ShieldAlert,
  },
  bounced: {
    label: "Bounced",
    description: "The recipient's mail server rejected this email. Check the address before trying again.",
    tone: "destructive",
    icon: XCircle,
  },
}

const FORWARD: Record<ForwardStatus, StatusInfo> = {
  forwarded: { label: "Forwarded", description: "A copy was sent to your forwarding address.", tone: "outline", icon: Send },
  delivered: { label: "Forward delivered", description: "Your forwarding address received a copy.", tone: "success", icon: CheckCircle },
  skipped: { label: "Not forwarded", description: "No copy was sent to your forwarding address.", tone: "warning", icon: AlertTriangle },
  failed: { label: "Forwarding failed", description: "The copy didn't reach your forwarding address.", tone: "destructive", icon: XCircle },
}

export function DeliveryBadge({ status }: { status: DeliveryStatus }) {
  const { label, tone, icon: Icon } = DELIVERY[status]
  return <Badge variant={tone} className="gap-1 whitespace-nowrap"><Icon className="h-3 w-3" /> {label}</Badge>
}

const ICON_TONES: Record<Tone, string> = {
  default: "text-muted-foreground",
  outline: "text-muted-foreground",
  success: "text-status-active",
  warning: "text-status-pending",
  destructive: "text-status-error",
}

/** What happened to a sent email, or to the forwarded copy of a received one. */
export function DeliveryPanel({ email, trackingOff }: { email: Email; trackingOff: boolean }) {
  const info = email.deliveryStatus ? DELIVERY[email.deliveryStatus] : email.forwardStatus && FORWARD[email.forwardStatus]
  if (!info) return null
  const detail = email.deliveryStatus ? email.deliveryDetail : email.forwardDetail
  const Icon = info.icon
  return (
    <div className="flex items-start gap-3 rounded-md bg-panel px-4 py-3 text-sm">
      <Icon className={cn("mt-0.5 h-4 w-4 flex-shrink-0", ICON_TONES[info.tone])} />
      <div className="min-w-0">
        <p>
          <span className="font-semibold">{info.label}.</span>{" "}
          <span className="text-muted-foreground">
            {trackingOff && email.deliveryStatus === "sent"
              ? "Amazon SES accepted this email. Delivery reports aren't enabled for this domain, so this won't update."
              : info.description}
          </span>
        </p>
        {detail && <p className="mt-1.5 whitespace-pre-line break-words font-mono text-[13px]">{detail}</p>}
      </div>
    </div>
  )
}
