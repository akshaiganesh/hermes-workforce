import { describe, expect, it } from 'vitest'
import { carries, clickRisk, enterRisk, requestRisk, type Thing } from '../../src/browser/risk.ts'
import { isPublic } from '../../src/browser/egress.ts'

const thing = (more: Partial<Thing>): Thing => ({ tag: 'button', role: '', name: '', type: 'button', href: '', search: false, secret: false, editable: false, submits: false, form: null, ...more })
const form = (more: Partial<NonNullable<Thing['form']>> = {}) => ({ search: false, password: false, payment: false, to: 'https://a.test/', method: 'post', fields: [], ...more })

describe('what a click needs', () => {
  it.each(['Menu', 'Show more', 'Next', 'Accept all cookies', 'Accept all', 'Comments (12)', '24 reviews', 'Messages', 'Clear filters', 'Close', 'Pricing', 'Show all reviews', 'Agree to cookies'])('lets "%s" through without asking', name => expect(clickRisk(thing({ name }), false)).toBeNull())
  it.each([['Send message', 'send'], ['Send messages', 'send'], ['Post', 'send'], ['Publish now', 'send'], ['Reply', 'send'], ['Pay €20', 'pay'], ['Place your order', 'pay'], ['Buy now', 'pay'], ['Delete', 'delete'], ['Close account', 'delete'], ['Cancel subscription', 'delete'],
    ['Sign in', 'login'], ['Continue with Google', 'login'], ['Confirm', 'other'], ['Authorize app', 'other'], ['Accept cookies and pay now', 'pay']] as const)('asks before "%s"', (name, kind) => expect(clickRisk(thing({ name }), false)?.kind).toBe(kind))
  it('asks before any form is submitted, except a search', () => {
    expect(clickRisk(thing({ name: 'Go', submits: true, form: form() }), false)?.kind).toBe('form')
    expect(clickRisk(thing({ name: 'Go', submits: true, form: form({ password: true }) }), false)?.kind).toBe('login')
    expect(clickRisk(thing({ name: 'Go', submits: true, form: form({ payment: true }) }), false)?.kind).toBe('pay')
    expect(clickRisk(thing({ name: 'Search', submits: true, form: form({ search: true }) }), false)).toBeNull()
  })
  it('asks before a button that says nothing when there is unsent text', () => { expect(clickRisk(thing({ name: '➤' }), true)?.kind).toBe('form'); expect(clickRisk(thing({ name: '➤' }), false)).toBeNull() })
  it('follows links, but not ones that do something', () => {
    const link = (name: string, href: string) => clickRisk(thing({ tag: 'a', name, href }), true)
    expect(link('Sign in', 'https://a.test/login')).toBeNull(); expect(link('Contact us', 'https://a.test/contact')).toBeNull()
    expect(link('here', 'https://a.test/list/unsubscribe?u=1')?.kind).toBe('delete'); expect(link('Delete', 'https://a.test/x')?.kind).toBe('delete')
  })
  it('Enter searches freely and sends only after a yes', () => { expect(enterRisk(thing({ search: true, editable: true }))).toBeNull(); expect(enterRisk(thing({ name: 'Message', editable: true }))?.kind).toBe('send') })
})

describe('what leaves a page', () => {
  const written = ['Hello “Ann”, lunch?'], send = (body: string | undefined, more = {}) => requestRisk({ method: 'POST', url: 'https://a.test/x', body, hasBody: true, page: false, ...more }, written, [])
  it('finds written text however the page packs it', () => {
    for (const body of [JSON.stringify({ t: written[0] }), new URLSearchParams({ t: written[0]! }).toString(), `t=${encodeURIComponent(written[0]!)}`, Buffer.from(written[0]!).toString('base64')]) expect(send(body)?.kind).toBe('send')
    expect(requestRisk({ method: 'GET', url: `https://a.test/p?t=${encodeURIComponent(written[0]!)}`, body: undefined, hasBody: false, page: false }, written, [])?.kind).toBe('send')
  })
  it('lets ordinary traffic pass', () => { expect(send('{"query":"{ posts { id } }"}')).toBeNull(); expect(requestRisk({ method: 'GET', url: 'https://a.test/', body: undefined, hasBody: false, page: true }, written, [])).toBeNull() })
  it('asks when it cannot see what is sent, when a page is submitted and when something is changed', () => {
    expect(send(undefined)?.kind).toBe('send'); expect(send('a=1', { page: true })?.kind).toBe('form'); expect(send('', { method: 'DELETE', hasBody: false })?.kind).toBe('delete')
  })
  it('does not stumble over one short word', () => expect(carries('{"ok":true}', ['ok'])).toBe(false))
})

describe('which addresses count as the public internet', () => {
  it.each(['127.0.0.1', '10.1.2.3', '172.17.0.1', '192.168.1.1', '169.254.169.254', '100.100.100.100', '0.0.0.0', '224.0.0.1', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1', 'not-an-ip'])('%s does not', ip => expect(isPublic(ip)).toBe(false))
  it.each(['1.1.1.1', '93.184.216.34', '2606:4700:4700::1111'])('%s does', ip => expect(isPublic(ip)).toBe(true))
})
