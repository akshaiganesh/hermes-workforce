/** Files that an agent hands over in its answer, written as `MEDIA:/place/of/the/file`. */
export interface Made { path: string; name: string; kind: 'picture' | 'sound' | 'film' | 'document' }
const KINDS: [RegExp, Made['kind']][] = [[/\.(png|jpe?g|gif|webp|avif)$/i, 'picture'], [/\.(mp3|ogg|opus|wav|m4a|flac)$/i, 'sound'], [/\.(mp4|webm|mov)$/i, 'film']]
/** In quotes, or up to an ending such as `.pdf`: a name can hold spaces. */
const MARK = /(?:\[\[audio_as_voice\]\]\s*)?[`*]*MEDIA:\s*(?:"([^"\n]+)"|'([^'\n]+)'|((?:~?\/)[^\n`*]*?\.[A-Za-z0-9]{1,8})(?=[\s`*).,;]|$)|((?:~?\/)[^\s`*]+))[`*]*/g

export const fileOf = (path: string): Made => ({ path, name: path.split('/').at(-1)!, kind: KINDS.find(([like]) => like.test(path))?.[1] ?? 'document' })
export function madeIn(text: string): { text: string; files: Made[] } {
  const files: Made[] = []
  const rest = text.replace(MARK, (_, a?: string, b?: string, c?: string, d?: string) => {
    const path = (a ?? b ?? c ?? d)!.trim()
    if (!files.some(f => f.path === path)) files.push(fileOf(path))
    return ''
  })
  return { text: files.length ? rest.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim() : text, files }
}
/** While it is being written, the beginning of such a mark is not for reading. */
export const withoutOpenMark = (text: string) => text.replace(/[`*]*MEDIA:[^\n]*$/, '')
