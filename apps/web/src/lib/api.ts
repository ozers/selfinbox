const API_BASE = (import.meta.env.VITE_API_URL ?? "") + "/api"
const TOKEN_KEY = "selfinbox-token"

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
    this.name = "ApiError"
  }
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  const token = getToken()
  const headers: Record<string, string> = {}
  if (body !== undefined) headers["Content-Type"] = "application/json"
  if (token) headers["Authorization"] = `Bearer ${token}`

  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection and try again.")
  }

  if (!res.ok) {
    // The session itself was rejected. A 401 without a token is a failed login,
    // which the login form has to show instead of reloading the page.
    if (res.status === 401 && token && path !== "/auth/login") {
      setToken(null)
      // The check at startup also runs on public pages, such as the forwarding
      // confirmation. There an old session just means being signed out.
      if (!(method === "GET" && path === "/auth/me")) window.location.href = "/login"
    }
    const data = await res.json().catch(() => null)
    throw new ApiError(res.status, data?.error || "Request failed")
  }

  // Password and email changes invalidate every token and hand this session a
  // fresh one. Without the swap the next request would sign the user out.
  const newToken = res.headers.get("X-New-Token")
  if (newToken) setToken(newToken)
  return res
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  return (await send(method, path, body)).json()
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
  put: <T>(path: string, body?: unknown) => request<T>("PUT", path, body),
  delete: <T>(path: string, body?: unknown) => request<T>("DELETE", path, body),
  // Files need the Authorization header, which a plain link or <img> can't send.
  blob: async (path: string) => (await send("GET", path)).blob(),
}
