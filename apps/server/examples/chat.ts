/** A complete client in one file: start a conversation, send a message, print the reply as it streams, answer approvals.
 *    npx tsx examples/chat.ts "your message"   (sends a real prompt: it uses your model allowance)
 *  WORKFORCE_URL changes the address. */
import WebSocket from 'ws'
import type { ServerEvent } from '@workforce/protocol'
import { createInterface } from 'node:readline/promises'

const url = process.env.WORKFORCE_URL ?? 'http://127.0.0.1:8790'
const text = process.argv[2]
if (!text) { console.error('Usage: chat.ts "message"'); process.exit(2) }

/** Every change, and the live connection, must say which page it comes from. */
const headers = { origin: url }
async function call(method: string, path: string, body?: object): Promise<any> {
  const response = await fetch(url + path, {
    method, headers: { ...headers, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body),
  })
  const json: any = await response.json()
  if (!response.ok) throw new Error(`${json.error.code}: ${json.error.message}`)
  return json
}

const { agents } = await call('GET', '/api/agents')
const agentId = agents.find((a: any) => a.isDefault).id
const base = `/api/agents/${agentId}/conversations`
const { id } = await call('POST', base, { requestId: crypto.randomUUID() })

const socket = new WebSocket(url.replace('http', 'ws') + '/api/events', { headers })
await new Promise(resolve => socket.once('open', resolve))
socket.on('message', async data => {
  const e = JSON.parse(String(data)) as ServerEvent
  if (e.type === 'conversation.state' && !e.state.running) await call('POST', `${base}/${id}/messages`, { requestId: crypto.randomUUID(), text })
  if (e.type === 'decision.needed' && e.decision.conversationId === id) {
    const d = e.decision, ask = createInterface({ input: process.stdin, output: process.stdout })
    const reply = await ask.question(`\n[${d.kind}] ${d.action}\n  ${d.choices.join(' / ')}: `); ask.close()
    await call('POST', `/api/decisions/${d.id}`, { digest: d.digest, ...(d.kind === 'approval' ? { choice: reply } : { answer: reply }) })
  }
  if (e.type !== 'conversation.event') return
  if (e.event.kind === 'text') process.stdout.write(e.event.text)
  if (e.event.kind === 'tool.started') console.log(`\n[tool] ${e.event.tool.name} ${e.event.tool.summary}`)
  if (e.event.kind === 'turn.finished') { console.log(`\n[${e.event.outcome}]`); socket.close() }
})
socket.send(JSON.stringify({ type: 'watch', agentId, conversationId: id }))
