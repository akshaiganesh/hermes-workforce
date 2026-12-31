/** May the workforce work? Everything here repeats what the backend verified; the backend decides again for every action. */
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import type { SecurityState } from '@workforce/protocol'
import { api } from '../api/client.ts'
import { keys, useAction, useSecurity } from '../api/queries.ts'
import { Badge } from '../ui/Badge.tsx'
import { Button } from '../ui/Button.tsx'
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx'
import { errorText } from '../ui/Empty.tsx'
import { Notice } from '../ui/Notice.tsx'

export function describeSecurity(s: SecurityState): { name: string; kind: 'good' | 'bad' | 'attention' | 'neutral'; why: string } {
  if (s.healthy) return { name: 'Workforce protected', kind: 'good', why: 'The guard answered from inside Hermes and nothing was changed.' }
  if (s.stoppedAt !== null) return { name: 'Workforce stopped by you', kind: 'attention', why: 'Nothing new starts until you resume it.' }
  if (s.checkedAt === null) return { name: 'Not verified', kind: 'attention', why: 'The guard has not been checked yet. Until then all workforce work is refused.' }
  if (!s.installed) return { name: 'No workforce here', kind: 'neutral', why: 'This Hermes has no guard and no specialists. Chats work; goals, tasks and groups are refused.' }
  return { name: 'Workforce blocked', kind: 'bad', why: s.problems.map(p => p.message).join(' ') || 'The guard could not be verified.' }
}
export const SecurityBadge = ({ state }: { state: SecurityState }) => { const d = describeSecurity(state); return <Badge kind={d.kind}>{d.name}</Badge> }

/** Above everything that needs the workforce, where there is none. When there is one, the banner over every page says why it is blocked. */
export function WorkforceNotice() {
  const { data } = useSecurity()
  if (!data || data.healthy || data.installed) return null
  const { name, why } = describeSecurity(data)
  return <Notice kind="warning"><strong>{name}.</strong> {why} <Link to="/security">Security</Link></Notice>
}

export function StopWorkforce() {
  const { data } = useSecurity(), [asking, ask] = useState(false)
  const stop = useAction(() => api.stopWorkforce(), keys.security, keys.tasks, keys.goals, keys.groups), resume = useAction(() => api.resumeWorkforce(), keys.security)
  if (!data?.installed) return null
  if (data.stoppedAt !== null) return <><Button kind="primary" disabled={resume.isPending} onClick={() => resume.mutate(undefined)}>Resume workforce</Button>{resume.error && <Notice kind="error">{errorText(resume.error)}</Notice>}</>
  const close = () => { ask(false); stop.reset() }
  return (
    <>
      <Button kind="danger" onClick={() => ask(true)}>Stop workforce</Button>
      {asking && (
        <ConfirmDialog title="Stop the workforce?" action="Stop everything" busy={stop.isPending} error={stop.error ? errorText(stop.error) : undefined} onClose={close} onConfirm={() => stop.mutate(undefined, { onSuccess: close })}>
          Running tasks, group discussions and workforce chats end now, and nothing new starts until you resume. What is already done stays done, and a single step in progress may still finish. Telegram is not affected.
        </ConfirmDialog>
      )}
    </>
  )
}

/** Text that websites or other agents had a part in. */
export const Untrusted = ({ children }: { children?: ReactNode }) => <p className="quiet">{children ?? 'Written by agents from websites. Check it before you rely on it.'}</p>
