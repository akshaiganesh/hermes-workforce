/** The app's API: every request, response and live event, shared by the server and the web app.
 *  Times are milliseconds since 1970. Ids are opaque strings. */
import { Type, type Static, type TSchema } from 'typebox'

const Nullable = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()])
const Text = Type.String()
const Time = Type.Number()

/** Chosen by the client, one per user action, and reused on every retry of that action. */
export const RequestId = Type.String({ pattern: '^[A-Za-z0-9_-]{8,64}$', description: 'One per user action. Reuse it when retrying.' })

export const Agent = Type.Object({
  id: Text, name: Text, description: Text, model: Nullable(Text), isDefault: Type.Boolean(),
})
export type Agent = Static<typeof Agent>

export const Conversation = Type.Object({
  id: Text, agentId: Text, title: Text, preview: Text, running: Type.Boolean(), messageCount: Type.Number(),
  updatedAt: Nullable(Time), source: Text,
})
export type Conversation = Static<typeof Conversation>

export const ToolCall = Type.Object({ id: Text, name: Text, summary: Text, args: Type.Unknown() })
export type ToolCall = Static<typeof ToolCall>

export const Message = Type.Object({
  id: Text, role: Type.Union([Type.Literal('user'), Type.Literal('agent'), Type.Literal('tool'), Type.Literal('notice')]),
  text: Text, at: Nullable(Time), tool: Type.Optional(ToolCall),
})
export type Message = Static<typeof Message>

export const MessagePage = Type.Object({ messages: Type.Array(Message), older: Nullable(Text) })
export type MessagePage = Static<typeof MessagePage>

/** Something an agent is waiting for the user to decide. */
export const Decision = Type.Object({
  id: Text, kind: Type.Union([Type.Literal('approval'), Type.Literal('question')]), agentId: Text,
  conversationId: Nullable(Text), groupId: Nullable(Text),
  action: Type.String({ description: 'For an approval: the exact command or action, unshortened. For a question: the question.' }),
  reason: Text, why: Text,
  details: Type.Unknown({ description: 'Everything else Hermes said about the action, such as where it runs and a file diff.' }),
  choices: Type.Array(Text), multiSelect: Type.Boolean(), createdAt: Nullable(Time), expiresAt: Nullable(Time),
})
export type Decision = Static<typeof Decision>

export const LiveTurn = Type.Object({ startedAt: Nullable(Time), text: Text, tools: Type.Array(ToolCall) })
export type LiveTurn = Static<typeof LiveTurn>

export const ConversationState = Type.Object({
  id: Text, agentId: Text, running: Type.Boolean(), live: Nullable(LiveTurn), decisions: Type.Array(Decision),
  queued: Type.Array(Type.Object({ requestId: Text, text: Text })),
  workforce: Type.Boolean({ description: 'A workforce chat: safe tools only, without saved memory.' }),
})
export type ConversationState = Static<typeof ConversationState>

export const Attachment = Type.Object({
  id: Text, kind: Type.Union([Type.Literal('image'), Type.Literal('file')]), name: Text, size: Type.Number(), mime: Text,
})
export type Attachment = Static<typeof Attachment>

export const Group = Type.Object({ id: Text, name: Text, agentIds: Type.Array(Text), createdAt: Time, updatedAt: Time, latestSeq: Type.Number() })
export type Group = Static<typeof Group>
export const GroupState = Type.Object({
  ...Group.properties, working: Type.Boolean(), activeAgentIds: Type.Array(Text), decisions: Type.Array(Decision),
  maxRounds: Nullable(Type.Number()), lastError: Nullable(Text),
})
export type GroupState = Static<typeof GroupState>
export const GroupMessage = Type.Object({
  id: Text, seq: Type.Number(), kind: Type.Union([Type.Literal('user'), Type.Literal('agent'), Type.Literal('notice')]),
  agentId: Nullable(Text), text: Text, at: Time,
})
export type GroupMessage = Static<typeof GroupMessage>

export const Task = Type.Object({
  id: Text, title: Text, body: Text, status: Text, assigneeId: Nullable(Text), createdBy: Nullable(Text), summary: Nullable(Text),
  createdAt: Nullable(Time), startedAt: Nullable(Time), completedAt: Nullable(Time),
})
export type Task = Static<typeof Task>
export const TaskDetail = Type.Object({
  ...Task.properties, result: Nullable(Text), resultChecked: Nullable(Type.Boolean({ description: 'False: the guard did not accept this finished task\'s result, so do not rely on it. Null: not finished, or finished seconds ago.' })), parentIds: Type.Array(Text), childIds: Type.Array(Text),
  comments: Type.Array(Type.Object({ author: Text, text: Text, at: Nullable(Time) })),
  events: Type.Array(Type.Object({ id: Type.Number(), kind: Text, at: Nullable(Time) })),
  runs: Type.Array(Type.Object({ id: Type.Number(), agentId: Nullable(Text), status: Text, outcome: Nullable(Text), error: Nullable(Text), startedAt: Nullable(Time), endedAt: Nullable(Time), cpuSeconds: Nullable(Type.Number()), memoryMb: Nullable(Type.Number()) })),
})
export type TaskDetail = Static<typeof TaskDetail>

export const Activity = Type.Object({
  id: Type.Number(), at: Time, kind: Text, text: Text,
  agentId: Nullable(Text), conversationId: Nullable(Text), groupId: Nullable(Text), taskId: Nullable(Text),
})
export type Activity = Static<typeof Activity>

export const SecurityProblem = Type.Object({ code: Text, message: Text, agentId: Nullable(Text) })
export type SecurityProblem = Static<typeof SecurityProblem>
/** Workforce work is refused unless `healthy`. Ordinary chats are not affected. */
export const SecurityState = Type.Object({ healthy: Type.Boolean(), checkedAt: Nullable(Time), problems: Type.Array(SecurityProblem) })
export type SecurityState = Static<typeof SecurityState>
export const AuditDecision = Type.Union([Type.Literal('allow'), Type.Literal('block'), Type.Literal('approve'), Type.Literal('incident')], { description: 'approve: the user was asked. incident: something about the guard itself.' })
export const AuditItem = Type.Object({
  id: Type.Number(), at: Time, agentId: Nullable(Text), surface: Nullable(Text), conversationId: Nullable(Text), taskId: Nullable(Text), tool: Text, decision: AuditDecision, reason: Text,
})
export type AuditItem = Static<typeof AuditItem>

export const Device = Type.Object({ id: Text, name: Text, createdAt: Time, lastSeenAt: Time, current: Type.Boolean() })
export type Device = Static<typeof Device>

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
  | { kind: 'turn.finished'; outcome: 'completed' | 'interrupted' | 'failed'; text: string }
  | { kind: 'notice'; text: string }

/** Server → browser, over the WebSocket. */
export type ServerEvent =
  | { type: 'status'; hermes: 'connected' | 'disconnected' }
  /** The full current state. Sent after `watch` and again whenever events may have been missed: replace, don't merge, then reload messages. */
  | { type: 'conversation.state'; state: ConversationState }
  | { type: 'conversation.event'; agentId: string; conversationId: string; event: ConversationEvent }
  | { type: 'conversations.changed'; agentId: string }
  | { type: 'decision.needed'; decision: Decision }
  | { type: 'decision.settled'; id: string }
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
