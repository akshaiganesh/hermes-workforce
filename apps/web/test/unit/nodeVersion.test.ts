/** On Node 20 the backend's database library crashes the process without a word. These commands must explain that instead. */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const root = join(import.meta.dirname, '../../../..')

function checkOn(version: string) {
  const pretend = `data:text/javascript,Object.defineProperty(process.versions,'node',{value:'${version}'})`
  const { status, stderr } = spawnSync(process.execPath, ['--import', pretend, join(root, 'scripts/check-node.mjs')], { encoding: 'utf8' })
  return { status, stderr }
}

test('an old Node is refused, saying which one is running and what to do', () => {
  const { status, stderr } = checkOn('20.20.2')
  expect(status).toBe(1)
  expect(stderr).toContain('needs Node 22 or later')
  expect(stderr).toContain('20.20.2')
  expect(stderr).toContain('nvm install')
})

test.each(['22.0.0', '22.23.2', '24.1.0', '100.0.0'])('Node %s passes silently', version => {
  expect(checkOn(version)).toEqual({ status: 0, stderr: '' })
})

test.each(['start', 'dev', 'pair'])('"npm run %s" checks first', name => {
  const { scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  expect(scripts[`pre${name}`]).toBe('node scripts/check-node.mjs')
})

test('"npm run dev:api" goes through the checked start command', () => {
  const { scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  expect(scripts['dev:api']).toMatch(/npm start$/)
})

test('nvm picks a version the project accepts', () => {
  expect(checkOn(`${readFileSync(join(root, '.nvmrc'), 'utf8').trim()}.0.0`).status).toBe(0)
})
