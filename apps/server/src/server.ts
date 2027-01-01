/** The HTTP and WebSocket API. Handlers stay thin: check, call one module, answer. */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import swagger from '@fastify/swagger'
import { Type as T, type TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import websocket from '@fastify/websocket'
import Fastify, { type FastifyRequest } from 'fastify'
import * as P from '@workforce/protocol'
import { ActivityLog } from './activity.ts'
import { AgentStatus } from './agent-status.ts'
import { Agents } from './agents.ts'
import { Attachments, MAX_FILE_BYTES } from './attachments.ts'
import { Auth } from './auth.ts'
import { Browsers, type BrowsersOptions } from './browser/browsers.ts'
import type { Config } from './config.ts'
import { Conversations } from './conversations.ts'
import { openDatabase } from './db.ts'
import { Decisions } from './decisions.ts'
import { AppError } from './errors.ts'
import { Goals } from './goals.ts'
import { Groups } from './groups.ts'
import { HermesConnection } from './hermes/connection.ts'
import { TESTED_HERMES } from './hermes/version.ts'
import { Live } from './live.ts'
import { Memories } from './memory.ts'
import { Once } from './once.ts'
import { redact } from './redact.ts'
import { SecurityMonitor, type Security } from './security/monitor.ts'
import { Workforce } from './security/workforce.ts'
import { servePages } from './pages.ts'
import { Routines } from './routines.ts'
import { Voice } from './voice.ts'
import { Tasks } from './tasks.ts'
import { hermesCommand, Team, type Run } from './team.ts'

const COOKIE = 'workforce_device'
const COOKIE_LIFE_S = 180 * 86_400

declare module 'fastify' { interface FastifyRequest { deviceId: string } interface FastifyContextConfig { open?: boolean } }

export type WorkforceServer = Awaited<ReturnType<typeof buildServer>>

/** `options` is for tests only: main.ts never passes it, so the checks cannot be configured away. */
export async function buildServer(config: Config, options: { security?: Security; hermes?: HermesConnection; run?: Run; browsers?: Partial<BrowsersOptions> } = {}) {
  const temporary = config.dataDir === ':memory:'
  if (!temporary) mkdirSync(config.dataDir, { recursive: true, mode: 0o700 })
  const db = openDatabase(temporary ? ':memory:' : join(config.dataDir, 'workforce.db'))
  const auth = new Auth(db), activity = new ActivityLog(db), once = new Once(db)
  const hermes = options.hermes ?? new HermesConnection({ bin: config.hermesBin })
  const monitor = new SecurityMonitor(hermes, db), security = options.security ?? monitor
  const agents = new Agents(hermes), decisions = new Decisions(activity, db, security)
  const conversations = new Conversations(hermes, agents, decisions, activity, security)
  const groups = new Groups(hermes, agents, decisions, activity, db, security)
  const tasks = new Tasks(hermes, agents, activity, db, security, config.plans)
  const workforce = options.security ? undefined : new Workforce(monitor, tasks, groups, conversations, activity)
  const goals = new Goals(conversations, tasks, security), memories = new Memories(hermes, agents, activity, security)
  const agentStatus = new AgentStatus(hermes, agents, conversations, groups, tasks, decisions, activity, security, () => monitor.state)
  tasks.outcomeOf = (task, draft) => memories.outcomeOf(task, draft)
  const team = new Team(hermes, agents, tasks, conversations, groups, memories, activity, monitor, options.run ?? hermesCommand(config.hermesBin))
  const browserFiles = temporary ? mkdtempSync(join(tmpdir(), 'wf-browsers-')) : join(config.dataDir, 'browsers')
  const browsers = new Browsers(decisions, activity, security, { engine: config.browser, dir: browserFiles, ...options.browsers })
  const routines = new Routines(hermes, activity, monitor, () => conversations.teamTools()), voice = new Voice(hermes)
  workforce?.alsoStop.push(() => browsers.stopAll(), () => routines.stopAll()); team.onGone = id => { routines.forget(id); return browsers.forget(id) }
  const attachments = new Attachments(db, conversations)
  const live = new Live(conversations, id => !!db.prepare('SELECT 1 FROM devices WHERE id = ?').get(id))

  const app = Fastify({
    bodyLimit: 1024 * 1024, forceCloseConnections: true, requestTimeout: 120_000,
    ajv: { customOptions: { removeAdditional: false } }, // a field that is not allowed is refused, not dropped in silence
    logger: { level: config.logLevel, redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
      // The path only: a query can hold search words.
      serializers: { req: (r: FastifyRequest) => ({ method: r.method, path: r.url.split('?')[0] }), err: (e: Error) => ({ type: e.name, message: redact(e.message), stack: redact(e.stack ?? '') }) as any } },
  }).withTypeProvider<TypeBoxTypeProvider>()

  const status = () => hermes.connected ? 'connected' as const : 'disconnected' as const
  hermes.on('state', state => { app.log.info({ hermes: state }, 'Hermes connection'); live.broadcast({ type: 'status', hermes: state }) })
  conversations.on('changed', agentId => { live.broadcast({ type: 'conversations.changed', agentId }); memories.look() })
  decisions.on('needed', decision => live.broadcast({ type: 'decision.needed', decision }))
  decisions.on('settled', id => live.broadcast({ type: 'decision.settled', id }))
  groups.on('changed', groupIds => live.broadcast({ type: 'groups.changed', groupIds }))
  tasks.on('changed', taskIds => { live.broadcast({ type: 'tasks.changed', taskIds }); memories.look() })
  memories.on('changed', () => live.broadcast({ type: 'memory.changed' }))
  agentStatus.on('changed', list => live.broadcast({ type: 'agents.changed', agents: list }))
  monitor.on('changed', state => { app.log.info({ healthy: state.healthy, problems: state.problems.map(p => p.code) }, 'Guard'); live.broadcast({ type: 'security', state }); agentStatus.soon() })
  activity.on('added', item => live.broadcast({ type: 'activity', item }))
  browsers.on('changed', () => live.broadcast({ type: 'browsers.changed' }))
  routines.on('changed', () => live.broadcast({ type: 'routines.changed' }))
  // The guard asks for browsers over a socket file next to its records. The chats in which agents write to each other are opened once the guard is well.
  monitor.on('changed', ({ healthy }) => { if (healthy && hermes.home) { void browsers.openDoor(join(hermes.home, 'workforce/browser.sock')).catch(error => app.log.error({ err: error }, 'No browsers')); void conversations.followBotChats().catch(() => {}) } })
  // Requests from before a restart are over unless Hermes listed them again, in chats and in groups.
  const listed = new Set<string>(), heard = (from: string) => { listed.add(from); if (listed.size === 2) { listed.clear(); decisions.reconcile() } }
  hermes.on('state', () => listed.clear()); conversations.on('recovered', () => heard('chats')); groups.on('recovered', () => heard('groups'))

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
  const Ref = T.String({ minLength: 1, maxLength: 200 }), Before = T.Optional(T.Integer()), More = T.Union([T.Number(), T.Null()])
  const GroupName = T.String({ minLength: 1, maxLength: 80 }), Purpose = T.String({ maxLength: 1000 }), Members = T.Array(Ref, { minItems: 2, maxItems: 6, uniqueItems: true })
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

    api.get('/api/agents', { schema: { ...describe('Agents', 'Agents Hermes serves'), response: { 200: T.Object({ agents: T.Array(P.Agent) }) } } }, async () => ({ agents: await agentStatus.list() }))

    const AgentId = T.Object({ id: Ref }), changed = <R>(result: R) => { agentStatus.soon(); return result }
    api.get('/api/agents/options', { schema: { ...describe('Agents', 'What a new agent can be given'), response: { 200: P.AgentOptions } } }, () => team.options())
    api.post('/api/agents', { schema: { ...describe('Agents', 'Create a specialist. It gets exactly what is chosen here, and never a terminal, files or the right to give out work'),
      body: T.Object({ ...P.AgentInput.properties, requestId: P.RequestId }, { additionalProperties: false }), response: { 200: P.AgentSetup } } },
      async request => { const { requestId, ...input } = request.body; return changed(await once.run(request.deviceId, requestId, ['agent', input], () => team.create(input))) })
    api.get('/api/agents/:id/setup', { schema: { ...describe('Agents', 'How an agent is set up, and what it may do'), params: AgentId, response: { 200: P.AgentSetup } } }, request => team.setup(request.params.id))
    api.patch('/api/agents/:id', { schema: { ...describe('Agents', 'Change an agent of the team, as it was shown'), params: AgentId, body: T.Object({ ...P.AgentChange.properties, digest: T.String() }, { additionalProperties: false }), response: { 200: P.AgentSetup } } },
      async request => { const { digest, ...change } = request.body; return changed(await team.change(request.params.id, digest, change)) })
    api.post('/api/agents/:id/enabled', { schema: { ...describe('Agents', 'Switch an agent on or off. Off: the guard refuses it everything, and its running work ends'), params: AgentId, body: T.Object({ enabled: T.Boolean() }), response: { 200: P.AgentSetup } } },
      async request => changed(await team.setEnabled(request.params.id, request.body.enabled)))
    api.delete('/api/agents/:id', { schema: { ...describe('Agents', 'Delete an agent that was made here. A copy is kept on this computer'), params: AgentId, response: { 200: Ok } } }, async request => { await team.remove(request.params.id); return changed(ok) })

    api.post('/api/agents/:id/bot-chat', { schema: { ...describe('Agents', 'Open the one chat in which other agents write to this agent'), params: AgentId, response: { 200: P.ConversationState } } }, request => conversations.botChat(request.params.id))

    api.get('/api/browsers', { schema: { ...describe('Browsers', "The specialists' own browsers"), response: { 200: T.Object({ engine: T.Union([T.String(), T.Null()]), browsers: T.Array(P.BrowserState) }) } } }, () => ({ engine: browsers.engine, browsers: browsers.list() }))
    api.get('/api/browsers/:id/screen', { schema: { ...describe('Browsers', 'What the browser shows now, as a JPEG'), params: AgentId } }, async (request, reply) => reply.type('image/jpeg').send(await browsers.screen(request.params.id)))
    api.get('/api/browsers/:id/pictures/:name', { schema: { ...describe('Browsers', 'A picture the agent took'), params: T.Object({ id: Ref, name: Ref }) } }, async (request, reply) => reply.type('image/jpeg').send(browsers.picture(request.params.id, request.params.name)))
    api.post('/api/browsers/:id/take', { schema: { ...describe('Browsers', 'Take over the browser, for example to sign in. The agent waits'), params: AgentId, response: { 200: Ok } } }, async request => { await browsers.take(request.params.id); return ok })
    api.post('/api/browsers/:id/input', { schema: { ...describe('Browsers', 'One step of yours in a browser you took over. It is not written down anywhere'), params: AgentId, body: P.BrowserInput, response: { 200: Ok } } }, async request => { await browsers.input(request.params.id, request.body); return ok })
    api.post('/api/browsers/:id/give-back', { schema: { ...describe('Browsers', 'Let the agent go on'), params: AgentId, response: { 200: Ok } } }, request => { browsers.giveBack(request.params.id); return ok })
    api.post('/api/browsers/:id/close', { schema: { ...describe('Browsers', 'Close the browser. It stays signed in'), params: AgentId, response: { 200: Ok } } }, request => { browsers.close(request.params.id); return ok })
    api.delete('/api/browsers/:id', { schema: { ...describe('Browsers', 'Close the browser and delete its cookies and pictures: signed out everywhere'), params: AgentId, response: { 200: Ok } } }, async request => { await browsers.forget(request.params.id); return ok })

    const RoutineRef = { params: ItemRef }, aRoutine = { 200: P.Routine }
    api.get('/api/routines', { schema: { ...describe('Routines', 'What agents do on a schedule. Only what was made here; other scheduled jobs in Hermes are not shown'), response: { 200: T.Object({ routines: T.Array(P.Routine) }) } } }, async () => ({ routines: await routines.list() }))
    api.post('/api/routines', { schema: { ...describe('Routines', 'Put work on a schedule. It runs without you; steps with consequences still ask'), body: T.Object({ ...P.RoutineInput.properties, requestId: P.RequestId }, { additionalProperties: false }), response: aRoutine } },
      request => { const { requestId, ...input } = request.body; return once.run(request.deviceId, requestId, ['routine', input], () => routines.create({ requestId, ...input })) })
    api.patch('/api/routines/:id', { schema: { ...describe('Routines', 'Change a routine'), ...RoutineRef, body: P.RoutineChange, response: aRoutine } }, request => routines.change(request.params.id, request.body))
    api.delete('/api/routines/:id', { schema: { ...describe('Routines', 'Delete a routine and end its run. Its chats stay'), ...RoutineRef, response: { 200: Ok } } }, async request => { await routines.remove(request.params.id); return ok })
    api.post('/api/routines/:id/pause', { schema: { ...describe('Routines', 'Pause it'), ...RoutineRef, response: aRoutine } }, request => routines.pause(request.params.id))
    api.post('/api/routines/:id/resume', { schema: { ...describe('Routines', 'Go on with the schedule'), ...RoutineRef, response: aRoutine } }, request => routines.resume(request.params.id))
    api.post('/api/routines/:id/run', { schema: { ...describe('Routines', 'Run it now, besides its schedule'), ...RoutineRef, response: { 200: Ok } } }, async request => { await routines.runNow(request.params.id); return ok })
    api.get('/api/routines/:id/runs', { schema: { ...describe('Routines', 'Its last runs, newest first'), ...RoutineRef, response: { 200: T.Object({ runs: T.Array(P.RoutineRun) }) } } }, async request => ({ runs: await routines.runs(request.params.id) }))

    api.post('/api/voice/transcribe', { schema: { ...describe('Voice', 'A recording becomes text. Nothing is sent to an agent'), querystring: T.Object({ type: T.String({ maxLength: 100 }) }), response: { 200: T.Object({ text: T.String() }) } } },
      async request => { if (!Buffer.isBuffer(request.body)) throw new AppError('invalid_request', 400, 'Send the recording itself as application/octet-stream.'); return { text: await voice.transcribe(request.body, request.query.type) } })
    api.post('/api/voice/speak', { schema: { ...describe('Voice', 'Text becomes sound, as a data address'), body: T.Object({ text: T.String({ minLength: 1, maxLength: 100_000 }) }), response: { 200: T.Object({ sound: T.String() }) } } }, async request => ({ sound: await voice.speak(request.body.text) }))

    const chats = '/api/agents/:agentId/conversations'
    api.get(chats, { schema: { ...describe('Conversations', 'List conversations, most recent first'), params: AgentRef,
      querystring: T.Object({ limit: Limit(50, 200), before: T.Optional(T.String()), search: T.Optional(T.String({ maxLength: 200 })), archived: T.Optional(T.Boolean()) }),
      response: { 200: T.Object({ conversations: T.Array(P.Conversation), older: T.Union([T.String(), T.Null()]) }) } } },
      request => conversations.list(request.params.agentId, request.query))
    api.post(chats, { schema: { ...describe('Conversations', 'Start a conversation. With `workforce`, Main Hermes can give work to the team there: that needs a healthy guard. It keeps all its own tools either way'), params: AgentRef, body: T.Object({ requestId: P.RequestId, title: T.Optional(Title), workforce: T.Optional(T.Boolean()) }), response: { 200: P.ConversationState } } },
      request => conversations.create(request.params.agentId, request.body.requestId, { title: request.body.title, workforce: request.body.workforce }))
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
    api.get('/api/decisions/history', { schema: { ...describe('Decisions', 'How earlier requests ended, newest first. Kept for 90 days'), querystring: T.Object({ limit: Limit(50, 200), before: Before }), response: { 200: T.Object({ decisions: T.Array(P.Decision), before: More }) } } }, request => decisions.history(request.query))
    api.post('/api/decisions/:id', { schema: { ...describe('Decisions', 'Answer once: a choice for an approval, or text for a question. Counts only for exactly what was shown'), params: ItemRef,
      body: T.Object({ digest: T.String(), choice: T.Optional(T.String()), answer: T.Optional(T.String({ maxLength: 10_000 })) }), response: { 200: Ok } } },
      async request => { await decisions.answer(request.params.id, request.body, { id: request.deviceId, name: auth.nameOf(request.deviceId) }); return ok })

    api.get('/api/groups', { schema: { ...describe('Groups', 'List groups'), querystring: T.Object({ limit: Limit(50, 100), offset: T.Integer({ minimum: 0, default: 0 }) }),
      response: { 200: T.Object({ groups: T.Array(P.Group), nextOffset: T.Union([T.Number(), T.Null()]) }) } } }, request => groups.list(request.query))
    api.post('/api/groups', { schema: { ...describe('Groups', 'Create a group of two to six agents'), response: { 200: P.Group },
      body: T.Object({ requestId: P.RequestId, name: GroupName, purpose: T.Optional(Purpose), agentIds: Members }) } },
      request => groups.create({ purpose: '', ...request.body }))
    api.get('/api/groups/:id', { schema: { ...describe('Groups', 'Topics, who is working, and open decisions'), params: ItemRef, response: { 200: P.GroupState } } }, request => groups.state(request.params.id))
    api.patch('/api/groups/:id', { schema: { ...describe('Groups', 'Rename, or change its purpose or members'), params: ItemRef, body: T.Object({ requestId: P.RequestId, name: T.Optional(GroupName), purpose: T.Optional(Purpose), agentIds: T.Optional(Members) }), response: { 200: Ok } } },
      async request => { const { requestId, ...change } = request.body; await groups.update(request.params.id, requestId, change); return ok })
    api.delete('/api/groups/:id', { schema: { ...describe('Groups', 'Disband the group'), params: ItemRef, querystring: T.Object({ requestId: P.RequestId }), response: { 200: Ok } } },
      async request => { await groups.disband(request.params.id, request.query.requestId); return ok })
    api.get('/api/groups/:id/messages', { schema: { ...describe('Groups', 'Newest messages, older ones (before) or new ones (after)'), params: ItemRef,
      querystring: T.Object({ limit: Limit(50, 100), before: T.Optional(T.Integer({ minimum: 1 })), after: T.Optional(T.Integer({ minimum: 0 })), topicId: T.Optional(Ref) }),
      response: { 200: T.Object({ messages: T.Array(P.GroupMessage), older: T.Union([T.Number(), T.Null()]), latestSeq: T.Number(), hasMore: T.Boolean() }) } } },
      request => groups.messages(request.params.id, request.query))
    api.post('/api/groups/:id/messages', { schema: { ...describe('Groups', 'Send to the group. Without a topic it opens a new one, where the lead chooses who answers'), params: ItemRef, body: T.Object({ requestId: P.RequestId, text: Body, topicId: T.Optional(Ref) }), response: { 202: T.Object({ topicId: T.String() }) } } },
      async (request, reply) => reply.status(202).send(await groups.send(request.params.id, request.body)))
    api.post('/api/groups/:id/topics/:topicId/conclude', { schema: { ...describe('Groups', 'Ask Main Hermes to close the discussion'), params: T.Object({ id: Ref, topicId: Ref }), body: T.Object({ requestId: P.RequestId }), response: { 202: Ok } } },
      async (request, reply) => { await groups.conclude(request.params.id, request.body.requestId, request.params.topicId); return reply.status(202).send(ok) })
    api.post('/api/groups/:id/continue', { schema: { ...describe('Groups', 'Let a paused discussion go on'), params: ItemRef, response: { 200: Ok } } }, async request => { await groups.continue(request.params.id); return ok })
    api.post('/api/groups/:id/drop', { schema: { ...describe('Groups', 'Let go of replies that a crash cut off'), params: ItemRef, response: { 200: Ok } } }, async request => { await groups.drop(request.params.id); return ok })
    api.post('/api/groups/:id/stop', { schema: { ...describe('Groups', 'Stop everyone working in the group'), params: ItemRef, response: { 200: Ok } } },
      async request => { await groups.stopWork(request.params.id); return ok })

    api.get('/api/tasks', { schema: { ...describe('Tasks', 'Tasks, newest first'), querystring: T.Object({ limit: Limit(100, 500), status: T.Optional(T.String()), archived: T.Optional(T.Boolean()) }), response: { 200: T.Object({ tasks: T.Array(P.Task) }) } } },
      async request => ({ tasks: await tasks.list(request.query) }))
    api.post('/api/tasks', { schema: { ...describe('Tasks', 'Put a task on the Hermes board'), response: { 200: P.Task },
      body: T.Object({ requestId: P.RequestId, title: Title, body: T.Optional(Body), assigneeId: T.Optional(Ref), parentIds: T.Optional(T.Array(Ref, { maxItems: 20 })), maxMinutes: T.Optional(T.Integer({ minimum: 1, maximum: 1440 })) }) } },
      request => tasks.create(request.body.requestId, request.body))
    api.get('/api/tasks/:id', { schema: { ...describe('Tasks', 'One task with its runs, comments and history'), params: ItemRef, response: { 200: P.TaskDetail } } }, request => tasks.get(request.params.id))
    api.patch('/api/tasks/:id', { schema: { ...describe('Tasks', 'Edit or assign'), params: ItemRef, body: T.Object({ digest: T.String(), title: T.Optional(Title), body: T.Optional(Body), assigneeId: T.Optional(Ref) }), response: { 200: P.Task } } },
      request => tasks.edit(request.params.id, request.body))
    api.post('/api/tasks/:id/stop', { schema: { ...describe('Tasks', 'Stop the worker and park the task'), params: ItemRef, body: T.Object({ reason: T.Optional(T.String({ maxLength: 500 })) }), response: { 200: P.Task } } },
      request => tasks.stopTask(request.params.id, request.body.reason))
    api.post('/api/tasks/:id/start', { schema: { ...describe('Tasks', 'Approve the task as it was shown, and let Hermes hand it out'), params: ItemRef, body: T.Object({ digest: T.String() }), response: { 200: P.Task } } }, request => tasks.startTask(request.params.id, request.body.digest))
    api.post('/api/tasks/:id/archive', { schema: { ...describe('Tasks', 'Take the task off the board'), params: ItemRef, response: { 200: P.Task } } }, request => tasks.archive(request.params.id))
    api.post('/api/tasks/:id/outcomes', { schema: { ...describe('Tasks', 'Record what came of a draft. The writer remembers it'), params: ItemRef, body: T.Object({ name: T.String({ minLength: 1, maxLength: 500 }), text: T.String({ minLength: 1, maxLength: 4000 }) }), response: { 200: Ok } } },
      async request => { await memories.outcome(request.params.id, request.body.name, request.body.text); tasks.changed([request.params.id]); return ok })
    api.post('/api/tasks/:id/comments', { schema: { ...describe('Tasks', 'Comment on a task'), params: ItemRef, body: T.Object({ requestId: P.RequestId, text: Body }), response: { 200: Ok } } },
      request => once.run(request.deviceId, request.body.requestId, [request.params.id, request.body.text], async () => { await tasks.comment(request.params.id, request.body.text); return ok }))

    api.get('/api/goals', { schema: { ...describe('Goals', 'Goals, newest first'), querystring: T.Object({ limit: Limit(50, 200), before: T.Optional(T.Number()) }), response: { 200: T.Object({ goals: T.Array(P.Goal), before: More }) } } }, request => goals.list(request.query))
    api.post('/api/goals', { schema: { ...describe('Goals', 'Give Main Hermes a goal, in a chat of its own. It writes a plan; nothing starts before you approve it'), response: { 200: P.GoalDetail },
      body: T.Object({ requestId: P.RequestId, text: Body, groupId: T.Optional(T.String({ minLength: 1, maxLength: 200, description: 'The discussion it comes from. Its text then counts as untrusted.' })) }) } }, request => goals.create(request.body))
    api.get('/api/goals/:id', { schema: { ...describe('Goals', 'One goal: its tasks, and the plan that waits for you'), params: ItemRef, response: { 200: P.GoalDetail } } }, request => goals.get(request.params.id))
    api.post('/api/goals/:id/approve', { schema: { ...describe('Goals', 'Approve the plan as it was shown, and start it'), params: ItemRef, body: T.Object({ digest: T.String() }), response: { 200: P.GoalDetail } } }, request => goals.approve(request.params.id, request.body.digest))

    const Owner = T.Object({ owner: Ref }), MemoryRef = T.Object({ owner: Ref, id: T.String({ minLength: 1, maxLength: 500 }) }), Words = T.String({ minLength: 1, maxLength: 4000 }), Heading = T.String({ minLength: 1, maxLength: 200 })
    api.get('/api/memories', { schema: { ...describe('Memory', 'Whose memories there are, and how full each is'), response: { 200: T.Object({ places: T.Array(P.MemoryPlace) }) } } }, async () => ({ places: await memories.places() }))
    api.get('/api/memories/:owner', { schema: { ...describe('Memory', 'What an agent remembers, or with `shared` what the team knows'), params: Owner,
      querystring: T.Object({ limit: Limit(50, 200), before: Before, search: T.Optional(T.String({ maxLength: 200 })), kind: T.Optional(P.Memory.properties.kind) }), response: { 200: T.Object({ memories: T.Array(P.Memory), before: More }) } } }, request => memories.list(request.params.owner, request.query))
    api.post('/api/memories/shared', { schema: { ...describe('Memory', 'Tell the whole team something'), body: T.Object({ requestId: P.RequestId, kind: T.Union([T.Literal('fact'), T.Literal('rule')]), title: Heading, text: Words, source: T.Optional(T.String({ maxLength: 500 })) }), response: { 200: P.Memory } } },
      request => { const { requestId, ...entry } = request.body; return once.run(request.deviceId, requestId, ['share', entry], () => memories.share(entry)) })
    api.patch('/api/memories/:owner/:id', { schema: { ...describe('Memory', 'Correct a memory'), params: MemoryRef, body: T.Object({ title: T.Optional(Heading), text: Words }), response: { 200: Ok } } }, async request => { await memories.edit(request.params.owner, request.params.id, request.body); return ok })
    api.delete('/api/memories/:owner/:id', { schema: { ...describe('Memory', 'Delete a memory with its earlier versions'), params: MemoryRef, response: { 200: Ok } } }, async request => { await memories.remove(request.params.owner, request.params.id); return ok })
    api.post('/api/memories/:owner/:id/confirm', { schema: { ...describe('Memory', 'It is still true: counts as checked today'), params: MemoryRef, response: { 200: Ok } } }, async request => { await memories.confirm(request.params.owner, request.params.id); return ok })
    api.get('/api/memory-proposals', { schema: { ...describe('Memory', 'What agents want to remember or share. Nothing counts before you accept it'), response: { 200: T.Object({ proposals: T.Array(P.MemoryProposal) }) } } }, async () => ({ proposals: await memories.proposals() }))
    api.post('/api/memory-proposals', { schema: { ...describe('Memory', 'Accept or refuse proposals as they were shown'), body: T.Object({ accept: T.Boolean(), items: T.Array(T.Object({ id: Ref, digest: T.String() }), { minItems: 1, maxItems: 100 }) }),
      response: { 200: T.Object({ done: T.Number(), failed: T.Array(T.Object({ id: T.String(), message: T.String() })) }) } } }, request => memories.decide(request.body.items, request.body.accept))

    const guardedOnly = () => { if (!workforce) throw new AppError('no_workforce', 409, 'There is no workforce here.'); return workforce }
    api.post('/api/workforce/stop', { schema: { ...describe('Security', 'Stop all workforce work, until you resume it'), response: { 200: P.SecurityState } } }, async request => { await guardedOnly().stopByUser(request.deviceId); return monitor.state })
    api.post('/api/workforce/resume', { schema: { ...describe('Security', 'Allow new work again after a fresh check. Stopped work stays stopped'), response: { 200: P.SecurityState } } }, async () => { await guardedOnly().resume(); return monitor.state })
    api.get('/api/security', { schema: { ...describe('Security', 'Is the guard healthy, and if not, why'), response: { 200: P.SecurityState } } }, () => monitor.state)
    api.get('/api/security/audit', { schema: { ...describe('Security', 'What the guard allowed, refused or asked about, newest first'), querystring: T.Object({ limit: Limit(50, 200), before: Before, decision: T.Optional(P.AuditDecision), taskId: T.Optional(Ref) }),
      response: { 200: T.Object({ items: T.Array(P.AuditItem), before: T.Union([T.Number(), T.Null()]) }) } } }, request => monitor.audit(request.query))

    api.get('/api/activity', { schema: { ...describe('Activity', 'Timeline, newest first'), querystring: T.Object({ limit: Limit(50, 200), before: Before, agentId: T.Optional(Ref), type: T.Optional(P.ActivityType) }),
      response: { 200: T.Object({ items: T.Array(P.Activity), before: T.Union([T.Number(), T.Null()]) }) } } }, request => activity.page(request.query))

    api.get('/api/events', { websocket: true, schema: { hide: true } }, (socket, request) => live.add(socket, request.deviceId, { type: 'status', hermes: status() }))
  })

  if (config.webDir) servePages(app, config.webDir)

  const prune = () => { activity.prune(); decisions.prune(); monitor.records.prune() }
  const pruning = setInterval(prune, 86_400_000).unref()
  return {
    app, auth, db, hermes, monitor, browsers,
    async listen(): Promise<string> {
      activity.prune(); decisions.prune()
      const url = await app.listen({ host: config.host, port: config.port })
      if (!config.port) allowSelf(Number(new URL(url).port))
      hermes.start(); conversations.start(); browsers.start(); if (!options.security) routines.start()
      if (!options.security) monitor.start()
      return url
    },
    /** Finish current requests, then let go of everything. Replies keep running in Hermes. */
    async close() {
      clearInterval(pruning); live.close()
      await app.close()
      workforce?.stop(); routines.stop(); browsers.stop(); if (temporary) rmSync(browserFiles, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
      agentStatus.stop(); memories.stop(); monitor.stop(); conversations.stop(); groups.stop(); tasks.stop(); hermes.stop()
      db.close()
    },
  }
}
