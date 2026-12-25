import { useEffect, useMemo, useRef, useState } from "react"
import { ImageOff } from "lucide-react"
import { Button } from "@/components/ui/button"
import { fetchAttachment } from "@/lib/hooks"
import { emailDocument, hasRemoteImages, sanitizeEmailHtml } from "@/lib/sanitize"
import type { Email } from "@/lib/types"

// Loads the images an email embeds as attachments, keyed by content id.
function useInlineImages(email: Email): Record<string, string> {
  const [images, setImages] = useState<Record<string, string>>({})

  useEffect(() => {
    const inline = email.attachments.filter((a) => a.isInline && a.contentId && !a.quarantined)
    if (inline.length === 0) return
    let stale = false
    const urls: string[] = []
    void Promise.all(
      inline.map(async (att) => {
        try {
          const url = URL.createObjectURL(await fetchAttachment(email.id, att.idx, true))
          urls.push(url)
          return [att.contentId!, url] as const
        } catch {
          return null // the image stays blank; it's still in the attachment list
        }
      }),
    ).then((entries) => {
      if (stale) urls.forEach((url) => URL.revokeObjectURL(url))
      else setImages(Object.fromEntries(entries.filter((e) => e !== null)))
    })
    return () => {
      stale = true
      urls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [email.id, email.attachments])

  return images
}

// Email HTML is hostile input. It renders in an iframe without script
// permission, so its CSS can't cover or restyle the app. allow-same-origin only
// lets us measure the height and show blob: images; with no scripts running
// inside, the frame can't use it.
function HtmlBody({ email }: { email: Email }) {
  const [showImages, setShowImages] = useState(false)
  const [height, setHeight] = useState(120)
  const observer = useRef<ResizeObserver | null>(null)
  const images = useInlineImages(email)
  const html = useMemo(() => sanitizeEmailHtml(email.bodyHtml, images), [email.bodyHtml, images])
  const blocked = !showImages && hasRemoteImages(html)

  useEffect(() => () => observer.current?.disconnect(), [])

  const handleLoad = (event: React.SyntheticEvent<HTMLIFrameElement>) => {
    const frame = event.currentTarget
    const body = frame.contentDocument?.body
    if (!body) return
    // Emails sized in vh or % take their height from the frame, so measuring at
    // the current height would make both grow forever. The wrapper keeps its
    // height meanwhile, or the page around it would lose its scroll position.
    const measure = () => {
      const current = frame.style.height
      frame.style.height = "0"
      const content = Math.ceil(Math.max(body.scrollHeight, body.getBoundingClientRect().height)) + 1
      frame.style.height = current
      setHeight(content)
    }
    observer.current?.disconnect()
    observer.current = new ResizeObserver(measure)
    observer.current.observe(body)
    measure()
  }

  return (
    <>
      {blocked && (
        <div className="flex flex-wrap items-center justify-between gap-2 mb-5 rounded-md bg-panel px-4 py-2.5 text-[13px] text-muted-foreground">
          <span className="flex items-center gap-2">
            <ImageOff className="h-3.5 w-3.5 flex-shrink-0" />
            Remote images are blocked. Loading them can tell the sender that you opened this email.
          </span>
          <Button variant="outline" size="sm" onClick={() => setShowImages(true)}>Load images</Button>
        </div>
      )}
      <div style={{ height }}>
        <iframe
          key={String(showImages)}
          title="Email content"
          sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
          srcDoc={emailDocument(html, showImages)}
          onLoad={handleLoad}
          className="block w-full border-0 bg-white dark:rounded-md dark:px-4"
          style={{ height }}
        />
      </div>
    </>
  )
}

function TextBody({ text }: { text: string }) {
  if (!text.trim()) return <p className="text-sm text-muted-foreground">This email has no text.</p>
  return (
    <div className="max-w-[70ch] text-[15px] leading-relaxed">
      {text.split("\n").map((line, i) => {
        const isQuote = line.startsWith(">") || (line.startsWith("On ") && line.includes("wrote:"))
        return (
          <p key={i} className={isQuote ? "break-words border-l-2 border-border pl-3 text-muted-foreground" : "break-words"}>
            {line || "\u00A0"}
          </p>
        )
      })}
    </div>
  )
}

export function EmailBody({ email }: { email: Email }) {
  return email.bodyHtml ? <HtmlBody email={email} /> : <TextBody text={email.bodyText} />
}
