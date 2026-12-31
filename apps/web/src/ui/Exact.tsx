import css from './ui.module.css'

/** Text exactly as it is, with its line breaks and nothing shortened. */
export const Exact = ({ children }: { children: string }) => <pre className={css.exact} tabIndex={0}>{children}</pre>

/** Every input of an action under its own name, also ones this app does not know. */
export function Inputs({ value }: { value: unknown }) {
  if (value === null || value === undefined) return null
  if (typeof value !== 'object' || Array.isArray(value)) return <Exact>{show(value)}</Exact>
  return <dl className={css.inputs}>{Object.entries(value).map(([name, v]) => <div key={name}><dt>{name}</dt><dd><Exact>{show(v)}</Exact></dd></div>)}</dl>
}
const show = (value: unknown) => typeof value === 'string' ? value : JSON.stringify(value, null, 2) ?? ''
