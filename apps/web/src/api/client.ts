/** Every call to the backend. */
import type {
  Activity, ActivityType, Agent, AgentChange, AgentInput, AgentOptions, AgentSetup, App, Attachment, AuditItem, BrowserInput, BrowserState, Connecting, Conversation, ConversationState, Decision, ErrorBody, Goal, GoalDetail, Group, GroupMessage, GroupState,
  HermesSettings, Memory, MemoryPlace, MemoryProposal, MessagePage, Models, ModelSwitch, Routine, RoutineChange, RoutineInput, RoutineRun, SecurityState, Skill, Task, TaskDetail, ToolServer,
} from '@workforce/protocol'

export class ApiError extends Error {
  override readonly name = 'ApiError'
  /** `unreachable` and `timeout` come from here; every other code comes from the backend (see docs/API.md). */
  constructor(readonly code: string, readonly status: number, message: string) { super(message) }
}

export interface Me { hermes: 'connected' | 'disconnected'; hermesTested: boolean }
export type Api = ReturnType<typeof createApi>
/** `before` or `older` of the last answer, to load the next page. */
type Page = { limit?: number; before?: string | number | null }

/** One segment of an address. Ids come from Hermes and may hold any character. */
const at = encodeURIComponent
function query(values: Record<string, string | number | boolean | null | undefined>): string {
  const all = Object.entries(values).filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== false).map(([k, v]) => `${k}=${at(String(v))}`)
  return all.length ? `?${all.join('&')}` : ''
}

const unreachable = () => new ApiError('unreachable', 0, 'Clusters is not running on your computer right now.')

/** Changes get longer than reads: Hermes may take up to 45 seconds, and giving up early leaves the outcome unknown. */
export function createApi({ base = '', readTimeoutMs = 15_000, changeTimeoutMs = 60_000, agentTimeoutMs = 240_000 /* several Hermes commands in a row */ } = {}) {
  async function call<T>(method: string, path: string, body?: unknown, timeoutMs = method === 'GET' ? readTimeoutMs : changeTimeoutMs): Promise<T> {
    const signal = AbortSignal.timeout(timeoutMs)
    let response: Response, data: unknown
    try {
      const file = body instanceof Blob
      response = await fetch(base + path, { method, signal, ...(body !== undefined && { headers: { 'content-type': file ? 'application/octet-stream' : 'application/json' }, body: file ? body : JSON.stringify(body) }) })
      // Only the backend speaks JSON. Anything else is a proxy answering in its place.
      if (!response.headers.get('content-type')?.includes('json')) throw unreachable()
      data = await response.json()
    } catch (error) {
      if (error instanceof ApiError) throw error
      throw signal.aborted ? new ApiError('timeout', 0, 'This took too long. Try again.') : unreachable()
    }
    if (response.ok) return data as T
    const { error } = data as Partial<ErrorBody>
    throw new ApiError(error?.code ?? 'internal_error', response.status, error?.message ?? 'Something went wrong.')
  }

  return {
    me: () => call<Me>('GET', '/api/me'),

    agents: async () => (await call<{ agents: Agent[] }>('GET', '/api/agents')).agents,
    agentOptions: () => call<AgentOptions>('GET', '/api/agents/options'),
    agentSetup: (id: string) => call<AgentSetup>('GET', `${agent(id)}/setup`),
    createAgent: (body: Once & AgentInput) => call<AgentSetup>('POST', '/api/agents', body, agentTimeoutMs),
    changeAgent: (id: string, body: AgentChange & { digest: string }) => call<AgentSetup>('PATCH', agent(id), body),
    enableAgent: (id: string, enabled: boolean) => call<AgentSetup>('POST', `${agent(id)}/enabled`, { enabled }),
    deleteAgent: (id: string) => call<Ok>('DELETE', agent(id), undefined, agentTimeoutMs),

    /** The one chat in which other agents write to this agent. */
    botChat: (id: string) => call<ConversationState>('POST', `${agent(id)}/bot-chat`),

    browsers: () => call<{ engine: string | null; browsers: BrowserState[] }>('GET', '/api/browsers'),
    browserAction: (id: string, action: 'take' | 'give-back' | 'close') => call<Ok>('POST', `${browser(id)}/${action}`),
    browserInput: (id: string, input: BrowserInput) => call<Ok>('POST', `${browser(id)}/input`, input),
    forgetBrowser: (id: string) => call<Ok>('DELETE', browser(id)),

    routines: async () => (await call<{ routines: Routine[] }>('GET', '/api/routines')).routines,
    createRoutine: (body: Once & RoutineInput) => call<Routine>('POST', '/api/routines', body),
    changeRoutine: (id: string, body: RoutineChange) => call<Routine>('PATCH', routine(id), body),
    routineAction: (id: string, action: 'pause' | 'resume') => call<Routine>('POST', `${routine(id)}/${action}`),
    runRoutine: (id: string) => call<Ok>('POST', `${routine(id)}/run`),
    removeRoutine: (id: string) => call<Ok>('DELETE', routine(id)),
    routineRuns: async (id: string) => (await call<{ runs: RoutineRun[] }>('GET', `${routine(id)}/runs`)).runs,

    transcribe: async (sound: Blob) => (await call<{ text: string }>('POST', `/api/voice/transcribe${query({ type: sound.type })}`, sound)).text,
    speak: (text: string) => call<{ sound: string }>('POST', '/api/voice/speak', { text }),

    chats: (agentId: string, o: Page & { search?: string; archived?: boolean } = {}) => call<{ conversations: Conversation[]; older: string | null }>('GET', `${chats(agentId)}${query({ ...o })}`),
    createChat: (agentId: string, body: Once & { title?: string; workforce?: boolean; model?: { id: string; provider: string } }) => call<ConversationState>('POST', chats(agentId), body),
    updateChat: (agentId: string, id: string, body: Once & { title?: string; archived?: boolean }) => call<Ok>('PATCH', `${chats(agentId)}/${at(id)}`, body),
    messages: (agentId: string, id: string, o: Page = {}) => call<MessagePage>('GET', `${chats(agentId)}/${at(id)}/messages${query({ ...o })}`),
    send: (agentId: string, id: string, body: Once & { text: string; attachmentIds: string[] }) => call<Ok>('POST', `${chats(agentId)}/${at(id)}/messages`, body),
    interrupt: (agentId: string, id: string) => call<{ interrupted: boolean }>('POST', `${chats(agentId)}/${at(id)}/interrupt`),
    attach: (agentId: string, id: string, file: File) => call<Attachment>('POST', `${chats(agentId)}/${at(id)}/attachments${query({ name: file.name })}`, file),

    useModel: (agentId: string, id: string, model: { id: string; provider: string }, confirm = false) => call<ModelSwitch>('PUT', `${chats(agentId)}/${at(id)}/model`, { ...model, confirm }),
    /** Answers what an agent asked to connect. Without a name: everything that is still open. */
    answerConnect: (agentId: string, id: string, body: { request: string; name?: string; accept: boolean; needs?: Record<string, string> }) => call<Ok>('POST', `${chats(agentId)}/${at(id)}/connect`, body),
    copyChat: (agentId: string, id: string, body: Once) => call<ConversationState>('POST', `${chats(agentId)}/${at(id)}/copy`, body),

    settings: () => call<HermesSettings>('GET', '/api/settings'),
    changeSettings: (body: { asks: 'smart' | 'always' }) => call<HermesSettings>('PATCH', '/api/settings', body),
    models: (agentId: string, again = false) => call<Models>('GET', `/api/models${query({ agentId, again })}`, undefined, 60_000),
    skills: async (agentId: string) => (await call<{ skills: Skill[] }>('GET', `${agent(agentId)}/skills`)).skills,
    switchSkill: (agentId: string, name: string, on: boolean) => call<Ok>('PATCH', `${agent(agentId)}/skills/${at(name)}`, { on }),

    apps: async () => (await call<{ apps: App[] }>('GET', '/api/apps', undefined, 60_000)).apps,
    connectApp: (id: string) => call<Connecting>('POST', `/api/apps/${at(id)}/connect`),
    connecting: (id: string) => call<Connecting>('GET', `/api/apps/connecting/${at(id)}`),
    disconnectApp: (account: string) => call<Ok>('DELETE', `/api/apps/accounts/${at(account)}`),
    toolServers: async () => (await call<{ servers: ToolServer[] }>('GET', '/api/tool-servers')).servers,
    addToolServer: (body: { name: string; address: string }) => call<Ok>('POST', '/api/tool-servers', body),
    switchToolServer: (name: string, on: boolean) => call<Ok>('PATCH', `/api/tool-servers/${at(name)}`, { on }),
    removeToolServer: (name: string) => call<Ok>('DELETE', `/api/tool-servers/${at(name)}`),

    decisions: async () => (await call<{ decisions: Decision[] }>('GET', '/api/decisions')).decisions,
    decisionHistory: (o: Page = {}) => call<{ decisions: Decision[]; before: number | null }>('GET', `/api/decisions/history${query({ ...o })}`),
    /** The fingerprint of what was shown goes with every answer. */
    decide: (decision: Decision, answer: { choice: string } | { answer: string }) => call<Ok>('POST', `/api/decisions/${at(decision.id)}`, { digest: decision.digest, ...answer }),

    groups: (o: { limit?: number; offset?: number } = {}) => call<{ groups: Group[]; nextOffset: number | null }>('GET', `/api/groups${query(o)}`),
    createGroup: (body: Once & { name: string; purpose: string; agentIds: string[] }) => call<Group>('POST', '/api/groups', body),
    group: (id: string) => call<GroupState>('GET', group(id)),
    updateGroup: (id: string, body: Once & { name?: string; purpose?: string; agentIds?: string[] }) => call<Ok>('PATCH', group(id), body),
    disbandGroup: (id: string, { requestId }: Once) => call<Ok>('DELETE', `${group(id)}${query({ requestId })}`),
    groupMessages: (id: string, o: Page & { topicId?: string } = {}) => call<{ messages: GroupMessage[]; older: number | null }>('GET', `${group(id)}/messages${query({ ...o })}`),
    sendToGroup: (id: string, body: Once & { text: string; topicId?: string }) => call<{ topicId: string }>('POST', `${group(id)}/messages`, body),
    conclude: (id: string, topicId: string, body: Once) => call<Ok>('POST', `${group(id)}/topics/${at(topicId)}/conclude`, body),
    groupAction: (id: string, action: 'continue' | 'drop' | 'stop') => call<Ok>('POST', `${group(id)}/${action}`),

    tasks: async (o: { limit?: number; archived?: boolean } = {}) => (await call<{ tasks: Task[] }>('GET', `/api/tasks${query(o)}`)).tasks,
    createTask: (body: Once & { title: string; body?: string; assigneeId?: string; parentIds?: string[] }) => call<Task>('POST', '/api/tasks', body),
    task: (id: string) => call<TaskDetail>('GET', task(id)),
    editTask: (id: string, body: { digest: string; title?: string; body?: string; assigneeId?: string }) => call<Task>('PATCH', task(id), body),
    startTask: (id: string, digest: string) => call<Task>('POST', `${task(id)}/start`, { digest }),
    stopTask: (id: string) => call<Task>('POST', `${task(id)}/stop`, {}),
    archiveTask: (id: string) => call<Task>('POST', `${task(id)}/archive`),
    comment: (id: string, body: Once & { text: string }) => call<Ok>('POST', `${task(id)}/comments`, body),
    outcome: (id: string, name: string, text: string) => call<Ok>('POST', `${task(id)}/outcomes`, { name, text }),

    goals: (o: Page = {}) => call<{ goals: Goal[]; before: number | null }>('GET', `/api/goals${query({ ...o })}`),
    createGoal: (body: Once & { text: string; groupId?: string }) => call<GoalDetail>('POST', '/api/goals', body),
    goal: (id: string) => call<GoalDetail>('GET', `/api/goals/${at(id)}`),
    approvePlan: (id: string, digest: string) => call<GoalDetail>('POST', `/api/goals/${at(id)}/approve`, { digest }),

    memoryPlaces: async () => (await call<{ places: MemoryPlace[] }>('GET', '/api/memories')).places,
    memories: (owner: string, o: Page & { search?: string; kind?: string } = {}) => call<{ memories: Memory[]; before: number | null }>('GET', `/api/memories/${at(owner)}${query({ ...o })}`),
    shareMemory: (body: Once & { kind: 'fact' | 'rule'; title: string; text: string; source?: string }) => call<Memory>('POST', '/api/memories/shared', body),
    editMemory: (m: Memory, change: { title?: string; text: string }) => call<Ok>('PATCH', memory(m), change),
    removeMemory: (m: Memory) => call<Ok>('DELETE', memory(m)),
    confirmMemory: (m: Memory) => call<Ok>('POST', `${memory(m)}/confirm`),
    proposals: async () => (await call<{ proposals: MemoryProposal[] }>('GET', '/api/memory-proposals')).proposals,
    decideProposals: (proposals: MemoryProposal[], accept: boolean) => call<{ done: number; failed: { id: string; message: string }[] }>('POST', '/api/memory-proposals', { accept, items: proposals.map(({ id, digest }) => ({ id, digest })) }),

    security: () => call<SecurityState>('GET', '/api/security'),
    audit: (o: Page & { decision?: string; taskId?: string } = {}) => call<{ items: AuditItem[]; before: number | null }>('GET', `/api/security/audit${query({ ...o })}`),
    stopWorkforce: () => call<SecurityState>('POST', '/api/workforce/stop'),
    resumeWorkforce: () => call<SecurityState>('POST', '/api/workforce/resume'),

    activity: (o: Page & { agentId?: string; type?: ActivityType } = {}) => call<{ items: Activity[]; before: number | null }>('GET', `/api/activity${query({ ...o })}`),
  }
}

interface Ok { ok: boolean }
interface Once { requestId: string }
const agent = (id: string) => `/api/agents/${at(id)}`
const chats = (agentId: string) => `/api/agents/${at(agentId)}/conversations`
const group = (id: string) => `/api/groups/${at(id)}`
const task = (id: string) => `/api/tasks/${at(id)}`
const browser = (id: string) => `/api/browsers/${at(id)}`
/** A new address each time, so that the browser asks again. */
export const screenAt = (id: string, moment: number) => `${browser(id)}/screen?at=${moment}`
export const pictureAt = (id: string, name: string) => `${browser(id)}/pictures/${at(name)}`
export const logoAt = (app: string) => `/api/apps/${at(app)}/logo`
/** A file on the user's computer that an agent named. */
export const fileAt = (path: string, save = false) => `/api/files${query({ path, save })}`
const routine = (id: string) => `/api/routines/${at(id)}`
const memory = (m: Memory) => `/api/memories/${at(m.owner)}/${at(m.id)}`

export const api = createApi()
