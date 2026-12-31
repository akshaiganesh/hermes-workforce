import type { ReactNode } from 'react'

export function Page({ title, children }: { title: string; children: ReactNode }) {
  return <><title>{`${title} – Workforce`}</title><h1>{title}</h1>{children}</>
}

/** An honest placeholder until Phase 2B connects the page. */
export const NotBuilt = ({ title }: { title: string }) => <Page title={title}><p className="quiet">Not built yet.</p></Page>
