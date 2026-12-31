import type { ReactNode } from 'react'
import { renderToStaticMarkup as html } from 'react-dom/server'
import { expect, test } from 'vitest'
import { ApiError } from '../../src/api/client.ts'
import { Badge } from '../../src/ui/Badge.tsx'
import { Empty, Failed } from '../../src/ui/Empty.tsx'
import { Markdown } from '../../src/ui/Markdown.tsx'
import { More } from '../../src/ui/More.tsx'
import { formatTime, Time } from '../../src/ui/Time.tsx'

const md = (text: string) => html(<Markdown>{text}</Markdown>)

// ---- Text from agents can be written by a website --------------------------------------------------------------------

test('HTML from an agent is shown as text and never becomes part of the page', () => {
  for (const attack of ['<script>alert(1)</script>', 'a <img src=x onerror=alert(1)> b', '<iframe src="https://evil.test"></iframe>', '<a href="javascript:alert(1)">x</a>', '<style>body{display:none}</style>', '<form action="https://evil.test"><input></form>']) {
    const out = md(attack)
    expect(out, attack).not.toMatch(/<(script|img|iframe|style|form|input|a)\b/i)
    expect(out, attack).toContain('&lt;')
  }
})

test('an image is a link that loads nothing until it is opened, so opening a chat tells no other server', () => {
  const out = md('![Map](https://evil.test/pixel.png?chat=1)')
  expect(out).not.toContain('<img')
  expect(out).toMatch(/<a href="https:\/\/evil\.test\/pixel\.png\?chat=1"[^>]*>Image: Map<\/a>/)
  expect(md('![](https://evil.test/a.png)')).toContain('Image: https://evil.test/a.png')
  expect(md('![x](data:image/svg+xml;base64,AAAA)')).not.toMatch(/<(img|a)\b/)
})

test('only web and mail addresses become links; the rest stays text', () => {
  for (const address of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'file:///etc/passwd', '/api/devices', '//evil.test', 'vbscript:x', '#top']) {
    const out = md(`[press here](${address})`)
    expect(out, address).not.toContain('<a')
    expect(out, address).toContain('press here')
  }
  expect(md('[mail](mailto:a@example.com)')).toContain('href="mailto:a@example.com"')
})

test('a link opens outside the app, cannot reach back into it and shows where it leads', () => {
  const out = md('[your bank](https://evil.test/login)')
  expect(out).toContain('target="_blank"')
  expect(out).toContain('rel="noopener noreferrer"')
  expect(out).toContain('title="https://evil.test/login"')
})

test('an unfinished answer that is still arriving is drawn without an error', () => {
  const whole = '# Leads\n\n| Clinic | Site |\n|---|---|\n| **A** | [a](https://a.test) |\n\n```js\nconst x = 1\n```\n\n1. one\n   - two ~~three~~ ![i](https://a.test/i.png)'
  for (let i = 0; i <= whole.length; i++) expect(() => md(whole.slice(0, i))).not.toThrow()
})

test('tables, lists, code and headings; headings stay below the title of the page', () => {
  const out = md('# Top\n\n## Next\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n- [x] done\n\n`code`')
  expect(out).toContain('<h3>Top</h3>')
  expect(out).toContain('<h4>Next</h4>')
  expect(out).toMatch(/<div[^>]*tabindex="0"[^>]*><table>/) // wide tables scroll on their own, also by keyboard
  expect(out).toContain('<code>code</code>')
})

// ---- States ----------------------------------------------------------------------------------------------------------

test('a status is always words, never colour alone', () => {
  const out = html(<Badge kind="good">Available</Badge>)
  expect(out).toContain('Available')
  expect(out).toMatch(/aria-hidden="true"/)
})

test('an empty list says so and can offer the next step', () => {
  const out = html(<Empty title="No chats yet" action={<button>New chat</button>}>Start one with any agent.</Empty>)
  expect(out).toContain('No chats yet'); expect(out).toContain('Start one with any agent.'); expect(out).toContain('New chat')
})

test('a failure shows the reason from the backend and a way to try again', () => {
  const out = html(<Failed error={new ApiError('hermes_unavailable', 503, 'Hermes is not connected.')} onRetry={() => {}} />)
  expect(out).toContain('role="alert"'); expect(out).toContain('Hermes is not connected.'); expect(out).toContain('Try again')
  expect(html(<Failed error={new Error('x is undefined')} />)).toContain('Something went wrong.') // program errors are not for reading
})

test('the next page: offered while there is one, not twice at once, and a failed page can be repeated', () => {
  const more = (p: Partial<Parameters<typeof More>[0]>): ReactNode => <More hasMore loading={false} error={null} onMore={() => {}} {...p}>Show older</More>
  expect(html(more({}))).toContain('Show older')
  expect(html(more({ hasMore: false }))).toBe('')
  expect(html(more({ loading: true }))).toContain('disabled')
  expect(html(more({ error: new ApiError('timeout', 0, 'Too slow.') }))).toMatch(/Too slow\..*Try again/)
})

// ---- Time ------------------------------------------------------------------------------------------------------------

test('times are short: only the clock today, with the date before that, with the year before this year', () => {
  const now = new Date(2026, 11, 31, 18, 0).getTime(), at = (...a: [number, number, number, number, number]) => formatTime(new Date(...a).getTime(), now, 'en-GB')
  expect(at(2026, 11, 31, 9, 5)).toBe('09:05')
  expect(at(2026, 11, 30, 9, 5)).toBe('30 Dec, 09:05')
  expect(at(2025, 11, 30, 9, 5)).toBe('30 Dec 2025, 09:05')
})

test('a time carries its exact value, and an unknown time shows nothing', () => {
  expect(html(<Time at={0} />)).toContain('dateTime="1970-01-01T00:00:00.000Z"')
  expect(html(<Time at={null} />)).toBe('')
})
