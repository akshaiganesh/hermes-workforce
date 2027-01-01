/** Which browser actions wait for the user. Plain functions: no browser, no network.
 *  Ordinary browsing never asks: opening pages, following links, menus, searching, scrolling, filling in a field.
 *  Asked before: sending a message, submitting a form, signing in, paying, deleting and other steps that someone outside notices. */
export interface Field { name: string; type: string; value: string; secret: boolean }
/** What the page reader found out about one thing on a page. The names come from the website, so they may lie: see `carries`. */
export interface Thing {
  tag: string; role: string; name: string; type: string; href: string; /** A place to write a search, as far as the page says. */ search: boolean
  secret: boolean; editable: boolean; submits: boolean; form: { search: boolean; password: boolean; payment: boolean; to: string; method: string; fields: Field[] } | null
}
export type Kind = 'send' | 'form' | 'login' | 'pay' | 'delete' | 'other'
export interface Risk { kind: Kind; /** For the user, in plain words. */ what: string }

const WORDS: [Kind, RegExp][] = [
  ['pay', /\b(pay|purchase|buy( it)? now|place (your |the )?order|order now|complete (order|purchase|booking)|checkout|check out|donate|transfer|withdraw|top ?up|bid|book now|reserve|start (free )?trial|upgrade (now|plan))\b/i],
  ['delete', /\b(delete|remove|erase|discard|destroy|deactivate|close account|cancel (my |the |your )?(order|subscription|booking|plan|account|membership)|unsubscribe|revoke|reset|empty (trash|bin))\b/i],
  ['send', /\b(send|post|publish|tweet|reply|comment|share|message|invite|forward|submit|apply( now)?|contact|request (a )?(demo|quote|call)|call|upload|rsvp|review|rate|vote|like|follow|connect|endorse|report)\b/i],
  ['login', /\b(sign ?in|log ?in|sign ?up|register|create (an |my )?account|continue with|join( now)?|log ?out|sign ?out|verify)\b/i],
  ['other', /\b(confirm|authori[sz]e|allow|approve|grant|i agree|agree|accept|save( changes)?|subscribe|install|download)\b/i],
]
/** Names that hold such a word and are ordinary. The whole name has to fit: "Send messages" is not "Messages". */
const ORDINARY = new RegExp(`^(?:${[
  String.raw`(?:yes,? )?(?:i )?(?:accept|allow|agree(?: to)?|reject|decline|confirm|save)(?: (?:all|our|the|only|my|necessary|essential|optional|selected|use of|and))* (?:cookies?|cookie (?:settings|choices|preferences))(?: and (?:close|continue))?`,
  '(?:accept|allow|reject|decline) all', '(?:clear|reset|remove)(?: all)?(?: the)? (?:filters?|search|zoom|selection)', 'share options',
  String.raw`(?:(?:show|view|see|read|all|latest|more) )*(?:comments|replies|reviews|messages|reports|posts|likes|votes|contacts|followers|following|downloads|calls)`,
  String.raw`(?:(?:show|view|see|read|all|latest|more) )*\d[\d,.km]* (?:comments?|replies|reply|reviews?|messages?|reports?|posts?|likes?|votes?|followers?|downloads?|calls?)`,
  String.raw`(?:comments?|replies|reviews?|messages?|reports?|posts?|likes?|votes?) ?\(?\d[\d,.km]*\)?`,
].join('|')})$`, 'i')
const SAYS: Record<Kind, string> = { send: 'Send or post something', form: 'Submit a form', login: 'Sign in or change an account', pay: 'Pay or order', delete: 'Delete or cancel something', other: 'Confirm something' }

const spoken = (name: string): Kind | null => ORDINARY.test(name.trim()) ? null : WORDS.find(([, words]) => words.test(name))?.[0] ?? null
const risk = (kind: Kind, t: Thing): Risk => ({ kind, what: `${SAYS[kind]}: “${(t.name || 'a button without a name').slice(0, 80)}”` })
const isLink = (t: Thing) => t.tag === 'a' && /^https?:/.test(t.href) && t.role !== 'button'

/** `unsent`: the bot wrote something on this page, outside a search field, that has not left it yet. */
export function clickRisk(t: Thing, unsent: boolean): Risk | null {
  const said = spoken(t.name)
  if (isLink(t)) { // following a link only opens a page, unless the address itself does something
    const does = /[/?&=_-](delete|remove|unsubscribe|logout|log-out|signout|sign-out|cancel|confirm|approve|checkout\/complete)\b/i.test(t.href)
    return does || said === 'delete' ? risk('delete', t) : null
  }
  if (t.editable || t.tag === 'select' || ['checkbox', 'radio', 'option', 'tab'].includes(t.role)) return null
  if (t.submits && t.form && !(t.form.search && !said)) return risk(t.form.payment ? 'pay' : t.form.password ? 'login' : said ?? 'form', t)
  if (said) return risk(said, t)
  return unsent && !(t.form?.search) ? risk('form', t) : null // a button that says nothing, next to text the bot wrote
}
export const enterRisk = (t: Thing): Risk | null => t.search ? null : risk(t.form?.payment ? 'pay' : t.form?.password ? 'login' : 'send', { ...t, name: `Enter in ${t.name || 'a field'}` })

/** Ways in which a page may pack the same text before it sends it. */
const forms = (text: string) => { const json = JSON.stringify(text).slice(1, -1), url = encodeURIComponent(text); return [text, json, url, url.replace(/%20/g, '+'), Buffer.from(text).toString('base64').replace(/=+$/, '').slice(0, -2)] }
/** Does this request carry something the bot wrote? One short word would match by chance, so that is left to the click itself. */
export const carries = (sent: string, written: string[]) => written.some(w => w.trim().length >= 4 && forms(w.trim()).some(f => f.length >= 4 && sent.includes(f)))

export interface Sending { method: string; url: string; body: string | undefined; hasBody: boolean; /** A whole page is being sent, as with an ordinary form. */ page: boolean }
/** The second lock, for what no button admitted: does this request wait? */
export function requestRisk(r: Sending, written: string[], searched: string[]): Risk | null {
  const host = (() => { try { return new URL(r.url).host } catch { return 'an unknown address' } })(), reads = r.method === 'GET' || r.method === 'HEAD'
  if (['DELETE', 'PUT', 'PATCH'].includes(r.method)) return { kind: r.method === 'DELETE' ? 'delete' : 'other', what: `Change something on ${host}` }
  if (carries(`${r.url}\n${r.body ?? ''}`, written)) return { kind: 'send', what: `Send what was typed to ${host}` }
  if (reads) return null
  if (written.length && r.hasBody && r.body === undefined) return { kind: 'send', what: `Send something that cannot be read to ${host}` }
  return r.page && !carries(r.body ?? '', searched) ? { kind: 'form', what: `Submit a form to ${host}` } : null
}
