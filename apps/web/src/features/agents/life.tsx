import { useState, type ReactNode } from 'react'
import { api } from '../../api/client.ts'
import { keys, useAction } from '../../api/queries.ts'
import { ConfirmDialog } from '../../ui/ConfirmDialog.tsx'
import { errorText } from '../../ui/Empty.tsx'

/** Switching an agent off or on, and deleting it. What ends something asks first. */
export function useLife(id: string, onDeleted: () => void) {
  const [asking, ask] = useState<'off' | 'delete'>(), reload = [keys.agents, keys.setup, keys.tasks, keys.memory]
  const enable = useAction((on: boolean) => api.enableAgent(id, on), ...reload), remove = useAction((_: null) => api.deleteAgent(id), ...reload)
  const close = () => { ask(undefined); enable.reset(); remove.reset() }
  return {
    turn: (on: boolean) => { if (on) enable.mutate(true); else ask('off') }, askToDelete: () => ask('delete'),
    busy: enable.isPending, error: enable.error && !asking ? errorText(enable.error) : undefined, /** There is nothing left to ask Hermes for. */ gone: remove.isPending || remove.isSuccess,
    dialogs: (name: string): ReactNode => asking === 'off' ? <ConfirmDialog title={`Switch off ${name}?`} action="Switch off" busy={enable.isPending} error={enable.error ? errorText(enable.error) : undefined} onClose={close} onConfirm={() => enable.mutate(false, { onSuccess: close })}>What it is doing now ends. It gets no more work and does not answer until you switch it on again. Nothing is deleted.</ConfirmDialog>
      : asking === 'delete' ? <ConfirmDialog title={`Delete ${name}?`} action="Delete agent" busy={remove.isPending} error={remove.error ? errorText(remove.error) : undefined} onClose={close} onConfirm={() => remove.mutate(null, { onSuccess: onDeleted })}>Its settings, notes, chats and history are removed from Hermes. A copy stays on this computer, in the folder workforce/deleted-agents of Hermes.</ConfirmDialog> : null,
  }
}
