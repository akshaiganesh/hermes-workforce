/** Which model answers, as a quiet word where the user writes. It offers what Hermes is set up for and nothing else. */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ChatModel, ModelOption, ModelProvider } from '@workforce/protocol'
import { useModels } from '../api/queries.ts'
import { Failed } from '../ui/Empty.tsx'
import { Icon } from '../ui/Icon.tsx'
import { Loading } from '../ui/Loading.tsx'
import css from './ModelPicker.module.css'

const FEW = 5, MOST = 80, EDGE = 12
/** The newest of every family first: nobody looks for three versions of one model before the next one. */
const family = (name: string) => name.replace(/\s*\(.*\)/, '').split(' ').filter(w => !/\d/.test(w)).join(' ')
const newest = (models: ModelOption[]) => { const first = models.filter((m, i) => models.findIndex(o => family(o.name) === family(m.name)) === i); return [...first, ...models.filter(m => !first.includes(m))] }
type Line = { provider: ModelProvider; model: ModelOption }

export function ModelPicker({ agentId, value, busy, onChoose }: { agentId: string; /** Null: not known yet, so the usual one is shown. */ value: ChatModel | null; busy?: boolean; onChoose: (model: ChatModel) => void }) {
  const button = useRef<HTMLButtonElement>(null), [open, setOpen] = useState(false), usual = useModels(agentId).data?.usual ?? null, now = value ?? usual, close = () => { setOpen(false); button.current?.focus() }
  return (
    <>
      <button ref={button} type="button" className={css.button} aria-haspopup="dialog" aria-expanded={open} aria-label={`Model: ${now?.name ?? 'not known'}`} title="Choose a model" disabled={busy} onPointerDown={e => { if (open) { e.preventDefault(); e.nativeEvent.stopImmediatePropagation() } }} onClick={() => setOpen(!open)}><span>{now ? now.name.replace(/^Claude /, '') : 'Model'}</span><Icon name="down" size={14} /></button>
      {open && <Choices agentId={agentId} now={now} from={button.current!} onClose={close} onChoose={m => { close(); if (m.id !== now?.id || m.provider !== now.provider) onChoose(m) }} />}
    </>
  )
}

function Choices({ agentId, now, from, onClose, onChoose }: { agentId: string; now: ChatModel | null; from: HTMLElement; onClose: () => void; onChoose: (model: ChatModel) => void }) {
  const { data, error, refetch } = useModels(agentId), box = useRef<HTMLDivElement>(null), id = useId(), [words, setWords] = useState(''), [all, showAll] = useState<string[]>([]), [at, setAt] = useState(-1), [place, set] = useState<{ right: number; bottom: number }>(), leave = useRef(onClose)
  leave.current = onClose
  const [home] = useState(() => [...document.querySelectorAll('dialog:modal')].at(-1) ?? document.body)
  useLayoutEffect(() => { const r = from.getBoundingClientRect(), w = box.current!.offsetWidth; set({ right: Math.max(EDGE, Math.min(innerWidth - r.right - 8, innerWidth - w - EDGE)), bottom: innerHeight - r.top + 14 }) }, [from])
  useEffect(() => {
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) leave.current() }, gone = () => leave.current()
    document.addEventListener('pointerdown', away, true); window.addEventListener('resize', gone)
    return () => { document.removeEventListener('pointerdown', away, true); window.removeEventListener('resize', gone) }
  }, [])
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean)
  const groups = useMemo(() => (data?.providers ?? []).map(provider => {
    const fits = provider.models.filter(m => wanted.every(w => `${m.name} ${m.id} ${provider.name}`.toLowerCase().includes(w))), open = fits.filter(m => m.available), order = [...open, ...fits.filter(m => !m.available)], whole = wanted.length > 0 || all.includes(provider.id) || open.length === order.length && order.length <= FEW + 1
    const few = newest(open).slice(0, FEW), mine = provider.id === now?.provider ? order.find(m => m.id === now.id) : undefined
    return { provider, models: whole ? order.slice(0, MOST) : mine && !few.includes(mine) ? [mine, ...few.slice(0, FEW - 1)] : few, more: whole ? 0 : order.length }
  }).filter(g => g.models.length || g.more), [data, words, all])
  const lines: Line[] = groups.flatMap(g => g.models.filter(m => m.available).map(model => ({ provider: g.provider, model }))), here = Math.min(at, lines.length - 1)
  const choose = (l: Line | undefined) => { if (l) onChoose({ id: l.model.id, name: l.model.name, provider: l.provider.id }) }
  useEffect(() => { if (here >= 0) document.getElementById(`${id}-${here}`)?.scrollIntoView({ block: 'nearest' }) }, [id, here])
  return createPortal(
    <div ref={box} role="dialog" aria-label="Choose a model" className={css.box} style={place ?? { opacity: 0 }} onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() } }}>
      <div className={css.search}><Icon name="search" size={14} /><input autoFocus={matchMedia('(hover: hover)').matches} role="combobox" aria-expanded="true" aria-controls={`${id}-list`} aria-activedescendant={here >= 0 ? `${id}-${here}` : undefined} aria-label="Search models" placeholder="Search models" value={words} onChange={e => { setWords(e.target.value); setAt(e.target.value ? 0 : -1) }}
        onKeyDown={e => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (lines.length) setAt((here + (e.key === 'ArrowDown' ? 1 : here < 0 ? 0 : -1) + lines.length) % lines.length) }
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); choose(lines[here]) }
          if (e.key === 'Tab') { e.preventDefault(); onClose() }
        }} /></div>
      <div className={css.list} role="listbox" id={`${id}-list`} aria-label="Models">
        {!data && (error ? <Failed error={error} onRetry={() => void refetch()} /> : <Loading />)}
        {groups.map(g => (
          <div key={g.provider.id} role="group" aria-label={g.provider.name}>
            <p aria-hidden="true">{g.provider.name}{g.provider.noCredit && ' · no credit left'}</p>
            {g.models.map(m => {
              const n = lines.findIndex(l => l.model === m), chosen = m.id === now?.id && g.provider.id === now.provider
              return <div key={m.id} id={n < 0 ? undefined : `${id}-${n}`} role="option" aria-selected={chosen} aria-disabled={!m.available || undefined} data-here={n >= 0 && n === here || undefined} className={css.model} onPointerMove={() => setAt(n)} onClick={() => { if (m.available) choose({ provider: g.provider, model: m }) }}><span>{m.name}</span>{!m.available ? <small>Needs a paid plan</small> : data?.usual?.id === m.id && data.usual.provider === g.provider.id && <small>Usual</small>}{chosen && <Icon name="check" size={16} />}</div>
            })}
            {g.more > 0 && <button type="button" className={css.more} onClick={() => showAll([...all, g.provider.id])}>Show all {g.more}</button>}
          </div>
        ))}
        {data && !groups.length && <p role="status">{words ? 'No model with that name' : 'No model is set up yet'}</p>}
      </div>
    </div>, home)
}
