/** The face of an agent as a button: it opens a small window where the user chooses another one. Hermes has no faces, so the choice stays in this browser. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '../ui/Button.tsx'
import { Icon } from '../ui/Icon.tsx'
import { onTabKey } from '../ui/tabs.ts'
import { Avatar, useLook, type Mood } from './Avatar.tsx'
import { later } from './later.tsx'
import { LookPicker } from './LookPicker.tsx'
import { setLook } from './prefs.ts'
import css from './Look.module.css'

export function FaceButton({ id, mood, size = 64 }: { id: string; mood?: Mood; size?: number }) {
  const button = useRef<HTMLButtonElement>(null), [open, set] = useState(false)
  return (
    <>
      <button ref={button} type="button" className={css.open} aria-label="Edit avatar" title="Edit avatar" aria-haspopup="dialog" aria-expanded={open} onClick={() => set(!open)}><Avatar id={id} size={size} {...(mood && { mood })} /><span className={css.pen}><Icon name="pen" size={20} /></span></button>
      {open && <Editor id={id} under={button.current!} onClose={() => set(false)} />}
    </>
  )
}

const TABS = ['Bot', 'Generate', 'Upload'] as const, EDGE = 12
function Editor({ id, under, onClose }: { id: string; under: HTMLElement; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null), look = useLook(id), [tab, show] = useState<typeof TABS[number]>('Bot'), [words, type] = useState(''), close = useRef(onClose), [place, set] = useState<{ left: number; top: number }>()
  close.current = onClose
  useLayoutEffect(() => { const r = under.getBoundingClientRect(), { offsetWidth: w, offsetHeight: h } = box.current!; set({ left: Math.max(EDGE, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - EDGE)), top: Math.max(EDGE, Math.min(r.bottom + 6, innerHeight - h - EDGE)) }) }, [under, tab])
  useLayoutEffect(() => { const inside = box.current!; inside.focus(); return () => { if (inside.contains(document.activeElement)) under.focus() } }, [under])
  useEffect(() => {
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node) && !under.contains(e.target as Node)) close.current() }, gone = () => close.current()
    document.addEventListener('pointerdown', away, true); window.addEventListener('resize', gone)
    return () => { document.removeEventListener('pointerdown', away, true); window.removeEventListener('resize', gone) }
  }, [under])
  return createPortal(
    <div ref={box} role="dialog" aria-label="Edit avatar" tabIndex={-1} className={css.window} style={place ?? { opacity: 0, left: 0, top: 0 }} onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() } }}
      onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && !under.contains(e.relatedTarget)) onClose() }}>
      <div className={css.bar}>
        <div role="tablist" aria-label="Avatar" onKeyDown={onTabKey}>{TABS.map(t => <button key={t} type="button" role="tab" id={`avatar-${t}`} aria-controls="avatar-panel" aria-selected={t === tab} tabIndex={t === tab ? 0 : -1} onClick={() => show(t)}>{t}</button>)}</div>
        <button type="button" onClick={() => setLook(id, null)}>Reset</button>
      </div>
      <div role="tabpanel" id="avatar-panel" aria-labelledby={`avatar-${tab}`}>
        {tab === 'Bot' ? <LookPicker small look={look} onChange={l => setLook(id, l)} />
          : tab === 'Generate' ? <div className={css.words}><textarea aria-label="Describe your avatar" placeholder="Describe your avatar…" maxLength={500} value={words} onChange={e => type(e.target.value)} /><Button kind="primary" disabled={!words.trim()} onClick={later('Generating an avatar')}>Generate</Button></div>
          : <div className={css.drop}>Drag, drop, or paste an image<span>or</span><Button onClick={later('Uploading an image')}>Browse files</Button></div>}
      </div>
    </div>, document.body)
}
