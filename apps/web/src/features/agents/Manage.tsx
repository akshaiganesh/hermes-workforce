/** Everything about one Bot, over the whole space beside the sidebar. Each change is saved at once. */
import { use, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router'
import type { AgentChange, AgentSetup } from '@workforce/protocol'
import { useAgentOptions, useAgents, useChangeAgent, useDevices, useSetup } from '../../api/queries.ts'
import { Avatar, inkOf, isPinned, moodOf, useLook } from '../../parts/Avatar.tsx'
import { useComputer } from '../../parts/Computer.tsx'
import { FaceButton } from '../../parts/FaceButton.tsx'
import { later } from '../../parts/later.tsx'
import { OverContext } from '../../shell/over.ts'
import { openAt } from '../../shell/Palette.tsx'
import { useShortcuts } from '../../shell/useShortcuts.ts'
import { Button } from '../../ui/Button.tsx'
import { errorText, Failed } from '../../ui/Empty.tsx'
import { Icon, type IconName } from '../../ui/Icon.tsx'
import { InlineText } from '../../ui/InlineText.tsx'
import { Loading } from '../../ui/Loading.tsx'
import { MenuButton } from '../../ui/Menu.tsx'
import { Notice } from '../../ui/Notice.tsx'
import { Page } from '../../ui/Page.tsx'
import { Select, Switch } from '../../ui/Select.tsx'
import { onTabKey } from '../../ui/tabs.ts'
import { Knowledge } from './Knowledge.tsx'
import { useLife } from './life.tsx'
import shell from '../../shell/Shell.module.css'
import css from './Manage.module.css'

const TABS = ['Settings', 'Knowledge'] as const

export function ManagePage() { const id = useParams().id!; return <Manage key={id} id={id} /> }

function Manage({ id }: { id: string }) {
  const agents = useAgents(), a = agents.data?.find(x => x.id === id), go = useNavigate(), client = useQueryClient(), look = useLook(id), { save } = useChangeAgent(id)
  const life = useLife(id, () => void go('/')), setup = useSetup(id, !life.gone), s = setup.data, [tab, show] = useState<typeof TABS[number]>('Settings'), [more, open] = useState(false), leave = () => void go(openAt(client, id))
  useShortcuts(e => e.key === 'Escape' && !(e.target as Element).closest?.('input, textarea') ? leave : undefined)
  if (agents.isPending) return <Loading />
  if (!a) return <Page title="Bot not found">{agents.error ? <Failed error={agents.error} onRetry={() => void agents.refetch()} /> : <p>Hermes has no agent with this name. <Link to="/">Back to all Bots</Link></p>}</Page>
  return (
    <div className={css.screen}>
      <title>{a.name}</title>
      <div className={css.cover} style={{ color: inkOf(look) }}>{(look.colour !== 'lead' || isPinned(look.shape)) && <i />}</div>
      <div className={css.top}>
        <MenuButton label="Share" end width={260} roomy className={shell.share} items={[{ name: 'Create a copy', icon: 'copies', onChoose: later('Creating a copy') }]}>Share</MenuButton>
        <button type="button" className={shell.tool} aria-label="Back to chat" title="Back to chat" onClick={leave}><Icon name="close" size={18} /></button>
      </div>
      <div className={css.column}>
        <div className={css.face}><FaceButton id={id} mood={moodOf(a.status)} /></div>
        <h1>{s?.editable ? <InlineText label="Name" value={a.name} max={64} onSave={name => save({ name })} /> : a.name}</h1>
        <p className={css.private}><Icon name="lock" />Private to you{!a.enabled && ', switched off'}</p>
        <div className={css.tabs} role="tablist" aria-label="Manage" onKeyDown={onTabKey}>{TABS.map(t => <button key={t} type="button" role="tab" id={`manage-${t}`} aria-controls="manage-panel" aria-selected={t === tab} tabIndex={t === tab ? 0 : -1} onClick={() => show(t)}>{t}</button>)}</div>
        <div role="tabpanel" id="manage-panel" aria-labelledby={`manage-${tab}`} className={css.parts}>
          {s?.problems.map(p => <Notice key={p} kind="error">{p}</Notice>)}
          {!s ? setup.error ? <Failed error={setup.error} onRetry={() => void setup.refetch()} /> : <Loading /> : tab === 'Settings' ? <Settings s={s} more={more} onMore={() => open(!more)} life={life} /> : <Knowledge s={s} onManage={() => { open(true); show('Settings') }} />}
        </div>
      </div>
      {life.dialogs(a.name)}
    </div>
  )
}

/** A heading, perhaps with a small button beside it, over one sheet. */
export const Part = ({ title, action, low, under, children }: { title: string; action?: ReactNode; low?: boolean; under?: ReactNode; children: ReactNode }) => <section aria-label={title} className={css.part}><header data-low={low || undefined}><h2>{title}</h2>{action}</header><div className={css.card}>{children}</div>{under}</section>
interface RowProps { title: ReactNode; about?: ReactNode; icon?: IconName; /** Makes the whole row a button. */ onOpen?: () => void; open?: boolean; tall?: boolean; children?: ReactNode }
export const Row = ({ title, about, icon, onOpen, open, tall, children }: RowProps) => {
  const inside = <>{icon && <span className={css.tile}><Icon name={icon} /></span>}<span className={css.words}><span>{title}</span>{about && <span>{about}</span>}</span>{children}</>
  return onOpen ? <button type="button" className={css.row} aria-expanded={open} onClick={onOpen}>{inside}</button> : <div className={css.row} data-tall={tall || undefined}>{inside}</div>
}

function Settings({ s, more, onMore, life }: { s: AgentSetup; more: boolean; onMore: () => void; life: ReturnType<typeof useLife> }) {
  const device = useDevices().data?.find(d => d.current), show = use(OverContext), computer = useComputer(s.id, s.name)
  return (
    <>
      <Part title="Bot's connectors" action={<button type="button" onClick={later('Connecting apps')}>Connect apps</button>}><Row icon="plug" title="No apps are connected to this Bot yet" /></Part>
      <Part title="Devices" action={<button type="button" onClick={later('Adding a device')}>Add</button>}>
        <Row tall title="Bot's computer" about={computer.words} {...(computer.able && { onOpen: computer.open })}><span className={css.computer}><Avatar id={s.id} size={28} mood={computer.mood} /></span></Row>
        {computer.window}
        {device && <Row title={device.name} about="This device"><MenuButton label="More about this device" end className={css.dots} items={[{ name: 'All devices', icon: 'gear', onChoose: () => show('settings') }]}><Icon name="more" /></MenuButton></Row>}
      </Part>
      <Part low title="Meetings"><Row title="Interactive by default" about="Anyone in a meeting can talk to your Bot"><Switch label="Interactive by default" on={false} onChange={later('Joining meetings')} /></Row></Part>
      <Part low title="Voice chat"><Row title="Voice"><Select label="Voice" value="none" options={[{ value: 'none', name: 'None' }]} onChange={later('Voice chat')} /></Row></Part>
      {s.editable && <Part low title="Advanced"><Row title="Model, skills and limits" about={s.deletable ? 'Also to switch this Bot off or delete it' : 'Also to switch this Bot off'} onOpen={onMore} open={more}><Icon name="down" /></Row></Part>}
      {s.editable && more && <Advanced s={s} life={life} />}
    </>
  )
}

const STEPS = [5, 10, 15, 20, 25, 30]
/** What only Hermes has. Each line sends one change. While changes are on their way, in order, the new values are shown. */
function Advanced({ s, life }: { s: AgentSetup; life: ReturnType<typeof useLife> }) {
  const o = useAgentOptions(), { save, isPending, error } = useChangeAgent(s.id), [coming, expect] = useState<AgentChange>({}), now = { ...s, ...coming }
  const change = (part: AgentChange) => {
    expect(c => ({ ...c, ...part }))
    save(part).catch(() => {}).finally(() => expect(c => Object.fromEntries(Object.entries(c).filter(([k, v]) => v !== part[k as keyof AgentChange])))) // the reason is shown below
  }
  if (!o.data) return o.error ? <Failed error={o.error} onRetry={() => void o.refetch()} /> : <Loading />
  const models = [...new Set([...s.model ? [s.model] : [], ...o.data.models])], steps = [...new Set([...STEPS, now.maxSteps ?? 20])].sort((a, b) => a - b), result = o.data.results.find(r => r.key === now.result)
  return (
    <div className={css.parts} aria-busy={isPending}>
      {error || life.error ? <Notice kind="error">{life.error ?? errorText(error)}</Notice> : null}
      <Part low title="Model"><Row title="Model" about="From the login that Main Hermes already uses"><Select label="Model" value={now.model ?? ''} options={models.map(m => ({ value: m, name: m }))} onChange={model => change({ model })} /></Row></Part>
      <Part low title="Skills">{s.permissionsFixed ? <Row title="Fixed for the first three specialists" about={s.allowed.join(', ')} /> : o.data.permissions.map(p => <Row key={p.key} title={p.label} about={p.detail}><Switch label={p.label} on={now[p.key]} onChange={on => change({ [p.key]: on })} /></Row>)}</Part>
      <Part low title="Tasks">
        {!s.permissionsFixed && <Row title="What it hands in" about={result?.detail}><Select label="What it hands in" value={now.result ?? 'findings'} options={o.data.results.map(r => ({ value: r.key, name: r.label }))} onChange={result => change({ result })} /></Row>}
        <Row title="Most steps in one task" about="More steps can use more of your model allowance"><Select label="Most steps in one task" value={String(now.maxSteps ?? 20)} options={steps.map(n => ({ value: String(n), name: String(n) }))} onChange={n => change({ maxSteps: Number(n) })} /></Row>
      </Part>
      <Part low title="This Bot">
        <Row title="Switched on" about="It gets work from Main Hermes and answers you"><Switch label="Switched on" on={s.enabled} onChange={on => { if (!life.busy) life.turn(on) }} /></Row>
        {s.deletable && <Row title="Delete this Bot" about="A copy stays on this computer"><Button kind="danger" onClick={life.askToDelete}>Delete</Button></Row>}
      </Part>
    </div>
  )
}
