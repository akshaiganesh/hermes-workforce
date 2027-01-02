import { describe, expect, it } from 'vitest'
import type { ToolCall } from '@workforce/protocol'
import { doingOf } from '../../src/parts/activity.ts'

const ran = (command: string) => doingOf({ id: 't', name: 'terminal', args: { command } } as unknown as ToolCall).done

describe('a step in the terminal', () => {
  it('names the Bot that was asked', () => {
    expect(ran("hermes -p writer chat --in ~/.hermes/profiles/writer -Q -q 'Write a wish'")).toBe('Talked to Writer')
    expect(ran('cd /tmp && timeout 240 hermes --profile=scout chat -Q -q "Hi" | tail -n 20')).toBe('Talked to Scout')
  })
  it('names several once each', () => expect(ran("hermes -p scout chat -q 'a' & hermes -p writer chat -q 'b' & hermes -p scout chat -q 'c'")).toBe('Talked to Scout, Writer'))
  it('speaks of the team when they are asked in a loop', () => expect(ran("for p in scout writer; do hermes -p $p chat -Q -q 'Hi'; done")).toBe('Talked to your team'))
  it('says when it looked up the team', () => expect(ran('hermes profile list')).toBe('Checked who is on the team'))
  it('stays general for anything else', () => { expect(ran('ls ~')).toBe('Worked on your computer'); expect(ran('hermes -p writer config show')).toBe('Worked on your computer') })
})
