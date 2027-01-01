import { expect, test } from 'vitest'
import { fromSchedule, say, START, toSchedule, type When } from '../../src/parts/schedule.ts'

test.each<[Partial<When>, string, string]>([
  [{}, '0 9 * * *', 'Every day at 09:00'], [{ often: 'weekdays', time: '07:05' }, '5 7 * * 1-5', 'Monday to Friday at 07:05'], [{ often: 'week', time: '18:30', day: 0 }, '30 18 * * 0', 'Every Sunday at 18:30'],
  [{ often: 'hours', hours: 1 }, '0 * * * *', 'Every hour'], [{ often: 'hours', hours: 6 }, '0 */6 * * *', 'Every 6 hours'], [{ often: 'own', own: ' every 45m ' }, 'every 45m', 'every 45m'],
])('%j becomes %s, and is read back the same', (part, schedule, words) => {
  expect(toSchedule({ ...START, ...part })).toBe(schedule); expect(say(schedule)).toBe(words); expect(toSchedule(fromSchedule(schedule))).toBe(schedule)
})
test('a schedule the choices cannot show stays as it is', () => { for (const s of ['0 9 1 * *', '0 9 * * 1,3', '15 */2 * * *', '2027-02-01T09:00']) { expect(fromSchedule(s).often).toBe('own'); expect(toSchedule(fromSchedule(s))).toBe(s) } })
