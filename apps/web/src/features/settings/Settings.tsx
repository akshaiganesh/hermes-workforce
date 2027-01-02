/** Settings lie over the chat. Everything here works; what the app cannot do is not shown. */
import { use, useEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router'
import { api } from '../../api/client.ts'
import { keys, useAction, useModels, useSecurity, useSettings } from '../../api/queries.ts'
import { LaterPlace, tell } from '../../parts/later.tsx'
import { chatAt } from '../../parts/places.ts'
import { setPrefs, usePrefs, type Prefs } from '../../parts/prefs.ts'
import { describeSecurity, StopWorkforce } from '../../parts/Workforce.tsx'
import { OverContext } from '../../shell/over.ts'
import { Button, buttonLook } from '../../ui/Button.tsx'
import { errorText, Failed } from '../../ui/Empty.tsx'
import { TextArea } from '../../ui/Field.tsx'
import { FormDialog } from '../../ui/FormDialog.tsx'
import { Icon, type IconName } from '../../ui/Icon.tsx'
import { Loading } from '../../ui/Loading.tsx'
import { Notice } from '../../ui/Notice.tsx'
import { Select, Switch } from '../../ui/Select.tsx'
import { useModal } from '../../ui/useModal.ts'
import css from './Settings.module.css'

/** The main Bot: what counts for it counts for new chats. */
const MAIN = 'default'

const PARTS = [['General', 'gear'], ['Models', 'gauge'], ['Bot', 'bot'], ['Permissions', 'hand']] as const satisfies readonly (readonly [string, IconName])[]
type Part = typeof PARTS[number][0]
const PAGES: Record<Part, () => ReactNode> = { General, Models, Bot, Permissions }

export function Settings({ onClose }: { onClose: () => void }) {
  const dialog = useModal(), [part, show] = useState<Part>('General'), body = useRef<HTMLDivElement>(null), [moved, setMoved] = useState(false), Shown = PAGES[part]
  useEffect(() => { body.current!.scrollTop = 0; setMoved(false) }, [part])
  return (
    <dialog ref={dialog} className={css.settings} aria-label="Settings" onCancel={e => { if (e.target === dialog.current) { e.preventDefault(); onClose() } }} onClick={e => { if (e.target === dialog.current) onClose() }}>
      <div className={css.frame}>
        <nav className={css.nav} aria-label="Settings">{PARTS.map(([name, icon]) => <button key={name} type="button" aria-current={part === name ? 'page' : undefined} onClick={() => show(name)}><Icon name={icon} size={20} />{name}</button>)}</nav>
        <div className={css.page}>
          <div className={css.title} data-moved={moved} aria-hidden="true">{part}</div>
          <button type="button" className={css.close} aria-label="Close" title="Close" onClick={onClose}><Icon name="close" size={18} /></button>
          <div ref={body} className={css.body} onScroll={e => setMoved(e.currentTarget.scrollTop > 44)}><h2>{part}</h2><div className={css.sections}><Shown /></div></div>
        </div>
      </div>
      <LaterPlace />
    </dialog>
  )
}

const Group = ({ title, children }: { title?: string; children: ReactNode }) => <section aria-label={title}>{title && <h3>{title}</h3>}<div className={css.card}>{children}</div></section>
const Line = ({ as: Tag = 'div', name, about, keys, lead, children }: { as?: 'div' | 'li'; lead?: ReactNode; name: ReactNode; about?: ReactNode; keys?: string[]; children?: ReactNode }) => <Tag className={css.line}>{lead}<div className={css.what}><p>{name}{keys?.map((k, i) => <kbd key={i}>{k}</kbd>)}</p>{about && <p>{about}</p>}</div>{children}</Tag>
const THEMES: { value: Prefs['theme']; name: string }[] = [{ value: 'system', name: 'Follow system' }, { value: 'light', name: 'Light' }, { value: 'dark', name: 'Dark' }]
function General() {
  const { theme, spelling, ctrlSends } = usePrefs()
  return (
    <>
      <Group title="Appearance"><Line name="Theme"><Select label="Theme" value={theme} options={THEMES} onChange={value => setPrefs({ theme: value })} /></Line></Group>
      <Group title="Input">
        <Line name="Check spelling while typing"><Switch label="Check spelling while typing" on={spelling} onChange={on => setPrefs({ spelling: on })} /></Line>
        <Line name="Send message with" keys={['Ctrl', 'Enter']}><Switch label="Send message with Ctrl Enter" on={ctrlSends} onChange={on => setPrefs({ ctrlSends: on })} /></Line>
      </Group>
      <Group title="Notifications"><Notifications /></Group>
    </>
  )
}

/** The browser asks the user once. Afterwards only its own settings can change a no. */
function Notifications() {
  const { notify } = usePrefs(), able = 'Notification' in window && window.isSecureContext, [allowed, set] = useState(able ? Notification.permission : 'denied')
  const turn = async (on: boolean) => { if (!on) return setPrefs({ notify: false }); const answer = allowed === 'default' ? await Notification.requestPermission() : allowed; set(answer); setPrefs({ notify: answer === 'granted' }) }
  return <Line name="Desktop notifications" about={!able ? 'This browser does not offer them at this address' : allowed === 'denied' ? 'Blocked. Allow them for this page in your browser' : 'When a Bot is done or needs you while you look elsewhere'}><Switch label="Desktop notifications" on={notify && allowed === 'granted'} onChange={on => void turn(on)} /></Line>
}

/** What can be chosen in every chat. Nothing is set here: each chat keeps its own model. */
function Models() {
  const client = useQueryClient(), { data, error, refetch } = useModels(MAIN), again = useAction(async (_: null) => client.setQueryData([...keys.models, MAIN], await api.models(MAIN, true)))
  if (!data) return error ? <Failed error={error} onRetry={() => void refetch()} /> : <Loading />
  return (
    <>
      <Group title="New chats"><Line name={data.usual?.name ?? 'No model is set up yet'} about="Answers unless you choose another model in the chat" /></Group>
      <Group title="Available">{data.providers.map(p => { const open = p.models.filter(m => m.available).length; return <Line key={p.id} name={p.name} about={`${p.noCredit ? 'No credit left. ' : ''}${open} ${open === 1 ? 'model' : 'models'}${open < p.models.length ? `, ${p.models.length - open} more with a paid plan` : ''}`} /> })}</Group>
      {again.error && <Notice kind="error">{errorText(again.error)}</Notice>}
      <div><Button disabled={again.isPending} onClick={() => again.mutate(null)}>{again.isPending ? 'Looking…' : 'Look for new models'}</Button></div>
    </>
  )
}

function Bot() {
  const { data } = useSettings(), [importing, bring] = useState(false), show = use(OverContext)
  return (
    <>
      <Group title="Personalization">
        <Line name="What your Bots remember" about="Read, correct or delete it"><Link className={buttonLook()} to="/memory" onClick={() => show(undefined)}>Open</Link></Line>
        <Line name="Import memory from another AI assistant"><Button onClick={() => bring(true)}>Import</Button></Line>
      </Group>
      <Group title="Apps"><Line name="Connect apps" about="Mail, calendar, documents and more"><Button onClick={() => show('apps')}>Open</Button></Line></Group>
      <Group title="Messaging">{data?.messengers.length ? data.messengers.map(m => <Line key={m.name} lead={<span className={css.badge}><Icon name="chat" size={20} /></span>} name={m.name} about={m.works ? 'Connected. Text your Bot there wherever you are' : 'Not connected right now'} />) : <Line lead={<span className={css.badge}><Icon name="chat" size={20} /></span>} name="No messenger is linked" />}</Group>
      {importing && <Import onClose={() => bring(false)} />}
    </>
  )
}

const ASK = 'List everything you remember about me: facts, preferences, people, projects and how I like answers. Plain text, one line each.'
/** The Bot itself reads the text and decides what is worth keeping, as it does in every chat. */
function Import({ onClose }: { onClose: () => void }) {
  const [text, set] = useState(''), go = useNavigate(), show = use(OverContext)
  const begin = useAction(async (words: string, requestId) => {
    const chat = await api.createChat(MAIN, { requestId: `new_${requestId}` }), asked = `This is what another AI assistant knows about me. Remember what will be useful later, then tell me in a few lines what you kept.\n\n${words}`
    await api.send(MAIN, chat.id, { requestId, text: asked, attachmentIds: [] }); return { id: chat.id, asked }
  }, keys.chats(MAIN))
  return (
    <FormDialog title="Import memory" action="Import" busy={begin.isPending} disabled={!text.trim()} error={begin.error} onClose={onClose} onSubmit={() => begin.mutate(text.trim(), { onSuccess: c => { show(undefined); void go(chatAt(MAIN, c.id), { state: { asked: c.asked } }) } })}>
      <p>Ask your other assistant this, then paste its answer below. <Button onClick={() => void navigator.clipboard.writeText(ASK).then(() => tell('Copied'), () => tell('Copying is not allowed here'))}>Copy the question</Button></p>
      <p className="quiet">“{ASK}”</p>
      <TextArea label="Its answer" rows={8} maxLength={20_000} value={text} onChange={e => set(e.target.value)} />
    </FormDialog>
  )
}

function Permissions() {
  const { data, error, refetch } = useSettings(), { data: security } = useSecurity(), team = security?.installed && describeSecurity(security), change = useAction((asks: 'smart' | 'always') => api.changeSettings({ asks }), keys.settings)
  return (
    <>
      <Group title="Approvals">
        <Line name="Ask before acting" about={!data ? error ? errorText(error) : 'One moment…' : data.asks === 'always' ? 'Before every command on your computer. Counts in your messengers too' : data.asks === 'smart' ? 'Only before something risky. Counts in your messengers too' : 'Switched off outside this app, so nothing asks first'}>
          {data ? <Select label="Ask before acting" value={data.asks} options={[{ value: 'smart', name: 'When risky' }, { value: 'always', name: 'Always' }, ...data.asks === 'never' ? [{ value: 'never' as const, name: 'Never' }] : []]} onChange={v => { if (v !== 'never' && v !== data.asks) change.mutate(v) }} /> : error && <Button onClick={() => void refetch()}>Try again</Button>}
        </Line>
      </Group>
      {change.error && <Notice kind="error">{errorText(change.error)}</Notice>}
      {team && <Group title="Your team"><Line name={team.name} about={team.why}><StopWorkforce /></Line></Group>}
      <p className={css.note}>Your Bots are also told to ask you before they send, post, pay, sign in or delete.</p>
    </>
  )
}
