/** Can this computer run the app on its own? Changes nothing. `node scripts/check-host.mjs` */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readdirSync, statfsSync } from 'node:fs'
import { homedir, totalmem } from 'node:os'
import { join } from 'node:path'

const run = (...c) => { const r = spawnSync(c[0], c.slice(1), { encoding: 'utf8', timeout: 20_000 }); return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() } }
const found = []; const say = (ok, what, help = '') => { found.push(ok); console.log(`${ok ? 'ok     ' : 'MISSING'} ${what}${ok || !help ? '' : `\n          ${help}`}`) }

say(Number(process.versions.node.split('.')[0]) >= 22, `Node ${process.versions.node}`, 'Install Node 22 or later.')
const hermes = process.env.WORKFORCE_HERMES_BIN ?? join(homedir(), '.local/bin/hermes')
say(existsSync(hermes), `Hermes at ${hermes}`, 'Install Hermes, or set WORKFORCE_HERMES_BIN.')
if (existsSync(hermes)) say(run(hermes, 'gateway', 'status').ok, 'Hermes runs in the background', 'hermes gateway install && hermes gateway start')
say(run('bwrap', '--unshare-all', '--ro-bind', '/usr', '/usr', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64', '/usr/bin/true').ok, 'A sandbox can be made without root (bubblewrap)', 'sudo apt install bubblewrap. If it is installed, the system forbids user namespaces: see docs/VPS.md.')
say(run('systemd-run', '--user', '--scope', '--quiet', '-p', 'MemoryMax=100M', '/usr/bin/true').ok, 'Memory limits for one program', 'Log in as the user itself (not through su), and run: sudo loginctl enable-linger $USER')
try { say(execFileSync('loginctl', ['show-user', String(process.getuid()), '--property=Linger', '--value'], { encoding: 'utf8' }).trim() === 'yes', 'Services go on after you log out', 'sudo loginctl enable-linger $USER') } catch { say(false, 'Services go on after you log out', 'sudo loginctl enable-linger $USER') }
const shells = join(homedir(), '.cache/ms-playwright'), engine = process.env.WORKFORCE_BROWSER
say(engine === 'off' || (engine ? existsSync(engine) : existsSync(shells) && readdirSync(shells).some(f => f.startsWith('chromium_headless_shell'))), 'A browser for the agents', 'npx playwright install --with-deps chromium-headless-shell')
const gb = totalmem() / 2 ** 30; say(gb >= 3.7, `${gb.toFixed(1)} GB of memory`, 'At least 4 GB; 8 GB for three agents with browsers at once.')
const disk = statfsSync(homedir()); say(disk.bavail * disk.bsize > 10 * 2 ** 30, 'At least 10 GB of free disk')
process.exitCode = found.every(Boolean) ? 0 : 1
