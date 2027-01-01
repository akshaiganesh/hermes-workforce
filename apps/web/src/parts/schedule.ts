/** When a routine runs: a few plain choices on top of the five cron fields Hermes takes. */
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const
export type Often = 'day' | 'weekdays' | 'week' | 'hours' | 'own'
export interface When { often: Often; /** HH:MM */ time: string; day: number; hours: number; own: string }
export const START: When = { often: 'day', time: '09:00', day: 1, hours: 1, own: '' }

export function toSchedule({ often, time, day, hours, own }: When): string {
  const [h, m] = time.split(':').map(Number)
  switch (often) {
    case 'day': return `${m} ${h} * * *`
    case 'weekdays': return `${m} ${h} * * 1-5`
    case 'week': return `${m} ${h} * * ${day}`
    case 'hours': return hours === 1 ? '0 * * * *' : `0 */${hours} * * *`
    case 'own': return own.trim()
  }
}
export function fromSchedule(text: string): When {
  const f = /^(\d{1,2}) (\d{1,2}) \* \* (\*|1-5|[0-6])$/.exec(text), time = f ? `${f[2]!.padStart(2, '0')}:${f[1]!.padStart(2, '0')}` : START.time
  if (f) return { ...START, time, ...(f[3] === '*' ? { often: 'day' } : f[3] === '1-5' ? { often: 'weekdays' } : { often: 'week', day: Number(f[3]) }) }
  const h = /^0 (?:\*|\*\/(\d{1,2})) \* \* \*$/.exec(text)
  return h ? { ...START, often: 'hours', hours: Number(h[1] ?? 1) } : { ...START, often: 'own', own: text }
}
export function say(text: string): string {
  const w = fromSchedule(text)
  return w.often === 'day' ? `Every day at ${w.time}` : w.often === 'weekdays' ? `Monday to Friday at ${w.time}` : w.often === 'week' ? `Every ${DAYS[w.day]} at ${w.time}` : w.often === 'hours' ? w.hours === 1 ? 'Every hour' : `Every ${w.hours} hours` : text
}
