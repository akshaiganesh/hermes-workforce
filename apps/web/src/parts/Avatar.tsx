/** The face of an agent: a shape and a colour that follow from its id unless the user chose others in this browser, and two eyes that show what it does.
 *  How it moves is decided in motion.ts. Here it is drawn, and kept moving for as long as it can be seen. */
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { AgentState } from '@workforce/protocol'
import { draw, Mascot, stillPose, type Drawing, type Mood, type Poke, type Strokes } from './motion.ts'
import { usePrefs } from './prefs.ts'
import css from './Avatar.module.css'

/** A figure on a grid of 40. `grow` makes it thicker all around, for the line that shows which one is chosen. */
type Body = (grow: number) => ReactNode
const ring = (n: number, far: number, r: number, turn = 0) => Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * Math.PI + turn; return <circle key={i} cx={20 + far * Math.cos(a)} cy={20 + far * Math.sin(a)} r={r} /> })
const corners = (n: number, far: number, turn: number, near = far) => `M${Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * Math.PI + turn, r = i % 2 ? near : far; return `${(20 + r * Math.cos(a)).toFixed(2)} ${(20 + r * Math.sin(a)).toFixed(2)}` }).join(' ')}Z`
const path = (d: string, width: number): Body => grow => <path d={d} strokeWidth={width + grow} />
/** Both eyes, from top to bottom, around the middle of each. */
const eyes = (x1: number, y1: number, x2: number, y2: number): Strokes => [x1 - 1.15, y1 - 2.45, x1 + 1.15, y1 + 2.45, x2 - 1.15, y2 - 2.45, x2 + 1.15, y2 + 2.45]
const ARMS = Array.from({ length: 6 }, (_, i) => i * 60 - 14)
/** In the order in which they are offered. On round shapes the eyes look up, on the others straight ahead; lower where the shape is narrow on top. */
const BODIES = {
  blob: [() => <circle cx="20" cy="20" r="18.4" />, [20.3, 11.5, 23.3, 16.4, 28.4, 7.5, 31.9, 12.8]],
  cloud: [() => <><circle cx="16.2" cy="16.8" r="13" /><circle cx="26" cy="13" r="9" /><circle cx="31.6" cy="19.4" r="9.4" /><circle cx="11.6" cy="27.2" r="9.4" /><circle cx="21.4" cy="27.6" r="9.4" /><circle cx="27.5" cy="23.5" r="9.5" /></>, eyes(23, 15.7, 31, 13.5)],
  square: [path('M4.8 12.3 25.7 5.9 35.6 27 14.6 34.4Z', 7), eyes(19.2, 20, 26.5, 18)],
  sparkle: [path('M17.9 2.6C21.5 4 22.8 12 24.5 13.6 27 15.6 35.5 14.5 37.5 17.5 36.5 21 28.5 23 26.8 25 25 27.5 26 35.5 22.5 37.5 19 36.5 17.5 28.5 15.6 26.6 13 24.6 5 25.2 2.5 21.6 4 18.2 11.5 16.8 13.4 14.8 15.2 12.5 14.5 4.5 17.9 2.6Z', 8.8), eyes(19.5, 17.3, 27.3, 15.1)],
  clover: [() => <><circle cx="13" cy="15.5" r="11" /><circle cx="22.3" cy="12.2" r="10.2" /><circle cx="29" cy="23" r="10.2" /><circle cx="18.3" cy="27.8" r="10.2" /></>, eyes(19.1, 17.8, 26.5, 15.6)],
  heart: [path('M7.5 12.9C13 10.9 16 9.8 19.8 6.8 26 2.2 35.8 6.5 34.6 15L30 31.4C28.8 35.3 25 36.8 21.5 35L6.3 27C-.4 23 .6 15.4 7.5 12.9Z', 4.5), eyes(21.3, 16.1, 29, 14.1)],
  flower: [() => <>{ring(6, 11.6, 8.6, 0.35)}<circle cx="20" cy="20" r="12" /></>, eyes(20.8, 19.4, 28, 17.5)],
  teardrop: [path('M10.7 6.3Q12.2 3.7 15.2 4.6C22.5 6.8 30.2 9 34.1 14.1A15.5 15.5 0 1 1 5.9 22C6.2 17 8.2 10.8 10.7 6.3Z', 3.2), eyes(24.4, 16.8, 31.7, 14.7)],
  tablet: [() => <rect x="-.2" y="5.2" width="40.4" height="29.6" rx="14.8" transform="rotate(-14 20 20)" />, eyes(20.9, 15.7, 31, 12.9)],
  wedge: [path('M15 7.8Q29 12 38.2 24.2 26 34.2 10.3 37.8 9.4 22 15 7.8Z', 9.5), [21, 15.3, 26.3, 18.7, 30.1, 13, 34, 16.4]],
  house: [path('M15.8 6.7 31.6 13.2 37 30 15.4 36.4 6.8 20.4Z', 7), eyes(20.4, 20.7, 27.8, 18.8)],
  star: [path(corners(12, 18, -1.87, 11.6), 8.6), eyes(20.3, 20, 28.1, 18)],
  hex: [path(corners(6, 16, -1.87), 7), eyes(18.8, 20, 28.7, 17.3)],
  snowflake: [grow => <g fill="none" strokeLinecap="round" strokeWidth={4.7 + grow}>{ARMS.map(a => <path key={a} d="M20 20V1.6M20 9.4 15.4 5.6M20 9.4 24.6 5.6" transform={`rotate(${a} 20 20)`} />)}<circle cx="20" cy="20" r="5.5" fill="currentColor" /></g>, eyes(17.2, 20, 23.9, 17.2)],
} satisfies Record<string, [Body, Strokes]>
export type Shape = keyof typeof BODIES
export const SHAPES = Object.keys(BODIES) as Shape[]
/** It turns like a ball. The others are flat and turn like a coin. */
const ROUND: Shape = 'blob'
/** Shapes with less room for eyes that look around. */
const ROOM: Partial<Record<Shape, number>> = { heart: 0.6, wedge: 0.55, snowflake: 0.25 }
/** In the order in which they are offered. The first is white on dark and black on light. */
export const COLOURS = { lead: 'White', brown: 'Brown', red: 'Red', orange: 'Orange', yellow: 'Yellow', lemon: 'Lemon', green: 'Green', teal: 'Cyan', blue: 'Blue', purple: 'Violet', pink: 'Magenta', gray: 'Gray' } as const
export type Colour = keyof typeof COLOURS
export interface Look { shape: Shape; colour: Colour }
/** This shape has a colour of its own. */
export const isPinned = (shape: Shape) => shape === 'snowflake'
export const inkOf = ({ shape, colour }: Look) => isPinned(shape) ? 'var(--bot-ice)' : `var(--bot-${colour})`

/** The agents every team starts with look different from each other. Everyone else is chosen by the id. */
const KNOWN: Record<string, Look> = { default: { shape: 'blob', colour: 'lead' }, scout: { shape: 'square', colour: 'purple' }, qualifier: { shape: 'flower', colour: 'pink' }, writer: { shape: 'sparkle', colour: 'blue' } }
const OTHER_SHAPES: Shape[] = ['clover', 'tablet', 'hex', 'teardrop', 'wedge', 'cloud'], OTHER_COLOURS: Colour[] = ['green', 'orange', 'teal', 'yellow', 'brown']
function hash(id: string) { let h = 2166136261; for (const c of id) h = Math.imul(h ^ c.codePointAt(0)!, 16777619); return h >>> 0 }
/** What the user chose in this browser, if it can be drawn, or else what follows from the id. */
export function lookOf(id: string, chosen?: Partial<Record<keyof Look, string>>): Look {
  if (chosen && Object.hasOwn(BODIES, chosen.shape ?? '') && Object.hasOwn(COLOURS, chosen.colour ?? '')) return chosen as Look
  const h = hash(id)
  return KNOWN[id] ?? { shape: OTHER_SHAPES[h % OTHER_SHAPES.length]!, colour: OTHER_COLOURS[(h >>> 8) % OTHER_COLOURS.length]! }
}
export const useLook = (id: string) => lookOf(id, usePrefs().looks[id])

export type { Mood }
export const moodOf = (status: AgentState | undefined): Mood => status === 'busy' ? 'working' : status === 'waiting' ? 'waiting' : status === 'offline' || status === 'disabled' ? 'off' : 'idle'

// ---- The stage: one clock for every face on the page. A face that cannot be seen does not move. ----

interface Actor { svg: SVGSVGElement; mascot: Mascot; paint: () => void; /** The row or button it stands in. */ host: Element | null; /** The pointer is on that. */ inside: boolean; size: number; seen: boolean; owed: number }
const actors = new Map<Element, Actor>(), POKES: Poke[] = ['bounce', 'spin', 'nod']
let timer = 0, frame = 0, before = 0, moved = -1000, pointer: { x: number; y: number; at: number } | null = null, watcher: IntersectionObserver | null = null

const put = (el: Element, name: string, value: string | number) => { const text = String(value); if (el.getAttribute(name) !== text) el.setAttribute(name, text) }
function paint(svg: SVGSVGElement, d: Drawing) {
  const figure = svg.children[0]!, dots = svg.children[1]!, eyes = figure.children[1]!
  put(figure, 'transform', d.body); put(figure, 'opacity', d.fade)
  d.eyes.forEach((path, i) => { const eye = eyes.children[i]!; put(eye, 'opacity', d.seen[i]!); if (d.seen[i]) { put(eye, 'd', path); put(eye, 'stroke-width', d.widths[i]!) } })
  put(dots, 'opacity', d.dots.length ? 1 : 0)
  d.dots.forEach((dot, i) => { const c = dots.children[i]!; put(c, 'cx', dot.x); put(c, 'cy', dot.y); put(c, 'r', dot.r); put(c, 'opacity', dot.o) })
}
/** Where a face looks. On its row it follows the pointer closely. One that stands alone also looks at it from afar if it is large, until the pointer has been still for a while. */
function aim({ svg, host, inside, size }: Actor, now: number): readonly [number, number] | null {
  if (!pointer || (host && !inside)) return null
  const box = svg.getBoundingClientRect(), x = pointer.x - box.left - box.width / 2, y = box.top + box.height / 2 - pointer.y, far = Math.hypot(x, y)
  if (inside || far < Math.max(box.width, 48)) return [2 * x / box.width, 2 * y / box.width]
  if (size < 56 || now - pointer.at > 2500) return null
  const near = Math.min(1, far / 240), pull = 0.75 * near * (2 - near) / far
  return [x * pull, y * pull]
}
/** Every picture while eyes follow the pointer, thirty a second while something else happens, fifteen for a small face or a slow breath, and almost none asleep. */
const wait = (a: Actor) => { const pace = a.mascot.pace; return pace === 3 ? 0 : !pace ? 500 : pace === 2 && a.size >= 32 ? 33 : 66 }
function run() {
  clearTimeout(timer); timer = frame = 0
  const now = performance.now()
  if (now - moved < REST) return wake(REST)
  const dt = Math.min(0.1, Math.max(0, (now - before) / 1000)), seen = [...actors.values()].filter(a => a.seen)
  before = now
  // First everything is measured, then everything is painted: the other way round the page would be laid out once for each face.
  for (const a of seen) a.mascot.look(aim(a, now))
  let next = 500
  for (const a of seen) {
    a.owed += dt
    if (a.owed * 1000 >= wait(a) - 8) {
      while (a.owed > 0) { a.mascot.step(Math.min(a.owed, 0.05)); a.owed -= 0.05 }
      a.owed = 0; a.paint()
    }
    next = Math.min(next, wait(a))
  }
  if (seen.length) wake(next)
}
/** While something scrolls the faces hold still, so that the browser has nothing else to do. Nobody sees it. */
const REST = 140
function wake(after = 0) {
  if (frame || document.hidden) return
  if (!after) frame = requestAnimationFrame(run)
  else timer ||= window.setTimeout(run, after)
}
function openStage() {
  watcher = new IntersectionObserver(entries => { for (const e of entries) { const a = actors.get(e.target); if (a) a.seen = e.isIntersecting } wake() })
  document.addEventListener('visibilitychange', () => wake())
  window.addEventListener('pointermove', e => { pointer = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY, at: performance.now() } : null; if (performance.now() - moved > REST) wake() }, { passive: true })
  document.addEventListener('scroll', () => { moved = performance.now() }, { passive: true, capture: true })
  document.documentElement.addEventListener('pointerleave', () => { pointer = null; wake() })
}
/** Puts a face on the stage. It looks at the pointer on the row or button it stands in, and reacts to a press. */
function enter(svg: SVGSVGElement, mascot: Mascot, size: number, paint: () => void): () => void {
  if (!watcher) openStage()
  const host = svg.closest('a, button, summary, [data-face]'), at = host ?? svg, actor: Actor = { svg, mascot, paint, host, inside: false, size, seen: false, owed: 0 }
  let pokes = 0
  const on = (e: Event) => { actor.inside = (e as PointerEvent).pointerType === 'mouse' }, off = () => { actor.inside = false }, poke = () => mascot.poke(host ? 'nod' : POKES[pokes++ % POKES.length]!)
  actors.set(svg, actor); watcher!.observe(svg); paint()
  at.addEventListener('pointerenter', on); at.addEventListener('pointerleave', off); at.addEventListener('pointerdown', poke)
  return () => { actors.delete(svg); watcher!.unobserve(svg); at.removeEventListener('pointerenter', on); at.removeEventListener('pointerleave', off); at.removeEventListener('pointerdown', poke) }
}

const quiet = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
const onQuiet = (changed: () => void) => { quiet?.addEventListener('change', changed); return () => quiet?.removeEventListener('change', changed) }
/** Whoever asked for less motion gets a face that stands still and still shows the state. */
const useQuiet = () => useSyncExternalStore(onQuiet, () => quiet?.matches ?? false, () => false)

interface FaceProps { id: string; size?: number; mood?: Mood }
/** Only a picture: the name always stands next to it. `look` shows another one than its own, for a face that is not there yet. */
export function Avatar({ look, ...face }: FaceProps & { look?: Look }) {
  const own = useLook(face.id), photo = usePrefs().photos[face.id], shown = look ?? own, { size = 36 } = face
  if (photo && !look) return <img className={css.photo} data-mood={face.mood} src={photo} width={size} height={size} alt="" />
  return <Face key={shown.shape} {...face} look={shown} /> // another shape has other eyes, so it starts anew
}
function Face({ id, look, size = 36, mood = 'idle' }: FaceProps & { look: Look }) {
  const [body, strokes] = BODIES[look.shape] as [Body, Strokes], flat = look.shape !== ROUND, still = useQuiet(), svg = useRef<SVGSVGElement>(null), mascot = useRef<Mascot | null>(null)
  // React draws the first picture and then leaves these values alone; every later picture is painted straight into the page.
  const [first] = useState(() => draw(strokes, stillPose(mood), flat))
  useLayoutEffect(() => {
    if (still) return
    const face = svg.current!, life = mascot.current = new Mascot(hash(id) ^ Math.floor(Math.random() * 2 ** 32), size < 32, mood)
    const leave = enter(face, life, size, () => paint(face, draw(strokes, life.pose(), flat, ROOM[look.shape])))
    return () => { mascot.current = null; leave() }
    // A new mood does not start a new life: the next effect passes it on.
  }, [id, size, still])
  useLayoutEffect(() => { if (mascot.current) mascot.current.set(mood); else paint(svg.current!, draw(strokes, stillPose(mood), flat)) }, [mood, id, still])
  return (
    <svg ref={svg} className={css.avatar} data-mood={mood} width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" focusable="false" style={{ color: inkOf(look) }}>
      <g transform={first.body} opacity={first.fade}>
        <g fill="currentColor" stroke="currentColor" strokeWidth="0" strokeLinejoin="round">{body(0)}</g>
        <g stroke="var(--behind)" fill="none" strokeLinecap="round"><path d={first.eyes[0]} strokeWidth={first.widths[0]} /><path d={first.eyes[1]} strokeWidth={first.widths[1]} /></g>
      </g>
      <g fill="currentColor" opacity="0"><circle r="0" /><circle r="0" /><circle r="0" /></g>
    </svg>
  )
}

/** A shape to choose, with room for the line around it. It stands still. */
export function Figure({ look, size }: { look: Look; size: number }) {
  const [body, strokes] = BODIES[look.shape] as [Body, Strokes], { eyes: lines, widths } = draw(strokes, stillPose('idle'), look.shape !== ROUND)
  const around = (grow: number, name: string | undefined, ink: string) => <g className={name} fill="currentColor" stroke="currentColor" strokeWidth={grow} strokeLinejoin="round" style={{ color: ink }}>{body(grow)}</g>
  return (
    <svg className={css.figure} width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      {around(8.8, css.ring, 'var(--text)')}{around(6.6, css.gap, 'var(--behind)')}{around(0, undefined, inkOf(look))}
      <g stroke="var(--behind)" fill="none" strokeLinecap="round"><path d={lines[0]} strokeWidth={widths[0]} /><path d={lines[1]} strokeWidth={widths[1]} /></g>
    </svg>
  )
}

/** Two faces, one in front of the other. */
export const GroupAvatar = ({ ids, size = 36, mood }: { ids: string[]; size?: number; mood?: Mood }) => (
  <span className={css.pair} style={{ width: size, height: size }}>{ids.slice(0, 2).map(id => <Avatar key={id} id={id} size={Math.round(size * 0.66)} {...(mood && { mood })} />)}</span>
)
