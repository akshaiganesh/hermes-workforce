import { useId, type ComponentProps } from 'react'
import css from './ui.module.css'

export function Field({ label, ...props }: ComponentProps<'input'> & { label: string }) {
  const id = useId()
  return <div className={css.field}><label htmlFor={id}>{label}</label><input {...props} id={id} /></div>
}
