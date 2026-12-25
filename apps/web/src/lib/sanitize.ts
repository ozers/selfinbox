import DOMPurify from "dompurify"

let hookInstalled = false

function installHook() {
  if (hookInstalled) return
  hookInstalled = true

  // Force every <a> to open in a new tab and strip Referer + window.opener.
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node.tagName === "A") {
      node.setAttribute("target", "_blank")
      node.setAttribute("rel", "noopener noreferrer nofollow")
    }
    // Remove any data:* image src that isn't an actual image MIME — blocks
    // polyglot tricks like data:text/html.
    if (node.tagName === "IMG") {
      const src = node.getAttribute("src") || ""
      if (src.startsWith("data:") && !/^data:image\/(png|jpe?g|gif|webp|svg\+xml);/i.test(src)) {
        node.removeAttribute("src")
      }
    }
  })
}

/**
 * Sanitize untrusted email HTML. Strips scripts, event handlers and dangerous
 * URL schemes, and forces links to open safely.
 *
 * `cid:` images are rewritten to the URL in `cidMap` (a blob: URL built from the
 * attachment) or dropped. That happens on the sanitized DOM, never on the raw
 * string, so a mapped value can't break out of its attribute.
 */
export function sanitizeEmailHtml(dirty: string, cidMap: Record<string, string> = {}): string {
  installHook()
  const clean = DOMPurify.sanitize(dirty, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["script", "iframe", "object", "embed", "form", "input", "button", "base", "meta", "link"],
    FORBID_ATTR: ["srcset", "formaction", "action", "ping"],
    ALLOW_DATA_ATTR: false,
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel|cid|blob):|[^a-z]|[a-z+.-]+(?:[^a-z+.:-]|$))/i,
    FORCE_BODY: true, // keeps <style> blocks that precede any content
  })

  // Edit in a document without a browsing context. An <img> created in the page's
  // own document starts loading at once, even detached, and would fire the
  // tracking pixels we block.
  const doc = new DOMParser().parseFromString(clean, "text/html")

  for (const img of doc.querySelectorAll("img[src]")) {
    const src = img.getAttribute("src") ?? ""
    if (!src.toLowerCase().startsWith("cid:")) continue
    const mapped = cidMap[src.slice(4)]
    if (mapped) img.setAttribute("src", mapped)
    else img.removeAttribute("src")
  }

  return doc.head.innerHTML + doc.body.innerHTML // a leading <style> parses into the head
}

/** Whether sanitized HTML would fetch images or backgrounds from another server. */
export function hasRemoteImages(html: string): boolean {
  return /(?:\b(?:src|background)\s*=\s*["']?|url\(\s*(?:["']|&quot;)?)(?:https?:)?\/\//i.test(html)
}

/**
 * Wrap sanitized email HTML in a document for a sandboxed iframe. The CSP is
 * what blocks remote content: unlike rewriting tags, it also covers CSS
 * backgrounds and anything the rewrite would miss.
 */
export function emailDocument(html: string, allowRemoteImages: boolean): string {
  const images = allowRemoteImages ? "data: blob: https: http:" : "data: blob:"
  return `<!doctype html><html><head>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src ${images}">
<style>
html { color-scheme: light; background: #fff }
body { margin: 0; padding: 4px 0; font: 15px/1.6 system-ui, sans-serif; color: #161616; overflow-wrap: break-word }
img { max-width: 100%; height: auto }
a { color: #1f5fae }
blockquote { margin-left: 0; padding-left: 12px; border-left: 2px solid #dededa; color: #595957 }
</style></head><body>${html}</body></html>`
}
