/** Where the user writes to one agent or to a group. What was typed or attached stays until it has really been sent. */
import { useRef, useState } from 'react'
import type { Attachment } from '@workforce/protocol'
import { useAction } from '../api/queries.ts'
import { Button } from '../ui/Button.tsx'
import { errorText } from '../ui/Empty.tsx'
import { TextArea } from '../ui/Field.tsx'
import { Notice } from '../ui/Notice.tsx'
import { Row } from '../ui/Page.tsx'
import css from './parts.module.css'

interface Props {
  label: string
  onSend: (message: { text: string; attachmentIds: string[] }, requestId: string) => Promise<unknown>
  /** Uploads one file. Left out where files cannot be sent. */
  attach?: (file: File) => Promise<Attachment>
  action?: string
}

export function Composer({ label, onSend, attach, action = 'Send' }: Props) {
  const [text, setText] = useState(''), [files, setFiles] = useState<Attachment[]>([]), picker = useRef<HTMLInputElement>(null)
  const send = useAction(onSend), upload = useAction((file: File) => attach!(file)), ready = !!text.trim() && !send.isPending && !upload.isPending
  const submit = () => {
    if (!ready) return
    const sent = text
    send.mutate({ text, attachmentIds: files.map(f => f.id) }, { onSuccess: () => { setText(now => now === sent ? '' : now); setFiles([]) } })
  }
  const add = async (chosen: File[]) => { for (const file of chosen) { const done = await upload.mutateAsync(file).catch(() => null); if (!done) return; setFiles(now => [...now, done]) } }
  return (
    <form className={css.composer} onSubmit={e => { e.preventDefault(); submit() }}>
      {(send.error ?? upload.error) && <Notice kind="error">{errorText(send.error ?? upload.error)}</Notice>}
      {files.length > 0 && <Row>{files.map(f => <span key={f.id} className={css.file}>{f.name}<Button aria-label={`Remove ${f.name}`} onClick={() => setFiles(now => now.filter(x => x.id !== f.id))}>Remove</Button></span>)}</Row>}
      <TextArea label={label} quiet placeholder={label} rows={2} value={text} onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit() } }} />
      <Row>
        <Button kind="primary" type="submit" disabled={!ready}>{send.isPending ? 'Sending…' : action}</Button>
        {attach && <>
          <Button disabled={upload.isPending} onClick={() => picker.current!.click()}>{upload.isPending ? 'Uploading…' : 'Attach a file'}</Button>
          <input ref={picker} type="file" multiple hidden data-testid="files" onChange={e => { void add([...e.target.files!]); e.target.value = '' }} />
        </>}
      </Row>
    </form>
  )
}
