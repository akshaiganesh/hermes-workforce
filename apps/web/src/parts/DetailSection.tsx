import type { ReactNode } from 'react'

export const DetailSection = ({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) => <section aria-label={title}><header><h2>{title}</h2>{action}</header>{children}</section>
