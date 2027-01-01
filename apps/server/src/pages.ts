/** Gives out the built web app, so that one program is enough on a server. On the laptop Vite does this while the app is being made. */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative } from 'node:path'
import type { FastifyInstance } from 'fastify'
import { AppError } from './errors.ts'

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.webp': 'image/webp', '.jpg': 'image/jpeg' }
const RULES = "default-src 'self'; img-src 'self' data: blob:; media-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"

export function servePages(app: FastifyInstance, dir: string) {
  if (!existsSync(join(dir, 'index.html'))) throw new Error(`WORKFORCE_WEB_DIR has no index.html: ${dir}. Run: npm run build:web`)
  // Read once: only what was there at the start can ever be asked for, whatever an address says.
  const files = new Map(readdirSync(dir, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => { const path = join(f.parentPath, f.name); return [`/${relative(dir, path)}`, path] }))
  const page = readFileSync(join(dir, 'index.html'))
  app.get('/*', { config: { open: true }, schema: { hide: true } }, async (request, reply) => {
    const path = decodeURIComponent(request.url.split('?')[0]!), file = path === '/index.html' ? undefined : files.get(path)
    if (path.startsWith('/api') || !file && extname(path) && path.startsWith('/assets/')) throw new AppError('not_found', 404, 'There is nothing at this address.')
    reply.headers({ 'content-security-policy': RULES, 'permissions-policy': 'camera=(), geolocation=(), microphone=(self)', 'x-frame-options': 'DENY' })
    if (!file) return reply.type(TYPES['.html']!).send(page) // the app itself knows its addresses
    if (path.startsWith('/assets/')) reply.header('cache-control', 'public, max-age=31536000, immutable') // their names change with their content
    return reply.type(TYPES[extname(file)] ?? 'application/octet-stream').header('content-length', statSync(file).size).send(readFileSync(file))
  })
}
