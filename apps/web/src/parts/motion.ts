/** How a face moves. A face is a flat drawing that behaves like a head: it turns, leans, bounces, blinks and changes its eyes.
 *  Movements are short clips of keyframes; a state chooses among its clips. Nothing here touches the page, so all of it can be tested.
 *  The timings follow docs/UI-REFERENCE.md. The clips themselves are our own. */

export type Mood = 'idle' | 'thinking' | 'writing' | 'working' | 'waiting' | 'off'
export type Face = 'neutral' | 'happy' | 'surprised' | 'sad' | 'sleepy' | 'squinted' | 'calm' | 'confused' | 'curious'
export type Poke = 'spin' | 'bounce' | 'nod'
type Glyph = 'dots'
type State = Mood | 'drowsy' | 'done'

type Ease = readonly [number, number, number, number]
interface Key { t: number; v: readonly number[]; e: Ease }
/** Angles in degrees: nod (down is positive), turn (right is positive), lean. Places in parts of the body's size, up is positive. */
interface Clip { dur: number; rot?: Key[]; pos?: Key[]; squash?: Key[]; zoom?: Key[]; faces?: (readonly [number, Face])[]; blinks?: number[]; /** It squashes against the ground, not around its middle. */ foot?: boolean }

const IN_OUT: Ease = [0.42, 0, 0.58, 1], SOFT: Ease = [0.4, 0, 0.2, 1], SPRINGY: Ease = [0.3, 0.2, 0.3, 1.3]
const k = (t: number, ...v: number[]): Key => ({ t, v, e: IN_OUT })
const quick = (t: number, ...v: number[]): Key => ({ t, v, e: SPRINGY })

export const BLINK = 0.26, MORPH = 0.28, BRIDGE = 0.35
/** After this long without an answer, a waiting face gets drowsy. */
const PATIENCE = 120

const CLIPS: Record<string, Clip> = {
  // Idle: mostly still, a slow breath, now and then a look around.
  calm: { dur: 4, rot: [k(0.9, 0, 0, 0), k(1.6, 1, -8, -2), k(2.5, 0, 6, 2), k(3.5, 0, 0, 0)], zoom: [k(0, 1), k(1.6, 1.06), k(3.8, 1)], blinks: [1.5, 3.45] },
  glance: { dur: 6, rot: [k(0, 0, 0, 0), k(0.6, -14, 22, 8), k(1.1, -18, 28, 10), k(2, 6, -26, -6), k(2.7, 4, -30, -8), k(3.9, 10, 8, 2), k(4.8, 2, -4, 0), k(5.6, 0, 0, 0)], blinks: [0.6, 2.1, 2.4, 4.25] },
  turn: {
    dur: 6, blinks: [1.15, 4],
    pos: [k(0.5, 0, 0), k(1.4, -0.12, -0.1), k(1.8, -0.14, -0.12), k(2.75, -0.02, 0.02), k(4.1, 0, 0)],
    rot: [k(0.5, 0, 0, 0), k(1.4, 20, -28, -10), k(1.8, 22, -30, -11), quick(2.75, -8, 340, 8), k(2.95, -4, 360, 4), k(4.1, 0, 360, 0)],
  },
  // Working: head down and busy, each clip a different habit.
  scan: { dur: 5, faces: [[0, 'surprised']], pos: [k(0.2, 0, 0), k(1.5, -0.07, 0), k(1.8, -0.06, 0), k(3.1, 0.03, 0), k(3.4, 0.03, 0), k(4.8, 0, 0)], rot: [k(0.2, 22, 0, 0), k(1.5, 24, -5, -30), k(1.8, 24, -5, -32), k(3.1, 23, 8, 30), k(3.4, 23, 8, 32), k(4.8, 22, 0, 0)] },
  peek: {
    dur: 4.8, faces: [[0.75, 'curious'], [2.55, 'surprised'], [3.75, 'neutral']],
    pos: [k(0.2, 0, 0), k(1.4, -0.1, 0), k(2.75, 0.1, 0), k(4.75, 0, 0)], zoom: [k(0.2, 1), k(1.4, 0.72), k(2.25, 1.02), k(3, 0.9), k(4.6, 1)],
    rot: [k(0.2, 0, 0, 0), k(1.4, -3, -28, -20), k(2.75, 1, 30, 20), quick(3.3, 0, 330, 6), k(3.9, 0, 360, 0), k(4.75, 0, 360, 0)],
  },
  flip: {
    dur: 8, blinks: [1.15], faces: [[1.8, 'surprised'], [5.6, 'neutral'], [6.3, 'confused'], [7.3, 'neutral']],
    pos: [k(0.5, 0, 0), k(1.4, -0.14, -0.1), k(1.8, -0.16, -0.12), k(2.6, 0.05, 0.06), k(3.1, 0, 0.08), k(4, -0.2, -0.18), k(5, -0.22, -0.2), k(6.3, 0.04, 0), k(7.9, 0, 0)],
    rot: [k(0.5, 0, 0, 0), k(1.4, 18, -22, -10), k(1.8, 20, -20, -12), quick(2.6, -330, 6, 4), k(3.2, -360, 0, 0), k(4, -340, 16, 8), k(5, -338, 18, 9), k(6.3, -366, -10, -4), k(7.9, -360, 0, 0)],
  },
  ponder: { dur: 5, faces: [[0, 'calm']], pos: [k(1.5, 0, 0), k(2.25, 0.12, 0.08), k(2.65, 0, 0)], rot: [k(0, 0, 0, 0), k(0.5, -20, -24, -8), k(1.5, -22, -26, -9), k(2.25, 18, 22, 20), k(2.65, 12, 10, 8), k(3.5, -10, -16, -4), k(4.25, 6, 12, 6), k(4.95, 0, 0, 0)] },
  drift: { dur: 4, faces: [[0.05, 'neutral'], [2.25, 'surprised']], pos: [k(0.6, 0, 0), k(1.4, -0.16, 0.05), k(2.25, -0.14, 0.06), k(3.15, 0, 0)], rot: [k(0, 0, 0, 0), k(0.6, -14, -24, -6), k(1.4, -28, -20, 4), k(2.25, -6, 30, 22), k(2.8, -16, 12, 10), k(3.3, -6, 4, 4), k(3.85, 0, 0, 0)] },
  // Writing an answer: quick and lively.
  bob: {
    dur: 2.6,
    rot: [k(0, 0, 0, 0), k(0.35, -16, -10, -18), k(0.58, 8, 6, 10), k(0.83, -10, 14, 14), k(1.22, 9, -8, -20), k(1.62, -14, 10, 12), k(2.06, 6, -6, -8), k(2.59, 0, 0, 0)],
    pos: [k(0, 0, 0), k(0.35, -0.13, 0.04), k(0.59, 0.05, -0.08), k(0.83, 0.12, 0.03), k(1.22, -0.1, -0.09), k(1.62, 0.08, 0.04), k(2.06, -0.04, -0.03), k(2.59, 0, 0)],
  },
  bobWide: {
    dur: 2.6, faces: [[0.83, 'surprised'], [2.17, 'neutral']],
    rot: [k(0, 0, 0, 0), k(0.35, -14, -16, -18), k(0.83, 8, 30, 22), k(1.22, -8, 12, -10), k(1.62, 9, -10, 12), k(2.06, -4, 6, -6), k(2.59, 0, 0, 0)],
    pos: [k(0, 0, 0), k(0.35, -0.13, 0), k(0.83, 0.12, -0.08), k(1.37, -0.06, -0.02), k(2.06, 0.03, 0), k(2.59, 0, 0)],
  },
  whirl: { dur: 2.4, faces: [[0.1, 'squinted'], [2, 'neutral']], rot: [k(0, 0, 0, 0), k(0.7, -12, 120, -16), k(1.3, -10, 260, 10), k(2.38, 0, 360, 0)], pos: [k(0, 0, 0), k(0.7, -0.15, 0.1), k(1.3, 0.16, 0.06), k(2.38, 0, 0)] },
  // Waiting for the user: puzzled, then drowsy.
  puzzled: {
    dur: 2.12, faces: [[0.47, 'confused'], [1.61, 'neutral']], zoom: [k(0, 1), k(0.39, 0.86), k(1.15, 0.86), k(1.9, 1)],
    pos: [k(0, 0, 0), k(0.39, 0.02, 0.03), k(0.75, -0.13, 0.05), k(0.87, -0.12, 0.05), k(1.05, -0.1, 0.04), k(1.3, -0.04, 0.02), k(1.76, 0, 0)],
    rot: [k(0, 0, 0, 0), k(0.39, 4, 10, 3), k(0.75, 10, -14, -8), k(0.87, 9, -12, -7), k(1.05, 6, 26, 7), k(1.3, 3, 12, 3), k(1.76, 0, 0, 0)],
  },
  nodOff: { dur: 1.4, faces: [[0, 'sleepy']], pos: [k(0, -0.1, -0.04), k(0.68, 0.07, -0.04), k(1.39, -0.1, -0.04)], rot: [k(0, 22, -15, -4), k(0.68, 22, 11, 1), k(1.39, 22, -15, -4)] },
  // Finished: a happy bounce.
  bounce: { dur: 1.8, foot: true, faces: [[0.1, 'happy']], squash: [k(0, 1, 1), k(0.24, 1.12, 0.88), k(0.46, 0.93, 1.09), k(0.68, 1.04, 0.97), k(0.92, 1, 1)], pos: [k(0.24, 0, 0), quick(0.46, 0, 0.2), k(0.7, 0, 0)] },
}

interface Way { clips: string[]; /** For a small face: less to see, less to draw. */ small?: string[]; face?: Face; glyph?: Glyph; next?: State; hold?: number }
const WAYS: Record<State, Way> = {
  idle: { clips: ['calm', 'calm', 'glance', 'calm', 'calm', 'calm', 'turn'], small: ['calm'] },
  thinking: { clips: ['calm'], glyph: 'dots' },
  writing: { clips: ['bob', 'bobWide', 'whirl'], small: ['bob'] },
  working: { clips: ['scan', 'peek', 'flip', 'ponder', 'drift'], small: ['scan'] },
  waiting: { clips: ['puzzled', 'calm'], next: 'drowsy', hold: PATIENCE },
  drowsy: { clips: ['nodOff'] },
  done: { clips: ['bounce'], face: 'happy', next: 'idle' },
  off: { clips: [], face: 'sleepy' },
}

/** One eye: how far it lies down (0 upright, 90 flat), how long and thick it is, how much it bends and how far it sinks. In parts of a resting eye. */
export interface Eye { turn: number; half: number; width: number; bend: number; drop: number }
const eye = (turn = 0, half = 1, width = 1, bend = 0, drop = 0): Eye => ({ turn, half, width, bend, drop })
const both = (e: Eye): [Eye, Eye] => [e, e]
export const FACES: Record<Face, readonly [Eye, Eye]> = {
  neutral: both(eye()), happy: both(eye(90, 0.85, 0.78, 0.95)), surprised: both(eye(0, 1.2, 1.25)), sad: [eye(-26, 0.9, 1, 0, 0.35), eye(26, 0.9, 1, 0, 0.35)],
  sleepy: both(eye(90, 0.75, 0.9, -0.18, 0.25)), squinted: both(eye(90, 0.9)), calm: both(eye(90, 1.1, 0.95)), confused: both(eye(0, 0.95, 0.85, 0.7)), curious: [eye(0, 1.1, 1.3), eye(0, 0.72, 0.9)],
}

export interface Pose { rot: readonly number[]; pos: readonly number[]; squash: readonly number[]; zoom: number; foot: boolean; lids: number; eyes: readonly [Eye, Eye]; glyph: Glyph | null; /** 0: the face. 1: the sign in its place. */ sign: number; clock: number; /** Where it looks: to the right, up, and how much it does so. */ gaze: readonly [number, number, number] }
interface Core { rot: readonly number[]; pos: readonly number[]; squash: readonly number[]; zoom: number }
const REST: Core = { rot: [0, 0, 0], pos: [0, 0], squash: [1, 1], zoom: 1 }

const clamp = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x))
const smooth = (x: number) => { const u = clamp(x); return u * u * (3 - 2 * u) }
const mix = (a: readonly number[], b: readonly number[], u: number) => a.map((x, i) => x + (b[i]! - x) * u)
/** A rise and a fall between two moments. */
const bell = (x: number, from: number, to: number) => x <= from || x >= to ? 0 : Math.sin(Math.PI * (x - from) / (to - from)) ** 2

export function bezier([x1, y1, x2, y2]: Ease, x: number): number {
  const curve = (a: number, b: number, u: number) => 3 * a * u * (1 - u) ** 2 + 3 * b * u * u * (1 - u) + u ** 3
  let u = x
  for (let i = 0; i < 8; i++) {
    const slope = 3 * x1 * (1 - u) * (1 - 3 * u) + 3 * x2 * u * (2 - 3 * u) + 3 * u * u
    if (Math.abs(slope) < 1e-6) break
    u = clamp(u - (curve(x1, x2, u) - x) / slope)
  }
  return curve(y1, y2, u)
}
function sample(keys: Key[] | undefined, t: number, rest: readonly number[]): readonly number[] {
  if (!keys?.length) return rest
  const first = keys[0]!, last = keys.at(-1)!
  if (t <= first.t) return first.v
  if (t >= last.t) return last.v
  let i = 0
  while (keys[i + 1]!.t <= t) i++
  const a = keys[i]!, b = keys[i + 1]!
  return mix(a.v, b.v, bezier(a.e, (t - a.t) / (b.t - a.t)))
}
const at = (clip: Clip | null, t: number): Core => clip ? { rot: sample(clip.rot, t, REST.rot), pos: sample(clip.pos, t, REST.pos), squash: sample(clip.squash, t, REST.squash), zoom: sample(clip.zoom, t, [1])[0]! } : REST
/** A full turn looks like no turn, so the next movement starts from the nearest one. */
const unwound = (c: Core): Core => ({ ...c, rot: c.rot.map(v => v - 360 * Math.round(v / 360)) })

/** The same seed always gives the same order, so a face behaves the same after a reload. */
function dice(seed: number) {
  let s = seed >>> 0 || 1
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296 }
}

const POKE_SECONDS: Record<Poke, number> = { spin: 0.9, bounce: 0.62, nod: 0.5 }
const BUSY: ReadonlySet<State> = new Set(['thinking', 'writing', 'working'])

export class Mascot {
  private state: State = 'idle'
  private clip: Clip | null = null
  private name = ''
  private t = 0
  private bag: string[] = []
  private played = 0
  private spent = 0
  private bridge: { from: Core; t: number } | null = null
  private face: Face = 'neutral'
  private said: Face = 'neutral'
  private change: { from: readonly [Eye, Eye]; t: number } | null = null
  private blinking = -1
  private pokes: { kind: Poke; t: number }[] = []
  private sign = 0
  private clock = 0
  private aim: readonly [number, number] | null = null
  private gaze: [number, number, number] = [0, 0, 0]
  /** Full turns that the clip has made. Who looks at the pointer does not turn them back. */
  private turns = [0, 0, 0]
  private readonly roll: () => number

  constructor(seed: number, private readonly small = false, mood: Mood = 'idle') { this.roll = dice(seed); this.enter(mood, true) }

  get now(): string { return this.state }
  /** How often it has to be drawn: 0 when nothing changes, 1 for a slow breath, 2 when something happens, 3 while its eyes follow the pointer. */
  get pace(): 0 | 1 | 2 | 3 {
    const [x, y, hold] = this.gaze, to = this.aim
    if (to ? Math.max(Math.abs(to[0] - x), Math.abs(to[1] - y), 1 - hold) > 0.004 : hold > 0.004) return 3
    const settled = !this.change && this.blinking < 0 && !this.pokes.length && !this.bridge
    if (!settled || this.sign > 0.01 || WAYS[this.state].glyph || (this.clip && this.name !== 'calm')) return 2
    return this.clip ? 1 : 0
  }
  get playing(): string { return this.name }

  /** What the agent does now. Work that ends is followed by a happy bounce. */
  set(mood: Mood) {
    if (mood === this.state || (mood === 'waiting' && this.state === 'drowsy') || (mood === 'idle' && this.state === 'done')) return
    const done = mood === 'idle' && BUSY.has(this.state)
    this.enter(done ? 'done' : mood)
    if (done && !this.small) this.pokes = [{ kind: 'spin', t: 0 }]
  }
  poke(kind: Poke) { if (this.state !== 'off' && this.pokes.length < 2) this.pokes.push({ kind, t: 0 }) }
  /** Where the pointer is, from -1 to 1 on both sides of the face, or nowhere. */
  look(to: readonly [number, number] | null) { this.aim = to && this.state !== 'off' ? [clamp(to[0], -1, 1), clamp(to[1], -1, 1)] : null }

  private enter(state: State, first = false) {
    this.state = state; this.played = 0; this.spent = 0; this.bag = []
    this.load(first)
  }
  private names() { const way = WAYS[this.state]; return this.small && way.small ? way.small : way.clips }
  private load(first = false) {
    const names = this.names()
    if (!this.bag.length) {
      this.bag = [...names]
      for (let i = this.bag.length - 1; i > 0; i--) { const j = Math.floor(this.roll() * (i + 1)); [this.bag[i], this.bag[j]] = [this.bag[j]!, this.bag[i]!] }
      const other = this.bag.findIndex(n => n !== this.name)
      if (other > 0) [this.bag[0], this.bag[other]] = [this.bag[other]!, this.bag[0]!]
    }
    const was = this.core(), before = unwound(was)
    this.turns = this.turns.map((v, i) => v - was.rot[i]! + before.rot[i]!)
    this.name = this.bag.shift() ?? ''; this.clip = CLIPS[this.name] ?? null
    // Many faces start at once; they must not all move together.
    this.t = first && this.clip ? this.roll() * this.clip.dur : 0
    this.bridge = first ? null : { from: before, t: 0 }
    this.said = 'neutral'
    for (const [when, face] of this.clip?.faces ?? []) if (when <= this.t) this.said = face
    this.wear()
  }
  private wear() {
    const want = WAYS[this.state].face ?? this.said
    if (want === this.face) return
    this.change = { from: this.eyes(), t: 0 }; this.face = want
  }
  private eyes(): readonly [Eye, Eye] {
    const to = FACES[this.face]
    if (!this.change) return to
    const u = bezier(SOFT, clamp(this.change.t / MORPH)), between = (a: Eye, b: Eye): Eye => ({ turn: a.turn + (b.turn - a.turn) * u, half: a.half + (b.half - a.half) * u, width: a.width + (b.width - a.width) * u, bend: a.bend + (b.bend - a.bend) * u, drop: a.drop + (b.drop - a.drop) * u })
    return [between(this.change.from[0], to[0]), between(this.change.from[1], to[1])]
  }
  private core(): Core {
    const here = at(this.clip, this.t)
    if (!this.bridge) return here
    const to = at(this.clip, 0), u = bezier(SOFT, clamp(this.bridge.t / BRIDGE)), from = this.bridge.from
    return { rot: mix(from.rot, to.rot, u), pos: mix(from.pos, to.pos, u), squash: mix(from.squash, to.squash, u), zoom: from.zoom + (to.zoom - from.zoom) * u }
  }

  /** Time passes. */
  step(seconds: number) {
    const dt = clamp(seconds, 0, 0.1), way = WAYS[this.state]
    this.clock += dt; this.spent += dt
    this.sign += ((way.glyph ? 1 : 0) - this.sign) * (1 - Math.exp(-dt * 12))
    if (this.change && (this.change.t += dt) >= MORPH) this.change = null
    if (this.blinking >= 0 && (this.blinking += dt) >= BLINK) this.blinking = -1
    this.pokes = this.pokes.filter(p => (p.t += dt) < POKE_SECONDS[p.kind])
    // It turns to the pointer wherever that is when it starts to look, and then follows it.
    const pull = 1 - 0.86 ** (dt * 60), [gx, gy, hold] = this.gaze, [x, y] = this.aim ?? [gx, gy], ease = hold < 0.004 ? 1 : pull
    this.gaze = [gx + (x - gx) * ease, gy + (y - gy) * ease, hold + ((this.aim ? 1 : 0) - hold) * pull]
    if (hold < 0.004 || hold > 0.996) this.turns = this.core().rot.map(v => 360 * Math.round(v / 360))
    if (way.next && way.hold !== undefined && this.spent >= way.hold) return this.enter(way.next)
    if (this.bridge) { if ((this.bridge.t += dt) >= BRIDGE) this.bridge = null; return }
    if (!this.clip) return
    const before = this.t
    this.t += dt
    for (const when of this.clip.blinks ?? []) if (when > before && when <= this.t && this.blinking < 0) this.blinking = 0
    for (const [when, face] of this.clip.faces ?? []) if (when > before && when <= this.t) { this.said = face; this.wear() }
    if (this.t < this.clip.dur) return
    this.played += 1
    if (way.next && way.hold === undefined && this.played >= this.names().length) this.enter(way.next)
    else this.load()
  }

  pose(): Pose {
    const core = this.core(), own = 1 - this.gaze[2], rot = core.rot.map((v, i) => this.turns[i]! + (v - this.turns[i]!) * own), pos = core.pos.map(v => v * own), squash = [...core.squash]
    for (const p of this.pokes) {
      const u = p.t / POKE_SECONDS[p.kind]
      if (p.kind === 'spin') rot[1]! += 180 * (1 - Math.cos(Math.PI * u))
      else if (p.kind === 'nod') rot[0]! += 16 * bell(u, 0, 1)
      else { const press = bell(u, 0, 0.18) + bell(u, 0.82, 1), air = bell(u, 0.18, 0.82); pos[1]! += 0.3 * Math.sin(Math.PI * clamp((u - 0.14) / 0.72)); squash[0]! *= 1 + 0.08 * press - 0.04 * air; squash[1]! *= 1 - 0.1 * press + 0.06 * air }
    }
    const u = this.blinking < 0 ? 0 : this.blinking / BLINK, lids = u < 0.45 ? smooth(u / 0.45) : 1 - smooth((u - 0.45) / 0.55)
    return { rot, pos, squash, zoom: core.zoom, foot: this.clip?.foot ?? this.pokes.some(p => p.kind === 'bounce'), lids: this.blinking < 0 ? 0 : lids, eyes: this.eyes(), glyph: WAYS[this.state].glyph ?? (this.sign > 0.01 ? 'dots' : null), sign: this.sign, clock: this.clock, gaze: this.gaze }
  }
}

/** A face that does not move, for those who asked for no motion and before the first frame. */
export function stillPose(mood: Mood): Pose {
  return { ...REST, foot: false, lids: 0, eyes: FACES[mood === 'off' ? 'sleepy' : mood === 'waiting' ? 'confused' : 'neutral'], glyph: null, sign: 0, clock: 0, gaze: [0, 0, 0] }
}

// ---- From a pose to a drawing. The drawing is 40 wide; its middle is at 20, 20. ----

/** Where a shape has its eyes when it rests: both strokes, from top to bottom. */
export type Strokes = readonly [number, number, number, number, number, number, number, number]
export interface Drawing { body: string; fade: number; eyes: readonly [string, string]; widths: readonly [number, number]; /** An eye on the far side of the head is not there. */ seen: readonly [number, number]; dots: readonly { x: number; y: number; r: number; o: number }[] }

const RADIUS = 16.5, REACH = 16, RAD = Math.PI / 180, STROKE = 3.4
const n = (x: number) => Math.round(x * 100) / 100

/** Who looks at the pointer faces the user: both eyes upright, side by side, around the middle. */
function facing(strokes: Strokes, flat: boolean): Strokes {
  const [ax, ay, bx, by, cx, cy, dx, dy] = strokes, half = (Math.hypot(ax - bx, ay - by) + Math.hypot(cx - dx, cy - dy)) / 4, apart = flat ? Math.min(5, Math.hypot(cx + dx - ax - bx, cy + dy - ay - by) / 4) : 4.9
  return [20 - apart, 20 - half, 20 - apart, 20 + half, 20 + apart, 20 - half, 20 + apart, 20 + half]
}

/** `room` is how far the eyes of a shape can go without leaving it. */
export function draw(strokes: Strokes, pose: Pose, flat: boolean, room = 1): Drawing {
  const [gx, gy, hold] = pose.gaze, [ax, ay, bx, by, cx, cy, dx, dy] = hold ? mix(strokes, facing(strokes, flat), hold) as unknown as Strokes : strokes
  // The frame of the face: its middle, half the way between the eyes, and which way is up for an eye.
  const mx = (ax + bx + cx + dx) / 4, my = (ay + by + cy + dy) / 4, sx = ((cx + dx) - (ax + bx)) / 4, sy = ((cy + dy) - (ay + by)) / 4
  const hx = ((ax - bx) + (cx - dx)) / 4, hy = ((ay - by) + (cy - dy)) / 4, length = Math.hypot(hx, hy) || 1, ux = hx / length, uy = hy / length, rx = -uy, ry = ux
  // A ball rolls its eyes to the pointer. On a flat shape they slide, and the shape only turns a little.
  const right = gx * hold * room, up = gy * hold * room, lean = pose.rot[2]!, nod = pose.rot[0]! - up * (flat ? 8 : 22), turn = pose.rot[1]! + right * (flat ? 10 : 32), slideX = flat ? 5 * right : 0, slideY = flat ? 4.4 * up : 0
  const one = (e: Eye, sign: number) => {
    let ex = mx + sign * sx + 5 * Math.sin(turn * RAD) + slideX, ey = my + sign * sy + 4 * Math.sin(nod * RAD) - slideY, depth = Math.cos(turn * RAD) * Math.cos(nod * RAD), narrow = 1, low = 1, thick = 1
    if (!flat) {
      // On a round body each eye sits on a ball. Turning the head carries it across the ball, and behind it.
      const down0 = Math.asin(clamp((ey - 20 - 4 * Math.sin(nod * RAD)) / RADIUS, -1, 1)), side0 = Math.asin(clamp((mx + sign * sx - 20) / (RADIUS * Math.cos(down0)), -1, 1)), down = down0 + nod * RAD, side = side0 + turn * RAD
      ex = 20 + RADIUS * Math.sin(side) * Math.cos(down); ey = 20 + RADIUS * Math.sin(down); depth = Math.cos(side) * Math.cos(down)
      // On a ball the eye near the edge is seen from the side, so it looks thinner.
      thick = 1.28 * clamp(Math.cos(side), 0.4, 1)
      narrow = clamp(Math.abs(Math.cos(side) / Math.cos(side0)), 0.3, 1.15); low = clamp(Math.abs(Math.cos(down) / Math.cos(down0)), 0.3, 1.15)
    }
    ex -= ux * e.drop * length; ey -= uy * e.drop * length
    const a = e.turn * RAD, px = ux * Math.cos(a) + rx * Math.sin(a), py = uy * Math.cos(a) + ry * Math.sin(a), qx = ux * Math.sin(a) - rx * Math.cos(a), qy = uy * Math.sin(a) - ry * Math.cos(a)
    const half = length * e.half * (1 - 0.92 * pose.lids), bend = 2 * length * e.bend * (1 - pose.lids)
    const point = (along: number, across: number) => `${n(ex + (px * along + qx * across) * narrow)} ${n(ey + (py * along + qy * across) * low)}`
    return { path: `M${point(half, 0)}Q${point(0, bend)} ${point(-half, 0)}`, width: n(STROKE * e.width * thick), seen: n(clamp((depth - 0.12) / 0.25)) }
  }
  const first = one(pose.eyes[0], -1), second = one(pose.eyes[1], 1)
  const shrink = 1 - 0.45 * pose.sign, [wide, tall] = pose.squash as [number, number], ground = pose.foot ? 37 : 20
  // A flat shape that turns gets narrower, like a coin, and takes its eyes along.
  const coin = flat ? 0.15 + 0.85 * Math.abs(Math.cos(turn * RAD)) : 1, lid = flat ? 0.15 + 0.85 * Math.abs(Math.cos(nod * RAD)) : 1
  const body = `translate(${n((pose.pos[0]! + 0.03 * right) * REACH + Math.sin(turn * RAD) * 1.2)} ${n(-(pose.pos[1]! + 0.024 * up) * REACH + Math.sin(nod * RAD))}) rotate(${n(lean)} 20 20) translate(20 ${ground}) scale(${n(wide * pose.zoom * shrink * coin)} ${n(tall * pose.zoom * shrink * lid)}) translate(-20 ${-ground})`
  const dots = pose.glyph === 'dots' && pose.sign > 0.01 ? [0, 1, 2].map(i => {
    // A wave runs through the three dots: each rises, grows and darkens in turn.
    const phase = (pose.clock / 1.4 + 0.12) % 1, away = Math.abs(phase - i / 3), near = Math.exp(-(Math.min(away, 1 - away) ** 2) / 0.045)
    return { x: n(20 + (i - 1) * 15 * pose.sign), y: n(20 - 1.8 * near), r: n(5.3 * (0.84 + 0.22 * near) * pose.sign), o: n((0.5 + 0.5 * near) * pose.sign) }
  }) : []
  return { body, fade: n(1 - pose.sign), eyes: [first.path, second.path], widths: [first.width, second.width], seen: [first.seen, second.seen], dots }
}
