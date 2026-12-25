import { Check, Clock, Copy } from "lucide-react"
import type { DnsRecord } from "@/lib/types"
import { useCopy } from "@/lib/use-copy"

// MX values arrive as "10 inbound-smtp…", but DNS providers ask for the
// priority in a field of its own.
function splitRecord({ type, value }: DnsRecord): { value: string; priority: string | null } {
  if (type !== "MX") return { value, priority: null }
  const [priority, host] = value.split(" ")
  return { value: host, priority }
}

function CopyField({ label, value, id, copied, onCopy }: { label: string; value: string; id: string; copied: boolean; onCopy: (value: string, id: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onCopy(value, id)}
      aria-label={`Copy ${label.toLowerCase()} ${value}`}
      className="group flex w-full min-w-0 items-start gap-2 rounded px-2 py-1 text-left hover:bg-muted"
    >
      <span className="w-14 flex-shrink-0 text-[13px] leading-5 text-muted-foreground">{label}</span>
      <span className="min-w-0 flex-1 break-all font-mono text-[13px] leading-5">{value}</span>
      {copied ? <Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-status-active" /> : <Copy className="mt-0.5 h-4 w-4 flex-shrink-0 text-muted-foreground group-hover:text-foreground" />}
    </button>
  )
}

/** Records to publish, each field copied with one click. */
export function DnsRecordList({ records }: { records: DnsRecord[] }) {
  const { copy, copiedField } = useCopy()
  const onCopy = (value: string, field: string) => void copy(value, { field })

  return (
    <ul className="divide-y divide-border border-y border-border">
      {records.map((record) => {
        const { value, priority } = splitRecord(record)
        return (
          <li key={record.id} className="grid gap-x-4 gap-y-1 py-3 sm:grid-cols-[8.5rem_minmax(0,1fr)]">
            <div className="flex items-center justify-between gap-2 px-2 pt-0.5 sm:flex-col sm:items-start sm:justify-start sm:px-0">
              <span className="font-bold">{record.type}</span>
              <span className={`inline-flex items-center gap-1 text-[13px] ${record.verified ? "text-status-active" : "text-muted-foreground"}`}>
                {record.verified ? <Check className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                {record.verified ? "Found" : "Not found yet"}
              </span>
            </div>
            <div className="min-w-0">
              <CopyField label="Name" value={record.name} id={`${record.id}-name`} copied={copiedField === `${record.id}-name`} onCopy={onCopy} />
              <CopyField label="Value" value={value} id={`${record.id}-value`} copied={copiedField === `${record.id}-value`} onCopy={onCopy} />
              {priority && <CopyField label="Priority" value={priority} id={`${record.id}-priority`} copied={copiedField === `${record.id}-priority`} onCopy={onCopy} />}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
