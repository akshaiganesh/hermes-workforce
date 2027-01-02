import type { ComponentProps } from 'react'
import { Link } from 'react-router'
import css from './ui.module.css'

type Kind = { kind?: 'plain' | 'primary' | 'danger' | 'alarm' }
export const Button = ({ kind = 'plain', type = 'button', ...props }: ComponentProps<'button'> & Kind) =>
  <button {...props} type={type} className={`${css.button} ${css[kind]}`} />
/** For a link to another site that stands where a button would. */
export const buttonLook = (kind: NonNullable<Kind['kind']> = 'plain') => `${css.button} ${css.link} ${css[kind]}`
/** Goes to a page, and looks like the action it starts. */
export const LinkButton = ({ kind = 'plain', ...props }: ComponentProps<typeof Link> & Kind) =>
  <Link {...props} className={`${css.button} ${css.link} ${css[kind]}`} />
