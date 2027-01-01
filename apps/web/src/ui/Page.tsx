import type { ReactNode } from 'react'
import css from './ui.module.css'

/** `wide` is for a board. Everything else is easier to read in one narrow column. */
export function Page({ title, actions, wide, children }: { title: string; actions?: ReactNode; wide?: boolean; children: ReactNode }) {
  return <div className={`${css.page} ${wide ? css.widePage : ''}`}><title>{`${title} – Workforce`}</title><div className={css.head}><h1>{title}</h1>{actions && <div className={css.row}>{actions}</div>}</div>{children}</div>
}
export const Section = ({ title, actions, children }: { title: ReactNode; actions?: ReactNode; children: ReactNode }) =>
  <section className={css.section}><div className={css.head}><h2>{title}</h2>{actions && <div className={css.row}>{actions}</div>}</div>{children}</section>

/** Things side by side that wrap on a narrow screen. */
export const Row = ({ children }: { children: ReactNode }) => <div className={css.row}>{children}</div>
export const Card = ({ children, label }: { children: ReactNode; label?: string }) => <article className={css.card} aria-label={label}>{children}</article>
/** Short facts, each with its name. */
export const Facts = ({ facts }: { facts: [string, ReactNode][] }) =>
  <dl className={css.facts}>{facts.filter(([, value]) => value !== null && value !== undefined && value !== '' && value !== false).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
export const Rows = ({ children, label }: { children: ReactNode; label: string }) => <ul className={css.rows} aria-label={label}>{children}</ul>
