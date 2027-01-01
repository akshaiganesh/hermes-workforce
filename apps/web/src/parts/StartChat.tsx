/** The place to write where no chat is open yet. The chat is made with its first message, so that no empty ones pile up. */
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { api } from '../api/client.ts'
import { keys, useAgentName } from '../api/queries.ts'
import { Composer, type Stop } from './Composer.tsx'
import { chatAt } from './places.ts'

export function StartChat({ agentId, ready, stop }: { agentId: string; ready?: boolean; stop?: Stop | undefined }) {
  const go = useNavigate(), client = useQueryClient(), name = useAgentName()
  return (
    <Composer label={`Message ${name(agentId)}`} {...(ready && { ready })} stop={stop} onSend={async (message, requestId) => {
      // Pressing again after a failure finds the same chat: both steps carry the same id as the first time.
      const { id } = await api.createChat(agentId, { requestId: `new_${requestId}` })
      await api.send(agentId, id, { requestId, ...message })
      void client.invalidateQueries({ queryKey: keys.chats(agentId) })
      void go(chatAt(agentId, id), { state: { asked: message.text } }) // the chat shows it until its history has it
    }} />
  )
}
