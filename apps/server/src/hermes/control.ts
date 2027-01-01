/** Hermes's own control socket, for the one thing its network connection cannot do: look for new agents now instead of within half a minute. */
import { connect } from 'node:net'
import { join } from 'node:path'

/** The agents Hermes serves after looking, or null when it gave no usable answer. */
export function lookForAgents(home: string, ms = 8000): Promise<string[] | null> {
  return new Promise(resolve => {
    let text = ''; const socket = connect(join(home, 'gateway.sock')), timer = setTimeout(() => end(null), ms)
    const end = (names: string[] | null) => { clearTimeout(timer); socket.destroy(); resolve(names) }
    socket.on('error', () => end(null)).on('close', () => end(null)).on('connect', () => socket.write(JSON.stringify({ verb: 'rescan-profiles', id: 1, protocol: 1 }) + '\n'))
    socket.on('data', data => {
      text += data; if (!text.includes('\n')) { if (text.length > 1_000_000) end(null); return }
      try { const names = JSON.parse(text.split('\n')[0]!)?.result?.served_profiles; end(Array.isArray(names) ? names.map(String) : null) } catch { end(null) }
    })
  })
}

/** False when Hermes does not say so in time. It still finds the agent by itself then. */
export async function untilServed(home: string, agent: string, ms = 20_000, pause = 500): Promise<boolean> {
  for (const end = Date.now() + ms; ;) {
    const names = await lookForAgents(home); if (names?.includes(agent)) return true
    if (!names || Date.now() > end) return false
    await new Promise(r => setTimeout(r, pause))
  }
}
