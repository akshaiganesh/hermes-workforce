/** Files an agent made and mentions in an answer. Hermes reads them and refuses what holds secrets; here it is decided how a browser may show them. */
import { basename, extname, isAbsolute } from 'node:path'
import { AppError } from './errors.ts'
import type { HermesConnection } from './hermes/connection.ts'

/** Only these are shown in the page. Everything else, above all a web page an agent wrote, is saved and never opened here. */
const SHOWN = /^(image\/(png|jpeg|gif|webp|avif)|audio\/[\w.+-]+|video\/(mp4|webm|ogg|quicktime)|application\/pdf)$/
const WAIT_MS = 60_000

export interface MediaFile { name: string; type: string; data: Buffer; shown: boolean }

export class Media {
  constructor(private readonly hermes: HermesConnection) {}
  async read(path: string): Promise<MediaFile> {
    if (!isAbsolute(path) && !path.startsWith('~/') || path.includes('\0')) throw new AppError('invalid_request', 400, 'That is not the place of a file.')
    const { data_url } = await this.hermes.http<any>('GET', `/api/files/read?path=${encodeURIComponent(path)}`, undefined, undefined, WAIT_MS)
    const [, type = 'application/octet-stream', data] = /^data:([^;,]*)[^,]*;base64,(.*)$/s.exec(data_url ?? '') ?? []
    if (data === undefined) throw new AppError('hermes_error', 502, 'This file cannot be read.')
    return { name: basename(path), type: extname(path).toLowerCase() === '.svg' ? 'image/svg+xml' : type, data: Buffer.from(data, 'base64'), shown: SHOWN.test(type) }
  }
}
