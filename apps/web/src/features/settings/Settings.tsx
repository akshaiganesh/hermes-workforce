/** Settings lie over the chat, in six parts. What the app can really do is connected; the rest is drawn and says so when it is used. */
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Device } from '@workforce/protocol'
import { useDevices, useMe, useRemoveDevice, useSecurity } from '../../api/queries.ts'
import { useLive } from '../../live/LiveProvider.tsx'
import { initials } from '../../parts/initials.ts'
import { later, LaterPlace } from '../../parts/later.tsx'
import { setPrefs, usePrefs, type Prefs } from '../../parts/prefs.ts'
import { describeSecurity, StopWorkforce } from '../../parts/Workforce.tsx'
import { Button } from '../../ui/Button.tsx'
import { ConfirmDialog } from '../../ui/ConfirmDialog.tsx'
import { Icon, type IconName } from '../../ui/Icon.tsx'
import { Notice } from '../../ui/Notice.tsx'
import { Select, Switch } from '../../ui/Select.tsx'
import { onTabKey } from '../../ui/tabs.ts'
import { useModal } from '../../ui/useModal.ts'
import css from './Settings.module.css'

const PARTS = [['General', 'gear'], ['Account', 'person'], ['Usage', 'bars'], ['Bot', 'bot'], ['Permissions', 'hand'], ['Vault', 'vault']] as const satisfies readonly (readonly [string, IconName])[]
type Part = typeof PARTS[number][0]
const PAGES: Record<Part, () => ReactNode> = { General, Account, Usage, Bot, Permissions, Vault }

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
const only = (name: string) => [{ value: name, name }] as const
/** A choice with nothing behind it: it shows one value and never pretends to take another. */
const Fixed = ({ label, value }: { label: string; value: string }) => <Select label={label} value={value} options={only(value)} onChange={later(label)} />

const THEMES: { value: Prefs['theme']; name: string }[] = [{ value: 'system', name: 'Follow system' }, { value: 'light', name: 'Light' }, { value: 'dark', name: 'Dark' }]
function General() {
  const { theme, spelling, ctrlSends } = usePrefs(), me = useMe()
  return (
    <>
      <Group title="Appearance">
        <Line name="Theme"><Select label="Theme" value={theme} options={THEMES} onChange={value => setPrefs({ theme: value })} /></Line>
        <Line name="Accent"><Fixed label="Accent" value="Blue" /></Line>
        <Line name="Language"><Fixed label="Language" value="Follow system" /></Line>
      </Group>
      <Group title="Input">
        <Line name="Check spelling while typing"><Switch label="Check spelling while typing" on={spelling} onChange={on => setPrefs({ spelling: on })} /></Line>
        <Line name="Send message with" keys={['Ctrl', 'Enter']}><Switch label="Send message with Ctrl Enter" on={ctrlSends} onChange={on => setPrefs({ ctrlSends: on })} /></Line>
        <Line name="Render markdown in composer" about="Format inline code, emphasis, and code blocks as you type."><Switch label="Render markdown in composer" on={false} onChange={later('Markdown in the composer')} /></Line>
        <Line name="Exit computer viewer" keys={['Alt', 'Alt']} about="Leaves the viewer while you control the computer."><Fixed label="Exit computer viewer" value="Double-tap Alt" /></Line>
        <Line name="Microphone"><Fixed label="Microphone" value="System default" /></Line>
      </Group>
      <Group title="Notifications"><Line name="Desktop notifications"><Button onClick={later('Desktop notifications')}>Turn on</Button></Line></Group>
      <Group title="Updates">
        <Line name="Hermes" about={me.data?.hermes !== 'connected' ? 'Hermes is offline, so its version is unknown.' : me.data.hermesTested ? 'This app was tested with your version.' : 'Hermes was updated after this app was last tested with it. Some things may not work.'}><Button onClick={later('Checking for updates')}>Check for updates</Button></Line>
      </Group>
    </>
  )
}

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
function Account() {
  const { link, hermes } = useLive(), devices = useDevices(), remove = useRemoveDevice(), [asking, ask] = useState<Device | null>(null), close = () => { ask(null); remove.reset() }
  return (
    <>
      <Group title="Signed in devices">
        {devices.data && <ul aria-label="Signed in devices">{devices.data.map(d => <Line key={d.id} as="li" lead={<span className={css.initials} aria-hidden="true">{initials(d.name)}</span>} name={<>{d.name}{d.current && <em>This device</em>}</>} about={`Last used ${when.format(d.lastSeenAt)}`}><Button aria-label={d.current ? 'Sign out this device' : `Sign out ${d.name}`} onClick={() => ask(d)}>Sign out</Button></Line>)}</ul>}
        {devices.error && !devices.data && <Line name={<Notice kind="error">{devices.error.message}</Notice>}><Button onClick={() => void devices.refetch()}>Retry</Button></Line>}
      </Group>
      <Group title="Connection"><Line name="Hermes" about={link !== 'open' ? 'This app is not connected, so the state is unknown' : hermes === 'connected' ? 'Connected' : 'Offline'} /></Group>
      <p className={css.note}>A signed in device can make Bots run commands on the computer running Hermes. Sign out any you do not recognise.</p>
      {asking && <ConfirmDialog title={asking.current ? 'Sign out?' : `Sign out ${asking.name}?`} action="Sign out" busy={remove.isPending} error={remove.error?.message} onClose={close} onConfirm={() => remove.mutate(asking.id, { onSuccess: close })}>{asking.current ? 'This browser needs a new pairing code to use the app again.' : 'It loses access at once and needs a new pairing code to return.'}</ConfirmDialog>}
    </>
  )
}

function Usage() {
  const [span, show] = useState('Day')
  return (
  <>
    <Group><Line name="Plan" about="Your own Hermes, with your own model"><Button onClick={later('Upgrading')}>Upgrade</Button></Line><Line name="Usage" about="Not measured yet"><meter className={css.meter} aria-label="Usage" value={0} /></Line></Group>
    <Group title="Usage limits"><Line name="Spending limit" about="No limit is set here"><Button onClick={later('A spending limit')}>Set limit</Button></Line></Group>
    <Group title="Extra usage"><Line name="Pay as you go" about="Nothing is billed here"><Button onClick={later('Extra usage')}>Manage</Button></Line></Group>
    <Group title="Usage by Bot">
      <div className={css.chartTop}><p>Usage is not shown here yet</p><div className={css.spans} role="group" aria-label="Period">{['Day', 'Week', 'Month'].map(s => <button key={s} type="button" aria-pressed={s === span} onClick={() => show(s)}>{s}</button>)}</div></div>
      <div className={css.chart} aria-hidden="true"><i /><span /><span /><span /></div>
    </Group>
  </>
  )
}

function Bot() {
  return (
    <>
      <Group title="Personalization">
        <Line name="Time zone"><Fixed label="Time zone" value={`Auto-detect (${Intl.DateTimeFormat().resolvedOptions().timeZone})`} /></Line>
        <Line name="Import memory from another AI assistant"><Button onClick={later('Importing memory')}>Import</Button></Line>
      </Group>
      <Group title="Messaging"><Line lead={<span className={css.badge}><Icon name="chat" size={20} /></span>} name="Link your phone to text your Bot wherever you are"><Button kind="primary" onClick={later('Linking a phone')}>Link phone</Button></Line></Group>
      <p className={css.note} data-under>Until then your Bots answer here.</p>
      <Group title="Cloud computer">
        <div className={css.computer}>
          <Line name="Update computer" about="Brings a cloud computer to the newest version."><Button onClick={later('Updating a cloud computer')}>Update</Button></Line>
          <p className={css.strip}><Icon name="info" size={18} />There is no cloud computer. Hermes works on your own.</p>
        </div>
        <Line name="Reset computer" about="Returns a stuck cloud computer to its last state. Apps and files that were added since then would be removed."><Button kind="alarm" onClick={later('Resetting a cloud computer')}>Reset</Button></Line>
        <Line name="Delete computer" about="Removes a cloud computer with everything on it. A new one would start empty. Nothing on your own computer is touched."><Button kind="alarm" onClick={later('Deleting a cloud computer')}>Delete</Button></Line>
      </Group>
    </>
  )
}

/** Nothing here changes what Hermes may do. The last line says what really applies. */
function Permissions() {
  const { data: security } = useSecurity(), team = security?.installed && describeSecurity(security)
  return (
    <>
      <Group title="Approvals">
        <Line name="Review mode" about="Checks each action and asks when one needs your OK"><Fixed label="Review mode" value="Set in Hermes" /></Line>
        <Line name="Confirm purchases" about="There is no separate check for purchases yet"><Fixed label="Confirm purchases" value="Not available" /></Line>
        <Line name="Auto-approve payment" about="Add a card so auto-approve can pay"><Button onClick={later('Adding a card')}>Add card</Button></Line>
      </Group>
      <div className={css.pairOfCards}>
        {[['Ask first', 'help'], ['Never ask', 'check']].map(([name, icon], i) => <Fragment key={name}><section aria-label={name}>{i === 0 && <h3>Exceptions</h3>}<div className={css.card}><div className={css.rule} data-good={i === 1 || undefined}><Icon name={icon as IconName} size={20} /><h4>{name}</h4></div><button type="button" className={css.add} onClick={later('Adding a rule')}><Icon name="plus" size={13} />Add rule</button></div></section></Fragment>)}
      </div>
      <Group>
        <Line name={team ? team.name : 'What applies now'} about="Hermes decides what needs your OK. This page is not connected to it yet.">{team && <StopWorkforce />}</Line>
      </Group>
    </>
  )
}

const KINDS = ['All', 'Logins', 'Payments', 'Environment', 'Identities']
function Vault() {
  const [kind, show] = useState('All')
  return (
    <div className={css.vault}>
      <div className={css.bar}><div role="tablist" aria-label="Kind" onKeyDown={onTabKey}>{KINDS.map(k => <button key={k} type="button" role="tab" aria-selected={k === kind} tabIndex={k === kind ? 0 : -1} onClick={() => show(k)}>{k}<span>0</span></button>)}</div>
        <button type="button" className={css.find} aria-label="Search the vault" onClick={later('Searching the vault')}><Icon name="search" /></button><Button kind="primary" onClick={later('The vault')}>Add item<Icon name="down" /></Button></div>
      <div className={css.empty} role="tabpanel"><p>Nothing saved yet</p><p>Nothing can be saved here yet. Hermes keeps its own keys on your computer.</p></div>
    </div>
  )
}
