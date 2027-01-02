/** The place to write where no chat is open yet. The chat is made with its first message or file, so that no empty ones pile up. */
import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import type { ChatModel } from '@workforce/protocol'
import { api } from '../api/client.ts'
import { keys, useAgentName } from '../api/queries.ts'
import { errorText } from '../ui/Empty.tsx'
import { Composer, type Stop } from './Composer.tsx'
import { tell } from './later.tsx'
import { ModelPicker } from './ModelPicker.tsx'
import { chatAt } from './places.ts'

export function StartChat({ agentId, ready, stop }: { agentId: string; ready?: boolean; stop?: Stop | undefined }) {
  const go = useNavigate(), client = useQueryClient(), name = useAgentName(), [model, setModel] = useState<ChatModel | null>(null), made = useRef<{ id: Promise<string>; model: ChatModel | null }>(null)
  /** Pressing again after a failure finds the same chat: it carries the same id as the first time. */
  const request = useRef(crypto.randomUUID())
  const chat = async (): Promise<string> => {
    made.current ??= { model, id: api.createChat(agentId, { requestId: `new_${request.current}`, ...(model && { model: { id: model.id, provider: model.provider } }) }).then(c => c.id) }
    const mine = made.current
    try {
      const id = await mine.id
      // Chosen after a file had already opened the chat. The user has just picked it, so what it costs was theirs to see.
      if (model && model !== mine.model) { await api.useModel(agentId, id, { id: model.id, provider: model.provider }, true); mine.model = model }
      return id
    } catch (error) { if (made.current === mine && !await mine.id.then(() => true, () => false)) made.current = null; throw error }
  }
  const open = (id: string, state: object) => { void client.invalidateQueries({ queryKey: keys.chats(agentId) }); void go(chatAt(agentId, id), { state }) }
  return (
    <Composer label={`Message ${name(agentId)}`} {...(ready && { ready })} stop={stop} model={<ModelPicker agentId={agentId} value={model} onChoose={setModel} />}
      attach={async file => api.attach(agentId, await chat(), file)}
      talk={() => void chat().then(id => open(id, { talk: true }), error => tell(errorText(error)))}
      onSend={async (message, requestId) => { const id = await chat(); await api.send(agentId, id, { requestId, ...message }); open(id, { asked: message.text }) /* the chat shows it until its history has it */ }} />
  )
}
