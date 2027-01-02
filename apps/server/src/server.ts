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
import { Apps } from './apps.ts'
import { Attachments, MAX_FILE_BYTES } from './attachments.ts'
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
import { Media } from './media.ts'
import { Memories } from './memory.ts'
import { Models } from './models.ts'
import { Once } from './once.ts'
import { redact } from './redact.ts'
import { SecurityMonitor, type Security } from './security/monitor.ts'
import { Workforce } from './security/workforce.ts'
import { servePages } from './pages.ts'
import { Routines } from './routines.ts'
import { Settings } from './settings.ts'
import { Skills } from './skills.ts'
import { Voice } from './voice.ts'
import { Tasks } from './tasks.ts'
import { hermesCommand, Team, type Run } from './team.ts'

/** There is no sign-in: the app answers this computer only. Kept with answers, stops and retry keys, as the name of who gave them. */
const HERE = { id: 'this-computer', name: 'this computer' }

declare module 'fastify' { interface FastifyContextConfig { open?: boolean } }

export type WorkforceServer = Awaited<ReturnType<typeof buildServer>>

/** `options` is for tests only: main.ts never passes it, so the checks cannot be configured away. */
export async function buildServer(config: Config, options: { security?: Security; hermes?: HermesConnection; run?: Run; browsers?: Partial<BrowsersOptions> } = {}) {
  const temporary = config.dataDir === ':memory:'
  if (!temporary) mkdirSync(config.dataDir, { recursive: true, mode: 0o700 })
  const db = openDatabase(temporary ? ':memory:' : join(config.dataDir, 'workforce.db'))
  const activity = new ActivityLog(db), once = new Once(db)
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
  const models = new Models(hermes, conversations), apps = new Apps(hermes), skills = new Skills(hermes, agents), media = new Media(hermes), settings = new Settings(hermes)
  workforce?.alsoStop.push(() => browsers.stopAll(), () => routines.stopAll()); team.onGone = id => { routines.forget(id); return browsers.forget(id) }
  const attachments = new Attachments(db, conversations)
  const live = new Live(conversations)

  const app = Fastify({
    bodyLimit: 1024 * 1024, forceCloseConnections: true, requestTimeout: 120_000,
    ajv: { customOptions: { removeAdditional: false } }, // a field that is not allowed is refused, not dropped in silence
    logger: { level: config.logLevel, redact: ['req.headers.authorization', 'req.headers.cookie'],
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
  apps.on('changed', () => live.broadcast({ type: 'apps.changed' }))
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
  const { tailnet } = config, tailnetHost = tailnet && new URL(tailnet.origin).host
  if (tailnet) { allowedOrigins.add(tailnet.origin); allowedHosts.add(tailnetHost!) }

  app.addHook('onRequest', async (request, reply) => {
    reply.headers({ 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' })
    // Stops other websites reaching this server through a name they control, or through the user's browser.
    if (!allowedHosts.has(request.headers.host ?? '')) throw new AppError('wrong_host', 421, 'This server does not answer to that address.')
    // Tailscale Serve says who asks and removes such a header that a visitor sends. It always adds x-forwarded-for, so a visitor who claims to be on this computer is still noticed.
    const from = request.headers
    if ((from.host === tailnetHost || from['x-forwarded-for'] !== undefined || from['tailscale-user-login'] !== undefined) && (!tailnet || String(from['tailscale-user-login'] ?? '').toLowerCase() !== tailnet.user)) throw new AppError('wrong_person', 403, 'This app is private.')
    const { origin } = request.headers
    if (origin !== undefined && !allowedOrigins.has(origin)) throw new AppError('wrong_origin', 403, 'Requests from that website are not allowed.')
    if (request.routeOptions.config.open) return
    // Nothing but these checks stands between another website and Hermes. Browsers say which page asks: `none` is the user typing the address.
    const site = request.headers['sec-fetch-site']
    if (site !== undefined && site !== 'same-origin' && site !== 'none') throw new AppError('wrong_origin', 403, 'Requests from other websites are not allowed.')
    // A change, or a live connection, must name the page it comes from.
    const changes = !['GET', 'HEAD'].includes(request.method) || request.headers.upgrade !== undefined
    if (changes && origin === undefined) throw new AppError('wrong_origin', 403, 'The Origin header is missing.')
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
      info: { title: 'Cluster', version: '0.1.0', description: 'Private API of Cluster, an app for a team of Hermes agents. It answers this computer only and has no sign-in. Live events use the WebSocket at /api/events; see docs/API.md.' },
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

    api.get('/healthz', { config: { open: true }, schema: { ...describe('Server', 'Is the server running'), response: { 200: Ok } } }, () => ok)
    api.get('/readyz', { config: { open: true }, schema: { ...describe('Server', 'Is Hermes connected'), response: { 200: Ok, 503: Ok } } },
      async (_, reply) => { reply.status(hermes.connected ? 200 : 503); return { ok: hermes.connected } })
    api.get('/api/openapi.json', { schema: { hide: true } }, () => app.swagger())
    api.get('/api/me', { schema: { ...describe('Server', 'The Hermes connection'), response: { 200: T.Object({
      hermes: T.Union([T.Literal('connected'), T.Literal('disconnected')]),
      hermesTested: T.Boolean({ description: 'False when Hermes was updated after this app was last tested against it.' }) }) } } },
      () => ({ hermes: status(), hermesTested: hermes.codeSha === undefined || hermes.codeSha === TESTED_HERMES }))

    api.get('/api/settings', { schema: { ...describe('Server', 'When Hermes asks first, and where else it can be written to'), response: { 200: P.HermesSettings } } }, () => settings.read())
    api.patch('/api/settings', { schema: { ...describe('Server', 'Change when Hermes asks first. It counts everywhere, also outside this app'), body: T.Object({ asks: T.Union([T.Literal('smart'), T.Literal('always')]) }), response: { 200: P.HermesSettings } } }, async request => { await settings.ask(request.body.asks); return settings.read() })

    api.get('/api/agents', { schema: { ...describe('Agents', 'Agents Hermes serves'), response: { 200: T.Object({ agents: T.Array(P.Agent) }) } } }, async () => ({ agents: await agentStatus.list() }))

    const AgentId = T.Object({ id: Ref }), changed = <R>(result: R) => { agentStatus.soon(); return result }
    api.get('/api/agents/options', { schema: { ...describe('Agents', 'What a new agent can be given'), response: { 200: P.AgentOptions } } }, () => team.options())
    api.post('/api/agents', { schema: { ...describe('Agents', 'Create a specialist. It gets exactly what is chosen here, and never a terminal, files or the right to give out work'),
      body: T.Object({ ...P.AgentInput.properties, requestId: P.RequestId }, { additionalProperties: false }), response: { 200: P.AgentSetup } } },
      async request => { const { requestId, ...input } = request.body; return changed(await once.run(HERE.id, requestId, ['agent', input], () => team.create(input))) })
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
      request => { const { requestId, ...input } = request.body; return once.run(HERE.id, requestId, ['routine', input], () => routines.create({ requestId, ...input })) })
    api.patch('/api/routines/:id', { schema: { ...describe('Routines', 'Change a routine'), ...RoutineRef, body: P.RoutineChange, response: aRoutine } }, request => routines.change(request.params.id, request.body))
    api.delete('/api/routines/:id', { schema: { ...describe('Routines', 'Delete a routine and end its run. Its chats stay'), ...RoutineRef, response: { 200: Ok } } }, async request => { await routines.remove(request.params.id); return ok })
    api.post('/api/routines/:id/pause', { schema: { ...describe('Routines', 'Pause it'), ...RoutineRef, response: aRoutine } }, request => routines.pause(request.params.id))
    api.post('/api/routines/:id/resume', { schema: { ...describe('Routines', 'Go on with the schedule'), ...RoutineRef, response: aRoutine } }, request => routines.resume(request.params.id))
    api.post('/api/routines/:id/run', { schema: { ...describe('Routines', 'Run it now, besides its schedule'), ...RoutineRef, response: { 200: Ok } } }, async request => { await routines.runNow(request.params.id); return ok })
    api.get('/api/routines/:id/runs', { schema: { ...describe('Routines', 'Its last runs, newest first'), ...RoutineRef, response: { 200: T.Object({ runs: T.Array(P.RoutineRun) }) } } }, async request => ({ runs: await routines.runs(request.params.id) }))

    api.post('/api/voice/transcribe', { schema: { ...describe('Voice', 'A recording becomes text. Nothing is sent to an agent'), querystring: T.Object({ type: T.String({ maxLength: 100 }) }), response: { 200: T.Object({ text: T.String() }) } } },
      async request => { if (!Buffer.isBuffer(request.body)) throw new AppError('invalid_request', 400, 'Send the recording itself as application/octet-stream.'); return { text: await voice.transcribe(request.body, request.query.type) } })
    api.post('/api/voice/speak', { schema: { ...describe('Voice', 'Text becomes sound, as a data address'), body: T.Object({ text: T.String({ minLength: 1, maxLength: 100_000 }) }), response: { 200: T.Object({ sound: T.String() }) } } }, async request => ({ sound: await voice.speak(request.body.text) }))

    const Model = T.Object({ id: Ref, provider: Ref })
    api.get('/api/models', { schema: { ...describe('Models', 'The models Hermes is set up for'), querystring: T.Object({ agentId: T.String({ minLength: 1, maxLength: 200, default: 'default' }), again: T.Optional(T.Boolean({ description: 'Ask the providers again.' })) }), response: { 200: P.Models } } }, async request => { await agents.require(request.query.agentId); return models.list(request.query.agentId, request.query.again) })

    api.get('/api/apps', { schema: { ...describe('Apps', 'Apps that can be connected, and which are'), response: { 200: T.Object({ apps: T.Array(P.App) }) } } }, async () => ({ apps: await apps.list() }))
    api.get('/api/apps/:id/logo', { schema: { ...describe('Apps', 'Its picture'), params: ItemRef } }, async (request, reply) => {
      const logo = await apps.logo(request.params.id); if (!logo) throw new AppError('not_found', 404, 'There is no picture of this app.')
      return reply.type(logo.type).headers({ 'cache-control': 'private, max-age=86400', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" }).send(logo.data)
    })
    api.post('/api/apps/:id/connect', { schema: { ...describe('Apps', 'Start connecting. The user signs in at the address that comes back'), params: ItemRef, response: { 200: P.Connecting } } }, request => apps.connect(request.params.id))
    api.get('/api/apps/connecting/:id', { schema: { ...describe('Apps', 'How far connecting has got'), params: ItemRef, response: { 200: P.Connecting } } }, request => apps.progress(request.params.id))
    api.delete('/api/apps/accounts/:id', { schema: { ...describe('Apps', 'Disconnect an account'), params: ItemRef, response: { 200: Ok } } }, async request => { await apps.disconnect(request.params.id); return ok })
    const ServerName = T.String({ pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$' }), ServerRef = T.Object({ name: Ref })
    api.get('/api/tool-servers', { schema: { ...describe('Apps', 'Tool servers added by their address'), response: { 200: T.Object({ servers: T.Array(P.ToolServer) }) } } }, async () => ({ servers: await apps.servers() }))
    api.post('/api/tool-servers', { schema: { ...describe('Apps', 'Add a tool server'), body: T.Object({ name: ServerName, address: T.String({ maxLength: 2000 }) }), response: { 200: Ok } } }, async request => { await apps.addServer(request.body.name, request.body.address); return ok })
    api.patch('/api/tool-servers/:name', { schema: { ...describe('Apps', 'Switch a tool server on or off'), params: ServerRef, body: T.Object({ on: T.Boolean() }), response: { 200: Ok } } }, async request => { await apps.switchServer(request.params.name, request.body.on); return ok })
    api.delete('/api/tool-servers/:name', { schema: { ...describe('Apps', 'Remove a tool server'), params: ServerRef, response: { 200: Ok } } }, async request => { await apps.removeServer(request.params.name); return ok })

    api.get('/api/agents/:id/skills', { schema: { ...describe('Agents', 'What it has learned to do'), params: AgentId, response: { 200: T.Object({ skills: T.Array(P.Skill) }) } } }, async request => ({ skills: await skills.list(request.params.id) }))
    api.patch('/api/agents/:id/skills/:name', { schema: { ...describe('Agents', 'Switch a skill on or off. Counts from the next chat'), params: T.Object({ id: Ref, name: Ref }), body: T.Object({ on: T.Boolean() }), response: { 200: Ok } } }, async request => { await skills.switch(request.params.id, request.params.name, request.body.on); return ok })

    api.get('/api/files', { schema: { ...describe('Files', 'A file an agent made, by the place it named. Pictures, sound, film and PDF are shown; anything else is saved'), querystring: T.Object({ path: T.String({ minLength: 1, maxLength: 4000 }), save: T.Optional(T.Boolean()) }) } }, async (request, reply) => {
      const file = await media.read(request.query.path), show = file.shown && !request.query.save
      return reply.type(show ? file.type : 'application/octet-stream').headers({ 'content-disposition': `${show ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16)}`)}`, ...(file.type === 'application/pdf' ? {} : { 'content-security-policy': "default-src 'none'; sandbox" }) }).send(file.data)
    })

    const chats = '/api/agents/:agentId/conversations'
    api.get(chats, { schema: { ...describe('Conversations', 'List conversations, most recent first'), params: AgentRef,
      querystring: T.Object({ limit: Limit(50, 200), before: T.Optional(T.String()), search: T.Optional(T.String({ maxLength: 200 })), archived: T.Optional(T.Boolean()) }),
      response: { 200: T.Object({ conversations: T.Array(P.Conversation), older: T.Union([T.String(), T.Null()]) }) } } },
      request => conversations.list(request.params.agentId, request.query))
    api.post(chats, { schema: { ...describe('Conversations', 'Start a conversation. With `workforce`, Main Hermes can give work to the team there: that needs a healthy guard. It keeps all its own tools either way'), params: AgentRef, body: T.Object({ requestId: P.RequestId, title: T.Optional(Title), workforce: T.Optional(T.Boolean()), model: T.Optional(Model) }), response: { 200: P.ConversationState } } },
      async request => { const { agentId } = request.params, { requestId, title, workforce, model } = request.body; return conversations.create(agentId, requestId, { title, workforce, model: model && await models.require(agentId, model) }) })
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
    api.put(`${chats}/:id/model`, { schema: { ...describe('Conversations', 'Use another model in this chat. Other chats and the usual model stay as they are'), params: ConversationRef, body: T.Object({ ...Model.properties, confirm: T.Optional(T.Boolean()) }), response: { 200: P.ModelSwitch } } },
      request => models.use(request.params.agentId, request.params.id, request.body, !!request.body.confirm))
    api.post(`${chats}/:id/connect`, { schema: { ...describe('Conversations', 'Answer what an agent asked to connect or install. Without a name it counts for everything still open, and the agent goes on'), params: ConversationRef,
      body: T.Object({ request: Ref, name: T.Optional(Ref), accept: T.Boolean(), needs: T.Optional(T.Record(T.String({ maxLength: 200 }), T.String({ maxLength: 10_000 }))) }), response: { 200: Ok } } },
      async request => { const { request: asked, ...answer } = request.body; await conversations.connect(request.params.agentId, request.params.id, asked, answer); return ok })
    api.post(`${chats}/:id/copy`, { schema: { ...describe('Conversations', 'Start a second chat with the same history'), params: ConversationRef, body: T.Object({ requestId: P.RequestId }), response: { 200: P.ConversationState } } },
      request => conversations.copy(request.params.agentId, request.params.id, request.body.requestId))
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
      async request => { await decisions.answer(request.params.id, request.body, HERE); return ok })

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
      request => once.run(HERE.id, request.body.requestId, [request.params.id, request.body.text], async () => { await tasks.comment(request.params.id, request.body.text); return ok }))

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
      request => { const { requestId, ...entry } = request.body; return once.run(HERE.id, requestId, ['share', entry], () => memories.share(entry)) })
    api.patch('/api/memories/:owner/:id', { schema: { ...describe('Memory', 'Correct a memory'), params: MemoryRef, body: T.Object({ title: T.Optional(Heading), text: Words }), response: { 200: Ok } } }, async request => { await memories.edit(request.params.owner, request.params.id, request.body); return ok })
    api.delete('/api/memories/:owner/:id', { schema: { ...describe('Memory', 'Delete a memory with its earlier versions'), params: MemoryRef, response: { 200: Ok } } }, async request => { await memories.remove(request.params.owner, request.params.id); return ok })
    api.post('/api/memories/:owner/:id/confirm', { schema: { ...describe('Memory', 'It is still true: counts as checked today'), params: MemoryRef, response: { 200: Ok } } }, async request => { await memories.confirm(request.params.owner, request.params.id); return ok })
    api.get('/api/memory-proposals', { schema: { ...describe('Memory', 'What agents want to remember or share. Nothing counts before you accept it'), response: { 200: T.Object({ proposals: T.Array(P.MemoryProposal) }) } } }, async () => ({ proposals: await memories.proposals() }))
    api.post('/api/memory-proposals', { schema: { ...describe('Memory', 'Accept or refuse proposals as they were shown'), body: T.Object({ accept: T.Boolean(), items: T.Array(T.Object({ id: Ref, digest: T.String() }), { minItems: 1, maxItems: 100 }) }),
      response: { 200: T.Object({ done: T.Number(), failed: T.Array(T.Object({ id: T.String(), message: T.String() })) }) } } }, request => memories.decide(request.body.items, request.body.accept))

    const guardedOnly = () => { if (!workforce) throw new AppError('no_workforce', 409, 'There is no workforce here.'); return workforce }
    api.post('/api/workforce/stop', { schema: { ...describe('Security', 'Stop all workforce work, until you resume it'), response: { 200: P.SecurityState } } }, async () => { await guardedOnly().stopByUser(HERE.id); return monitor.state })
    api.post('/api/workforce/resume', { schema: { ...describe('Security', 'Allow new work again after a fresh check. Stopped work stays stopped'), response: { 200: P.SecurityState } } }, async () => { await guardedOnly().resume(); return monitor.state })
    api.get('/api/security', { schema: { ...describe('Security', 'Is the guard healthy, and if not, why'), response: { 200: P.SecurityState } } }, () => monitor.state)
    api.get('/api/security/audit', { schema: { ...describe('Security', 'What the guard allowed, refused or asked about, newest first'), querystring: T.Object({ limit: Limit(50, 200), before: Before, decision: T.Optional(P.AuditDecision), taskId: T.Optional(Ref) }),
      response: { 200: T.Object({ items: T.Array(P.AuditItem), before: T.Union([T.Number(), T.Null()]) }) } } }, request => monitor.audit(request.query))

    api.get('/api/activity', { schema: { ...describe('Activity', 'Timeline, newest first'), querystring: T.Object({ limit: Limit(50, 200), before: Before, agentId: T.Optional(Ref), type: T.Optional(P.ActivityType) }),
      response: { 200: T.Object({ items: T.Array(P.Activity), before: T.Union([T.Number(), T.Null()]) }) } } }, request => activity.page(request.query))

    api.get('/api/events', { websocket: true, schema: { hide: true } }, socket => live.add(socket, { type: 'status', hermes: status() }))
  })

  if (config.webDir) servePages(app, config.webDir)

  const prune = () => { activity.prune(); decisions.prune(); monitor.records.prune() }
  const pruning = setInterval(prune, 86_400_000).unref()
  return {
    app, db, hermes, monitor, browsers,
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
