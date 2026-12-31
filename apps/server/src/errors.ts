/** An error the API can show: a stable `code`, an HTTP status and a plain sentence. */
export class AppError extends Error {
  override readonly name = 'AppError'
  constructor(readonly code: string, readonly status: number, message: string) { super(message) }
}

export const hermesUnavailable = () => new AppError('hermes_unavailable', 503, 'Hermes is not reachable right now. Reconnecting.')
