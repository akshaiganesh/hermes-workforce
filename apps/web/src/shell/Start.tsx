/** The app opens with its leader, in the chat that was used last. On a phone it opens with the list, and this page is not shown. */
import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { useAgents, useChats } from '../api/queries.ts'
import { chatAt, draftAt } from '../parts/places.ts'
import { Failed } from '../ui/Empty.tsx'
import { Loading } from '../ui/Loading.tsx'
import { Page } from '../ui/Page.tsx'
import { PHONE, useMedia } from '../ui/useMedia.ts'

export function Start() {
  const agents = useAgents(), lead = agents.data?.find(a => a.isDefault) ?? agents.data?.[0]
  if (agents.error && !agents.data) return <Page title="Chats"><Failed error={agents.error} onRetry={() => void agents.refetch()} /></Page>
  return lead ? <Go id={lead.id} /> : <Loading />
}
function Go({ id }: { id: string }) {
  const chats = useChats(id, {}), last = chats.data?.pages[0]?.conversations[0]?.id, go = useNavigate(), phone = useMedia(PHONE), leave = !chats.isPending && !phone
  useEffect(() => { if (leave) void go(last ? chatAt(id, last) : draftAt(id), { replace: true }) }, [leave, id, last])
  return <Loading />
}
