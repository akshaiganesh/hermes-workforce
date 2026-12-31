/** Runs before the commands that open the database. On an older Node its library crashes the process with no explanation. */
import { readFileSync } from 'node:fs'

const { engines } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const needed = parseInt(engines.node.replace(/^\D+/, ''), 10)
const running = process.versions.node

if (parseInt(running, 10) < needed) {
  console.error(`
  Hermes Workforce needs Node ${needed} or later. This terminal uses Node ${running}.

  In the project folder, run:
    nvm install

  That installs Node ${needed} if needed and switches this terminal to it. Then run your command again.
`)
  process.exit(1)
}
