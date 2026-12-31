import { useId, type ComponentProps, type ReactNode } from 'react'
import css from './ui.module.css'

interface Labelled { label: string; /** The label is read aloud but not shown, where the place makes it clear. */ quiet?: boolean; hint?: ReactNode }
type Props<T extends 'input' | 'textarea' | 'select'> = ComponentProps<T> & Labelled

function Labelled({ id, label, quiet, hint, children }: Labelled & { id: string; children: ReactNode }) {
  return <div className={css.field}><label htmlFor={id} className={quiet ? 'unseen' : undefined}>{label}</label>{children}{hint && <p id={`${id}-hint`} className="quiet">{hint}</p>}</div>
}

export function Field({ label, quiet, hint, ...props }: Props<'input'>) {
  const id = useId()
  return <Labelled {...{ id, label, quiet, hint }}><input {...props} id={id} aria-describedby={hint ? `${id}-hint` : undefined} /></Labelled>
}
export function TextArea({ label, quiet, hint, ...props }: Props<'textarea'>) {
  const id = useId()
  return <Labelled {...{ id, label, quiet, hint }}><textarea rows={4} {...props} id={id} aria-describedby={hint ? `${id}-hint` : undefined} /></Labelled>
}
export function Select({ label, quiet, hint, options, ...props }: Props<'select'> & { options: { value: string; name: string }[] }) {
  const id = useId()
  return <Labelled {...{ id, label, quiet, hint }}><select {...props} id={id} aria-describedby={hint ? `${id}-hint` : undefined}>{options.map(o => <option key={o.value} value={o.value}>{o.name}</option>)}</select></Labelled>
}
/** Several of a few. */
export function Choices({ label, options, chosen, onChange, one }: { label: string; options: { value: string; name: string; about?: string | undefined }[]; chosen: string[]; onChange: (chosen: string[]) => void; /** Only one of them. */ one?: boolean }) {
  const name = useId()
  return (
    <fieldset className={css.choices}>
      <legend>{label}</legend>
      {options.map(o => (
        <label key={o.value}>
          <input type={one ? 'radio' : 'checkbox'} name={name} checked={chosen.includes(o.value)} onChange={e => onChange(one ? [o.value] : e.target.checked ? [...chosen, o.value] : chosen.filter(v => v !== o.value))} />
          <span>{o.name}{o.about && <span className="quiet"> {o.about}</span>}</span>
        </label>
      ))}
    </fieldset>
  )
}
