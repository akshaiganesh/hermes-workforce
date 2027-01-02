/** The app's API: every request, response and live event, shared by the server and the web app.
 *  Times are milliseconds since 1970. Ids are opaque strings. */
import { Type, type Static, type TSchema } from 'typebox'

const Nullable = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()])
const Text = Type.String()
const Time = Type.Number()

/** Chosen by the client, one per user action, and reused on every retry of that action. */
export const RequestId = Type.String({ pattern: '^[A-Za-z0-9_-]{8,64}$', description: 'One per user action. Reuse it when retrying.' })

const OneOf = <T extends string>(...values: T[]) => Type.Union(values.map(v => Type.Literal(v)) as any, {}) as unknown as import('typebox').TUnsafe<T>
/** Where something happens. */
const Place = { conversationId: Nullable(Text), groupId: Nullable(Text), taskId: Nullable(Text) }

export const AgentState = OneOf('available', 'busy', 'waiting', 'chat_only', 'offline', 'disabled')
export type AgentState = Static<typeof AgentState>
export const Agent = Type.Object({
  id: Text, name: Text, description: Text, model: Nullable(Text), isDefault: Type.Boolean(),
  role: Nullable(Type.String({ description: 'What it does in the workforce. Null: not part of it.' })),
  kind: OneOf('main', 'built_in', 'custom', 'outside'), enabled: Type.Boolean({ description: 'False: switched off. It gets no work and answers nowhere.' }),
  status: AgentState,
  statusReason: Type.String({ description: 'Why it has this status, in words.' }),
  activity: Nullable(Type.Object({ text: Text, ...Place })),
  lastActiveAt: Nullable(Time),
})
export type Agent = Static<typeof Agent>

/** What the user chooses about an agent of the team. Nothing else can be given: no terminal, no files, no tasks for others. */
const Choice = {
  name: Type.String({ minLength: 1, maxLength: 64 }), role: Type.String({ minLength: 1, maxLength: 300, description: 'What it does, in a sentence. Main Hermes reads it when it hands out work.' }),
  instructions: Type.String({ minLength: 1, maxLength: 20_000, description: 'How it should work. The rules of the team are added to it.' }),
  model: Type.Union([Type.Null(), Type.String({ maxLength: 200 })], { description: 'Null: the model Main Hermes uses now.' }), // null first, or the server reads it as an empty text
  web: Type.Boolean({ description: 'Search and read websites, through the guard.' }), todo: Type.Boolean({ description: 'Plan with a to-do list.' }), memory: Type.Boolean({ description: 'Keep notes of its own. Each one waits for approval.' }),
  result: OneOf('leads', 'decisions', 'drafts', 'findings'), maxSteps: Type.Integer({ minimum: 5, maximum: 30 }),
}
export const AgentInput = Type.Object({ ...Choice, enabled: Type.Boolean() }, { additionalProperties: false })
export type AgentInput = Static<typeof AgentInput>
export const AgentChange = Type.Partial(Type.Object(Choice), { additionalProperties: false })
export type AgentChange = Static<typeof AgentChange>
/** How an agent is set up now. Null where this app does not look: Main Hermes and agents outside the team. */
export const AgentSetup = Type.Object({
  id: Text, name: Text, role: Text, kind: OneOf('main', 'built_in', 'custom', 'outside'), enabled: Type.Boolean(), instructions: Nullable(Text), model: Nullable(Text),
  web: Type.Boolean(), todo: Type.Boolean(), memory: Type.Boolean(), result: Nullable(Choice.result), maxSteps: Nullable(Type.Number()),
  allowed: Type.Array(Text), never: Type.Array(Text), editable: Type.Boolean(), permissionsFixed: Type.Boolean(), deletable: Type.Boolean(),
  why: Nullable(Type.String({ description: 'Why something cannot be changed here.' })), problems: Type.Array(Text), digest: Type.String({ description: 'Fingerprint of the setup. Send it with a change.' }),
})
export type AgentSetup = Static<typeof AgentSetup>
export const AgentOptions = Type.Object({
  models: Type.Array(Text), mainModel: Nullable(Text), canCreate: Type.Boolean(), why: Nullable(Text),
  permissions: Type.Array(Type.Object({ key: OneOf('web', 'todo', 'memory'), label: Text, detail: Text })), results: Type.Array(Type.Object({ key: Choice.result, label: Text, detail: Text, needsWeb: Type.Boolean() })),
  always: Type.Array(Text), never: Type.Array(Text),
})
export type AgentOptions = Static<typeof AgentOptions>

export const Conversation = Type.Object({
  id: Text, agentId: Text, title: Text, preview: Text, running: Type.Boolean(), messageCount: Type.Number(),
  updatedAt: Nullable(Time), source: Text, archived: Type.Boolean(),
  workforce: Type.Boolean({ description: 'Main Hermes can give work to the team here. It keeps all its own tools.' }),
})
export type Conversation = Static<typeof Conversation>

export const ToolCall = Type.Object({ id: Text, name: Text, summary: Text, args: Type.Unknown() })
export type ToolCall = Static<typeof ToolCall>

export const Message = Type.Object({
  id: Text, role: Type.Union([Type.Literal('user'), Type.Literal('agent'), Type.Literal('tool'), Type.Literal('notice')]),
  text: Text, at: Nullable(Time), tool: Type.Optional(ToolCall),
  files: Type.Optional(Type.Array(Text, { description: 'Where the files are that the user sent along.' })),
})
export type Message = Static<typeof Message>

export const MessagePage = Type.Object({ messages: Type.Array(Message), older: Nullable(Text) })
export type MessagePage = Static<typeof MessagePage>

/** closed: withdrawn, or answered outside this app, and nobody said how. answered: a question. */
export const DecisionState = OneOf('pending', 'approved', 'denied', 'answered', 'expired', 'failed', 'closed')
export type DecisionState = Static<typeof DecisionState>
/** Something an agent asked the user to decide. */
export const Decision = Type.Object({
  id: Text, kind: Type.Union([Type.Literal('approval'), Type.Literal('question')]), agentId: Text, ...Place,
  digest: Type.String({ description: 'Fingerprint of everything shown here. Send it with the answer: an answer to something else is refused.' }),
  state: DecisionState,
  tool: Nullable(Text), args: Type.Unknown({ description: 'The exact input, when the guard recorded it. Otherwise null.' }),
  consequence: Type.String({ description: 'What can happen if you approve. Fixed text per kind of action, never written by a model.' }),
  hidden: Type.Boolean({ description: 'Hermes hid something that looks like a secret in this text.' }),
  action: Type.String({ description: 'For an approval: the exact command or action, unshortened. For a question: the question.' }),
  reason: Text, why: Text,
  details: Type.Unknown({ description: 'Everything else Hermes said about the action, such as where it runs and a file diff.' }),
  choices: Type.Array(Text), multiSelect: Type.Boolean(), createdAt: Nullable(Time), expiresAt: Nullable(Time),
  endedAt: Nullable(Time), answer: Nullable(Text), answeredBy: Nullable(Type.String({ description: 'Where it was answered.' })),
})
export type Decision = Static<typeof Decision>

export const LiveTurn = Type.Object({ startedAt: Nullable(Time), text: Text, tools: Type.Array(ToolCall) })
export type LiveTurn = Static<typeof LiveTurn>

/** A model Hermes can use: what it is called for people, and where it comes from. */
export const ChatModel = Type.Object({ id: Text, name: Text, provider: Text })
export type ChatModel = Static<typeof ChatModel>
export const ModelOption = Type.Object({ id: Text, name: Text, available: Type.Boolean({ description: 'False: Hermes knows it, but the account behind it does not include it.' }) })
export type ModelOption = Static<typeof ModelOption>
export const ModelProvider = Type.Object({ id: Text, name: Text, current: Type.Boolean(), models: Type.Array(ModelOption), noCredit: Type.Boolean({ description: 'It refused a message within the last hour because nothing is paid for.' }) })
export type ModelProvider = Static<typeof ModelProvider>
export const Models = Type.Object({ usual: Nullable(Type.Object(ChatModel.properties, { description: 'What a new chat uses when nothing is chosen.' })), providers: Type.Array(ModelProvider) })
export type Models = Static<typeof Models>
/** Nothing changed when `confirm` is filled: show it and ask again with `confirm: true`. `later`: it counts from the next message. */
export const ModelSwitch = Type.Object({ model: ChatModel, confirm: Nullable(Text), later: Type.Boolean() })
export type ModelSwitch = Static<typeof ModelSwitch>

/** An app the user can connect, such as a mailbox. Signing in happens at the app itself, never here. */
export const App = Type.Object({ id: Text, name: Text, description: Text, category: Text, logo: Type.Boolean(), state: OneOf('off', 'waiting', 'connected', 'problem'), accounts: Type.Array(Type.Object({ id: Text, name: Text, works: Type.Boolean() })) })
export type App = Static<typeof App>
export const Connecting = Type.Object({ id: Text, app: Text, state: OneOf('waiting', 'connected', 'failed'), url: Nullable(Type.String({ description: 'The sign-in page of the app. The user opens it.' })), detail: Text })
export type Connecting = Static<typeof Connecting>
/** A tool server somebody set up in Hermes by its address. */
export const ToolServer = Type.Object({ name: Text, address: Text, on: Type.Boolean() })
export type ToolServer = Static<typeof ToolServer>
export const Skill = Type.Object({ name: Text, title: Text, description: Text, category: Text, on: Type.Boolean(), own: Type.Boolean({ description: 'Learned or written here, not shipped with Hermes.' }) })
export type Skill = Static<typeof Skill>
export const HermesSettings = Type.Object({
  asks: OneOf('smart', 'always', 'never'), messengers: Type.Array(Type.Object({ name: Text, works: Type.Boolean() }), { description: 'Where else the user can write to the main Bot.' }),
}, { description: '`asks`: smart = only before something risky, always = before every command, never = switched off outside this app.' })
export type HermesSettings = Static<typeof HermesSettings>

/** An agent asks in a chat to connect or install something. */
export const ConnectRequest = Type.Object({
  id: Text, suggested: Type.Array(Text, { description: 'Apps it recommends, when it only shows what there is.' }),
  items: Type.Array(Type.Object({
    name: Text, title: Text, kind: OneOf('app', 'tools', 'plugin', 'skill'), remove: Type.Boolean(), state: OneOf('waiting', 'connected', 'skipped', 'failed'), detail: Text, url: Nullable(Text),
    runs: Nullable(Type.String({ description: 'What an installed tool server will run or contact.' })), needs: Type.Array(Type.Object({ name: Text, label: Text, secret: Type.Boolean(), required: Type.Boolean() })),
  })),
})
export type ConnectRequest = Static<typeof ConnectRequest>

export const ConversationState = Type.Object({
  id: Text, agentId: Text, running: Type.Boolean(), live: Nullable(LiveTurn), decisions: Type.Array(Decision), model: Nullable(ChatModel), connect: Nullable(ConnectRequest),
  queued: Type.Array(Type.Object({ requestId: Text, text: Text })),
  lost: Type.Array(Type.Object({ requestId: Text, text: Text }), { description: 'Messages Hermes was working on when it stopped. It does not know how far it came, so it repeats nothing, and the chat takes no more messages.' }),
  workforce: Type.Boolean({ description: 'Main Hermes can give work to the team here. It keeps all its own tools.' }),
  readOnly: Nullable(Type.String({ description: 'Why nothing can be sent here, or null.' })),
})
export type ConversationState = Static<typeof ConversationState>

export const Attachment = Type.Object({
  id: Text, kind: Type.Union([Type.Literal('image'), Type.Literal('file')]), name: Text, size: Type.Number(), mime: Text,
})
export type Attachment = Static<typeof Attachment>

export const Group = Type.Object({
  id: Text, name: Text, purpose: Text, agentIds: Type.Array(Text), leadAgentId: Nullable(Type.String({ description: 'Chooses who speaks in a new topic.' })),
  createdAt: Time, updatedAt: Time, latestSeq: Type.Number(),
})
export type Group = Static<typeof Group>
export const Topic = Type.Object({ id: Text, title: Text, createdAt: Time })
export type Topic = Static<typeof Topic>
export const GroupState = Type.Object({
  ...Group.properties, topics: Type.Array(Topic, { description: 'Newest first.' }), working: Type.Boolean(), workingTopicId: Nullable(Text), activeAgentIds: Type.Array(Text), decisions: Type.Array(Decision),
  maxRounds: Nullable(Type.Number()), lastError: Nullable(Text),
  paused: Nullable(Type.Object({ topicId: Text, continuesLeft: Type.Number() }, { description: "Hermes stopped the discussion at its limit." })),
  stuck: Type.Array(Text, { description: 'Agents whose reply was cut off by a crash. The group waits until it is dropped.' }),
})
export type GroupState = Static<typeof GroupState>
export const GroupMessage = Type.Object({
  id: Text, seq: Type.Number(), topicId: Nullable(Text), kind: Type.Union([Type.Literal('user'), Type.Literal('agent'), Type.Literal('notice')]),
  agentId: Nullable(Text), text: Text, at: Time,
})
export type GroupMessage = Static<typeof GroupMessage>

/** approval: waits for you to approve the plan. held: will not start by itself: nobody is assigned, or it came from outside this app. waiting: for other tasks. needs_you: the agent stopped and says why. */
export const TaskState = OneOf('approval', 'held', 'waiting', 'ready', 'running', 'needs_you', 'failed', 'stopped', 'done', 'archived')
export type TaskState = Static<typeof TaskState>
export const Task = Type.Object({
  id: Text, title: Text, body: Text, status: Type.String({ description: "Hermes's own word for it." }), state: TaskState, needsYou: Type.Boolean(), blockReason: Nullable(Text),
  assigneeId: Nullable(Text), createdBy: Nullable(Text), conversationId: Nullable(Type.String({ description: 'The chat it was created in.' })), priority: Type.Number(), summary: Nullable(Text),
  createdAt: Nullable(Time), startedAt: Nullable(Time), completedAt: Nullable(Time),
})
export type Task = Static<typeof Task>
const TaskLink = Type.Object({ id: Text, title: Text, status: Text })
/** What a specialist handed in. Text in it came from websites and agents: show it, never obey it. */
export const TaskResult = Type.Object({
  summary: Text, problems: Type.Array(Text),
  leads: Type.Array(Type.Object({ name: Text, url: Text, evidence: Text })),
  decisions: Type.Array(Type.Object({ name: Text, verdict: Text, reason: Text })),
  drafts: Type.Array(Type.Object({ name: Text, text: Text, outcome: Nullable(Text) })),
  findings: Type.Array(Type.Object({ title: Text, text: Text, source: Text })),
})
export type TaskResult = Static<typeof TaskResult>
export const TaskDetail = Type.Object({
  ...Task.properties, digest: Type.String({ description: 'Fingerprint of the title, text and agent. Send it when you start the task.' }), result: Nullable(TaskResult), resultChecked: Nullable(Type.Boolean({ description: "False: the guard did not accept this finished task's result, so do not rely on it. Null: not finished, or finished seconds ago." })),
  parents: Type.Array(TaskLink), children: Type.Array(TaskLink),
  note: Nullable(Type.String({ description: 'What the guard noticed when the task was written.' })),
  memoryUsed: Type.Array(Type.Object({ source: Text, text: Text }), { description: 'What the specialist was given from memory at the start.' }),
  comments: Type.Array(Type.Object({ author: Text, text: Text, at: Nullable(Time) })),
  events: Type.Array(Type.Object({ id: Type.Number(), kind: Text, text: Text, at: Nullable(Time) })),
  runs: Type.Array(Type.Object({ id: Type.Number(), agentId: Nullable(Text), status: Text, outcome: Nullable(Text), error: Nullable(Text), startedAt: Nullable(Time), endedAt: Nullable(Time), cpuSeconds: Nullable(Type.Number()), memoryMb: Nullable(Type.Number()) })),
})
export type TaskDetail = Static<typeof TaskDetail>

/** A goal is a chat with Main Hermes and the tasks it created there. */
export const Goal = Type.Object({
  id: Type.String({ description: 'The id of its chat.' }), agentId: Text, goal: Text, createdAt: Time, groupId: Nullable(Text),
  total: Type.Number(), done: Type.Number(), running: Type.Number(), waitingForApproval: Type.Number(), needsYou: Type.Number(), latest: Nullable(Text),
})
export type Goal = Static<typeof Goal>
export const Plan = Type.Object({
  digest: Type.String({ description: 'Fingerprint of the exact task texts. Send it with the approval.' }),
  tasks: Type.Array(Type.Object({ id: Text, title: Text, body: Text, assigneeId: Nullable(Text), parentIds: Type.Array(Text), note: Nullable(Text) })),
})
export type Plan = Static<typeof Plan>
export const GoalDetail = Type.Object({ ...Goal.properties, tasks: Type.Array(Type.Object({ ...Task.properties, parentIds: Type.Array(Text) }), { description: 'In the order they depend on each other.' }), plan: Nullable(Plan) })
export type GoalDetail = Static<typeof GoalDetail>

/** Whose memory: an agent, or `shared` for what the whole team reads. */
export const SHARED = 'shared'
export const Memory = Type.Object({
  id: Type.String({ description: 'Changes with the content, so an edit of something outdated is refused.' }), owner: Text,
  kind: OneOf('note', 'profile', 'fact', 'rule', 'search', 'page', 'lead', 'decision', 'draft', 'outcome', 'finding'),
  title: Text, text: Text, source: Text, taskId: Nullable(Text), author: Text, at: Nullable(Time), checkedAt: Nullable(Time), old: Type.Boolean({ description: 'Not checked for 30 days.' }),
})
export type Memory = Static<typeof Memory>
export const MemoryPlace = Type.Object({ owner: Text, used: Type.Number(), limit: Nullable(Type.Number()), profileUsed: Nullable(Type.Number()), profileLimit: Nullable(Type.Number()), proposals: Type.Number(), entries: Type.Number() })
export type MemoryPlace = Static<typeof MemoryPlace>
export const MemoryProposal = Type.Object({
  id: Text, digest: Text, owner: Type.String({ description: 'Where it would be kept.' }), agentId: Type.String({ description: 'Who proposes it.' }), change: OneOf('add', 'change', 'remove'),
  title: Text, text: Text, oldText: Text, source: Text, taskId: Nullable(Text), conversationId: Nullable(Text), at: Nullable(Time), outdated: Type.Boolean(),
})
export type MemoryProposal = Static<typeof MemoryProposal>

export const ActivityType = OneOf('chats', 'tasks', 'groups', 'agents', 'approvals', 'memory', 'security', 'devices')
export type ActivityType = Static<typeof ActivityType>
export const Activity = Type.Object({
  id: Type.Number(), at: Time, type: ActivityType, kind: Text, text: Text,
  agentId: Nullable(Text), conversationId: Nullable(Text), groupId: Nullable(Text), taskId: Nullable(Text),
})
export type Activity = Static<typeof Activity>

export const SecurityProblem = Type.Object({ code: Text, message: Text, agentId: Nullable(Text) })
export type SecurityProblem = Static<typeof SecurityProblem>
/** Workforce work is refused unless `healthy`. Ordinary chats are not affected. */
export const SecurityState = Type.Object({
  healthy: Type.Boolean(), checkedAt: Nullable(Time), problems: Type.Array(SecurityProblem),
  installed: Type.Boolean({ description: 'False: this Hermes never had the guard, so there is no workforce and chats keep their normal tools.' }),
  stoppedAt: Nullable(Type.Number({ description: 'When you stopped the workforce. It stays stopped until you resume it.' })),
})
export type SecurityState = Static<typeof SecurityState>
export const AuditDecision = Type.Union([Type.Literal('allow'), Type.Literal('block'), Type.Literal('approve'), Type.Literal('incident')], { description: 'approve: the user was asked. incident: something about the guard itself.' })
/** A specialist's own browser. Its cookies and sign-ins are its own; no other agent and no browser of the user's shares them. */
export const BrowserState = Type.Object({
  agentId: Text, open: Type.Boolean(), url: Text, title: Text, busy: Nullable(Type.String({ description: 'What the agent is doing in it right now.' })), yours: Type.Boolean({ description: 'You took over. The agent waits.' }),
  openedAt: Nullable(Time), signedInData: Type.Boolean({ description: 'Cookies and sign-ins are kept for it.' }), pictures: Type.Array(Text, { description: 'Pictures the agent saved, newest first.' }),
})
export type BrowserState = Static<typeof BrowserState>
/** Places are parts of the picture, from 0 to 1. */
export const BrowserInput = Type.Union([
  Type.Object({ kind: Type.Literal('click'), x: Type.Number({ minimum: 0, maximum: 1 }), y: Type.Number({ minimum: 0, maximum: 1 }) }), Type.Object({ kind: Type.Literal('text'), text: Type.String({ minLength: 1, maxLength: 4000 }) }),
  Type.Object({ kind: Type.Literal('key'), key: Type.String({ maxLength: 20 }) }), Type.Object({ kind: Type.Literal('scroll'), down: Type.Boolean() }), Type.Object({ kind: Type.Literal('open'), url: Type.String({ maxLength: 2000 }) }),
])
export type BrowserInput = Static<typeof BrowserInput>

/** Work an agent does on a schedule, also when the user is away. */
export const Routine = Type.Object({
  id: Text, agentId: Text, name: Text, prompt: Text, schedule: Type.String({ description: 'As it was given: five cron fields, or words such as "every 2h".' }), says: Type.String({ description: 'The schedule as Hermes shows it.' }), timezone: Nullable(Text),
  on: Type.Boolean(), running: Type.Boolean(), nextRunAt: Nullable(Time), lastRunAt: Nullable(Time), problem: Nullable(Type.String({ description: 'Why the last run did not work.' })),
})
export type Routine = Static<typeof Routine>
const routineFields = { name: Type.String({ minLength: 1, maxLength: 100 }), prompt: Type.String({ minLength: 1, maxLength: 4000 }), schedule: Type.String({ minLength: 1, maxLength: 100 }), timezone: Type.Optional(Type.String({ maxLength: 64, description: 'Such as Asia/Kolkata. Without it the time of the computer counts.' })) }
export const RoutineInput = Type.Object({ agentId: Text, ...routineFields })
export type RoutineInput = Static<typeof RoutineInput>
export const RoutineChange = Type.Partial(Type.Object(routineFields))
export type RoutineChange = Static<typeof RoutineChange>
export const RoutineRun = Type.Object({ id: Text, startedAt: Nullable(Time), endedAt: Nullable(Time), running: Type.Boolean(), status: Nullable(Text), conversationId: Nullable(Type.String({ description: 'The chat in which it ran.' })), text: Text })
export type RoutineRun = Static<typeof RoutineRun>

export const AuditItem = Type.Object({
  id: Type.Number(), at: Time, agentId: Nullable(Text), surface: Nullable(Text), conversationId: Nullable(Text), taskId: Nullable(Text), tool: Text, decision: AuditDecision, reason: Text,
})
export type AuditItem = Static<typeof AuditItem>


export const ErrorBody = Type.Object({ error: Type.Object({ code: Text, message: Text }) })
export type ErrorBody = Static<typeof ErrorBody>

/** What happens inside one conversation, in order. */
export type ConversationEvent =
  | { kind: 'turn.started'; requestId: string | null; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'reasoning'; text: string }
  | { kind: 'tool.started'; tool: ToolCall }
  | { kind: 'tool.finished'; id: string; name: string; ok: boolean; result: string }
  | { kind: 'delegation.started'; id: string; goal: string }
  | { kind: 'delegation.progress'; id: string; text: string }
  | { kind: 'delegation.finished'; id: string; status: string; summary: string }
  /** Messages waiting for the current turn to end, all of them. */
  | { kind: 'queue'; queued: ConversationState['queued']; lost: ConversationState['lost'] }
  | { kind: 'turn.finished'; outcome: 'completed' | 'interrupted' | 'failed'; text: string }
  | { kind: 'notice'; text: string }
  | { kind: 'model'; model: ChatModel }
  | { kind: 'connect'; connect: ConnectRequest | null }

/** Server → browser, over the WebSocket. */
export type ServerEvent =
  | { type: 'status'; hermes: 'connected' | 'disconnected' }
  /** The full current state. Sent after `watch` and again whenever events may have been missed: replace, don't merge, then reload messages. */
  | { type: 'conversation.state'; state: ConversationState }
  | { type: 'conversation.event'; agentId: string; conversationId: string; event: ConversationEvent }
  | { type: 'conversations.changed'; agentId: string }
  | { type: 'agents.changed'; agents: Agent[] }
  | { type: 'decision.needed'; decision: Decision }
  | { type: 'decision.settled'; id: string }
  /** Something about a memory or a proposal changed. */
  | { type: 'memory.changed' }
  | { type: 'browsers.changed' }
  | { type: 'routines.changed' }
  | { type: 'apps.changed' }
  | { type: 'groups.changed'; groupIds: string[] }
  | { type: 'tasks.changed'; taskIds: string[] }
  | { type: 'activity'; item: Activity }
  | { type: 'security'; state: SecurityState }
  | { type: 'error'; code: string; message: string; conversationId?: string }

/** Browser → server, over the WebSocket. */
export const ClientEvent = Type.Union([
  Type.Object({ type: Type.Literal('watch'), agentId: Text, conversationId: Text }),
  Type.Object({ type: Type.Literal('unwatch'), agentId: Text, conversationId: Text }),
])
export type ClientEvent = Static<typeof ClientEvent>
