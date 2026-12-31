import { expect, test } from 'vitest'
import { TextPosition } from '../../src/translate.ts'

test('gives only text not seen before', () => {
  const at = new TextPosition()
  expect(at.take({ text: 'Hello ', segment: 0, offset: 0 })).toBe('Hello ')
  expect(at.take({ text: 'world', segment: 0, offset: 6 })).toBe('world')
  expect(at.take({ text: 'Hello world again', segment: 0, offset: 0 }), 'merged replay').toBe(' again')
  expect(at.take({ text: 'world', segment: 0, offset: 6 }), 'repeat').toBe('')
})
test('a new segment starts from zero', () => {
  const at = new TextPosition(); at.take({ text: 'abc', segment: 0, offset: 0 })
  expect(at.take({ text: 'def', segment: 1, offset: 0 })).toBe('def')
})
test('counts characters the way Hermes does, so emoji do not shift the text', () => {
  const at = new TextPosition(); at.take({ text: 'hi 👍🏽 ', segment: 0, offset: 0 })
  expect(at.take({ text: 'hi 👍🏽 there', segment: 0, offset: 0 })).toBe('there')
})
test('text without a position is passed through', () => {
  expect(new TextPosition().take({ text: 'x' })).toBe('x')
})
