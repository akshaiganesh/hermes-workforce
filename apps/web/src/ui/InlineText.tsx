import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { errorText } from './Empty.tsx'
import css from './InlineText.module.css'

interface Props { label: string; value: string; /** Stands there while there is no text. */ empty?: string; max: number; /** Several lines. */ long?: boolean; className?: string | undefined; onSave: (text: string) => Promise<unknown> }

/** Words that become a field when they are pressed. Enter or leaving it saves, Escape does not. What was typed stays when saving fails. */
export function InlineText({ label, value, empty, max, long, className, onSave }: Props) {
  const [text, type] = useState<string>(), [busy, work] = useState(false), [problem, tell] = useState<string>(), field = useRef<HTMLInputElement & HTMLTextAreaElement>(null), button = useRef<HTMLButtonElement>(null), back = useRef(false), open = text !== undefined
  useLayoutEffect(() => { if (open) { field.current!.focus(); field.current!.select() } else if (back.current) { back.current = false; button.current!.focus() } }, [open])
  const close = (toButton: boolean) => { back.current = toButton; type(undefined); tell(undefined) }
  const save = async (toButton: boolean) => {
    const next = text?.trim()
    if (busy || next === undefined) return
    if (!next || next === value) return close(toButton)
    work(true); tell(undefined)
    try { await onSave(next); close(toButton) } catch (error) { tell(errorText(error)) } finally { work(false) }
  }
  if (!open) return <button ref={button} type="button" className={`${css.words} ${className ?? ''}`} data-empty={!value || undefined} aria-label={`${label}: ${value || empty || ''}`} onClick={() => type(value)}>{value || empty}</button>
  const same = {
    ref: field, className: `${css.field} ${className ?? ''}`, 'aria-label': label, 'aria-invalid': !!problem, value: text, maxLength: max, readOnly: busy, autoComplete: 'off',
    onBlur: () => void save(false),
    onKeyDown: (e: KeyboardEvent) => {
      if (e.nativeEvent.isComposing) return
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void save(true) }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!busy) close(true) }
    },
  }
  return <>{long ? <textarea {...same} rows={1} onChange={e => type(e.target.value.replace(/\n+/g, ' '))} /> : <input {...same} onChange={e => type(e.target.value)} />}{problem && <p role="alert" className={css.problem}>{problem}</p>}</>
}
