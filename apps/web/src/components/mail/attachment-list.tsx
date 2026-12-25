import { useState } from "react"
import { AlertTriangle, ShieldAlert, Download, FileText, Image as ImageIcon, FileArchive, File } from "lucide-react"
import { Dialog } from "@/components/ui/dialog"
import { useToast } from "@/components/ui/toast"
import { fetchAttachment } from "@/lib/hooks"
import { cn, errorMessage } from "@/lib/utils"
import type { EmailAttachment } from "@/lib/types"

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function iconFor(contentType: string) {
  if (contentType.startsWith("image/")) return ImageIcon
  if (contentType.startsWith("text/") || contentType === "application/pdf") return FileText
  if (/(zip|tar|gzip|rar|7z)/.test(contentType)) return FileArchive
  return File
}

function isDeclaredMismatch(att: EmailAttachment): boolean {
  if (!att.declaredType || att.declaredType === "application/octet-stream") return false
  if (att.declaredType === att.contentType) return false
  const a = att.declaredType.split("/")[0]
  const b = att.contentType.split("/")[0]
  return a !== b
}

export function AttachmentList({
  attachments,
  emailId,
}: {
  attachments: EmailAttachment[]
  emailId: string
}) {
  const { toast } = useToast()
  const [confirm, setConfirm] = useState<EmailAttachment | null>(null)

  if (attachments.length === 0) return null

  const download = async (att: EmailAttachment) => {
    try {
      saveBlob(await fetchAttachment(emailId, att.idx), att.filename)
    } catch (err) {
      toast({ type: "error", title: "Download failed", description: errorMessage(err, "Please try again.") })
    }
  }

  const startDownload = (att: EmailAttachment) => {
    // For dangerous or quarantined items, route through a confirm dialog first.
    if (att.quarantined || isDeclaredMismatch(att)) {
      setConfirm(att)
      return
    }
    void download(att)
  }

  return (
    <section aria-label="Attachments" className="border-t border-border pt-5">
      <h2 className="mb-3 text-sm font-semibold">{attachments.length} attachment{attachments.length === 1 ? "" : "s"}</h2>
      <ul className="grid gap-2 sm:grid-cols-2">
        {attachments.map((att) => {
          const mismatch = isDeclaredMismatch(att)
          const Icon = att.quarantined ? ShieldAlert : mismatch ? AlertTriangle : iconFor(att.contentType)
          return (
            <li key={att.idx}>
              <button
                type="button"
                onClick={() => startDownload(att)}
                className={cn("flex h-full w-full items-start gap-3 rounded-md border p-3 text-left hover:bg-muted", att.quarantined ? "border-status-error" : mismatch ? "border-status-pending" : "border-border")}
              >
                <Icon className={cn("mt-0.5 h-4 w-4 flex-shrink-0", att.quarantined ? "text-status-error" : mismatch && "text-status-pending")} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold" title={att.filename}>{att.filename}</span>
                  <span className="block truncate text-[13px] text-muted-foreground">{formatSize(att.size)}, {att.contentType}</span>
                  {att.quarantined && <span className="block text-[13px] font-semibold text-status-error">Unsafe: {att.quarantineReason || "dangerous content"}</span>}
                  {!att.quarantined && mismatch && <span className="block text-[13px] font-semibold text-status-pending">Claims to be {att.declaredType}</span>}
                </span>
                <Download className="mt-0.5 h-4 w-4 flex-shrink-0 text-muted-foreground" />
              </button>
            </li>
          )
        })}
      </ul>

      <Dialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={confirm?.quarantined ? "Download blocked attachment?" : "Download this attachment?"}
        description={
          confirm?.quarantined
            ? `This file was flagged as unsafe: ${confirm.quarantineReason}. Files like this are a common way attackers deliver malware. Only download it if you fully trust the sender and you are sure what this file is.`
            : confirm
              ? `The sender claims this file is "${confirm.declaredType}" but it actually appears to be "${confirm.contentType}". This mismatch is sometimes used to disguise malicious files. Continue only if you trust the sender.`
              : ""
        }
        confirmLabel="Download anyway"
        confirmVariant="destructive"
        onConfirm={() => {
          if (confirm) void download(confirm)
          setConfirm(null)
        }}
      />
    </section>
  )
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
