/** The server also gives out the built web app, and nothing else from the disk. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Fastify from 'fastify'
import { expect, test } from 'vitest'
import { servePages } from '../../src/pages.ts'
import { Voice } from '../../src/voice.ts'

test('pages, files with long lives, and no way out of the folder', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wf-web-')), dir = join(root, 'dist'); mkdirSync(join(dir, 'assets'), { recursive: true }); writeFileSync(join(dir, 'index.html'), 'THEAPP'); writeFileSync(join(dir, 'assets/a-1.js'), 'CODE'); writeFileSync(join(root, 'secret'), 'SECRET')
  const app = Fastify(); servePages(app, dir); const get = (url: string) => app.inject(url)
  for (const url of ['/', '/chats/scout', '/index.html?x=1']) { const r = await get(url); expect(r.body).toBe('THEAPP'); expect(r.headers['content-security-policy']).toContain("frame-ancestors 'none'") }
  const js = await get('/assets/a-1.js'); expect(js.body).toBe('CODE'); expect(js.headers['content-type']).toContain('javascript'); expect(js.headers['cache-control']).toContain('immutable')
  for (const url of ['/../secret', '/%2e%2e/secret', '/assets/../../secret', '/assets/%2e%2e%2f%2e%2e%2fsecret']) expect((await get(url)).body).not.toContain('SECRET')
  expect((await get('/api/nothing')).body).not.toBe('THEAPP'); expect((await get('/assets/gone.js')).body).not.toBe('THEAPP'); await app.close(); rmSync(root, { recursive: true })
})
test('voice: only sound goes in, only sound comes out, and signs are not read aloud', async () => {
  const sent: any[] = [], voice = new Voice({ http: async (_m: string, path: string, body: any) => { sent.push(body); return path.endsWith('speak') ? { data_url: 'data:audio/mpeg;base64,AA==' } : { transcript: 'hello there' } } } as any)
  expect(await voice.transcribe(Buffer.from('x'), 'audio/webm;codecs=opus')).toBe('hello there'); expect(sent[0]).toEqual({ data_url: 'data:audio/webm;base64,eA==', mime_type: 'audio/webm' }); await expect(voice.transcribe(Buffer.from('x'), 'text/html')).rejects.toThrow('not a sound')
  expect(await voice.speak('# Hi **you**, see [the page](https://x.example/a) `now`')).toMatch(/^data:audio/); expect(sent[1].text).toBe('Hi you, see the page now'); await expect(voice.speak('```\ncode\n```')).rejects.toThrow('nothing to read')
})
