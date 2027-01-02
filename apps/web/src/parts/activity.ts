/** What an agent does, in words for everyone. The names and inputs of tools stay behind "Details". */
import type { ToolCall } from '@workforce/protocol'
import type { IconName } from '../ui/Icon.tsx'

export interface Doing { now: string; done: string; icon: IconName }
const text = (value: unknown) => typeof value === 'string' ? value.trim() : ''
const short = (words: string, limit = 60) => words.length > limit ? `${words.slice(0, limit).trimEnd()}…` : words
const site = (value: unknown) => { const first = Array.isArray(value) ? value[0] : value; try { return new URL(text(first)).hostname.replace(/^www\./, '') } catch { return '' } }
const fileName = (value: unknown) => text(value).split('/').at(-1) ?? ''
const about = (start: string, what: string) => what ? `${start} ${what}` : start
const title = (name: string) => name.replace(/[-_]+/g, ' ').replace(/(^| )[a-z]/g, c => c.toUpperCase()).trim()

type Words = (a: Record<string, unknown>, t: ToolCall) => Doing
const words = (now: string, done: string, icon: IconName): Words => () => ({ now, done, icon })
/** In an ordinary chat the main Bot reaches the others with Hermes's own command, because Hermes offers `message_agent` only in the chat named "Bot Chat". */
const inTerminal: Words = a => {
  const command = text(a.command), asked = [...new Set([...command.matchAll(/\bhermes\s+(?:-p|--profile)[\s=]+["']?([\w-]+)["']?\s+chat\b/g)].map(m => title(m[1]!)))].join(', ')
  if (asked) return { now: `Talking to ${asked}`, done: `Talked to ${asked}`, icon: 'agents' }
  if (/\bhermes\s+(?:-p|--profile)[\s=]+["']?\$\{?\w+\}?["']?\s+chat\b/.test(command)) return { now: 'Talking to your team', done: 'Talked to your team', icon: 'agents' } // one after the other, in a loop
  if (/\bhermes\s+profile\s+list\b/.test(command)) return { now: 'Checking who is on the team', done: 'Checked who is on the team', icon: 'agents' }
  return { now: 'Working on your computer', done: 'Worked on your computer', icon: 'tool' }
}
const WORDS: Record<string, Words> = {
  web_search: a => ({ now: about('Searching the web', text(a.query) && `for “${short(text(a.query))}”`), done: about('Searched the web', text(a.query) && `for “${short(text(a.query))}”`), icon: 'search' }),
  web_extract: a => ({ now: `Reading ${site(a.urls ?? a.url) || 'a page'}`, done: `Read ${site(a.urls ?? a.url) || 'a page'}`, icon: 'globe' }),
  terminal: inTerminal, process_manage: words('Working on your computer', 'Worked on your computer', 'tool'), execute_code: words('Working it out', 'Worked it out', 'gauge'),
  read_file: a => ({ now: about('Reading', fileName(a.path) || 'a file'), done: about('Read', fileName(a.path) || 'a file'), icon: 'file' }),
  write_file: a => ({ now: about('Writing', fileName(a.path) || 'a file'), done: about('Wrote', fileName(a.path) || 'a file'), icon: 'pen' }), patch: a => ({ now: about('Editing', fileName(a.path) || 'a file'), done: about('Edited', fileName(a.path) || 'a file'), icon: 'pen' }),
  search_files: words('Looking through your files', 'Looked through your files', 'search'),
  vision_analyze: words('Looking at the picture', 'Looked at the picture', 'eye'), image_generate: words('Making a picture', 'Made a picture', 'picture'), text_to_speech: words('Recording a voice message', 'Recorded a voice message', 'wave'),
  memory: words('Remembering this', 'Updated what it remembers', 'memory'), session_search: words('Looking through earlier chats', 'Looked through earlier chats', 'chat'), todo_list: words('Planning the steps', 'Planned the steps', 'tasks'), todo: words('Planning the steps', 'Planned the steps', 'tasks'),
  manage_connections: words('Checking your connected services', 'Checked your connected services', 'apps'), clarify: words('Asking you', 'Asked you a question', 'help'), delegate_task: words('Working with a helper', 'Worked with a helper', 'agents'), message_agent: a => ({ now: about('Talking to', title(text(a.target)) || 'another Bot'), done: about('Talked to', title(text(a.target)) || 'another Bot'), icon: 'agents' }),
  cronjob: words('Setting up your schedule', 'Updated your schedule', 'calendar'), computer_use: words('Using your computer', 'Used your computer', 'bot'), mobile_device: words('Using your phone', 'Used your phone', 'bot'),
}
/** In this order: the first that fits. */
const KINDS: [RegExp, Words][] = [
  [/^browser/, a => ({ now: about('Browsing', site(a.url) || 'the web'), done: about('Browsed', site(a.url) || 'the web'), icon: 'globe' })],
  [/^skill/, words('Looking up how to do this', 'Looked up how to do this', 'book')], [/^kanban/, words('Organising the work', 'Organised the work', 'tasks')], [/^workforce|knowledge/, words('Checking what the team knows', 'Checked what the team knows', 'memory')],
  [/memor/, words('Remembering this', 'Updated what it remembers', 'memory')], [/search/, words('Searching', 'Searched', 'search')],
]
/** A connected app: `GMAIL_SEND_EMAIL`, `mcp_notion_search` or `connector__gmail__send`. */
const service = (name: string) => /^mcp_+([a-z0-9-]+)_/i.exec(name)?.[1] ?? /^connectors?_+([a-z0-9]+)_/i.exec(name)?.[1] ?? /^([A-Z][A-Z0-9]+)_[A-Z]/.exec(name)?.[1]?.toLowerCase()

export function doingOf(tool: ToolCall): Doing {
  const args = (typeof tool.args === 'object' && tool.args !== null ? tool.args : {}) as Record<string, unknown>, known = Object.hasOwn(WORDS, tool.name) ? WORDS[tool.name] : KINDS.find(([like]) => like.test(tool.name))?.[1]
  if (known) return known(args, tool)
  const app = service(tool.name)
  return app ? { now: `Checking ${title(app)}`, done: `Used ${title(app)}`, icon: 'apps' } : { now: 'Working on your request', done: 'Worked on your request', icon: 'tool' }
}

/** One line for everything that was done: the one step, or the kinds of steps, each once. */
export function summaryOf(tools: ToolCall[]): string {
  const all = tools.map(t => doingOf(t).done)
  if (all.length === 1) return all[0]!
  const kinds = [...new Set(all.map(d => d.replace(/ for “.*$/, '').replace(/^Read .+\..+$/, 'read a few pages')))], shown = kinds.slice(0, 2).map((k, i) => i ? k.replace(/^[A-Z]/, c => c.toLowerCase()) : k.replace(/^[a-z]/, c => c.toUpperCase()))
  return kinds.length > 2 ? `${shown.join(', ')} and more` : shown.join(' and ')
}

/** Why there is no answer, for people. What the machine said stays readable under it. */
export function problemOf(reason: string, model: string): { text: string; other: boolean } {
  if (/request too large|tokens per minute/i.test(reason)) return { text: `Your plan for ${model} only allows short requests, and this one is longer. Choose another model.`, other: true }
  if (/\b402\b|credit|balance|quota|insufficient|billing|payment|spend.?limit/i.test(reason)) return { text: `${model} has no credit left. Choose another model to go on.`, other: true }
  if (/\b(429|529|503)\b|rate.?limit|overloaded|too many requests|capacity/i.test(reason)) return { text: `${model} is very busy right now. Try again in a moment or choose another model.`, other: true }
  if (/\b(401|403)\b|unauthori[sz]ed|authentication|api.?key|forbidden|expired token/i.test(reason)) return { text: `${model} did not accept the sign-in. Choose another model for now.`, other: true }
  if (/model.*(not found|does not exist|unsupported|not available)|\b404\b/i.test(reason)) return { text: `${model} is not available any more. Choose another model.`, other: true }
  if (/context.*(length|window)|too long|maximum.*tokens/i.test(reason)) return { text: `This chat is too long for ${model}. Start a new chat or choose another model.`, other: true }
  if (/timed? ?out|ECONN|ENOTFOUND|network|connection|unreachable/i.test(reason)) return { text: `${model} could not be reached. Check your internet connection and try again.`, other: true }
  return { text: 'Something went wrong, so there is no answer.', other: false }
}
