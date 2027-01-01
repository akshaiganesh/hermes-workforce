/** The only way from a bot's browser to the internet: a proxy on a socket file. It looks up each name itself and connects to exactly the
 *  address it checked, so a website cannot send a browser to this computer, the home network or a cloud provider's own addresses. */
import { lookup } from 'node:dns/promises'
import { chmodSync, rmSync } from 'node:fs'
import { createServer, request, type IncomingMessage, type Server } from 'node:http'
import { BlockList, connect, isIP, type Socket } from 'node:net'

const PORTS = new Set([80, 443])
const CONNECT_MS = 15_000, MAX_OPEN = 128

const inner = new BlockList()
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) inner.addSubnet(net, bits, 'ipv4')
/** Public IPv6 is 2000::/3. Inside it, the ranges that wrap an IPv4 address or are not real hosts. */
const world = new BlockList(); world.addSubnet('2000::', 3, 'ipv6')
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) inner.addSubnet(net, bits, 'ipv6')

/** Is this an address on the public internet? */
export const isPublic = (ip: string) => isIP(ip) === 4 ? !inner.check(ip, 'ipv4') : isIP(ip) === 6 && world.check(ip, 'ipv6') && !inner.check(ip, 'ipv6')

export interface EgressOptions { /** Tests only: "host:port" → the local port that answers for it. */ stands?: Record<string, number>; onRefused?: (host: string) => void }

export class Egress {
  private readonly server: Server
  private readonly sockets = new Set<Socket>()
  constructor(private readonly path: string, private readonly o: EgressOptions = {}) {
    this.server = createServer((req, res) => {
      void this.target(req.url ?? '').then(({ ip, port, url }) => {
        const headers: NodeJS.Dict<string | string[]> = { ...req.headers, host: url.host }; delete headers['proxy-connection']; delete headers['proxy-authorization']
        const out = request({ host: ip, port, method: req.method, path: url.pathname + url.search, headers, timeout: CONNECT_MS }, answer => { res.writeHead(answer.statusCode ?? 502, answer.headers); answer.pipe(res) })
        out.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end() }); out.on('timeout', () => out.destroy())
        res.on('close', () => out.destroy()); req.pipe(out)
      }).catch(() => res.destroy()) // no answer at all: an error page would look like a website
    })
    this.server.on('connect', (req: IncomingMessage, client: Socket, head: Buffer) => {
      client.on('error', () => client.destroy())
      void this.target(`https://${req.url}`).then(({ ip, port }) => {
        const out = connect({ host: ip, port, timeout: CONNECT_MS })
        out.on('connect', () => { out.setTimeout(0); client.write('HTTP/1.1 200 OK\r\n\r\n'); out.write(head); out.pipe(client); client.pipe(out) })
        out.on('error', () => client.destroy()); out.on('timeout', () => out.destroy()); out.on('close', () => client.destroy()); client.on('close', () => out.destroy())
      }).catch(() => client.destroy())
    })
    this.server.on('connection', s => { if (this.sockets.size >= MAX_OPEN) return s.destroy(); this.sockets.add(s); s.on('close', () => this.sockets.delete(s)) })
  }

  private async target(address: string): Promise<{ ip: string; port: number; url: URL }> {
    const url = new URL(address), host = url.hostname.replace(/^\[|\]$/g, ''), port = Number(url.port || (url.protocol === 'http:' ? 80 : 443))
    const stand = this.o.stands?.[`${host}:${port}`]
    if (stand) return { ip: '127.0.0.1', port: stand, url }
    try {
      if (!PORTS.has(port)) throw new Error('port')
      const found = isIP(host) ? [{ address: host }] : await lookup(host, { all: true })
      if (!found.length || !found.every(a => isPublic(a.address))) throw new Error('address') // one inner address among them is a trick, not a website
      return { ip: found[0]!.address, port, url }
    } catch (error) { this.o.onRefused?.(host); throw error }
  }

  async open(): Promise<void> { rmSync(this.path, { force: true }); await new Promise<void>((done, fail) => this.server.once('error', fail).listen(this.path, done)); chmodSync(this.path, 0o600) }
  close() { this.server.close(); for (const s of this.sockets) s.destroy() }
}
