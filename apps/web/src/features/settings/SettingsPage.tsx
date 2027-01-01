import { useState } from 'react'
import type { Device } from '@workforce/protocol'
import { useDevices, useMe, useRemoveDevice } from '../../api/queries.ts'
import { useLive } from '../../live/LiveProvider.tsx'
import { setPrefs, usePrefs, type Prefs } from '../../parts/prefs.ts'
import { Button } from '../../ui/Button.tsx'
import { ConfirmDialog } from '../../ui/ConfirmDialog.tsx'
import { Loading } from '../../ui/Loading.tsx'
import { Notice } from '../../ui/Notice.tsx'
import { Page } from '../../ui/Page.tsx'
import css from './SettingsPage.module.css'

export const SettingsPage = () => <Page title="Settings"><Look /><Connection /><Devices /></Page>

const THEMES: { value: Prefs['theme']; name: string }[] = [{ value: 'system', name: 'Follow system' }, { value: 'light', name: 'Light' }, { value: 'dark', name: 'Dark' }]
/** Kept in this browser only. */
function Look() {
  const { theme, compact } = usePrefs()
  return (
    <section aria-labelledby="look">
      <h2 id="look">Appearance</h2>
      <div className={css.sheet}>
        <div><span id="theme">Theme</span><div role="radiogroup" aria-labelledby="theme" className={css.parts}>{THEMES.map(t => <label key={t.value}><input type="radio" name="theme" checked={theme === t.value} onChange={() => setPrefs({ theme: t.value })} /><span>{t.name}</span></label>)}</div></div>
        <div><label htmlFor="compact">Small sidebar</label><input id="compact" type="checkbox" role="switch" className={css.switch} checked={compact} onChange={e => setPrefs({ compact: e.target.checked })} /></div>
      </div>
    </section>
  )
}

function Connection() {
  const { link, hermes } = useLive(), me = useMe()
  return (
    <section aria-labelledby="connection">
      <h2 id="connection">Connection</h2>
      <dl className={css.facts}>
        <div><dt>Backend</dt><dd>{link === 'open' ? 'Connected' : 'Not connected'}</dd></div>
        <div><dt>Hermes</dt><dd>{link !== 'open' ? 'Unknown' : hermes === 'connected' ? 'Connected' : 'Offline'}</dd></div>
      </dl>
      {me.data?.hermesTested === false && <Notice kind="warning">Hermes was updated after this app was last tested with it. Some things may not work.</Notice>}
    </section>
  )
}

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function Devices() {
  const devices = useDevices(), remove = useRemoveDevice()
  const [asking, setAsking] = useState<Device | null>(null)
  const close = () => { setAsking(null); remove.reset() }
  return (
    <section aria-labelledby="devices">
      <h2 id="devices">Paired devices</h2>
      <p className="quiet">A paired device can make agents run commands on the computer running Hermes. Remove any you do not recognise.</p>
      {devices.isPending ? <Loading /> : devices.data ? (
        <ul className={css.devices}>
          {devices.data.map(d => (
            <li key={d.id}>
              <div>
                <strong>{d.name}</strong>{d.current && <span className={css.tag}>This device</span>}
                <div className="quiet">Last used {when.format(d.lastSeenAt)}. Paired {when.format(d.createdAt)}.</div>
              </div>
              {d.current
                ? <Button kind="danger" onClick={() => setAsking(d)}>Unpair this device</Button>
                : <Button kind="danger" aria-label={`Remove ${d.name}`} onClick={() => setAsking(d)}>Remove</Button>}
            </li>
          ))}
        </ul>
      ) : <><Notice kind="error">{devices.error.message}</Notice><Button onClick={() => void devices.refetch()}>Retry</Button></>}
      {asking && (
        <ConfirmDialog title={asking.current ? 'Unpair this device?' : `Remove ${asking.name}?`} action={asking.current ? 'Unpair' : 'Remove device'}
          busy={remove.isPending} error={remove.error?.message} onClose={close} onConfirm={() => remove.mutate(asking.id, { onSuccess: close })}>
          {asking.current ? 'You will need a new pairing code to use the app here again.' : 'It loses access at once and needs a new pairing code to return.'}
        </ConfirmDialog>
      )}
    </section>
  )
}
