import { expect, test } from 'vitest'
import { bezier, BLINK, BRIDGE, draw, FACES, Mascot, stillPose, type Strokes } from '../../src/parts/motion.ts'

const STEP = 1 / 60, EYES: Strokes = [20.3, 11.1, 23.3, 15.9, 28.9, 7.4, 31.3, 11.6]
/** Lets time pass and reports what was seen on the way. */
function watch(m: Mascot, seconds: number) {
  const seen = { clips: new Set<string>(), states: new Set<string>(), blinks: 0, maxTurn: 0, maxJump: 0, dots: false }
  let lids = 0, last = m.pose()
  for (let t = 0; t < seconds; t += STEP) {
    m.step(STEP)
    const p = m.pose()
    seen.clips.add(m.playing); seen.states.add(m.now); seen.dots ||= p.sign > 0.9
    if (p.lids > 0.9 && lids <= 0.9) seen.blinks += 1
    seen.maxTurn = Math.max(seen.maxTurn, Math.abs(p.rot[1]!))
    // A full turn may be taken out between two clips; anything else is a jump.
    seen.maxJump = Math.max(seen.maxJump, ...p.rot.map((v, i) => { const d = Math.abs(v - last.rot[i]!) % 360; return Math.min(d, 360 - d) }), ...p.pos.map((v, i) => Math.abs(v - last.pos[i]!) * 100))
    lids = p.lids; last = p
  }
  return seen
}

test('an easing starts at nought, ends at one and is straight when asked', () => {
  expect([bezier([0.42, 0, 0.58, 1], 0), bezier([0.42, 0, 0.58, 1], 1)]).toEqual([0, 1])
  expect(bezier([0.42, 0, 0.58, 1], 0.5)).toBeCloseTo(0.5, 3); expect(bezier([0, 0, 1, 1], 0.3)).toBeCloseTo(0.3, 3); expect(bezier([0.4, 0, 0.2, 1], 0.5)).toBeGreaterThan(0.7)
})
test('the same agent always moves the same way, and two agents do not', () => {
  const a = new Mascot(7), b = new Mascot(7), c = new Mascot(8), path: number[][] = [[], [], []]
  for (let i = 0; i < 600; i++) for (const [k, m] of [a, b, c].entries()) { m.step(STEP); path[k]!.push(m.pose().rot[1]!) }
  expect(a.pose()).toEqual(b.pose()); expect(path[0]).toEqual(path[1]); expect(path[0]).not.toEqual(path[2])
})
test('an idle face blinks, looks around and never jumps', () => {
  const seen = watch(new Mascot(3), 60)
  expect([...seen.clips].sort()).toEqual(['calm', 'glance', 'turn']); expect(seen.blinks).toBeGreaterThan(10); expect(seen.maxTurn).toBeGreaterThan(300); expect(seen.maxJump).toBeLessThan(25); expect(seen.dots).toBe(false)
})
test('a small face only breathes and blinks', () => {
  const seen = watch(new Mascot(3, true), 30)
  expect([...seen.clips]).toEqual(['calm']); expect(seen.maxTurn).toBeLessThan(10)
})
test('a clip is not played twice in a row while there are others', () => {
  const m = new Mascot(5, false, 'working'), order: string[] = []
  for (let t = 0; t < 120; t += STEP) { m.step(STEP); if (order.at(-1) !== m.playing) order.push(m.playing) }
  expect(new Set(order).size).toBe(5); expect(order.length).toBeGreaterThan(15)
})
test('work that ends is celebrated once, then it rests', () => {
  const m = new Mascot(9, false, 'working')
  watch(m, 3); m.set('idle'); expect(m.now).toBe('done')
  const party = watch(m, 1.2); expect(m.pose().eyes).toEqual(FACES.happy); expect(party.maxTurn).toBeGreaterThan(200)
  m.set('idle'); expect(m.now).toBe('done')
  watch(m, 2); expect(m.now).toBe('idle'); watch(m, 1); expect(m.pose().eyes).not.toEqual(FACES.happy)
})
test('thinking shows three dots, and the face comes back with the answer', () => {
  const m = new Mascot(2, false, 'thinking')
  expect(watch(m, 1).dots).toBe(true); expect(draw(EYES, m.pose(), false).dots).toHaveLength(3); expect(draw(EYES, m.pose(), false).fade).toBeLessThan(0.05)
  m.set('writing'); watch(m, 1); expect(m.pose().sign).toBeLessThan(0.05); expect(draw(EYES, m.pose(), false).dots).toHaveLength(0)
})
test('waiting for an answer is puzzled first and drowsy after two minutes', () => {
  const m = new Mascot(4, false, 'waiting'), early = watch(m, 20)
  expect(early.clips.has('puzzled')).toBe(true); expect(m.now).toBe('waiting')
  watch(m, 101); expect(m.now).toBe('drowsy'); m.set('waiting'); expect(m.now).toBe('drowsy'); watch(m, 1); expect(m.pose().eyes).toEqual(FACES.sleepy)
})
test('a face that is off sleeps: it cannot be poked and does not look at the pointer', () => {
  const off = new Mascot(1, false, 'off'); off.poke('spin'); off.look([1, 1]); watch(off, 2)
  expect(off.pose().rot).toEqual([0, 0, 0]); expect(off.pose().eyes).toEqual(FACES.sleepy); expect(off.pose().gaze[2]).toBe(0)
})
test('a poke is short and leaves nothing behind', () => {
  const m = new Mascot(6, true), pokes = ['spin', 'bounce', 'nod'] as const, peak = [0, 0, 0]
  for (const [i, kind] of pokes.entries()) {
    m.poke(kind)
    for (let t = 0; t < 1; t += STEP) { m.step(STEP); const p = m.pose(); peak[i] = Math.max(peak[i]!, i === 0 ? p.rot[1]! : i === 1 ? p.pos[1]! : p.rot[0]!) }
  }
  expect(peak[0]).toBeGreaterThan(350); expect(peak[1]).toBeGreaterThan(0.25); expect(peak[2]).toBeGreaterThan(14)
  expect(Math.abs(m.pose().rot[1]! % 360)).toBeLessThan(10); expect(m.pose().squash.map(v => Math.round(v * 100))).toEqual([100, 100])
})
/** The middle between both eyes, and how far each leans. */
function eyesOf(m: Mascot, flat: boolean) {
  const lines = draw(EYES, m.pose(), flat).eyes.map(d => d.match(/-?[\d.]+/g)!.map(Number))
  return { x: (lines[0]![2]! + lines[1]![2]!) / 2, y: (lines[0]![3]! + lines[1]![3]!) / 2, lean: Math.max(...lines.map(l => Math.abs(l[0]! - l[4]!))) }
}
test('the eyes go to the pointer on every side, upright, and come back when it leaves', () => {
  for (const flat of [false, true]) {
    const looking = (x: number, y: number) => { const m = new Mascot(6, true); m.look([x, y]); watch(m, 1); return eyesOf(m, flat) }, [right, left, up, down, ahead] = [looking(1, 0), looking(-1, 0), looking(0, 1), looking(0, -1), looking(0, 0)]
    expect(right!.x - left!.x).toBeGreaterThan(11); expect(down!.y - up!.y).toBeGreaterThan(9); expect(Math.abs(ahead!.x - 20)).toBeLessThan(0.5); expect(Math.abs(ahead!.y - 20)).toBeLessThan(0.5); expect(ahead!.lean).toBeLessThan(0.2)
  }
  const m = new Mascot(6, true); m.look([1, 1]); watch(m, 1); m.look(null); watch(m, 1.5); expect(m.pose().gaze[2]).toBeLessThan(0.01); expect(eyesOf(m, false).lean).toBeGreaterThan(2)
})
test('the eyes reach a moving pointer within a third of a second and never jump, whatever the face was doing', () => {
  const m = new Mascot(6, true); m.look([-1, 0]); watch(m, 1); m.look([1, 0]); watch(m, 0.33); expect(m.pose().gaze[0]).toBeGreaterThan(0.85)
  for (const mood of ['idle', 'working', 'writing'] as const) for (let seed = 1; seed < 6; seed++) {
    const busy = new Mascot(seed, false, mood)
    for (let i = 0; i < 12; i++) { busy.look(i % 2 ? null : [Math.sin(i), Math.cos(i)]); expect(watch(busy, 0.7).maxJump, `${mood} ${seed} ${i}`).toBeLessThan(40) }
  }
})
test('it asks to be drawn often only while something happens', () => {
  const off = new Mascot(1, false, 'off'); watch(off, 1); expect(off.pace).toBe(0)
  const small = new Mascot(3, true), paces = new Set<number>(); for (let t = 0; t < 8; t += STEP) { small.step(STEP); paces.add(small.pace) }
  expect([...paces].sort()).toEqual([1, 2]); small.poke('nod'); expect(small.pace).toBe(2)
  const watching = new Mascot(3, true); watching.look([1, 0]); expect(watching.pace).toBe(3); watch(watching, 2); expect(watching.pace).toBeLessThan(3)
  expect(new Mascot(3, false, 'working').pace).toBe(2); expect(new Mascot(3, false, 'thinking').pace).toBe(2)
})
test('a blink and a change of clip take as long as written down', () => { expect([BLINK, BRIDGE]).toEqual([0.26, 0.35]) })
test('a resting face is drawn where its shape has its eyes, and eyes behind the head are not drawn', () => {
  const rest = draw(EYES, stillPose('idle'), false)
  expect(rest.eyes[0]).toMatch(/^M20\.4\d* 11\.\d+Q21\.8 13\.5 23\.\d+ 15\.\d+$/); expect(rest.seen).toEqual([1, 1]); expect(rest.fade).toBe(1)
  expect(draw(EYES, { ...stillPose('idle'), rot: [0, 180, 0] }, false).seen).toEqual([0, 0]); expect(draw(EYES, { ...stillPose('idle'), rot: [0, 180, 0] }, true).seen).toEqual([0, 0])
  // On a ball the eye that leads the turn goes out of sight first.
  expect(draw(EYES, { ...stillPose('idle'), rot: [0, 40, 0] }, false).seen).toEqual([1, 0])
  // A flat shape turns like a coin: half way round it is a sliver.
  expect(draw(EYES, { ...stillPose('idle'), rot: [0, 90, 0] }, true).body).toContain('scale(0.15 1)')
  expect(draw(EYES, stillPose('off'), false).eyes[0]).not.toEqual(rest.eyes[0])
})
