/** The face of an agent: a shape and a colour that follow from its id, so it looks the same on every device, and two eyes that show what it does.
 *  How it moves is decided in motion.ts. Here it is drawn, and kept moving for as long as it can be seen. */
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { AgentState } from '@workforce/protocol'
import { draw, Mascot, stillPose, type Drawing, type Mood, type Poke, type Strokes } from './motion.ts'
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
/** Both eyes of each shape, from top to bottom. On round shapes they look up, on the others straight ahead; lower where the shape is narrow on top. */
const EYES: Strokes[] = [[20.3, 11.5, 23.3, 16.4, 28.4, 7.5, 31.9, 12.8], [18.6, 17.3, 20.9, 22.3, 25.8, 15.4, 28.1, 20.4], [19, 17, 21.3, 22, 26, 15, 28.3, 20], [18.6, 17.2, 20.5, 21.2, 25.4, 15.2, 27.3, 19.2], [18.6, 17.2, 20.5, 21.2, 25.4, 15.2, 27.3, 19.2],
  [20.6, 13.8, 22.7, 18, 29, 11.8, 31, 16], [19.2, 14.4, 21.3, 18.7, 26.4, 13, 28.4, 17.2], [19, 19.4, 21, 23.6, 25.6, 18, 27.6, 22.2], [18, 20.4, 20, 24.4, 24.4, 19, 26.3, 23], [20, 12.4, 22.1, 16.7, 27.6, 10.8, 29.7, 15.1]]
/** These turn like a ball. The others are flat and turn like a coin. */
const ROUND = new Set([0, 9])
const COLOURS = ['lead', 'purple', 'pink', 'blue', 'green', 'orange', 'teal', 'yellow', 'brown'] as const
/** The agents every team starts with look different from each other. Everyone else is chosen by the id. */
const KNOWN: Record<string, [shape: number, colour: number]> = { default: [0, 0], scout: [1, 1], qualifier: [2, 2], writer: [3, 3] }

function hash(id: string) { let h = 2166136261; for (const c of id) h = Math.imul(h ^ c.codePointAt(0)!, 16777619); return h >>> 0 }
export function lookOf(id: string): { shape: number; colour: string } {
  const h = hash(id), [shape, colour] = KNOWN[id] ?? [4 + h % (SHAPES.length - 4), 4 + (h >>> 8) % (COLOURS.length - 4)]
  return { shape, colour: `var(--bot-${COLOURS[colour]})` }
}

export type { Mood }
export const moodOf = (status: AgentState | undefined): Mood => status === 'busy' ? 'working' : status === 'waiting' ? 'waiting' : status === 'offline' || status === 'disabled' ? 'off' : 'idle'

// ---- The stage: one clock for every face on the page. A face that cannot be seen does not move. ----

interface Actor { svg: SVGSVGElement; mascot: Mascot; strokes: Strokes; flat: boolean; /** A small face is never drawn more than fifteen times a second. */ slow: boolean; /** A large one follows the pointer. */ follows: boolean; seen: boolean; owed: number }
const actors = new Map<Element, Actor>(), POKES: Poke[] = ['bounce', 'spin', 'nod']
let frame = 0, before = 0, beat = 0, fast = true, pointer: readonly [number, number] | null = null, watcher: IntersectionObserver | null = null

const put = (el: Element, name: string, value: string | number) => { const text = String(value); if (el.getAttribute(name) !== text) el.setAttribute(name, text) }
function paint(svg: SVGSVGElement, d: Drawing) {
  const figure = svg.children[0]!, dots = svg.children[1]!, eyes = figure.children[1]!
  put(figure, 'transform', d.body); put(figure, 'opacity', d.fade)
  d.eyes.forEach((path, i) => { const eye = eyes.children[i]!; put(eye, 'opacity', d.seen[i]!); if (d.seen[i]) { put(eye, 'd', path); put(eye, 'stroke-width', d.widths[i]!) } })
  put(dots, 'opacity', d.dots.length ? 1 : 0)
  d.dots.forEach((dot, i) => { const c = dots.children[i]!; put(c, 'cx', dot.x); put(c, 'cy', dot.y); put(c, 'r', dot.r); put(c, 'opacity', dot.o) })
}
const show = (a: Actor) => paint(a.svg, draw(a.strokes, a.mascot.pose(), a.flat))
/** Where the pointer is for this face, if it is near. */
function aim(svg: SVGSVGElement): readonly [number, number] | null {
  if (!pointer) return null
  const box = svg.getBoundingClientRect(), reach = 2 * box.width, x = (pointer[0] - box.left - box.width / 2) / reach, y = (box.top + box.height / 2 - pointer[1]) / reach
  return Math.hypot(x, y) > 1 ? null : [x, y]
}
/** Thirty pictures a second while something happens, fifteen for a slow breath, and almost none while every face sleeps. */
function run() {
  frame = 0
  const now = performance.now(), dt = Math.min(0.1, Math.max(0, (now - before) / 1000)); before = now; beat += 1
  let busiest = 0
  for (const a of actors.values()) {
    if (!a.seen) continue
    a.owed += dt
    const pace = a.mascot.pace; busiest = Math.max(busiest, pace)
    if ((fast && beat % 2 && (pace < 2 || a.slow)) || (!pace && a.owed < 0.5)) continue
    if (a.follows) a.mascot.look(aim(a.svg))
    while (a.owed > 0) { a.mascot.step(Math.min(a.owed, 0.05)); a.owed -= 0.05 }
    a.owed = 0; show(a)
  }
  fast = busiest === 2; wake(fast ? 33 : busiest ? 66 : 500)
}
function wake(after = 33) {
  if (frame || document.hidden) return
  for (const a of actors.values()) if (a.seen) { frame = window.setTimeout(run, after); return }
}
function openStage() {
  watcher = new IntersectionObserver(entries => { for (const e of entries) { const a = actors.get(e.target); if (a) a.seen = e.isIntersecting } wake() })
  document.addEventListener('visibilitychange', () => wake())
  window.addEventListener('pointermove', e => { pointer = e.pointerType === 'mouse' ? [e.clientX, e.clientY] : null }, { passive: true })
  document.documentElement.addEventListener('pointerleave', () => { pointer = null })
}
/** Puts a face on the stage. It notices the pointer on the row or button it stands in, and reacts to a press. */
function enter(svg: SVGSVGElement, mascot: Mascot, strokes: Strokes, flat: boolean, size: number): () => void {
  if (!watcher) openStage()
  const actor: Actor = { svg, mascot, strokes, flat, slow: size < 32, follows: size >= 56, seen: false, owed: 0 }, host = svg.closest('a, button, summary') ?? svg
  let pokes = 0
  const on = () => mascot.notice(true), off = () => mascot.notice(false), poke = () => mascot.poke(host === svg ? POKES[pokes++ % POKES.length]! : 'nod')
  actors.set(svg, actor); watcher!.observe(svg); show(actor)
  host.addEventListener('pointerenter', on); host.addEventListener('pointerleave', off); host.addEventListener('pointerdown', poke)
  return () => { actors.delete(svg); watcher!.unobserve(svg); host.removeEventListener('pointerenter', on); host.removeEventListener('pointerleave', off); host.removeEventListener('pointerdown', poke) }
}

const quiet = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
const onQuiet = (changed: () => void) => { quiet?.addEventListener('change', changed); return () => quiet?.removeEventListener('change', changed) }
/** Whoever asked for less motion gets a face that stands still and still shows the state. */
const useQuiet = () => useSyncExternalStore(onQuiet, () => quiet?.matches ?? false, () => false)

/** Only a picture: the name always stands next to it. */
export function Avatar({ id, size = 36, mood = 'idle' }: { id: string; size?: number; mood?: Mood }) {
  const { shape, colour } = lookOf(id), strokes = EYES[shape]!, flat = !ROUND.has(shape), still = useQuiet(), svg = useRef<SVGSVGElement>(null), mascot = useRef<Mascot | null>(null)
  // React draws the first picture and then leaves these values alone; every later picture is painted straight into the page.
  const [first] = useState(() => draw(strokes, stillPose(mood), flat))
  useLayoutEffect(() => {
    if (still) return
    const leave = enter(svg.current!, mascot.current = new Mascot(hash(id) ^ Math.floor(Math.random() * 2 ** 32), size < 32, mood), strokes, flat, size)
    return () => { mascot.current = null; leave() }
    // A new mood does not start a new life: the next effect passes it on.
  }, [id, size, still])
  useLayoutEffect(() => { if (mascot.current) mascot.current.set(mood); else paint(svg.current!, draw(strokes, stillPose(mood), flat)) }, [mood, id, still])
  return (
    <svg ref={svg} className={css.avatar} data-mood={mood} width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" focusable="false" style={{ color: colour }}>
      <g transform={first.body} opacity={first.fade}>
        <g fill="currentColor" stroke="currentColor" strokeWidth="0" strokeLinejoin="round">{SHAPES[shape]}</g>
        <g stroke="var(--behind)" fill="none" strokeLinecap="round"><path d={first.eyes[0]} strokeWidth={first.widths[0]} /><path d={first.eyes[1]} strokeWidth={first.widths[1]} /></g>
      </g>
      <g fill="currentColor" opacity="0"><circle r="0" /><circle r="0" /><circle r="0" /></g>
    </svg>
  )
}

/** Two faces, one in front of the other. */
export const GroupAvatar = ({ ids, size = 36, mood }: { ids: string[]; size?: number; mood?: Mood }) => (
  <span className={css.pair} style={{ width: size, height: size }}>{ids.slice(0, 2).map(id => <Avatar key={id} id={id} size={Math.round(size * 0.66)} {...(mood && { mood })} />)}</span>
)
