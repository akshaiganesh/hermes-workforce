/** A new Bot over whatever is open: a name and a face. What Hermes needs besides starts with plain values, and is changed on the page of the Bot. */
import { use, useEffect, useId, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { api } from '../../api/client.ts'
import { keys, useAction, useAgentOptions } from '../../api/queries.ts'
import { NEW_ROLE, newInstructions } from '../../parts/about.ts'
import { Avatar } from '../../parts/Avatar.tsx'
import { anyLook, LookPicker } from '../../parts/LookPicker.tsx'
import { draftAt } from '../../parts/places.ts'
import { setLook } from '../../parts/prefs.ts'
import { OverContext } from '../../shell/over.ts'
import { errorText } from '../../ui/Empty.tsx'
import { Icon } from '../../ui/Icon.tsx'
import { useModal } from '../../ui/useModal.ts'
import css from './NewBot.module.css'

/** It may plan and keep notes. Websites are off until the user allows them. */
const START = { model: null, web: false, todo: true, memory: true, result: 'findings', maxSteps: 20, enabled: true } as const

export function NewBot({ onClose }: { onClose: () => void }) {
  const field = useRef<HTMLInputElement>(null), dialog = useModal(field), id = useId(), go = useNavigate(), options = useAgentOptions(), [name, setName] = useState(''), [look, choose] = useState(anyLook), called = name.trim()
  const create = useAction((named: string, requestId) => api.createAgent({ ...START, name: named, role: NEW_ROLE, instructions: newInstructions(named), requestId }), keys.agents, keys.memory), busy = create.isPending
  const closed = options.data && !options.data.canCreate ? `No Bot can be created right now. ${options.data.why ?? ''}` : options.error ? errorText(options.error) : '', problem = closed || (create.error ? errorText(create.error) : ''), ready = called && !busy && options.data?.canCreate
  const close = () => { if (!busy) onClose() }
  return (
    <dialog ref={dialog} className={css.dialog} aria-labelledby={id} onCancel={e => { e.preventDefault(); close() }} onPointerDown={e => { if (e.target === dialog.current) close() }}>
      <form className={css.form} onSubmit={e => { e.preventDefault(); if (ready) create.mutate(called, { onSuccess: made => { setLook(made.id, look); onClose(); void go(draftAt(made.id)) } }) }}>
        <header><h2 id={id}>Create new Bot</h2><button type="button" aria-label="Close" title="Close" disabled={busy} onClick={close}><Icon name="close" size={18} /></button></header>
        <div className={css.body}>
          <div className={css.face}><Avatar id="new" look={look} size={80} /></div>
          {problem && <p role="alert" className={css.problem}>{problem}</p>}
          <section><label htmlFor={`${id}-name`}>Name</label><input ref={field} id={`${id}-name`} autoComplete="off" placeholder="Name your Bot" maxLength={64} value={name} readOnly={busy} onChange={e => { setName(e.target.value); if (create.error) create.reset() }} /></section>
          <section><h3>Avatar</h3><LookPicker look={look} onChange={choose} /></section>
        </div>
        <footer><button type="button" disabled={busy} onClick={close}>Cancel</button><button type="submit" disabled={!ready}>{busy ? 'Creating…' : 'Create'}</button></footer>
      </form>
    </dialog>
  )
}

/** Its address opens it over the first chat. */
export function NewBotRoute() {
  const show = use(OverContext)
  useEffect(() => show('bot'), [show])
  return <Navigate to="/" replace />
}
