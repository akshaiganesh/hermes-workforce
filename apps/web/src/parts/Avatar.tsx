/** The face of an agent: a shape and a colour that follow from its id, so it looks the same on every device, and two eyes that show what it does. */
import type { ReactNode } from 'react'
import type { AgentState } from '@workforce/protocol'
import css from './Avatar.module.css'

const ring = (n: number, far: number, r: number, turn = 0) => Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * Math.PI + turn; return <circle key={i} cx={20 + far * Math.cos(a)} cy={20 + far * Math.sin(a)} r={r} /> })
const SHAPES: ReactNode[] = [
  <circle key="round" cx="20" cy="20" r="18.4" />,
  <path key="tile" d="M8 10.500 26.500 5.500 33 28 14 34.500Z" strokeWidth="7" />,
  <g key="flower">{ring(6, 10.8, 8.4, 0.35)}<circle cx="20" cy="20" r="11" /></g>,
  <path key="star" d="M20 5Q24 16 35 20 24 24 20 35 16 24 5 20 16 16 20 5Z" strokeWidth="9" />,
  <g key="clover">{ring(5, 8.200, 9.200, -0.300)}</g>,
  <rect key="pebble" x="1.500" y="7.500" width="37" height="25" rx="12.500" transform="rotate(-12 20 20)" />,
  <path key="hexagon" d="M20 5.500 32.500 12.800V27.200L20 34.500 7.500 27.200V12.800Z" strokeWidth="6" />,
  <path key="drop" d="M20 4C24 11.500 33 16.500 33 24.800A13 13 0 0 1 7 24.800C7 16.500 16 11.500 20 4Z" strokeWidth="3" />,
  <path key="triangle" d="M20 8 33.500 31H6.500Z" strokeWidth="9" />,
  <rect key="cushion" x="3" y="3" width="34" height="34" rx="12" />,
]
/** On round shapes the eyes look up, on the others straight ahead. Lower where the shape is narrow on top. */
const EYES = ['M20.300 11.100 23.300 15.900M28.900 7.400 31.300 11.600', 'M18.600 17.300 20.900 22.300M25.800 15.400 28.100 20.400', 'M19 17 21.300 22M26 15 28.300 20', 'M18.600 17.200 20.500 21.200M25.400 15.200 27.300 19.200', 'M18.600 17.200 20.500 21.200M25.400 15.200 27.300 19.200',
  'M20.600 13.800 22.700 18M29 11.800 31 16', 'M19.200 14.400 21.300 18.700M26.400 13 28.400 17.200', 'M19 19.400 21 23.600M25.600 18 27.600 22.200', 'M18 20.400 20 24.400M24.400 19 26.300 23', 'M20 12.400 22.100 16.700M27.600 10.800 29.700 15.100']
const COLOURS = ['teal', 'purple', 'pink', 'blue', 'green', 'orange', 'red', 'yellow', 'brown'] as const
/** The agents every team starts with look different from each other. Everyone else is chosen by the id. */
const KNOWN: Record<string, [shape: number, colour: number]> = { default: [0, 0], scout: [1, 1], qualifier: [2, 2], writer: [3, 3] }

function hash(id: string) { let h = 2166136261; for (const c of id) h = Math.imul(h ^ c.codePointAt(0)!, 16777619); return h >>> 0 }
export function lookOf(id: string): { shape: number; colour: string } {
  const h = hash(id), [shape, colour] = KNOWN[id] ?? [4 + h % (SHAPES.length - 4), 4 + (h >>> 8) % (COLOURS.length - 4)]
  return { shape, colour: `var(--bot-${COLOURS[colour]})` }
}

export type Mood = 'idle' | 'working' | 'waiting' | 'off'
export const moodOf = (status: AgentState | undefined): Mood => status === 'busy' ? 'working' : status === 'waiting' ? 'waiting' : status === 'offline' || status === 'disabled' ? 'off' : 'idle'

/** Only a picture: the name always stands next to it. */
export function Avatar({ id, size = 36, mood = 'idle' }: { id: string; size?: number; mood?: Mood }) {
  const { shape, colour } = lookOf(id)
  return (
    <svg className={css.avatar} data-mood={mood} width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" focusable="false" style={{ color: colour, animationDelay: `${-(hash(id) % 50) / 10}s` }}>
      <g className={css.body} fill="currentColor" stroke="currentColor" strokeWidth="0" strokeLinejoin="round">{SHAPES[shape]}</g>
      <g className={css.eyes} stroke="#fff" strokeWidth="3.400" strokeLinecap="round"><path d={EYES[shape]} /></g>
    </svg>
  )
}

/** Two faces, one in front of the other. */
export const GroupAvatar = ({ ids, size = 36, mood }: { ids: string[]; size?: number; mood?: Mood }) => (
  <span className={css.pair} style={{ width: size, height: size }}>{ids.slice(0, 2).map(id => <Avatar key={id} id={id} size={Math.round(size * 0.66)} {...(mood && { mood })} />)}</span>
)

/** Three dots in the colour of the agent, while it has not said anything yet. */
export const Dots = ({ id }: { id: string }) => <span className={css.dots} aria-hidden="true" style={{ color: lookOf(id).colour }}><i /><i /><i /></span>
