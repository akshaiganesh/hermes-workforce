import { use, useEffect } from 'react'
import { Navigate } from 'react-router'
import { OverContext } from '../../shell/over.ts'

/** The old address of the settings, which now lie over the chat. */
export function SettingsRoute() {
  const show = use(OverContext)
  useEffect(() => show('settings'), [show])
  return <Navigate to="/" replace />
}
