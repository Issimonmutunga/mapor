import type { Assignment, MapClass, PlaceEntry, Project, UnitCollection, User } from './types'

export type AuthConfig = { google_client_id: string; google_custom?: boolean; dev_login: boolean }

export type CreditPack = { pack_id: string; name: string; credits: number; price_kes: number }
export type CreditTxn = { transaction_id: string; transaction_type: string; amount: string; reference: string; status: string; created_at: string }
export type Wallet = {
  balance: number; packs: CreditPack[]; map_download_cost: number
  payments_enabled: boolean; test_topups: boolean; history: CreditTxn[]
}
export type MapExportOptions = {
  constituency_id: string; export_id: string; title: string; subtitle: string
  style: 'light' | 'dark'; labels: 'names' | 'codes'
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    credentials: 'same-origin',
    ...init,
    headers: { 'Content-Type': 'application/json', 'X-Mapor': '1', ...(init.headers || {}) },
  })
  if (!res.ok) {
    let detail = res.statusText
    try {
      const body = await res.json()
      detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail)
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, detail)
  }
  return res.json() as Promise<T>
}

const post = <T>(path: string, body: unknown) => request<T>(path, { method: 'POST', body: JSON.stringify(body) })
const patch = <T>(path: string, body: unknown) => request<T>(path, { method: 'PATCH', body: JSON.stringify(body) })
const del = <T>(path: string) => request<T>(path, { method: 'DELETE' })

export type AssignmentOp = { operation_id: string; unit_ids: string[]; class_id: string | null; expected?: Record<string, string> }
export type AssignmentResult = {
  results: { operation_id: string; status: 'applied' | 'partial' | 'conflict' | 'duplicate'; conflicts: string[] }[]
  assignments: Assignment[]
  removed: string[]
}

/**
 * Wait until the backend answers. The free Render host sleeps when idle and takes up to a
 * minute to start; meanwhile the proxy returns errors, so keep asking /health.
 */
export async function waitForServer(onSlow: () => void, timeoutMs = 120_000): Promise<boolean> {
  const start = Date.now()
  const slow = window.setTimeout(onSlow, 2500)
  try {
    while (Date.now() - start < timeoutMs) {
      try {
        const res = await fetch('/api/health', { cache: 'no-store' })
        if (res.ok) return true
      } catch {
        /* still waking */
      }
      await new Promise((r) => window.setTimeout(r, 3000))
    }
    return false
  } finally {
    window.clearTimeout(slow)
  }
}

export const api = {
  authConfig: () => request<AuthConfig>('/auth/config'),
  me: () => request<User>('/auth/me'),
  googleLogin: (credential: string) => post<User>('/auth/google', { credential }),
  googleCode: (code: string) => post<User>('/auth/google-code', { code }),
  wallet: () => request<Wallet>('/credits'),
  testTopUp: (pack_id: string, reference: string) => post<{ balance: number }>('/credits/test-topup', { pack_id, reference }),
  paystackStart: (pack_id: string) => post<{ authorization_url: string; reference: string }>('/credits/paystack/start', { pack_id }),
  paystackVerify: (reference: string) =>
    post<{ status: string; credits_added: number; balance: number }>('/credits/paystack/verify', { reference }),
  mapPreview: (projectId: string, o: MapExportOptions) => post<{ svg: string }>(`/projects/${projectId}/map/preview`, o),
  mapDownload: (projectId: string, o: MapExportOptions) =>
    post<{ svg: string; charged: boolean; balance: number }>(`/projects/${projectId}/map/download`, o),
  devLogin: (email: string) => post<User>('/auth/dev-login', { email }),
  logout: () => post('/auth/logout', {}),

  counties: () => request<UnitCollection>('/geography/counties'),
  constituencies: () => request<UnitCollection>('/geography/constituencies'),
  outline: () => request<UnitCollection>('/geography/outline'),
  placeIndex: () => request<PlaceEntry[]>('/geography/index'),
  wards: (constituencyId: string) => request<UnitCollection>(`/geography/wards?constituency_id=${encodeURIComponent(constituencyId)}`),

  projects: () => request<Project[]>('/projects'),
  createProject: (project_name: string, description = '') => post<Project>('/projects', { project_name, description }),
  updateProject: (id: string, fields: Partial<Pick<Project, 'project_name' | 'description'>>) => patch<Project>(`/projects/${id}`, fields),
  archiveProject: (id: string) => del(`/projects/${id}`),

  classes: (projectId: string) => request<MapClass[]>(`/projects/${projectId}/classes`),
  createClass: (projectId: string, c: Pick<MapClass, 'class_name' | 'colour_hex' | 'description'>) =>
    post<MapClass>(`/projects/${projectId}/classes`, c),
  updateClass: (id: string, c: Partial<Pick<MapClass, 'class_name' | 'colour_hex' | 'description'>>) => patch<MapClass>(`/classes/${id}`, c),
  deleteClass: (id: string) => del<{ unclassified_units: number }>(`/classes/${id}`),

  assignments: (projectId: string) => request<Assignment[]>(`/projects/${projectId}/assignments`),
  applyAssignments: (projectId: string, operations: AssignmentOp[]) =>
    post<AssignmentResult>(`/projects/${projectId}/assignments`, { operations }),

  exportUrl: (projectId: string, format: 'csv' | 'json' | 'geojson') => `/api/projects/${projectId}/export?format=${format}`,
}
