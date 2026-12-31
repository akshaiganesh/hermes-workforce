import type { ReactNode } from 'react'
import css from './ui.module.css'

export const Notice = ({ kind, children }: { kind: 'error' | 'warning'; children: ReactNode }) =>
  <p role={kind === 'error' ? 'alert' : undefined} className={`${css.notice} ${css[kind]}`}>{children}</p>
