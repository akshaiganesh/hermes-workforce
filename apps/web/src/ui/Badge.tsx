import type { ReactNode } from 'react'
import css from './ui.module.css'

/** The words carry the meaning; the coloured dot only helps to find them. */
export const Badge = ({ kind = 'neutral', children }: { kind?: 'good' | 'busy' | 'attention' | 'bad' | 'neutral'; children: ReactNode }) =>
  <span className={css.badge}><span aria-hidden="true" className={`${css.dot} ${css[`dot-${kind}`]}`} />{children}</span>
