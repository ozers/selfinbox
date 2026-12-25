import { createContext, useContext, useEffect, useState, useCallback } from "react"
import type { User } from "./types"
import { api, ApiError, getToken, setToken } from "./api"
import { clearDraft } from "./draft"
import { Button } from "@/components/ui/button"
import { useMockEnabled, useMockData } from "@/lib/mock-data"

interface AuthState {
  user: User | null
  loading: boolean
  login: (email: string, password: string) => Promise<void>
  register: (name: string, email: string, password: string) => Promise<void>
  logout: () => void
  updateUser: (data: { name?: string; email?: string; currentPassword?: string }) => Promise<void>
  refreshUser: () => Promise<void>
}

const AuthContext = createContext<AuthState>({
  user: null,
  loading: true,
  login: async () => {},
  register: async () => {},
  logout: () => {},
  updateUser: async () => {},
  refreshUser: async () => {},
})

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [unreachable, setUnreachable] = useState(false)
  const [loading, setLoading] = useState(() => getToken() !== null)

  const refreshUser = useCallback(async () => {
    try {
      const u = await api.get<User>("/auth/me")
      setUser(u)
    } catch (err) {
      // Only a rejected session signs the user out. An API restart or a dropped
      // connection must not throw the token away.
      if (err instanceof ApiError && err.status === 401) setUser(null)
    }
  }, [])

  useEffect(() => {
    if (!getToken()) return
    void api
      .get<User>("/auth/me")
      .then(setUser)
      .catch((err) => {
        // Anything but a rejected session (which api.ts handles): offer a retry
        // instead of a login form that would look like being signed out.
        if (!(err instanceof ApiError && err.status === 401)) setUnreachable(true)
      })
      .finally(() => setLoading(false))
  }, [])

  const login = async (email: string, password: string) => {
    const res = await api.post<{ token: string; user: User }>("/auth/login", { email, password })
    setToken(res.token)
    setUser(res.user)
  }

  const register = async (name: string, email: string, password: string) => {
    const res = await api.post<{ token: string; user: User }>("/auth/register", { name, email, password })
    setToken(res.token)
    setUser(res.user)
  }

  const logout = () => {
    setToken(null)
    setUser(null)
    clearDraft()
  }

  const updateUser = async (data: { name?: string; email?: string; currentPassword?: string }) => {
    const updated = await api.put<User>("/auth/me", data)
    setUser(updated)
  }

  if (unreachable) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-4 text-center">
        <p className="text-sm text-foreground">Can't reach the server right now.</p>
        <Button size="sm" onClick={() => window.location.reload()}>Try again</Button>
      </div>
    )
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, updateUser, refreshUser }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthState {
  const real = useContext(AuthContext)
  const mockEnabled = useMockEnabled()
  const mock = useMockData()
  if (!mockEnabled) return real
  // In demo mode the user is signed in as the mock account; mutations are
  // no-ops since there's no real backend session to update.
  return {
    user: mock.user,
    loading: false,
    login: async () => {},
    register: async () => {},
    logout: () => {},
    updateUser: async () => {},
    refreshUser: async () => {},
  }
}
