// The unsent email. It lives in sessionStorage: a reload or a closed composer
// doesn't lose it, and it's gone with the tab.
const KEY = "selfinbox-draft"

export interface Draft {
  /** A draft never opens for another account signed in from the same tab. */
  userId: string
  from: string
  to: string
  cc: string
  subject: string
  body: string
}

export function loadDraft(userId: string): Draft | null {
  try {
    const draft = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Draft | null
    return draft?.userId === userId ? draft : null
  } catch {
    return null
  }
}

export function saveDraft(draft: Draft) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(draft))
  } catch {
    // Storage is full or off: the draft still lives while the composer is open.
  }
}

export function clearDraft() {
  sessionStorage.removeItem(KEY)
}
