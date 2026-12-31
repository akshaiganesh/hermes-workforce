/** Every call to the backend. Sign-in is a cookie that scripts cannot read, so nothing here ever handles a token. */
import type { Device, ErrorBody } from '@workforce/protocol'

export class ApiError extends Error {
  override readonly name = 'ApiError'
  /** `unreachable` and `timeout` come from here; every other code comes from the backend (see docs/API.md). */
  constructor(readonly code: string, readonly status: number, message: string) { super(message) }
}

export interface Me { deviceId: string; hermes: 'connected' | 'disconnected'; hermesTested: boolean }
export type Api = ReturnType<typeof createApi>

const unreachable = () => new ApiError('unreachable', 0, 'The backend is not reachable. Check that it is running.')

/** Changes get longer than reads: Hermes may take up to 45 seconds, and giving up early leaves the outcome unknown. */
export function createApi({ base = '', readTimeoutMs = 15_000, changeTimeoutMs = 60_000 } = {}) {
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const signal = AbortSignal.timeout(method === 'GET' ? readTimeoutMs : changeTimeoutMs)
    let response: Response, data: unknown
    try {
      response = await fetch(base + path, { method, signal, ...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) })
      // Only the backend speaks JSON. Anything else is a proxy answering in its place.
      if (!response.headers.get('content-type')?.includes('json')) throw unreachable()
      data = await response.json()
    } catch (error) {
      if (error instanceof ApiError) throw error
      throw signal.aborted ? new ApiError('timeout', 0, 'The backend took too long to answer. Try again.') : unreachable()
    }
    if (response.ok) return data as T
    const { error } = data as Partial<ErrorBody>
    throw new ApiError(error?.code ?? 'internal_error', response.status, error?.message ?? 'Something went wrong.')
  }

  return {
    me: () => call<Me>('GET', '/api/me'),
    /** The answer also holds a token, meant for other kinds of client. It is dropped here. */
    pair: async (code: string, name: string) => { await call('POST', '/api/pair', { code, name }) },
    devices: async () => (await call<{ devices: Device[] }>('GET', '/api/devices')).devices,
    removeDevice: async (id: string) => { await call('DELETE', `/api/devices/${encodeURIComponent(id)}`) },
  }
}

export const api = createApi()
export const isNotPaired = (error: unknown) => error instanceof ApiError && error.code === 'not_paired'
