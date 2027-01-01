import { Icon } from './Icon.tsx'
import { MenuButton } from './Menu.tsx'
import css from './ui.module.css'

/** One choice out of a few, as a small button that shows the present one. */
export const Select = <T extends string>({ label, value, options, ghost, onChange }: { label: string; value: T; options: readonly { value: T; name: string }[]; ghost?: boolean; onChange: (value: T) => void }) => {
  const now = options.find(o => o.value === value)?.name ?? value
  return <MenuButton label={`${label}, ${now}`} end className={`${css.select} ${ghost ? css.ghost : ''}`} items={options.map(o => ({ name: o.name, chosen: o.value === value, onChoose: () => onChange(o.value) }))}><span>{now}</span><Icon name="down" /></MenuButton>
}
export const Switch = ({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) => <input type="checkbox" role="switch" aria-label={label} className={css.switch} checked={on} onChange={e => onChange(e.target.checked)} />
