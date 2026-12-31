/** The HTTP and WebSocket API. Handlers stay thin: check, call one module, answer. */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import swagger from '@fastify/swagger'
import { Type as T, type TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import websocket from '@fastify/websocket'
import Fastify, { type FastifyRequest } from 'fastify'
import * as P from '@workforce/protocol'
import { ActivityLog } from './activity.ts'
import { Agents } from './agents.ts'
import { Attachments, MAX_FILE_BYTES } from './attachments.ts'
import { Auth } from './auth.ts'
import type { Config } from './config.ts'
import { Conversations } from './conversations.ts'
import { openDatabase } from './db.ts'
import { Decisions } from './decisions.ts'
import { AppError } from './errors.ts'
import { Groups } from './groups.ts'
import { HermesConnection } from './hermes/connection.ts'
import { TESTED_HERMES } from './hermes/version.ts'
import { Live } from './live.ts'
import { Once } from './once.ts'
import { redact } from './redact.ts'
import { SecurityMonitor, type Security } from './security/monitor.ts'
import { Workforce } from './security/workforce.ts'
import { Tasks } from './tasks.ts'

const COOKIE = 'workforce_device'
const COOKIE_LIFE_S = 180 * 86_400

declare module 'fastify' { interface FastifyRequest { deviceId: string } interface FastifyContextConfig { open?: boolean } }

export type WorkforceServer = Awaited<ReturnType<typeof buildServer>>

/** `options` is for tests only: main.ts never passes it, so the checks cannot be configured away. */
export async function buildServer(config: Config, options: { security?: Security } = {}) {
  const memory = config.dataDir === ':memory:'
  if (!memory) mkdirSync(config.dataDir, { recursive: true, mode: 0o700 })
  const db = openDatabase(memory ? ':memory:' : join(config.dataDir, 'workforce.db'))
  const auth = new Auth(db), activity = new ActivityLog(db), once = new Once(db)
  const hermes = new HermesConnection({ bin: config.hermesBin })
  const agents = new Agents(hermes), decisions = new Decisions(activity)
  const monitor = new SecurityMonitor(hermes, db), security = options.security ?? monitor
  const conversations = new Conversations(hermes, agents, decisions, activity, security)
  const groups = new Groups(hermes, agents, decisions, activity, db, security)
  const tasks = new Tasks(hermes, agents, activity, db, security)
  const workforce = options.security ? undefined : new Workforce(monitor, tasks, groups, conversations)
  const attachments = new Attachments(db, conversations)
  const live = new Live(conversations, id => !!db.prepare('SELECT 1 FROM devices WHERE id = ?').get(id))

  const app = Fastify({
    bodyLimit: 1024 * 1024, forceCloseConnections: true, requestTimeout: 120_000,
    logger: { level: config.logLevel, redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
      // The path only: a query can hold search words.
      serializers: { req: (r: FastifyRequest) => ({ method: r.method, path: r.url.split('?')[0] }), err: (e: Error) => ({ type: e.name, message: redact(e.message), stack: redact(e.stack ?? '') }) as any } },
  }).withTypeProvider<TypeBoxTypeProvider>()

  const status = () => hermes.connected ? 'connected' as const : 'disconnected' as const
  hermes.on('state', state => { app.log.info({ hermes: state }, 'Hermes connection'); live.broadcast({ type: 'status', hermes: state }) })
  conversations.on('changed', agentId => live.broadcast({ type: 'conversations.changed', agentId }))
  decisions.on('needed', decision => live.broadcast({ type: 'decision.needed', decision }))
  decisions.on('settled', id => live.broadcast({ type: 'decision.settled', id }))
  groups.on('changed', groupIds => live.broadcast({ type: 'groups.changed', groupIds }))
  tasks.on('changed', taskIds => live.broadcast({ type: 'tasks.changed', taskIds }))
  monitor.on('changed', state => { app.log.info({ healthy: state.healthy, problems: state.problems.map(p => p.code) }, 'Guard'); live.broadcast({ type: 'security', state }) })
  activity.on('added', item => live.broadcast({ type: 'activity', item }))

  // ---- Who may call -------------------------------------------------------------------------------------------------------

  const allowedOrigins = new Set(config.origins)
  const allowedHosts = new Set(config.origins.map(o => new URL(o).host))
  const allowSelf = (port: number) => { for (const h of ['127.0.0.1', 'localhost']) { allowedHosts.add(`${h}:${port}`); allowedOrigins.add(`http://${h}:${port}`) } }
  if (config.port) allowSelf(config.port)

  app.decorateRequest('deviceId', '')
  app.addHook('onRequest', async (request, reply) => {
    reply.headers({ 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' })
    // Stops other websites reaching this server through a name they control, or through the user's browser.
    if (!allowedHosts.has(request.headers.host ?? '')) throw new AppError('wrong_host', 421, 'This server does not answer to that address.')
    const { origin } = request.headers
    if (origin !== undefined && !allowedOrigins.has(origin)) throw new AppError('wrong_origin', 403, 'Requests from that website are not allowed.')
    if (request.routeOptions.config.open) return
    const bearer = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1]
    const cookie = new RegExp(`(?:^|; )${COOKIE}=([^;]+)`).exec(request.headers.cookie ?? '')?.[1]
    const deviceId = auth.authenticate(bearer ?? cookie ?? '')
    if (!deviceId) throw new AppError('not_paired', 401, 'This device is not paired.')
    // A browser sends the cookie by itself, so a change (or a live connection) must prove which page asked.
    const changes = !['GET', 'HEAD'].includes(request.method) || request.headers.upgrade !== undefined
    if (!bearer && changes && origin === undefined) throw new AppError('wrong_origin', 403, 'The Origin header is missing.')
    request.deviceId = deviceId
  })

  // Node stops tracking a socket once it asks for an upgrade. If we refused it, close it, or shutdown would wait for it.
  app.addHook('onResponse', async request => { if (request.headers.upgrade !== undefined && !request.ws) request.raw.socket.destroySoon() })

  app.setErrorHandler((error: any, request, reply) => {
    let known: AppError
    if (error instanceof AppError) known = error
    else if (error.validation) known = new AppError('invalid_request', 400, error.message)
    else if (error.name === 'JsonRpcGatewayError') {
      request.log.warn({ err: error, reason: error.data?.reason }, 'Hermes refused a request')
      known = new AppError('hermes_refused', 409, redact(error.message))
    } else if (error.statusCode >= 400 && error.statusCode < 500) known = new AppError('invalid_request', error.statusCode, error.message)
    else { request.log.error({ err: error }, 'Unexpected error'); known = new AppError('internal_error', 500, 'Something went wrong. See the server log.') }
    return reply.status(known.status).send({ error: { code: known.code, message: known.message } })
  })
  app.setNotFoundHandler(() => { throw new AppError('not_found', 404, 'There is nothing at this address.') })

  await app.register(swagger, {
    openapi: {
      info: { title: 'Hermes Workforce', version: '0.1.0', description: 'Private API of the Hermes workforce app. Live events use the WebSocket at /api/events; see docs/API.md.' },
      components: { securitySchemes: { device: { type: 'http', scheme: 'bearer' } } }, security: [{ device: [] }],
    },
    hideUntagged: true,
  })
  await app.register(websocket, { options: { maxPayload: 64 * 1024 } })
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: MAX_FILE_BYTES + 1 }, (_request, body, done) => done(null, body))

  // ---- Routes -------------------------------------------------------------------------------------------------------------

  const Ok = T.Object({ ok: T.Boolean() }), ok = { ok: true }
  const describe = (tag: string, summary: string) => ({ tags: [tag], summary })
  const Limit = (fallback: number, maximum: number) => T.Integer({ minimum: 1, maximum, default: fallback })
  const Title = T.String({ minLength: 1, maxLength: 200 }), Body = T.String({ minLength: 1, maxLength: 100_000 })
  const Ref = T.String({ minLength: 1, maxLength: 200 })
  const AgentRef = T.Object({ agentId: Ref }), ConversationRef = T.Object({ agentId: Ref, id: Ref }), ItemRef = T.Object({ id: Ref })

  await app.register(async scope => {
    const api = scope.withTypeProvider<TypeBoxTypeProvider>()

    api.get('/healthz', { config: { open: true }, schema: { ...describe('Server', 'Is the server running'), security: [], response: { 200: Ok } } }, () => ok)
    api.get('/readyz', { config: { open: true }, schema: { ...describe('Server', 'Is Hermes connected'), security: [], response: { 200: Ok, 503: Ok } } },
      async (_, reply) => { reply.status(hermes.connected ? 200 : 503); return { ok: hermes.connected } })
    api.get('/api/openapi.json', { schema: { hide: true } }, () => app.swagger())
    api.get('/api/me', { schema: { ...describe('Server', 'This device and the Hermes connection'), response: { 200: T.Object({
      deviceId: T.String(), hermes: T.Union([T.Literal('connected'), T.Literal('disconnected')]),
      hermesTested: T.Boolean({ description: 'False when Hermes was updated after this app was last tested against it.' }) }) } } },
      request => ({ deviceId: request.deviceId, hermes: status(), hermesTested: hermes.codeSha === undefined || hermes.codeSha === TESTED_HERMES }))

    api.post('/api/pair', { config: { open: true }, schema: { ...describe('Devices', 'Exchange a one-time code for a device token'), security: [],
      body: T.Object({ code: T.String({ maxLength: 40 }), name: T.String({ minLength: 1, maxLength: 60 }) }), response: { 200: T.Object({ deviceId: T.String(), token: T.String() }) } } },
      async (request, reply) => {
        const paired = auth.pair(request.body.code, request.body.name)
        activity.add({ key: `device:${paired.deviceId}`, kind: 'device.paired', text: `Paired a device: ${request.body.name}` })
        reply.header('set-cookie', `${COOKIE}=${paired.token}; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=${COOKIE_LIFE_S}`)
        return paired
      })
    api.get('/api/devices', { schema: { ...describe('Devices', 'Paired devices'), response: { 200: T.Object({ devices: T.Array(P.Device) }) } } },
      request => ({ devices: auth.devices(request.deviceId) }))
    api.delete('/api/devices/:id', { schema: { ...describe('Devices', 'Remove a device and close its connections'), params: ItemRef, response: { 200: Ok } } }, request => {
      if (!auth.revoke(request.params.id)) throw new AppError('device_not_found', 404, 'That device is not paired.')
      live.disconnect(request.params.id)
      return ok
    })

    api.get('/api/agents', { schema: { ...describe('Agents', 'Agents Hermes serves'), response: { 200: T.Object({ agents: T.Array(P.Agent) }) } } }, async () => ({ agents: await agents.list() }))

    const chats = '/api/agents/:agentId/conversations'
    api.get(chats, { schema: { ...describe('Conversations', 'List conversations, most recent first'), params: AgentRef,
      querystring: T.Object({ limit: Limit(50, 200), before: T.Optional(T.String()), search: T.Optional(T.String({ maxLength: 200 })) }),
      response: { 200: T.Object({ conversations: T.Array(P.Conversation), older: T.Union([T.String(), T.Null()]) }) } } },
      request => conversations.list(request.params.agentId, request.query))
    api.post(chats, { schema: { ...describe('Conversations', 'Start a conversation'), params: AgentRef, body: T.Object({ requestId: P.RequestId, title: T.Optional(Title), workforce: T.Optional(T.Boolean({ description: 'A chat where Main Hermes plans and hands out work: safe tools only, without saved memory. Needs a healthy guard.' })) }), response: { 200: P.ConversationState } } },
      request => conversations.create(request.params.agentId, request.body.requestId, request.body.title, request.body.workforce))
    api.get(`${chats}/:id`, { schema: { ...describe('Conversations', 'Current state: running reply, queue and open decisions'), params: ConversationRef, response: { 200: P.ConversationState } } },
      request => conversations.state(request.params.agentId, request.params.id))
    api.patch(`${chats}/:id`, { schema: { ...describe('Conversations', 'Rename or archive'), params: ConversationRef,
      body: T.Object({ requestId: P.RequestId, title: T.Optional(Title), archived: T.Optional(T.Boolean()) }), response: { 200: Ok } } },
      async request => { await conversations.update(request.params.agentId, request.params.id, request.body.requestId, request.body); return ok })
    api.get(`${chats}/:id/messages`, { schema: { ...describe('Conversations', 'History, newest page first'), params: ConversationRef,
      querystring: T.Object({ limit: Limit(50, 200), before: T.Optional(T.String()) }), response: { 200: P.MessagePage } } },
      request => conversations.messages(request.params.agentId, request.params.id, request.query))
    api.post(`${chats}/:id/messages`, { schema: { ...describe('Conversations', 'Send a message. The reply streams over the WebSocket'), params: ConversationRef,
      body: T.Object({ requestId: P.RequestId, text: Body, attachmentIds: T.Optional(T.Array(T.String(), { maxItems: 10 })) }), response: { 202: Ok } } },
      async (request, reply) => {
        const { requestId, text, attachmentIds = [] } = request.body
        const { images, fileRefs } = attachments.resolve(request.params.id, attachmentIds)
        await conversations.send(request.params.agentId, request.params.id, { requestId, images, text: [text, ...fileRefs].join('\n') })
        return reply.status(202).send(ok)
      })
    api.post(`${chats}/:id/interrupt`, { schema: { ...describe('Conversations', 'Stop the running reply'), params: ConversationRef, response: { 200: T.Object({ interrupted: T.Boolean() }) } } },
      async request => ({ interrupted: await conversations.interrupt(request.params.agentId, request.params.id) }))
    api.post(`${chats}/:id/attachments`, { schema: { ...describe('Conversations', 'Upload a file (raw bytes, up to 15 MB) to send with a message'), consumes: ['application/octet-stream'],
      params: ConversationRef, querystring: T.Object({ name: T.String({ minLength: 1, maxLength: 255 }) }), response: { 200: P.Attachment } } },
      request => {
        if (!Buffer.isBuffer(request.body)) throw new AppError('invalid_request', 415, 'Send the file as application/octet-stream.')
        return attachments.add(request.params.agentId, request.params.id, request.query.name, request.body)
      })

    api.get('/api/decisions', { schema: { ...describe('Decisions', 'Approvals and questions waiting for you'), response: { 200: T.Object({ decisions: T.Array(P.Decision) }) } } }, () => ({ decisions: decisions.list() }))
    api.post('/api/decisions/:id', { schema: { ...describe('Decisions', 'Answer once: a choice for an approval, or text for a question'), params: ItemRef,
      body: T.Object({ choice: T.Optional(T.String()), answer: T.Optional(T.String({ maxLength: 10_000 })) }), response: { 200: Ok } } },
      async request => { await decisions.answer(request.params.id, request.body); return ok })

    api.get('/api/groups', { schema: { ...describe('Groups', 'List groups'), querystring: T.Object({ limit: Limit(50, 100), offset: T.Integer({ minimum: 0, default: 0 }) }),
      response: { 200: T.Object({ groups: T.Array(P.Group), nextOffset: T.Union([T.Number(), T.Null()]) }) } } }, request => groups.list(request.query))
    api.post('/api/groups', { schema: { ...describe('Groups', 'Create a group of two to six agents'), response: { 200: P.Group },
      body: T.Object({ requestId: P.RequestId, name: T.String({ minLength: 1, maxLength: 80 }), agentIds: T.Array(Ref, { minItems: 2, maxItems: 6, uniqueItems: true }) }) } },
      request => groups.create(request.body.requestId, request.body.name, request.body.agentIds))
    api.get('/api/groups/:id', { schema: { ...describe('Groups', 'Who is working, and open decisions'), params: ItemRef, response: { 200: P.GroupState } } }, request => groups.state(request.params.id))
    api.get('/api/groups/:id/messages', { schema: { ...describe('Groups', 'Newest messages, older ones (before) or new ones (after)'), params: ItemRef,
      querystring: T.Object({ limit: Limit(50, 100), before: T.Optional(T.Integer({ minimum: 1 })), after: T.Optional(T.Integer({ minimum: 0 })) }),
      response: { 200: T.Object({ messages: T.Array(P.GroupMessage), older: T.Union([T.Number(), T.Null()]), latestSeq: T.Number(), hasMore: T.Boolean() }) } } },
      request => groups.messages(request.params.id, request.query))
    api.post('/api/groups/:id/messages', { schema: { ...describe('Groups', 'Send to the group'), params: ItemRef, body: T.Object({ requestId: P.RequestId, text: Body }), response: { 202: Ok } } },
      async (request, reply) => { await groups.send(request.params.id, request.body.requestId, request.body.text); return reply.status(202).send(ok) })
    api.post('/api/groups/:id/stop', { schema: { ...describe('Groups', 'Stop everyone working in the group'), params: ItemRef, response: { 200: Ok } } },
      async request => { await groups.stopWork(request.params.id); return ok })

    api.get('/api/tasks', { schema: { ...describe('Tasks', 'Tasks, newest first'), querystring: T.Object({ limit: Limit(100, 500), status: T.Optional(T.String()) }), response: { 200: T.Object({ tasks: T.Array(P.Task) }) } } },
      async request => ({ tasks: await tasks.list(request.query) }))
    api.post('/api/tasks', { schema: { ...describe('Tasks', 'Put a task on the Hermes board'), response: { 200: P.Task },
      body: T.Object({ requestId: P.RequestId, title: Title, body: T.Optional(Body), assigneeId: T.Optional(Ref), parentIds: T.Optional(T.Array(Ref, { maxItems: 20 })), maxMinutes: T.Optional(T.Integer({ minimum: 1, maximum: 1440 })) }) } },
      request => tasks.create(request.body.requestId, request.body))
    api.get('/api/tasks/:id', { schema: { ...describe('Tasks', 'One task with its runs, comments and history'), params: ItemRef, response: { 200: P.TaskDetail } } }, request => tasks.get(request.params.id))
    api.patch('/api/tasks/:id', { schema: { ...describe('Tasks', 'Edit or assign'), params: ItemRef, body: T.Object({ title: T.Optional(Title), body: T.Optional(Body), assigneeId: T.Optional(Ref) }), response: { 200: P.Task } } },
      request => tasks.edit(request.params.id, request.body))
    api.post('/api/tasks/:id/stop', { schema: { ...describe('Tasks', 'Stop the worker and park the task'), params: ItemRef, body: T.Object({ reason: T.Optional(T.String({ maxLength: 500 })) }), response: { 200: P.Task } } },
      request => tasks.stopTask(request.params.id, request.body.reason))
    api.post('/api/tasks/:id/start', { schema: { ...describe('Tasks', 'Let Hermes hand the task out again'), params: ItemRef, response: { 200: P.Task } } }, request => tasks.startTask(request.params.id))
    api.post('/api/tasks/:id/comments', { schema: { ...describe('Tasks', 'Comment on a task'), params: ItemRef, body: T.Object({ requestId: P.RequestId, text: Body }), response: { 200: Ok } } },
      request => once.run(request.deviceId, request.body.requestId, [request.params.id, request.body.text], async () => { await tasks.comment(request.params.id, request.body.text); return ok }))

    api.get('/api/security', { schema: { ...describe('Security', 'Is the guard healthy, and if not, why'), response: { 200: P.SecurityState } } }, () => monitor.state)
    api.get('/api/security/audit', { schema: { ...describe('Security', 'What the guard allowed, refused or asked about, newest first'), querystring: T.Object({ limit: Limit(50, 200), before: T.Optional(T.Integer()), decision: T.Optional(P.AuditDecision) }),
      response: { 200: T.Object({ items: T.Array(P.AuditItem), before: T.Union([T.Number(), T.Null()]) }) } } }, request => monitor.audit(request.query))

    api.get('/api/activity', { schema: { ...describe('Activity', 'Timeline, newest first'), querystring: T.Object({ limit: Limit(50, 200), before: T.Optional(T.Integer()), agentId: T.Optional(Ref) }),
      response: { 200: T.Object({ items: T.Array(P.Activity), before: T.Union([T.Number(), T.Null()]) }) } } }, request => activity.page(request.query))

    api.get('/api/events', { websocket: true, schema: { hide: true } }, (socket, request) => live.add(socket, request.deviceId, { type: 'status', hermes: status() }))
  })

  const pruning = setInterval(() => { activity.prune(); monitor.records.prune() }, 86_400_000).unref()
  return {
    app, auth, hermes, monitor,
    async listen(): Promise<string> {
      activity.prune()
      const url = await app.listen({ host: config.host, port: config.port })
      if (!config.port) allowSelf(Number(new URL(url).port))
      hermes.start(); conversations.start()
      if (!options.security) monitor.start()
      return url
    },
    /** Finish current requests, then let go of everything. Replies keep running in Hermes. */
    async close() {
      clearInterval(pruning); live.close()
      await app.close()
      workforce?.stop(); monitor.stop(); conversations.stop(); groups.stop(); tasks.stop(); hermes.stop()
      db.close()
    },
  }
}
