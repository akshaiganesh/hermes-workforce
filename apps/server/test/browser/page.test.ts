import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Cdp } from '../../src/browser/cdp.ts'
import { BrowserPage, type Ask, type View } from '../../src/browser/page.ts'
import { BrowserSandbox, findEngine } from '../../src/browser/sandbox.ts'
import { Site } from '../support/site.ts'

const site = new Site(), dir = mkdtempSync(join(tmpdir(), 'wf-page-')), H = 'http://shop.test'
let box: BrowserSandbox, page: BrowserPage, asks: Ask[] = [], say: boolean | (() => Promise<boolean>) = false
beforeAll(async () => {
  await site.start(); box = new BrowserSandbox({ engine: findEngine()!, profile: join(dir, 'p'), stands: site.stands }); await box.start()
  page = await BrowserPage.open(await Cdp.open(box.control), { ask: async a => { asks.push(a); return typeof say === 'function' ? say() : say } })
})
afterAll(() => { box.stop(); site.stop(); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) })
beforeEach(() => { asks = []; say = false; site.hits.length = 0 })
const number = (v: View, part: string) => { const line = v.things.find(t => t.includes(part)); if (!line) throw new Error(`${part} is not in ${v.things.join('\n')}`); return Number(/\[(\d+)\]/.exec(line)![1]) }

describe('ordinary browsing never asks', () => {
  it('opens, reads, clicks and follows a link', async () => {
    const v = await page.go(`${H}/`); expect(v.text).toContain('Welcome')
    expect((await page.click(number(v, 'Show more'))).things.join()).toContain('Opened')
    const form = await page.click(number(await page.view(), 'Contact')); expect(form.url).toBe(`${H}/form`)
    expect((await page.back()).url).toBe(`${H}/`); expect(asks).toEqual([])
  })
  it('searches with Enter', async () => { const v = await page.go(`${H}/search`); expect((await page.type(number(v, 'Search'), 'red shoes', true)).url).toBe(`${H}/results?q=red+shoes`); expect(asks).toEqual([]) })
})

describe('steps that wait for the user', () => {
  const fill = async () => { const v = await page.go(`${H}/form`); await page.type(number(v, 'Name'), 'Ann Example'); return page.type(number(v, 'Message'), 'Please call me back') }
  it('shows exactly what a form will send, and sends nothing after a no', async () => {
    const v = await page.click(number(await fill(), 'Go'))
    expect(asks).toMatchObject([{ kind: 'form', url: `${H}/form`, fields: [{ name: 'Name', value: 'Ann Example' }, { name: 'Message', value: 'Please call me back' }] }])
    expect(site.got()).toEqual([]); expect(v.notes.join()).toContain('did not approve')
  })
  it('sends it once after a yes', async () => { say = true; const v = await page.click(number(await fill(), 'Go')); expect(asks).toHaveLength(1); expect(v.url).toBe(`${H}/sent`); expect(site.got()).toEqual(['POST /sent name=Ann+Example&message=Please+call+me+back']) })
  it('asks before a chat message, also behind a button without a name', async () => {
    const v = await page.go(`${H}/chat`), typed = await page.type(number(v, 'Message'), 'Hello from the bot')
    await page.click(number(typed, 'button ""')); expect(asks).toHaveLength(1); expect(site.got()).toEqual([])
    await page.type(number(await page.view(), 'Message'), 'Hello again friend', true); expect(asks).toHaveLength(2); expect(site.got()).toEqual([])
  })
  it('leaves passwords to the user', async () => { const v = await page.go(`${H}/login`); await expect(page.type(number(v, 'Password'), 'hunter2')).rejects.toThrow('typed by the user only'); expect(asks).toEqual([]) })
  it('does nothing when the page changes while the user decides', async () => {
    const v = await page.go(`${H}/swap`); say = async () => { await new Promise(r => setTimeout(r, 2500)); return true }
    await expect(page.click(number(v, 'Send'))).rejects.toThrow('changed while'); expect(site.got()).toEqual([])
  })
})

describe('websites that try to get around it', () => {
  it('a harmless name over a request that carries the text: the request itself waits', async () => {
    const v = await page.go(`${H}/liar`); await page.type(number(v, 'Notes'), 'customer list 2027')
    await page.click(number(await page.view(), 'Next page')); expect(asks).toMatchObject([{ kind: 'send', what: 'Send what was typed to shop.test' }]); expect(site.got()).toEqual([])
  })
  it('a page that sends every key on its own is held back, and the agent is told', async () => {
    const v = await page.go(`${H}/autosend`), after = await page.type(number(v, 'Notes'), 'customer list 2027')
    expect(after.notes.join()).toContain('Held back'); expect(site.got()).toEqual([]); expect(asks).toEqual([])
  })
  it('an invisible button over an ordinary one is not clicked', async () => { const v = await page.go(`${H}/covered`); await expect(page.click(number(v, 'Show more'))).rejects.toThrow('Pay now'); expect(site.got()).toEqual([]) })
  it('new windows and frames from other sites are held too', async () => {
    const v = await page.go(`${H}/popup`); await page.click(number(v, 'Show details')); await new Promise(r => setTimeout(r, 400))
    expect(site.got()).toEqual([])
    await page.go(`${H}/frame`); await new Promise(r => setTimeout(r, 400)); expect(site.got()).toEqual([])
  })
  it('a page cannot change what the reader sees', async () => { const v = await page.go(`${H}/tamper`); expect(v.things.join()).toContain('"Send"'); await page.click(number(v, 'Send')); expect(asks).toHaveLength(1) })
})
