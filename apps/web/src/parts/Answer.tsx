/** What an agent said, with the files it made. */
import { memo, useState } from 'react'
import { fileAt } from '../api/client.ts'
import { Icon } from '../ui/Icon.tsx'
import { Markdown } from '../ui/Markdown.tsx'
import { fileOf, madeIn, withoutOpenMark, type Made } from './media.ts'
import css from './parts.module.css'

export const Answer = memo(({ children, writing }: { children: string; /** It is not finished yet. */ writing?: boolean }) => {
  const { text, files } = madeIn(writing ? withoutOpenMark(children) : children)
  return <>{text.trim() && <Markdown>{text}</Markdown>}{files.length > 0 && <Files files={files} />}</>
})
const Files = ({ files }: { files: Made[] }) => <div className={css.made}>{files.map(f => <File key={f.path} file={f} />)}</div>
/** What the user sent along with a message. It stands above their words. */
export const Sent = ({ paths }: { paths: string[] }) => <div className={css.sent}><Files files={paths.map(fileOf)} /></div>

function File({ file: { path, name, kind } }: { file: Made }) {
  const [broken, setBroken] = useState(false), lost = () => setBroken(true)
  if (!broken && kind === 'picture') return <a href={fileAt(path)} target="_blank" rel="noopener noreferrer" data-picture title={name}><img src={fileAt(path)} alt={name} loading="lazy" onError={lost} /></a>
  if (!broken && kind === 'sound') return <audio controls preload="metadata" src={fileAt(path)} aria-label={name} onError={lost} />
  if (!broken && kind === 'film') return <video controls preload="metadata" src={fileAt(path)} aria-label={name} onError={lost} />
  return <a className={css.document} href={fileAt(path, true)} download={name}><Icon name="file" size={20} /><span>{name}<small>{broken ? 'Cannot be shown here. Download it' : 'Download'}</small></span></a>
}
