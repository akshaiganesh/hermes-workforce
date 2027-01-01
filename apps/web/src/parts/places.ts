/** Addresses inside the app. Ids come from Hermes and may hold any character. */
const at = encodeURIComponent
export const chatAt = (agentId: string, id: string) => `/chats/${at(agentId)}/${at(id)}`
/** A new chat that is not there yet. */
export const draftAt = (agentId: string) => `/chats/${at(agentId)}`
export const groupAt = (id: string) => `/groups/${at(id)}`
export const taskAt = (id: string) => `/tasks/${at(id)}`
export const goalAt = (id: string) => `/goals/${at(id)}`
export const agentAt = (id: string) => `/agents/${at(id)}`
export const memoryAt = (owner: string) => `/memory/${at(owner)}`

/** The page where something happened. A turn inside a group also has a task id, but that one is not on the board. */
export function placeOf({ agentId, conversationId, groupId, taskId }: { agentId: string | null; conversationId: string | null; groupId: string | null; taskId: string | null }): { to: string; name: string } | null {
  if (groupId) return { to: groupAt(groupId), name: 'Group' }
  if (taskId) return { to: taskAt(taskId), name: 'Task' }
  return conversationId && agentId ? { to: chatAt(agentId, conversationId), name: 'Chat' } : null
}
