import type { ReactNode } from 'react'
import { ApiError } from '../api/client.ts'
import { Button } from './Button.tsx'
import { Notice } from './Notice.tsx'
import css from './ui.module.css'

export const Empty = ({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) =>
  <div className={css.empty}><p><strong>{title}</strong></p>{children && <p className="quiet">{children}</p>}{action}</div>

/** Messages from the backend are written for the user. Those of a program error are not. */
export const errorText = (error: unknown) => error instanceof ApiError ? error.message : 'Something went wrong.'

export const Failed = ({ error, onRetry }: { error: unknown; onRetry?: () => void }) =>
  <><Notice kind="error">{errorText(error)}</Notice>{onRetry && <Button onClick={onRetry}>Try again</Button>}</>
