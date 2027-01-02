/** Text written by an agent. It may repeat what a website told it, so it can never bring HTML, load anything or lead somewhere unseen. */
import { memo, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import gfm from 'remark-gfm'
import css from './ui.module.css'

/** Full web and mail addresses only. An address inside this app could trigger something here. */
const safe = (url: string | undefined) => url && /^(https?:\/\/|mailto:)/i.test(url) ? url : undefined

/** An address that stands for itself is shortened to where it leads. The whole of it is in its title. */
function Outside({ to, children }: { to: string | undefined; children: ReactNode }) {
  const href = safe(to)
  return href ? <a href={href} title={href} target="_blank" rel="noopener noreferrer">{children === to && URL.canParse(href) && /^http/i.test(href) ? new URL(href).hostname.replace(/^www\./, '') : children}</a> : <>{children}</>
}

const components: Components = {
  a: ({ href, children }) => <Outside to={href}>{children}</Outside>,
  // Loading a picture would tell its server that, and when, this chat was read.
  img: ({ src, alt }) => { const to = typeof src === 'string' ? src : undefined; return <Outside to={to}>Image: {alt || safe(to) || 'no address'}</Outside> },
  table: ({ children }) => <div className={css.wide} role="region" aria-label="Table" tabIndex={0}><table>{children}</table></div>,
  // The page itself owns h1 and h2.
  h1: 'h3', h2: 'h4', h3: 'h5', h4: 'h6', h5: 'h6',
}
const plugins = [gfm]

export const Markdown = memo(({ children }: { children: string }) =>
  <div className={css.markdown}><ReactMarkdown remarkPlugins={plugins} components={components}>{children}</ReactMarkdown></div>)
