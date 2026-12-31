/** Short, in the reader's own time zone and language. */
export function formatTime(at: number, now = Date.now(), locale?: string): string {
  const then = new Date(at), today = new Date(now), clock = then.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  if (then.toDateString() === today.toDateString()) return clock
  return `${then.toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(then.getFullYear() !== today.getFullYear() && { year: 'numeric' }) })}, ${clock}`
}

export const Time = ({ at }: { at: number | null }) =>
  at === null ? null : <time dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString()}>{formatTime(at)}</time>
