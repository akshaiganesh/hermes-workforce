/** A local OpenAI-compatible model whose replies are scripted by directives in the user's message:
 *    [[tool NAME {"json":"args"}]]   call a tool (several run one after another)
 *    [[slow N]]                      stream N words, 100 ms apart
 *    [[fail]]                        answer HTTP 400
 *  Anything else is echoed. Costs nothing and never leaves this machine. */
import http from 'node:http'
import type { AddressInfo } from 'node:net'

export interface ModelRequest { model: string; messages: any[]; tools: string[]; stream: boolean }
export interface FakeModel { url: string; port: number; requests: ModelRequest[]; /** How long a task-board worker thinks before finishing. */ workerDelayMs: number; close(): Promise<void> }

const textOf = (content: unknown): string =>
  typeof content === 'string' ? content
    : Array.isArray(content) ? content.map(p => (p as any)?.text ?? (((p as any)?.type ?? '').includes('image') ? '[image part]' : '')).join(' ') : ''

export async function startFakeModel(port = 0): Promise<FakeModel> {
  const requests: ModelRequest[] = []
  const model: FakeModel = { url: '', port: 0, requests, workerDelayMs: 0,
    close: () => new Promise(r => { server.closeAllConnections(); server.close(() => r()) }) }
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', d => { body += d })
    req.on('end', async () => {
      if (req.method === 'GET') {
        res.setHeader('content-type', 'application/json')
        return res.end(JSON.stringify({ object: 'list', data: [{ id: 'fake-model', object: 'model', context_length: 131072 }] }))
      }
      const json = JSON.parse(body || '{}')
      const messages: any[] = json.messages ?? []
      requests.push({ model: json.model, messages, stream: !!json.stream, tools: (json.tools ?? []).map((t: any) => t.function?.name) })
      const lastUser = messages.map(m => m.role).lastIndexOf('user')
      const prompt = textOf(messages[lastUser]?.content)
      const toolResults = messages.slice(lastUser + 1).filter(m => m.role === 'tool')
      if (prompt.includes('[[fail]]')) {
        res.statusCode = 400
        return res.end(JSON.stringify({ error: { message: 'scripted failure', type: 'invalid_request_error' } }))
      }
      let calls = [...prompt.matchAll(/\[\[tool (\w+) (\{.*?\})\]\]/gs)].map(m => ({ name: m[1]!, args: m[2]! }))
      if (/work kanban task/i.test(prompt)) {
        if (!toolResults.length) await new Promise(r => setTimeout(r, model.workerDelayMs))
        calls = [{ name: 'kanban_complete', args: '{"summary":"done by the fake worker"}' }]
      }
      const call = json.tools?.length ? calls[toolResults.length] : undefined
      const slow = Number(/\[\[slow (\d+)\]\]/.exec(prompt)?.[1] ?? 0)
      const reply = toolResults.length ? `Tool said: ${textOf(toolResults.at(-1).content).slice(0, 300)}`
        : slow ? Array.from({ length: slow }, (_, i) => `word${i} `).join('') : `Echo: ${prompt.slice(-300)}`
      const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
      const toolCalls = call && [{ index: 0, id: `call_${requests.length}`, type: 'function', function: { name: call.name, arguments: call.args } }]
      if (!json.stream) {
        res.setHeader('content-type', 'application/json')
        return res.end(JSON.stringify({ id: 'x', object: 'chat.completion', created: 1, model: 'fake-model', usage,
          choices: [{ index: 0, message: { role: 'assistant', content: call ? null : reply, tool_calls: toolCalls }, finish_reason: call ? 'tool_calls' : 'stop' }] }))
      }
      res.setHeader('content-type', 'text/event-stream')
      const send = (choice: object | null, extra = {}) => res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1,
        model: 'fake-model', choices: choice ? [{ index: 0, finish_reason: null, ...choice }] : [], ...extra })}\n\n`)
      if (toolCalls) {
        send({ delta: { role: 'assistant', tool_calls: toolCalls } })
      } else {
        for (const word of reply.split(/(?<= )/)) {
          if (res.destroyed) return
          send({ delta: { role: 'assistant', content: word } })
          if (slow) await new Promise(r => setTimeout(r, 100))
        }
      }
      send({ delta: {}, finish_reason: toolCalls ? 'tool_calls' : 'stop' })
      send(null, { usage })
      res.end('data: [DONE]\n\n')
    })
  })
  await new Promise<void>(r => server.listen(port, '127.0.0.1', r))
  const bound = (server.address() as AddressInfo).port
  Object.assign(model, { url: `http://127.0.0.1:${bound}/v1`, port: bound })
  return model
}
