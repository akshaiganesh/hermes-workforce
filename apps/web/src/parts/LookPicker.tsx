/** Choosing a face: a shape and a colour. */
import { COLOURS, Figure, isPinned, SHAPES, type Colour, type Look } from './Avatar.tsx'
import css from './Look.module.css'

const named = (shape: string) => shape[0]!.toUpperCase() + shape.slice(1)
export const LookPicker = ({ look, small, onChange }: { look: Look; /** In the small window beside a face. */ small?: boolean; onChange: (look: Look) => void }) => (
  <div className={small ? css.small : css.picker}>
    <div role="group" aria-label="Shape" className={css.shapes}>{SHAPES.map(shape => <button key={shape} type="button" aria-label={named(shape)} aria-pressed={shape === look.shape} onClick={() => onChange({ ...look, shape })}><Figure look={{ ...look, shape }} size={36} /></button>)}</div>
    <div role="group" aria-label="Colour" className={css.colours} data-off={isPinned(look.shape) || undefined}>{(Object.keys(COLOURS) as Colour[]).map(colour => <button key={colour} type="button" disabled={isPinned(look.shape)} aria-label={COLOURS[colour]} aria-pressed={colour === look.colour} style={{ color: `var(--bot-${colour})` }} onClick={() => onChange({ ...look, colour })}><i /></button>)}</div>
  </div>
)
/** A face for somebody new. */
export function anyLook(): Look {
  const shapes = SHAPES.filter(s => !isPinned(s)), colours = Object.keys(COLOURS) as Colour[], one = <T,>(of: T[]) => of[Math.floor(Math.random() * of.length)]!
  return { shape: one(shapes), colour: one(colours) }
}
