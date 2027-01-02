/** Where the user writes to one agent or to a group. What was typed or attached stays until it has really been sent. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Attachment } from '@workforce/protocol'
import { useAction } from '../api/queries.ts'
import { errorText } from '../ui/Empty.tsx'
import { Icon } from '../ui/Icon.tsx'
import { MenuButton, type MenuItem } from '../ui/Menu.tsx'
import { Notice } from '../ui/Notice.tsx'
import { useDictation } from './voice.ts'
import { usePrefs } from './prefs.ts'
import css from './parts.module.css'

/** What the button to stop ends. */
export interface Stop { busy: boolean; onStop: () => void; /** Left out for an answer. */ what?: string }
interface Props {
  label: string
  onSend: (message: { text: string; attachmentIds: string[] }, requestId: string) => Promise<unknown>
  /** Uploads one file. Left out where files cannot be sent. */
  attach?: (file: File) => Promise<Attachment>
  action?: string
  /** While the agent is at work. */
  stop?: Stop | undefined
  /** Write at once, where a keyboard is at hand. */
  ready?: boolean
  /** Who answers: stands next to the buttons. */
  model?: ReactNode
  /** Begins to talk instead of writing. */
  talk?: (() => void) | undefined
}

export function Composer({ label, onSend, attach, action = 'Send', stop, ready: atOnce, model, talk }: Props) {
  const [text, setText] = useState(''), [files, setFiles] = useState<Attachment[]>([]), [pictures, keep] = useState<Record<string, string>>({}), picker = useRef<HTMLInputElement>(null), box = useRef<HTMLTextAreaElement>(null), { spelling, ctrlSends } = usePrefs()
  const shown = useRef(pictures); shown.current = pictures
  useEffect(() => () => Object.values(shown.current).forEach(URL.revokeObjectURL), [])
  const send = useAction(onSend), upload = useAction((file: File) => attach!(file)), ready = (!!text.trim() || files.length > 0) && !send.isPending && !upload.isPending
  const voice = useDictation(words => { setText(now => now.trim() ? `${now.trimEnd()} ${words}` : words); box.current?.focus() })
  const submit = () => {
    if (!ready) return
    const sent = text
    send.mutate({ text: text.trim() ? text : files.length === 1 ? 'Take a look at this file.' : 'Take a look at these files.', attachmentIds: files.map(f => f.id) }, { onSuccess: () => { setText(now => now === sent ? '' : now); setFiles([]) } })
  }
  const add = async (chosen: File[]) => { for (const file of chosen) { const done = await upload.mutateAsync(file).catch(() => null); if (!done) return; if (done.kind === 'image') keep(now => ({ ...now, [done.id]: URL.createObjectURL(file) })); setFiles(now => [...now, done]) } }
  // As high as its text, up to the limit in the styles.
  useLayoutEffect(() => { const t = box.current!; t.style.height = '28px'; if (t.scrollHeight > 28) t.style.height = `${t.scrollHeight}px` }, [text])
  const begin = (words: string) => { setText(words); requestAnimationFrame(() => { box.current?.focus(); box.current?.setSelectionRange(words.length, words.length) }) }
  const items: MenuItem[] = [
    ...attach ? [{ name: 'Attach files', icon: 'clip' as const, disabled: upload.isPending, onChoose: () => picker.current!.click() }] : [],
    { name: 'Search the web', icon: 'search', onChoose: () => begin('Search the web for ') },
    { name: 'Teach a task', icon: 'record', onChoose: () => begin('Learn how to do this and remember it as a skill: ') },
  ]
  return (
    <form className={css.composer} onSubmit={e => { e.preventDefault(); submit() }} onDragOver={e => { if (attach) e.preventDefault() }} onDrop={e => { if (attach && e.dataTransfer.files.length) { e.preventDefault(); void add([...e.dataTransfer.files]) } }}>
      {voice.problem && <Notice kind="error">{voice.problem}</Notice>}
      {(send.error ?? upload.error) && <Notice kind="error">{errorText(send.error ?? upload.error)}</Notice>}
      {(files.length > 0 || upload.isPending) && (
        <div className={css.files}>
          {files.map(f => <span key={f.id} className={css.file} data-picture={!!pictures[f.id] || undefined}>{pictures[f.id] ? <img src={pictures[f.id]} alt={f.name} /> : f.name}<button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(now => now.filter(x => x.id !== f.id))}><Icon name="close" size={12} /></button></span>)}
          {upload.isPending && <span className="quiet" role="status">Uploading…</span>}
        </div>
      )}
      <div className={css.entry}>
        <MenuButton label="Composer actions" items={items} up shift={-7} width={200} className={css.round}><Icon name="plus" size={18} /></MenuButton>
        <textarea ref={box} aria-label={label} placeholder={label} rows={1} value={text} spellCheck={spelling} autoFocus={atOnce && matchMedia('(hover: hover)').matches} onChange={e => setText(e.target.value)} onPaste={e => { if (attach && e.clipboardData.files.length) { e.preventDefault(); void add([...e.clipboardData.files]) } }}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && (!ctrlSends || e.ctrlKey || e.metaKey)) { e.preventDefault(); submit() } }} />
        {model}
        <button type="button" className={css.round} data-listening={voice.state === 'listening' || undefined} disabled={voice.state === 'writing'} aria-label={voice.state === 'listening' ? 'Stop and write it down' : voice.state === 'writing' ? 'Writing it down…' : 'Start voice input'} title={voice.state === 'listening' ? 'Stop and write it down' : 'Start voice input'} onClick={voice.press}><Icon name={voice.state === 'listening' ? 'stop' : 'mic'} size={16} /></button>
        {stop && !text.trim() ? <button type="button" className={css.round} data-strong aria-label={`Stop ${stop.what ?? 'this answer'}`} title={`Stop ${stop.what ?? 'this answer'}`} disabled={stop.busy} onClick={stop.onStop}><Icon name="stop" /></button>
          : text.trim() || files.length || action !== 'Send' || !talk ? <button type="submit" className={css.round} data-strong aria-label={send.isPending ? 'Sending…' : action} title={action} disabled={!ready}><Icon name="up" /></button>
          : <button type="button" className={css.round} data-strong aria-label="Start voice chat" title="Start voice chat" onClick={talk}><Icon name="wave" size={18} /></button>}
        {attach && <input ref={picker} type="file" multiple hidden data-testid="files" onChange={e => { void add([...e.target.files!]); e.target.value = '' }} />}
      </div>
    </form>
  )
}
