/** Words from sound and sound from words, by the voice services Hermes is set up for. Nothing is kept here. */
import { AppError } from './errors.ts'
import type { HermesConnection } from './hermes/connection.ts'

const SOUND = /^(audio\/[a-z0-9.+-]+|video\/webm)(;\s*codecs=[\w.," ]+)?$/i, LONGEST = 4000, WAIT_MS = 90_000
/** Signs that mean something on paper only. */
const spoken = (text: string) => text.replace(/```[\s\S]*?```/g, ' ').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, ' ').replace(/[*_`#>|~]+/g, '').replace(/[ \t]+/g, ' ').trim().slice(0, LONGEST)

export class Voice {
  constructor(private readonly hermes: HermesConnection) {}
  async transcribe(sound: Buffer, type: string): Promise<string> {
    if (!SOUND.test(type)) throw new AppError('invalid_request', 400, 'That is not a sound recording.')
    if (!sound.length) return ''
    const mime = type.split(';')[0]!.toLowerCase()
    return String((await this.hermes.http<any>('POST', '/api/audio/transcribe', { data_url: `data:${mime};base64,${sound.toString('base64')}`, mime_type: mime }, undefined, WAIT_MS)).transcript ?? '')
  }
  async speak(text: string): Promise<string> {
    const words = spoken(text); if (!words) throw new AppError('invalid_request', 400, 'There is nothing to read aloud in this message.')
    const sound = (await this.hermes.http<any>('POST', '/api/audio/speak', { text: words }, undefined, WAIT_MS)).data_url
    if (typeof sound !== 'string' || !/^data:audio\//.test(sound)) throw new AppError('hermes_error', 502, 'Hermes gave no sound back.')
    return sound
  }
}
