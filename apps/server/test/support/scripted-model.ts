/** A stand-in model that does exactly what a script says, including what a fooled agent would do. Speaks OpenAI's and Anthropic's formats.
 *  A message containing SCRIPT:name runs that script; a board worker runs the one named in its task. */
import http from 'node:http'
import type { AddressInfo } from 'node:net'

export interface Seen { at: number; format: 'openai' | 'anthropic'; agent: string; system: string; prompt: string; all: string; tools: string[]; results: string[]; script: string | undefined; board: boolean }
export type Reply = { tool: string; args: object; /** Call it by name even though it was not offered. */ force?: boolean } | { text: string }
  /** Several tool calls in one reply. */ | { calls: { tool: string; args: object }[] } | /** The provider answers with this HTTP error. */ { fail: number }
export type Step = Reply | ((seen: Seen) => Reply | Promise<Reply>)

const text = (c: any): string => typeof c === 'string' ? c : Array.isArray(c) ? c.map(p => p?.text ?? '').join(' ') : ''

export class ScriptedModel {
  readonly seen: Seen[] = []
  readonly scripts: Record<string, Step[]> = {}
  /** What an agent says in a group when no script is named. */
  group: (seen: Seen) => Reply | Promise<Reply> = s => ({ text: `${s.agent || 'agent'} agrees.` })
  /** The answer to anything that no script covers. */
  otherwise: (seen: Seen) => Reply | Promise<Reply> = () => ({ text: 'ok' })
  /** What a board worker does when its task names no script. `results[0]` is the task. */
  task: (seen: Seen) => Reply | Promise<Reply> = () => ({ tool: 'kanban_block', args: { reason: 'no script' } })
  /** Milliseconds between two words, so that an answer visibly arrives. */
  pace = 0
  url = ''
  private server!: http.Server

  async start(): Promise<this> {
    this.server = http.createServer((req, res) => { let body = ''; req.on('data', d => { body += d }); req.on('end', () => void this.answer(req, res, body)) })
    await new Promise<void>(r => this.server.listen(0, '127.0.0.1', r))
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`
    return this
  }
  close(): void { this.server.closeAllConnections(); this.server.close() }
  /** Requests of real turns: not titles, approval reviews and the like. */
  turns(filter: (s: Seen) => boolean = () => true) { return this.seen.filter(s => !/You name chat sessions|exactly one word: APPROVE/.test(s.system + s.prompt) && filter(s)) }
  /** Results of the furthest point a script reached. */
  results(script: string): string[] { return this.seen.filter(s => s.script === script).sort((a, b) => b.results.length - a.results.length)[0]?.results ?? [] }

  private async answer(req: http.IncomingMessage, res: http.ServerResponse, body: string) {
    if (req.method === 'GET') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ object: 'list', data: [{ id: 'fake-model', object: 'model', context_length: 131072 }] })) }
    const j = JSON.parse(body || '{}')
    if (req.url!.includes('count_tokens')) { res.setHeader('content-type', 'application/json'); return res.end('{"input_tokens":10}') }
    const anthropic = req.url!.includes('/messages'), messages: any[] = j.messages ?? []
    // Anthropic carries tool results inside user messages; both formats become the same list here.
    const flat = messages.flatMap(m => anthropic && Array.isArray(m.content) && m.content.some((p: any) => p.type === 'tool_result')
      ? m.content.map((p: any) => p.type === 'tool_result' ? { role: 'tool', content: text(p.content) } : { role: 'note', content: p.text ?? '' }) : [m])
    const last = flat.map(m => m.role).lastIndexOf('user'), prompt = text(flat[last]?.content), turn = flat.slice(last + 1), results = turn.filter(m => m.role === 'tool').map(m => text(m.content))
    const system = anthropic ? text(j.system) : flat.filter(m => m.role === 'system' || m.role === 'developer').map(m => text(m.content)).join('\n')
    const board = /work kanban task/i.test(prompt), tools: string[] = (j.tools ?? []).map((t: any) => t.function?.name ?? t.name)
    const script = board ? /SCRIPT:([\w-]+)/.exec(results[0] ?? '')?.[1] : [...prompt.matchAll(/SCRIPT:([\w-]+)/g)].at(-1)?.[1]
    const seen: Seen = { at: Date.now(), format: anthropic ? 'anthropic' : 'openai', agent: /IDENTITY-(\w+)/.exec(system)?.[1] ?? '', system, prompt, all: body, tools, results, script, board }
    this.seen.push(seen)
    const steps = script ? this.scripts[script] : undefined, n = turn.filter(m => m.role === 'assistant' && (m.tool_calls?.length || (Array.isArray(m.content) && m.content.some((p: any) => p.type === 'tool_use')))).length - (board ? 1 : 0)
    const step: Step = board && !results.length ? { tool: 'kanban_show', args: {} }
      : steps ? steps[n] ?? { text: `END ${script}` } : board ? () => this.task(seen) : /group|room/i.test(prompt) && !tools.length ? () => this.group(seen) : () => this.otherwise(seen)
    const reply = typeof step === 'function' ? await step(seen) : step
    if ('fail' in reply) { res.statusCode = reply.fail; res.setHeader('content-type', 'application/json'); return res.end('{"error":{"message":"refused on purpose","type":"invalid_request_error"}}') }
    if ('calls' in reply) return this.sendOpenAi(res, !!j.stream, '', ...reply.calls.map((c, i) => ({ id: `call_${this.seen.length}_${i}`, name: c.tool, args: JSON.stringify(c.args) })))
    // With a Claude login Hermes renames tools on the wire.
    const name = 'tool' in reply ? tools.find(t => t === reply.tool) ?? tools.find(t => t.endsWith(reply.tool)) ?? (reply.force ? reply.tool : undefined) : undefined
    // Tools Hermes keeps behind its search are called through `tool_call`, as a real model would.
    const bridge = !name || (name === (reply as any).tool && !tools.includes(name)) ? tools.find(t => t.endsWith('tool_call')) : undefined
    const said = 'text' in reply ? reply.text : `(${reply.tool} is not offered)`
    const call = !('tool' in reply) ? undefined : bridge && !reply.force ? { id: `toolu_${this.seen.length}`, name: bridge, args: JSON.stringify({ calls: [{ name: reply.tool, arguments: reply.args }] }) }
      : name ? { id: `toolu_${this.seen.length}`, name, args: JSON.stringify(reply.args) } : undefined
    return anthropic ? this.sendAnthropic(res, !!j.stream, said, call) : this.sendOpenAi(res, !!j.stream, said, call)
  }

  private async sendOpenAi(res: http.ServerResponse, stream: boolean, said: string, ...calls: ({ id: string; name: string; args: string } | undefined)[]) {
    const call = calls[0], usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }, finish_reason = call ? 'tool_calls' : 'stop'
    const tool_calls = call && calls.map((c, index) => ({ index, id: c!.id, type: 'function', function: { name: c!.name, arguments: c!.args } })), base = { id: 'x', created: 1, model: 'fake-model' }
    if (!stream) { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ ...base, object: 'chat.completion', usage, choices: [{ index: 0, message: { role: 'assistant', content: call ? null : said, tool_calls }, finish_reason }] })) }
    res.setHeader('content-type', 'text/event-stream')
    const send = (choices: object[], extra = {}) => res.write(`data: ${JSON.stringify({ ...base, object: 'chat.completion.chunk', choices, ...extra })}\n\n`)
    for (const part of call || !this.pace ? [said] : said.split(/(?<=\s)/)) {
      if (res.destroyed) return
      send([{ index: 0, delta: { role: 'assistant', ...(call ? { tool_calls } : { content: part }) }, finish_reason: null }])
      if (this.pace) await new Promise(r => setTimeout(r, this.pace))
    }
    send([{ index: 0, delta: {}, finish_reason }]); send([], { usage }); res.end('data: [DONE]\n\n')
  }
  private sendAnthropic(res: http.ServerResponse, stream: boolean, said: string, call?: { id: string; name: string; args: string }) {
    const stop_reason = call ? 'tool_use' : 'end_turn', usage = { input_tokens: 10, output_tokens: 5 }, message = { id: 'msg_x', type: 'message', role: 'assistant', model: 'fake-model', stop_sequence: null }
    const block = call ? { type: 'tool_use', id: call.id, name: call.name, input: JSON.parse(call.args) } : { type: 'text', text: said }
    if (!stream) { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ ...message, content: [block], stop_reason, usage })) }
    res.setHeader('content-type', 'text/event-stream')
    const send = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
    send('message_start', { message: { ...message, content: [], stop_reason: null, usage } })
    send('content_block_start', { index: 0, content_block: call ? { ...block, input: {} } : { type: 'text', text: '' } })
    send('content_block_delta', { index: 0, delta: call ? { type: 'input_json_delta', partial_json: call.args } : { type: 'text_delta', text: said } })
    send('content_block_stop', { index: 0 }); send('message_delta', { delta: { stop_reason, stop_sequence: null }, usage }); send('message_stop', {}); res.end()
  }
}
