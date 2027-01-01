/** Every list and item from the backend, shared by all pages. Live events say when one is out of date (see live/refresh.ts). */
import { useRef } from 'react'
import { MutationCache, QueryCache, QueryClient, useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData, type QueryKey } from '@tanstack/react-query'
import type { ActivityType, Agent, AgentChange, AgentSetup, Conversation, Task } from '@workforce/protocol'
import { Attempt } from './attempt.ts'
import { api, ApiError, isNotPaired } from './client.ts'

/** A longer key belongs to a shorter one: reloading `tasks` also reloads each open task. */
export const keys = {
  me: ['me'] as const, devices: ['devices'] as const, agents: ['agents'] as const, setup: ['setup'] as const, decisions: ['decisions'] as const, groups: ['groups'] as const, tasks: ['tasks'] as const,
  goals: ['goals'] as const, memory: ['memory'] as const, security: ['security'] as const, browsers: ['browsers'] as const, routines: ['routines'] as const, audit: ['audit'] as const, activity: ['activity'] as const,
  chats: (agentId: string) => ['chats', agentId] as const, messages: (agentId: string, id: string) => ['messages', agentId, id] as const,
}

/** Trying again helps when nobody answered or the backend failed, never when it refused. */
const worthRetrying = (error: unknown) => error instanceof ApiError && (error.status === 0 || error.status >= 500)

export function createQueryClient(): QueryClient {
  // Whichever request learns that this device was removed, asking `me` again is what sends the user to pairing.
  const onError = (error: unknown) => { if (isNotPaired(error)) void client.invalidateQueries({ queryKey: keys.me }) }
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: (error, query) => { if (query.queryKey[0] !== keys.me[0]) onError(error) } }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: { queries: { retry: (failures, error) => failures < 2 && worthRetrying(error), networkMode: 'always' }, mutations: { networkMode: 'always' } },
  })
  return client
}

/** Something the user does. A double click, or pressing again after a failure, still does it only once. */
export function useAction<V, R>(act: (input: V, requestId: string) => Promise<R>, ...reload: QueryKey[]) {
  const client = useQueryClient(), attempt = useRef<Attempt>(null)
  attempt.current ??= new Attempt()
  return useMutation({
    mutationFn: (input: V) => attempt.current!.run(input ?? null, id => act(input, id)),
    // After a failure too: it often means that what is on screen was out of date.
    onSettled: () => { for (const queryKey of reload) void client.invalidateQueries({ queryKey }) },
  })
}

// ---- Device ------------------------------------------------------------------------------------------------------------

/** Who this browser is. Its error decides between the app, the pairing page and "backend not reachable". */
export const useMe = () => useQuery({
  queryKey: keys.me, queryFn: api.me, retry: false,
  refetchInterval: query => query.state.error && !isNotPaired(query.state.error) ? 3000 : false,
})

export const useDevices = () => useQuery({ queryKey: keys.devices, queryFn: api.devices })

export function usePair() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ code, name }: { code: string; name: string }) => api.pair(code, name),
    onSuccess: () => client.refetchQueries({ queryKey: keys.me }),
  })
}

export function useRemoveDevice() {
  const client = useQueryClient()
  return useMutation({ mutationFn: api.removeDevice, onSuccess: () => client.invalidateQueries({ queryKey: keys.devices }) })
}

// ---- Lists and items ---------------------------------------------------------------------------------------------------

export const useAgents = () => useQuery({ queryKey: keys.agents, queryFn: api.agents })
export const useBrowsers = () => useQuery({ queryKey: keys.browsers, queryFn: api.browsers })
export const useRoutines = () => useQuery({ queryKey: keys.routines, queryFn: api.routines })
export const useRoutineRuns = (id: string, going = false) => useQuery({ enabled: !going, queryKey: [...keys.routines, id], queryFn: () => api.routineRuns(id) })
/** How an agent is set up, and what a new one can be given. */
export const useSetup = (id: string, enabled = true) => useQuery({ queryKey: [...keys.setup, id], queryFn: () => api.agentSetup(id), enabled })
/** Changes what the user chooses about an agent. The setup that was on screen goes along, so a change from elsewhere is never overwritten unseen. */
const saving = new Map<string, Promise<unknown>>()
/** Changes to one agent go out one after the other: each needs the mark of the version that the one before it made. */
export function useChangeAgent(id: string) {
  const client = useQueryClient(), key = [...keys.setup, id]
  const change = useAction(({ seen, ...part }: AgentChange & { seen?: string }) => {
    const turn = (saving.get(id) ?? Promise.resolve()).then(async () => { const now = await api.changeAgent(id, { digest: seen ?? client.getQueryData<AgentSetup>(key)?.digest ?? '', ...part }); client.setQueryData(key, now); return now })
    saving.set(id, turn.catch(() => {})); return turn
  }, keys.agents, keys.setup, keys.memory)
  return { ...change, save: change.mutateAsync }
}
export const useAgentOptions = () => useQuery({ queryKey: [...keys.setup, 'options', 'new'], queryFn: api.agentOptions })
/** The name to show for an agent, also for one that no longer exists. */
export function useAgentName(): (id: string | null | undefined) => string {
  const { data } = useAgents()
  return id => id ? nameOf(id, data) : 'Nobody'
}
const nameOf = (id: string, agents: Agent[] | undefined) => agents?.find(a => a.id === id)?.name ?? id

const first = null as string | null, firstNumber = null as number | null

export const useChats = (agentId: string, filter: { search?: string; archived?: boolean }) => useInfiniteQuery({
  queryKey: [...keys.chats(agentId), filter], initialPageParam: first, queryFn: ({ pageParam }) => api.chats(agentId, { ...filter, before: pageParam }), getNextPageParam: page => page.older, enabled: !!agentId,
  // Typing in the search box keeps the old list until the new one is there, but another agent's chats never stand in.
  placeholderData: (before, query) => query?.queryKey[1] === agentId ? before : undefined,
})
/** An address for the chat with an agent that was used last, as far as it is loaded. */
export const latestChat = (client: QueryClient, agentId: string) => client.getQueryData<InfiniteData<{ conversations: Conversation[] }>>([...keys.chats(agentId), {}])?.pages[0]?.conversations[0]?.id
export const useMessages = (agentId: string, id: string) => useInfiniteQuery({ queryKey: keys.messages(agentId, id), initialPageParam: first, queryFn: ({ pageParam }) => api.messages(agentId, id, { before: pageParam }), getNextPageParam: page => page.older })

export const useDecisions = () => useQuery({ queryKey: [...keys.decisions, 'open'], queryFn: api.decisions })
export const useDecisionHistory = () => useInfiniteQuery({ queryKey: [...keys.decisions, 'history'], initialPageParam: firstNumber, queryFn: ({ pageParam }) => api.decisionHistory({ before: pageParam }), getNextPageParam: page => page.before })

export const useGroups = () => useInfiniteQuery({ queryKey: [...keys.groups, 'list'], initialPageParam: 0, queryFn: ({ pageParam }) => api.groups({ offset: pageParam }), getNextPageParam: page => page.nextOffset })
/** `there` is false once the user has disbanded it: asking again would only bring an error. */
export const useGroup = (id: string, there = true) => useQuery({ queryKey: [...keys.groups, id], queryFn: () => api.group(id), enabled: there })
export const useGroupMessages = (id: string, topicId: string | undefined, there = true) => useInfiniteQuery({
  queryKey: [...keys.groups, id, 'messages', topicId], initialPageParam: firstNumber, queryFn: ({ pageParam }) => api.groupMessages(id, { before: pageParam, topicId }), getNextPageParam: page => page.older, enabled: !!topicId && there,
})

/** The whole board. Counts on other pages come from here too, so they always agree with it. */
export const useTasks = () => useQuery({ queryKey: [...keys.tasks, 'board'], queryFn: () => api.tasks({ limit: 500 }) })
export const useArchivedTasks = (enabled: boolean) => useQuery({ queryKey: [...keys.tasks, 'archived'], queryFn: () => api.tasks({ limit: 200, archived: true }), enabled })
export const useTask = (id: string) => useQuery({ queryKey: [...keys.tasks, 'one', id], queryFn: () => api.task(id) })

export const useGoals = () => useInfiniteQuery({ queryKey: [...keys.goals, 'list'], initialPageParam: firstNumber, queryFn: ({ pageParam }) => api.goals({ before: pageParam }), getNextPageParam: page => page.before })
export const useGoal = (id: string, enabled = true) => useQuery({ queryKey: [...keys.goals, 'one', id], queryFn: () => api.goal(id), enabled })

export const useMemoryPlaces = () => useQuery({ queryKey: [...keys.memory, 'places'], queryFn: api.memoryPlaces })
export const useMemories = (owner: string, filter: { search?: string; kind?: string }) => useInfiniteQuery({
  queryKey: [...keys.memory, 'of', owner, filter], initialPageParam: firstNumber, queryFn: ({ pageParam }) => api.memories(owner, { ...filter, before: pageParam }), getNextPageParam: page => page.before,
  placeholderData: (before, query) => query?.queryKey[2] === owner ? before : undefined,
})
export const useProposals = () => useQuery({ queryKey: [...keys.memory, 'proposals'], queryFn: api.proposals })

export const useSecurity = () => useQuery({ queryKey: keys.security, queryFn: api.security })
export const useAudit = (filter: { decision?: string; taskId?: string }) => useInfiniteQuery({ queryKey: [...keys.audit, filter], initialPageParam: firstNumber, queryFn: ({ pageParam }) => api.audit({ ...filter, before: pageParam }), getNextPageParam: page => page.before })
export const useActivity = (filter: { agentId?: string; type?: ActivityType }, limit = 50) => useInfiniteQuery({ queryKey: [...keys.activity, filter, limit], initialPageParam: firstNumber, queryFn: ({ pageParam }) => api.activity({ ...filter, limit, before: pageParam }), getNextPageParam: page => page.before })

// ---- What waits for the user -------------------------------------------------------------------------------------------

/** Plans that wait for approval, by the goal they belong to. */
export const plansIn = (tasks: Task[]): string[] => [...new Set(tasks.filter(t => t.state === 'approval' && t.conversationId).map(t => t.conversationId!))]
/** Tasks where an agent stopped or failed and only the user can go on. A waiting plan is counted as a plan. */
export const stuckIn = (tasks: Task[]): Task[] => tasks.filter(t => t.needsYou && t.state !== 'approval')

/** One place for these counts, so that the menu, the overview and the lists behind them always agree. */
export function useWaiting() {
  const decisions = useDecisions(), tasks = useTasks(), proposals = useProposals(), board = tasks.data ?? []
  const lists = [decisions, tasks, proposals], open = decisions.data ?? [], plans = plansIn(board), stuck = stuckIn(board), memories = proposals.data ?? []
  return { decisions: open, plans, stuck, memories, approvals: open.length + plans.length, isPending: decisions.isPending || tasks.isPending || proposals.isPending, error: decisions.error ?? tasks.error ?? proposals.error,
    held: board.filter(t => t.state === 'held'), stopped: board.filter(t => t.state === 'stopped' && !t.needsYou),
    /** Nothing is known of at least one of them. */
    failed: lists.find(q => q.error && !q.data)?.error, retry: () => { for (const q of lists) if (q.error) void q.refetch() } }
}
