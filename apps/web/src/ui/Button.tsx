import type { ComponentProps } from 'react'
import css from './ui.module.css'

export const Button = ({ kind = 'plain', type = 'button', ...props }: ComponentProps<'button'> & { kind?: 'plain' | 'primary' | 'danger' }) =>
  <button {...props} type={type} className={`${css.button} ${css[kind]}`} />
