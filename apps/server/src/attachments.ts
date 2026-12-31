/** Checks an upload before it is handed to Hermes: known type, real content, sane size, safe name. */
import { randomUUID } from 'node:crypto'
import type { Attachment } from '@workforce/protocol'
import type { Conversations } from './conversations.ts'
import type { Db } from './db.ts'
import { AppError } from './errors.ts'

export const MAX_FILE_BYTES = 15 * 1024 * 1024

const starts = (...bytes: number[]) => (d: Buffer) => bytes.every((b, i) => d[i] === b)
const isText = (d: Buffer) => { try { new TextDecoder('utf-8', { fatal: true }).decode(d); return !d.includes(0) } catch { return false } }

const TYPES: Record<string, { mime: string; image?: true; check: (d: Buffer) => boolean }> = {
  png: { mime: 'image/png', image: true, check: starts(0x89, 0x50, 0x4e, 0x47) },
  jpg: { mime: 'image/jpeg', image: true, check: starts(0xff, 0xd8, 0xff) },
  jpeg: { mime: 'image/jpeg', image: true, check: starts(0xff, 0xd8, 0xff) },
  gif: { mime: 'image/gif', image: true, check: starts(0x47, 0x49, 0x46, 0x38) },
  webp: { mime: 'image/webp', image: true, check: d => d.toString('latin1', 0, 4) === 'RIFF' && d.toString('latin1', 8, 12) === 'WEBP' },
  pdf: { mime: 'application/pdf', check: starts(0x25, 0x50, 0x44, 0x46) },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', check: starts(0x50, 0x4b) },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', check: starts(0x50, 0x4b) },
  txt: { mime: 'text/plain', check: isText }, log: { mime: 'text/plain', check: isText }, md: { mime: 'text/markdown', check: isText },
  csv: { mime: 'text/csv', check: isText }, json: { mime: 'application/json', check: isText },
}

export function checkFile(rawName: string, data: Buffer): { name: string; kind: 'image' | 'file'; mime: string } {
  if (!data.length) throw new AppError('empty_file', 400, 'That file is empty.')
  if (data.length > MAX_FILE_BYTES) throw new AppError('file_too_large', 413, 'Files can be up to 15 MB.')
  const name = rawName.split(/[\\/]/).at(-1)!.replace(/[^\p{L}\p{N}._-]+/gu, '_').replace(/^[._]+/, '').slice(-100)
  const type = TYPES[/\.(\w+)$/.exec(name)?.[1]?.toLowerCase() ?? '']
  if (!type?.check(data)) throw new AppError('unsupported_file', 415, `Supported files: ${Object.keys(TYPES).join(', ')}.`)
  return { name, kind: type.image ? 'image' : 'file', mime: type.mime }
}

/** Hands uploads to Hermes and remembers where it put them. The browser only ever sees our id, never a path. */
export class Attachments {
  constructor(private readonly db: Db, private readonly conversations: Conversations) {}

  async add(agentId: string, conversationId: string, rawName: string, data: Buffer): Promise<Attachment> {
    const file = checkFile(rawName, data)
    const base64 = data.toString('base64')
    const ref = file.kind === 'image'
      ? (await this.conversations.attach<{ path: string }>(agentId, conversationId, 'image.attach_bytes', { filename: file.name, content_base64: base64 })).path
      : (await this.conversations.attach<{ ref_text: string }>(agentId, conversationId, 'file.attach', { name: file.name, data_url: `data:${file.mime};base64,${base64}` })).ref_text
    const id = randomUUID()
    this.db.prepare('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, agentId, conversationId, file.kind, file.name, file.mime, data.length, ref, Date.now())
    return { id, ...file, size: data.length }
  }

  /** What to send with a message: image paths, and the text that points an agent at each file. */
  resolve(conversationId: string, ids: string[]): { images: { path: string; mime: string }[]; fileRefs: string[] } {
    const rows = ids.map(id => {
      const row = this.db.prepare('SELECT kind, mime, ref FROM attachments WHERE id = ? AND conversation_id = ?').get(id, conversationId) as { kind: string; mime: string; ref: string } | undefined
      if (!row) throw new AppError('attachment_not_found', 404, 'That attachment was not uploaded to this conversation.')
      return row
    })
    return { images: rows.filter(r => r.kind === 'image').map(r => ({ path: r.ref, mime: r.mime })), fileRefs: rows.filter(r => r.kind === 'file').map(r => r.ref) }
  }
}
