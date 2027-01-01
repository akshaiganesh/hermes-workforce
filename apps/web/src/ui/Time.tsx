/** Short, in the reader's own time zone and language. */
export function formatTime(at: number, now = Date.now(), locale?: string): string {
  const then = new Date(at), today = new Date(now), clock = then.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  if (then.toDateString() === today.toDateString()) return clock
  return `${then.toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(then.getFullYear() !== today.getFullYear() && { year: 'numeric' }) })}, ${clock}`
}

const dayOf = (at: number) => new Date(new Date(at).toDateString()).getTime()
const daysAgo = (at: number, now: number) => Math.round((dayOf(now) - dayOf(at)) / 86_400_000)
/** As short as a list allows: the clock today, then the day, then the date. */
export function formatShort(at: number, now = Date.now(), locale?: string): string {
  const then = new Date(at), days = daysAgo(at, now)
  if (days <= 0) return then.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
  if (days === 1) return 'Yesterday'
  return then.toLocaleDateString(locale, days < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'short' })
}
export const formatClock = (at: number, locale?: string) => new Date(at).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
/** Between messages: the day and the clock. */
export function formatMoment(at: number, now = Date.now(), locale?: string): string {
  const then = new Date(at), days = daysAgo(at, now), clock = then.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
  return days <= 0 ? clock : `${days === 1 ? 'Yesterday' : then.toLocaleDateString(locale, days < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'short', ...(then.getFullYear() !== new Date(now).getFullYear() && { year: 'numeric' }) })} ${clock}`
}

export const Time = ({ at }: { at: number | null }) =>
  at === null ? null : <time dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString()}>{formatTime(at)}</time>
