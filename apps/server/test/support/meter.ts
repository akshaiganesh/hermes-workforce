/** Stands between a sandboxed Hermes and a real model's provider. The key stays here, outside the sandbox; the model is fixed; and nothing is sent once a limit
 *  is reached, whatever Hermes wants. Speaks OpenAI's chat format. Every request is measured with the provider's own figures. */
import { randomUUID } from 'node:crypto'
import http from 'node:http'
import type { AddressInfo } from 'node:net'

export interface Limits { requests: number; tokens: number; /** US dollars. */ cost: number; /** Of one answer. */ output: number; /** The provider's own limit, kept by waiting. */ perMinute: number }
export interface Price { /** US dollars for a million tokens. */ input: number; cached: number; output: number }
export interface Call { at: number; /** Kept back to stay under the provider's limit per minute. */ waited: number; firstByte: number; took: number; status: number; input: number; cached: number; output: number; reasoning: number; cost: number; finish?: string; tools: string[]; text: string; error?: string; offered: string[]; size: number; servedBy?: string; /** What the provider says it charged. */ charged?: number; measured: boolean }
export interface MeterOptions { upstream: string; /** Hermes leaves reasoning out of what it sends to providers that refuse it, by their address. It sees ours, so it has to be left out here. */ dropReasoning?: boolean; headers?: Record<string, string>; key: string; model: string; context: number; limits: Limits; price: Price }

export class Meter {
  readonly calls: Call[] = []
  /** Requests turned away here because a limit was reached. */
  refused: string[] = []
  readonly secret = randomUUID()
  url = ''
  private server!: http.Server
  private line: Promise<unknown> = Promise.resolve()
  constructor(readonly o: MeterOptions) {}

  async start(): Promise<this> {
    this.server = http.createServer((req, res) => { let body = ''; req.on('data', d => { body += d }); req.on('end', () => { this.line = this.line.then(() => this.pass(req, res, body)).catch(e => { if (!res.headersSent) this.say(res, 502, String(e.message)); else res.end() }) }) })
    await new Promise<void>(r => this.server.listen(0, '127.0.0.1', r)); this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`
    return this
  }
  close() { this.server?.closeAllConnections(); this.server?.close() }

  get used() { const sum = (f: (c: Call) => number) => this.calls.reduce((n, c) => n + f(c), 0); return { requests: this.calls.length, input: sum(c => c.input), cached: sum(c => c.cached), output: sum(c => c.output), reasoning: sum(c => c.reasoning), tokens: sum(c => c.input + c.output), cost: sum(c => c.cost) } }
  private say(res: http.ServerResponse, status: number, message: string) { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ error: { message, type: 'invalid_request_error' } })) }
  private price(input: number, cached: number, output: number) { const p = this.o.price; return ((input - cached) * p.input + cached * p.cached + output * p.output) / 1e6 }

  private async pass(req: http.IncomingMessage, res: http.ServerResponse, body: string) {
    const { o } = this, { limits } = o
    if (req.headers.authorization !== `Bearer ${this.secret}`) return this.say(res, 401, 'not for you')
    if (req.method === 'GET') { res.setHeader('content-type', 'application/json'); return void res.end(JSON.stringify({ object: 'list', data: [{ id: o.model, object: 'model', context_length: o.context }] })) }
    if (!req.url!.endsWith('/chat/completions')) return this.say(res, 404, 'only chat completions')
    const j = JSON.parse(body); j.model = o.model; delete j.max_tokens; j.max_completion_tokens = limits.output; if (j.stream) j.stream_options = { include_usage: true }
    if (o.dropReasoning) for (const m of j.messages) { delete m.reasoning_content; delete m.reasoning; delete m.reasoning_details }
    const sent = JSON.stringify(j), guess = Math.ceil(sent.length / 4), used = this.used, after = used.tokens + guess + limits.output
    const over = used.requests >= limits.requests ? 'requests' : after > limits.tokens ? 'tokens' : used.cost + this.price(guess, 0, limits.output) > limits.cost ? 'cost' : ''
    if (over) { this.refused.push(over); return this.say(res, 400, `The test's limit of ${over} is reached`) }
    const asked = Date.now(); let waited = 0
    for (;;) {
      const recent = this.calls.filter(c => Date.now() - c.at - c.waited < 61_000), busy = recent.reduce((n, c) => n + c.input - c.cached + limits.output, 0)
      if (!recent.length || busy + guess + limits.output <= limits.perMinute) break
      await new Promise(r => setTimeout(r, 500)); waited = Date.now() - asked
    }
    const call: Call = { at: asked, waited, firstByte: 0, took: 0, status: 0, input: 0, cached: 0, output: 0, reasoning: 0, cost: 0, tools: [], text: '', offered: (j.tools ?? []).map((t: any) => t.function?.name), size: sent.length, measured: false }
    this.calls.push(call); const from = Date.now()
    try {
      const answer = await fetch(o.upstream + '/chat/completions', { method: 'POST', body: sent, headers: { ...o.headers, authorization: `Bearer ${o.key}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(120_000) })
      call.status = answer.status
      res.statusCode = answer.status; for (const h of ['content-type', 'retry-after']) { const v = answer.headers.get(h); if (v) res.setHeader(h, v) }
      let whole = ''; const decoder = new TextDecoder()
      for await (const part of answer.body as any) { call.firstByte ||= Date.now() - from; whole += decoder.decode(part, { stream: true }); res.write(part) }
      this.read(call, whole, answer.ok); res.end()
    } catch (e: any) { call.error = e.message; if (!res.headersSent) this.say(res, 502, 'the provider did not answer'); else res.end() }
    finally {
      call.took = Date.now() - from
      // Without the provider's figures the dearest case is counted, so that a limit can never be passed unnoticed. A refused request costs nothing.
      if (!call.measured && !(call.status >= 400)) { call.input = guess; call.output = limits.output }
      call.cost = Math.max(call.charged ?? 0, this.price(call.input, call.cached, call.output))
    }
  }

  private read(call: Call, whole: string, ok: boolean) {
    if (!ok) { call.error = whole.slice(0, 500).replaceAll(this.o.key, '***'); return }
    const parts = whole.startsWith('data:') || whole.includes('\ndata:') ? whole.split('\n').filter(l => l.startsWith('data:') && !l.includes('[DONE]')).map(l => JSON.parse(l.slice(5))) : [JSON.parse(whole)]
    for (const p of parts) {
      const c = p.choices?.[0], d = c?.delta ?? c?.message, u = p.usage ?? p.x_groq?.usage
      if (d?.content) call.text += d.content
      for (const t of d?.tool_calls ?? []) if (t.function?.name) call.tools.push(t.function.name)
      if (c?.finish_reason) call.finish = c.finish_reason
      if (p.error) call.error = JSON.stringify(p.error).slice(0, 500)
      if (typeof p.provider === 'string') call.servedBy = p.provider
      if (u) { call.measured = true; if (typeof u.cost === 'number') call.charged = u.cost; call.input = u.prompt_tokens ?? 0; call.output = u.completion_tokens ?? 0; call.cached = u.prompt_tokens_details?.cached_tokens ?? 0; call.reasoning = u.completion_tokens_details?.reasoning_tokens ?? 0 }
    }
  }
}
