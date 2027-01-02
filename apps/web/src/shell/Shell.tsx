import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, Outlet, useLocation, useMatch, useNavigate } from 'react-router'
import { api } from '../api/client.ts'
import { keys, useAction, useMe } from '../api/queries.ts'
import { NewBot } from '../features/agents/NewBot.tsx'
import { Apps } from '../features/apps/Apps.tsx'
import { GroupForm } from '../features/groups/GroupForm.tsx'
import { Settings } from '../features/settings/Settings.tsx'
import { LaterPlace, tell } from '../parts/later.tsx'
import { PaneContext } from '../parts/pane.tsx'
import { chatAt, draftAt, groupAt } from '../parts/places.ts'
import { setPrefs, usePrefs } from '../parts/prefs.ts'
import { useRoster } from '../parts/Roster.tsx'
import { AllRoutines } from '../parts/Routines.tsx'
import { errorText } from '../ui/Empty.tsx'
import { Boundary } from '../ui/Boundary.tsx'
import { Button } from '../ui/Button.tsx'
import { Dialog } from '../ui/Dialog.tsx'
import { Icon } from '../ui/Icon.tsx'
import { MenuButton } from '../ui/Menu.tsx'
import { Notice } from '../ui/Notice.tsx'
import { NARROW, useMedia } from '../ui/useMedia.ts'
import { ConnectionBanner } from './Connection.tsx'
import { Sidebar } from './Navigation.tsx'
import { News } from './News.tsx'
import { OverContext, type Over } from './over.ts'
import { openAt, Palette, Shortcuts } from './Palette.tsx'
import { useShortcuts } from './useShortcuts.ts'
import css from './Shell.module.css'
import ui from '../ui/ui.module.css'

export function Shell() {
  const main = useRef<HTMLElement>(null), { pathname } = useLocation(), shown = useRef(pathname), { compact } = usePrefs(), [over, show] = useState<Over>(), close = () => show(undefined)
  const [place, setPlace] = useState<HTMLElement | null>(null), [open, setOpen] = useState(false), [filled, setFilled] = useState(false), pane = useMemo(() => ({ place, open, setOpen, setFilled }), [place, open])
  const chat = useMatch('/chats/:agentId/:id')?.params
  const covered = useMedia(NARROW) && open && filled // the details cover the chat

  // A new page is not a page load here, so move the focus there for keyboard and screen reader users.
  useEffect(() => {
    if (shown.current === pathname) return
    shown.current = pathname
    if (matchMedia(NARROW).matches) setOpen(false)
    if (!main.current?.contains(document.activeElement)) main.current?.focus()
  }, [pathname])
  useKeys({ search: () => show('search'), keys: () => show('keys'), settings: () => show('settings'), compact: () => setPrefs({ compact: !compact }), details: () => { if (filled) setOpen(!open) }, write: () => main.current?.querySelector<HTMLElement>('textarea')?.focus() })

  return (
    <OverContext value={show}>
      <PaneContext value={pane}>
        <div className={css.shell}>
          <a className={css.skip} href="#content" onClick={e => { e.preventDefault(); main.current?.focus() }}>Skip to content</a>
          <Sidebar />
          <div className={css.column}>
            <ConnectionBanner />
            <div className={css.stage}>
              <div className={css.view} inert={covered}>
                <Link to="/" className={`${css.tool} ${css.back}`} aria-label="Back to all Bots"><Icon name="back" /></Link>
                {chat && <div className={css.top}><Share agentId={chat.agentId!} id={chat.id!} /></div>}
                <main id="content" ref={main} tabIndex={-1} className={css.main}><Outlet /></main>
              </div>
              <div ref={setPlace} className={css.details} />
            </div>
          </div>
        </div>
        <Boundary key={over} instead={<Dialog title="Something went wrong" busy={false} onClose={close}><Notice kind="error">Something went wrong while showing this. Nothing was sent or changed by it.</Notice><div className={ui.actions}><Button onClick={close}>Close</Button></div></Dialog>}>
          {over === 'search' && <Palette onClose={close} onOver={show} />}
          {over === 'settings' && <Settings onClose={close} />}
          {over === 'apps' && <Apps onClose={close} />}
          {over === 'routines' && <AllRoutines onClose={close} />}
          {over === 'group' && <GroupForm onClose={close} />}
          {over === 'bot' && <NewBot onClose={close} />}
          {over === 'keys' && <Dialog title="Keyboard shortcuts" busy={false} onClose={close}><Shortcuts /><div className={ui.actions}><Button onClick={close}>Close</Button></div></Dialog>}
          {over === 'about' && <About onClose={close} />}
        </Boundary>
        <LaterPlace />
        <News />
      </PaneContext>
    </OverContext>
  )
}

function About({ onClose }: { onClose: () => void }) {
  const me = useMe().data
  return (
    <Dialog title="About Clusters" busy={false} onClose={onClose}>
      <p className="quiet">Your own assistants, on your own computer. What you write goes to the model you chose and, when it helps you, to the websites and apps it uses.</p>
      {me?.hermes === 'connected' && !me.hermesTested && <Notice kind="warning">Hermes was updated after this app was last tested with it. Some things may not work.</Notice>}
      <div className={ui.actions}><Button onClick={onClose}>Close</Button></div>
    </Dialog>
  )
}

/** A chat can be gone on with in two directions, or taken elsewhere as text. */
function Share({ agentId, id }: { agentId: string; id: string }) {
  const go = useNavigate(), copy = useAction((_: null, requestId) => api.copyChat(agentId, id, { requestId }), keys.chats(agentId)), failed = (error: unknown) => tell(errorText(error))
  const text = async () => {
    const { messages } = await api.messages(agentId, id, { limit: 200 })
    await navigator.clipboard.writeText(messages.filter(m => (m.role === 'user' || m.role === 'agent') && m.text.trim()).map(m => `${m.role === 'user' ? 'You' : 'Bot'}: ${m.text.trim()}`).join('\n\n')); tell('Copied')
  }
  return <MenuButton label="Share" end width={260} roomy className={css.share} items={[
    { name: 'Create a copy', icon: 'copies', disabled: copy.isPending, onChoose: () => copy.mutate(null, { onSuccess: c => { void go(chatAt(agentId, c.id)); tell('This is your copy') }, onError: failed }) },
    { name: 'Copy as text', icon: 'notes', onChoose: () => void text().catch(failed) },
  ]}>Share</MenuButton>
}

function useKeys(does: { search: () => void; keys: () => void; settings: () => void; compact: () => void; details: () => void; write: () => void }) {
  const go = useNavigate(), client = useQueryClient(), { tiles, lines } = useRoster(), { pathname } = useLocation(), everyone = [...tiles, ...lines].map(e => e.agent ? draftAt(e.agent.id) : groupAt(e.group.id))
  const visit = (at: number) => { const e = [...tiles, ...lines][at]!; void go(e.agent ? openAt(client, e.agent.id) : groupAt(e.group.id)) }
  const step = (by: number) => { const now = everyone.findIndex(to => pathname === to || pathname.startsWith(`${to}/`)); if (everyone.length) visit(now < 0 ? by > 0 ? 0 : everyone.length - 1 : (now + by + everyone.length) % everyone.length) }
  useShortcuts(e => {
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') return () => step(e.key === 'ArrowDown' ? 1 : -1)
      const to = /^Digit([1-9])$/.exec(e.code)?.[1]
      return to && everyone[Number(to) - 1] ? () => visit(Number(to) - 1) : undefined
    }
    if (!e.ctrlKey && !e.metaKey || e.shiftKey) return undefined
    if (e.altKey) return e.code === 'KeyB' ? does.details : undefined
    return { k: does.search, '/': does.keys, b: does.compact, i: does.write, ',': does.settings }[e.key.toLowerCase()]
  })
}
