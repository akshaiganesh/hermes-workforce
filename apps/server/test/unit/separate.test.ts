import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, test } from 'vitest'
import { requireSeparate } from '../support/separate.ts'

const root = mkdtempSync(join(tmpdir(), 'wf-separate-'))
mkdirSync(join(root, 'home/.hermes'), { recursive: true }); mkdirSync(join(root, 'data'))
afterAll(() => rmSync(root, { recursive: true }))
const good = { hermesHome: join(root, 'home/.hermes'), hermesBin: join(root, 'hermes'), dataDir: join(root, 'data'), ports: [8890, 8891] }
const real = join(homedir(), '.hermes')

test('a throwaway place is accepted', () => { expect(() => requireSeparate(good)).not.toThrow() })

test.each([
  ['the real Hermes home', { hermesHome: real }], ['a folder inside it', { hermesHome: join(real, 'profiles/lab') }],
  ['a folder that contains it', { hermesHome: homedir() }], ['a detour to it', { hermesHome: `${root}/../../${real}` }],
  ['the real Hermes program', { hermesBin: join(homedir(), '.local/bin/hermes') }], ['a program inside the real Hermes', { hermesBin: join(real, 'hermes-agent/hermes') }],
  ['the real app data', { dataDir: join(homedir(), '.local/share/cluster') }], ['the real app data under its old name', { dataDir: join(homedir(), '.local/share/hermes-workforce') }], ['app data inside the real Hermes', { dataDir: join(real, 'lab') }],
  ['the port of the real backend', { ports: [8790, 8891] }], ['the port of the real web app', { ports: [8890, 8791] }],
])('refuses %s', (_, wrong) => { expect(() => requireSeparate({ ...good, ...wrong })).toThrow(/real|own/) })

test('refuses a link that leads to the real Hermes', () => {
  symlinkSync(real, join(root, 'link'))
  expect(() => requireSeparate({ ...good, hermesHome: join(root, 'link') })).toThrow(/real/)
})
