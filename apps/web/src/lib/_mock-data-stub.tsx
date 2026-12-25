import type { Domain, Email, EmailFilters, EmailSummary, Usage, User } from "./types"

// Build stub. In the `app` (install) build, vite.config.ts aliases
// `@/lib/mock-data` to this module so the demo fixture dataset never enters the
// install bundle. `app` mode never mounts the demo, so the mock context is
// always disabled and the hooks discard whatever this returns. The real
// fixtures ship only in `public` / `marketing` builds.

export function MockDataProvider({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}

export const useMockEnabled = () => false

const EMPTY = {
  user: null as User | null,
  domains: [] as Domain[],
  domain: (_id?: string): Domain | null => null,
  emails: (_filters: EmailFilters): EmailSummary[] => [],
  email: (_id?: string): Email | null => null,
  usage: {} as Usage,
  actions: { send: async () => {}, update: async () => {}, remove: async () => {} },
}

export const useMockData = () => EMPTY
