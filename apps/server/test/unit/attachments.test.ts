import { expect, test } from 'vitest'
import { checkFile } from '../../src/attachments.ts'

const png = Buffer.from('89504e470d0a1a0a0000', 'hex')

test('accepts images, PDFs and text', () => {
  expect(checkFile('a.PNG', png)).toEqual({ name: 'a.PNG', kind: 'image', mime: 'image/png' })
  expect(checkFile('r.pdf', Buffer.from('%PDF-1.4 x'))).toMatchObject({ kind: 'file', mime: 'application/pdf' })
  expect(checkFile('n.md', Buffer.from('# hi'))).toMatchObject({ kind: 'file', mime: 'text/markdown' })
})
test('refuses other types and files that are not what they claim', () => {
  for (const [name, data] of [['a.exe', png], ['noext', png], ['a.png', Buffer.from('<script>')], ['a.pdf', png], ['a.txt', Buffer.from([1, 0, 2])]] as const)
    expect(() => checkFile(name, data), name).toThrow(expect.objectContaining({ code: 'unsupported_file', status: 415 }))
})
test('refuses empty and oversized files', () => {
  expect(() => checkFile('a.txt', Buffer.alloc(0))).toThrow(expect.objectContaining({ code: 'empty_file' }))
  expect(() => checkFile('a.txt', Buffer.alloc(15 * 1024 * 1024 + 1, 97))).toThrow(expect.objectContaining({ code: 'file_too_large', status: 413 }))
})
test('strips folders and unsafe characters from names', () => {
  expect(checkFile('../../etc/pass wd\n@x.txt', Buffer.from('a')).name).toBe('pass_wd_x.txt')
  expect(checkFile('.hidden.txt', Buffer.from('a')).name).toBe('hidden.txt')
})
