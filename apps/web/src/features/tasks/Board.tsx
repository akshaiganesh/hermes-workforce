import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import type { Task } from '@workforce/protocol'
import { useAgentName, useArchivedTasks, useTasks } from '../../api/queries.ts'
import { Avatar } from '../../parts/Avatar.tsx'
import { TaskBadge } from '../../parts/Badges.tsx'
import { ALWAYS, columnOf, COLUMNS } from '../../parts/board.ts'
import { taskAt } from '../../parts/places.ts'
import { WorkforceNotice } from '../../parts/Workforce.tsx'
import { LinkButton } from '../../ui/Button.tsx'
import { Empty, Failed } from '../../ui/Empty.tsx'
import { Loading } from '../../ui/Loading.tsx'
import { Page, Row, Rows } from '../../ui/Page.tsx'
import { Tabs } from '../../ui/Tabs.tsx'
import css from './Board.module.css'

const MANY = 15

/** `?show=` is one column on its own, or the archive. Numbers on other pages lead there. */
export function BoardPage() {
  const tasks = useTasks(), show = useSearchParams()[0].get('show'), archived = useArchivedTasks(show === 'archived'), one = COLUMNS.find(c => c.id === show)
  const list = show === 'archived' ? archived : tasks, name = show === 'archived' ? 'Archived' : one?.name
  return (
    <Page title={name ? `Tasks: ${name}` : 'Tasks'} actions={<LinkButton kind="primary" to="/tasks/new">New task</LinkButton>} wide={!name}>
      <Tabs label="Kind of work" tabs={[{ to: '/tasks', name: 'Board', current: true }, { to: '/goals', name: 'Goals', current: false }]} />
      <WorkforceNotice />
      {list.isPending ? <Loading /> : !list.data ? <Failed error={list.error} onRetry={() => void list.refetch()} /> : name ? (
        <>
          <p><Link to="/tasks">Whole board</Link></p>
          <Cards tasks={show === 'archived' ? list.data : list.data.filter(t => columnOf(t) === show)} name={name} />
        </>
      ) : list.data.length === 0 ? <Empty title="The board is empty">Give Main Hermes a <Link to="/goals">goal</Link>, or write a single task yourself.</Empty> : <Columns tasks={list.data} />}
      {!name && <p><Link to="/tasks?show=archived">Archived tasks</Link></p>}
    </Page>
  )
}

function Columns({ tasks }: { tasks: Task[] }) {
  return (
    <div className={css.board}>
      {COLUMNS.map(c => ({ ...c, tasks: tasks.filter(t => columnOf(t) === c.id) })).filter(c => c.tasks.length || ALWAYS.includes(c.id)).map(c => (
        <section key={c.id} className={css.column}><h2>{c.name} <span className="quiet">{c.tasks.length}</span></h2><Cards tasks={c.tasks} name={c.name} /></section>
      ))}
    </div>
  )
}

function Cards({ tasks, name: label }: { tasks: Task[]; name: string }) {
  const name = useAgentName(), [all, showAll] = useState(false)
  if (!tasks.length) return <p className="quiet">None</p>
  return (
    <>
      <Rows label={label}>
        {(all ? tasks : tasks.slice(0, MANY)).map(t => (
          <li key={t.id}><Link to={taskAt(t.id)}>{t.title}</Link><Row>{t.assigneeId && <Avatar id={t.assigneeId} size={18} mood={t.state === 'running' ? 'working' : 'idle'} />}<span className="quiet">{name(t.assigneeId)}</span>{t.state !== columnOf(t) && <TaskBadge state={t.state} />}</Row>{t.blockReason && <p className="quiet">{t.blockReason}</p>}</li>
        ))}
      </Rows>
      {tasks.length > MANY && !all && <button type="button" className={css.all} onClick={() => showAll(true)}>Show all {tasks.length}</button>}
    </>
  )
}
