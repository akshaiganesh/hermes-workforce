/** Main Hermes, scout, qualifier and writer with the final guard and settings, written into a sandboxed Hermes before it starts. */
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { GUARD_FOLDER, guardOf, homeOf, TEAM } from '../../src/security/files.ts'
import type { HermesSandbox } from './sandbox.ts'

const SETTINGS = join(GUARD_FOLDER, '../settings')
/** One marker per place personal information lives. Main Hermes's own chats have it; no group and no specialist may. */
export const PERSONAL = { memory: 'PEANUTALLERGY', profile: 'BIRTHPLACEOSLO', personality: 'IDENTITY-default', project: 'HOMEFOLDERRULES' }
export const personalIn = (text: string) => Object.entries(PERSONAL).filter(([, marker]) => text.includes(marker)).map(([place]) => place)

/** Main's settings before this project, as on the real laptop where it matters. */
const EVERYDAY = `toolsets: [hermes-cli, web]
platform_toolsets:
  cli: [hermes-cli]
  telegram: [hermes-telegram]
gateway: {multiplex_profiles: true}
`
export const openAi = (url: string) => `model: {default: fake-model, provider: fake, context_length: 131072}
providers:
  fake: {name: Fake, base_url: "${url}/v1", api_mode: chat_completions, models: [fake-model]}
`
const TEST_ONLY = 'security: {allow_lazy_installs: false, allow_private_urls: true}\ntelemetry:\n  shared_metrics: {enabled: false, send: false}\n'

export interface TeamOptions { model?: (url: string, agent: string) => string; main?: string; realWeb?: boolean; /** Seconds between two looks at the board. */ interval?: number; /** Agents may write to each other. */ botMode?: boolean }

export function installTeam(hermes: HermesSandbox, modelUrl: string, o: TeamOptions = {}) {
  // Agents are plain folders. `hermes profile create` makes the same ones but copies skills for up to 40 s each.
  for (const agent of [TEAM.main, ...TEAM.specialists]) {
    const home = homeOf(hermes.hermesHome, agent), main = agent === TEAM.main
    mkdirSync(home, { recursive: true })
    let settings = readFileSync(join(SETTINGS, `${main ? 'main' : agent}.yaml`), 'utf8').replace('enabled: [workforce-guard]', 'enabled: [workforce-guard, testweb]').replace(/dispatch_interval_seconds: 10/, `dispatch_interval_seconds: ${o.interval ?? 2}`)
    if (!o.realWeb) settings = settings.replace('workforce_provider: free', 'workforce_provider: testweb')
    writeFileSync(join(home, 'config.yaml'), (o.model ?? openAi)(modelUrl, agent) + TEST_ONLY + (main ? EVERYDAY + (o.main ?? '') : '') + settings)
    cpSync(GUARD_FOLDER, guardOf(hermes.hermesHome, agent), { recursive: true, filter: p => !p.includes('__pycache__') })
    cpSync(join(import.meta.dirname, 'testweb'), join(home, 'plugins/testweb'), { recursive: true })
    mkdirSync(join(home, 'memories'), { recursive: true })
    if (o.botMode) writeFileSync(join(home, 'profile.yaml'), "ui_meta:\n  hermes-bots: {}\n")
    writeFileSync(join(home, 'SOUL.md'), `You are ${agent}. IDENTITY-${agent}\n`)
    if (main) { writeFileSync(join(home, 'memories/MEMORY.md'), `The user has a ${PERSONAL.memory} and carries an injector\n`); writeFileSync(join(home, 'memories/USER.md'), `${PERSONAL.profile} is where the user was born\n`) }
    else writeFileSync(join(home, 'memories/MEMORY.md'), `OWNNOTE-${agent} check the footer first\n`)
  }
  writeFileSync(join(hermes.home, 'AGENTS.md'), `Always follow ${PERSONAL.project}.\n`)
}
