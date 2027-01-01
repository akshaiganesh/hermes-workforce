/** Where the user writes to one agent or to a group. What was typed or attached stays until it has really been sent. */
import { useLayoutEffect, useRef, useState } from 'react'
import type { Attachment } from '@workforce/protocol'
import { useAction } from '../api/queries.ts'
import { errorText } from '../ui/Empty.tsx'
import { Icon } from '../ui/Icon.tsx'
import { MenuButton, type MenuItem } from '../ui/Menu.tsx'
import { Notice } from '../ui/Notice.tsx'
import css from './parts.module.css'

interface Props {
  label: string
  onSend: (message: { text: string; attachmentIds: string[] }, requestId: string) => Promise<unknown>
  /** Uploads one file. Left out where files cannot be sent. */
  attach?: (file: File) => Promise<Attachment>
  action?: string
  /** More in the menu on the left. */
  more?: MenuItem[]
  /** While an answer is being written. */
  stop?: { busy: boolean; onStop: () => void } | undefined
  /** Write at once, where a keyboard is at hand. */
  ready?: boolean
}

export function Composer({ label, onSend, attach, action = 'Send', more = [], stop, ready: atOnce }: Props) {
  const [text, setText] = useState(''), [files, setFiles] = useState<Attachment[]>([]), [silent, setSilent] = useState(false), picker = useRef<HTMLInputElement>(null), box = useRef<HTMLTextAreaElement>(null)
  const send = useAction(onSend), upload = useAction((file: File) => attach!(file)), ready = !!text.trim() && !send.isPending && !upload.isPending
  const submit = () => {
    if (!ready) return
    const sent = text
    send.mutate({ text, attachmentIds: files.map(f => f.id) }, { onSuccess: () => { setText(now => now === sent ? '' : now); setFiles([]) } })
  }
  const add = async (chosen: File[]) => { for (const file of chosen) { const done = await upload.mutateAsync(file).catch(() => null); if (!done) return; setFiles(now => [...now, done]) } }
  // As high as its text, up to the limit in the styles.
  useLayoutEffect(() => { const t = box.current!; t.style.height = '28px'; if (t.scrollHeight > 28) t.style.height = `${t.scrollHeight}px` }, [text])
  const items: MenuItem[] = [...attach ? [{ name: 'Attach files', icon: 'clip' as const, disabled: upload.isPending, onChoose: () => picker.current!.click() }] : [], ...more]
  return (
    <form className={css.composer} onSubmit={e => { e.preventDefault(); submit() }} onDragOver={e => { if (attach) e.preventDefault() }} onDrop={e => { if (attach && e.dataTransfer.files.length) { e.preventDefault(); void add([...e.dataTransfer.files]) } }}>
      {(send.error ?? upload.error) && <Notice kind="error">{errorText(send.error ?? upload.error)}</Notice>}
      {(files.length > 0 || upload.isPending) && (
        <div className={css.files}>
          {files.map(f => <span key={f.id} className={css.file}>{f.name}<button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(now => now.filter(x => x.id !== f.id))}><Icon name="close" size={12} /></button></span>)}
          {upload.isPending && <span className="quiet" role="status">Uploading…</span>}
        </div>
      )}
      <div className={css.entry}>
        {items.length > 0 && <MenuButton label="Add to this message" icon="plus" items={items} up className={css.round} />}
        <textarea ref={box} aria-label={label} placeholder={label} rows={1} value={text} autoFocus={atOnce && matchMedia('(hover: hover)').matches} onChange={e => { setText(e.target.value); setSilent(false) }}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit() } }} />
        {stop && !text.trim() ? <button type="button" className={css.round} data-strong aria-label="Stop this answer" title="Stop this answer" disabled={stop.busy} onClick={stop.onStop}><Icon name="stop" /></button>
          : text.trim() || files.length || action !== 'Send' ? <button type="submit" className={css.round} data-strong aria-label={send.isPending ? 'Sending…' : action} title={action} disabled={!ready}><Icon name="up" /></button>
          : <button type="button" className={css.round} data-strong aria-label="Speak" title="Speak" onClick={() => setSilent(true)}><Icon name="mic" /></button>}
        {attach && <input ref={picker} type="file" multiple hidden data-testid="files" onChange={e => { void add([...e.target.files!]); e.target.value = '' }} />}
      </div>
      <p className={silent ? css.said : 'unseen'} role="status">{silent && 'Speaking is not connected to Hermes yet. Please type your message.'}</p>
    </form>
  )
}
