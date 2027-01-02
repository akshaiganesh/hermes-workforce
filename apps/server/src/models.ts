/** The models Hermes is set up for, and which one a chat uses. Only what Hermes itself lists can be chosen, and a choice counts for one chat: the usual model is never changed here. */
import type { ChatModel, Models as List, ModelSwitch } from '@workforce/protocol'
import type { Conversations } from './conversations.ts'
import { AppError } from './errors.ts'
import type { HermesConnection } from './hermes/connection.ts'
import { modelName } from './translate.ts'

/** These hear, speak, draw, sort or guard. None of them can hold a conversation. */
const NOT_FOR_CHAT = /whisper|orpheus|prompt-guard|safeguard|embed|rerank|moderation|deepgram|aura-|nova-\d|(^|[-/])(tts|stt|asr|ocr|image|video|audio|transcribe|realtime|dall-e|flux|imagen|veo|sora)([-.\d]|$)/i
/** What a provider says when nothing is paid for. */
const UNPAID = /\b402\b|insufficient.?balance|requires.?payment|no credit/i, UNPAID_MS = 3_600_000
const FRESH_MS = 60_000, WAIT_MS = 60_000
/** Their free plans take less text at once than an assistant needs. Hermes then empties the chat and starts anew, so the user should know before. */
const SHORT = new Set(['groq'])
const PROVIDERS: Record<string, string> = { nous: 'Nous', 'ollama-launch': 'Ollama' }
/** Hermes names a provider somebody added by its address. */
const providerName = (p: any) => PROVIDERS[p.slug] ?? (/^custom:/.test(p.slug) ? (/localhost|127\.0\.0\.1/.test(p.slug) ? 'This computer' : String(p.name).replace(/^(api|www)\./i, '').replace(/\.(ai|com|io|dev|net)$/i, '').replace(/^./, c => c.toUpperCase())) : String(p.name ?? p.slug))

export class Models {
  private readonly kept = new Map<string, { at: number; list: Promise<List> }>()
  private readonly unpaid = new Map<string, number>()
  constructor(private readonly hermes: HermesConnection, private readonly conversations: Conversations) {
    hermes.on('state', () => this.kept.clear())
    conversations.on('event', ({ model }, e) => {
      if (e.kind !== 'turn.finished' || !model) return
      if (e.outcome === 'failed' && UNPAID.test(e.text)) this.unpaid.set(model.provider, Date.now())
      else if (e.outcome === 'completed') this.unpaid.delete(model.provider)
    })
  }

  async list(agentId: string, again = false): Promise<List> {
    const { usual, providers } = await this.known(agentId, again)
    return { usual, providers: providers.map(p => ({ ...p, noCredit: Date.now() - (this.unpaid.get(p.id) ?? 0) < UNPAID_MS })).sort((a, b) => Number(a.noCredit) - Number(b.noCredit)) }
  }
  private known(agentId: string, again: boolean): Promise<List> {
    const before = this.kept.get(agentId)
    if (before && !again && Date.now() - before.at < FRESH_MS) return before.list
    const list = this.ask(agentId, again); this.kept.set(agentId, { at: Date.now(), list })
    list.catch(() => this.kept.delete(agentId))
    return list
  }
  private async ask(agentId: string, refresh: boolean): Promise<List> {
    const { model, provider, providers = [] } = await this.hermes.request<any>('model.options', { profile: agentId, explicit_only: true, ...(refresh ? { refresh } : {}) }, WAIT_MS)
    return {
      usual: model ? { id: model, name: modelName(model), provider: provider ?? '' } : null,
      providers: providers.filter((p: any) => p.authenticated !== false).map((p: any) => {
        const closed = new Set<string>(p.unavailable_models ?? [])
        return { id: p.slug, name: providerName(p), current: !!p.is_current, noCredit: false, models: (p.models ?? []).filter((m: string) => !NOT_FOR_CHAT.test(m)).map((m: string) => ({ id: m, name: modelName(m), available: !closed.has(m) })) }
      }).filter((p: any) => p.models.length).sort((a: any, b: any) => Number(b.current) - Number(a.current)),
    }
  }

  /** Refuses what Hermes did not list, so that nothing unknown reaches its command line. */
  async require(agentId: string, { id, provider }: { id: string; provider: string }): Promise<ChatModel> {
    const from = (await this.list(agentId)).providers.find(p => p.id === provider), found = from?.models.find(m => m.id === id)
    if (!found || /\s/.test(id + provider)) throw new AppError('model_not_found', 404, 'That model is not set up. Choose another one.')
    if (!found.available) throw new AppError('model_unavailable', 409, `${found.name} is not included in the ${from!.name} plan. Choose another model.`)
    return { id, name: found.name, provider }
  }

  async use(agentId: string, conversationId: string, choice: { id: string; provider: string }, confirmed: boolean): Promise<ModelSwitch> {
    const model = await this.require(agentId, choice)
    if (SHORT.has(model.provider) && !confirmed) return { model, confirm: `${model.name} takes only short requests on a free plan. If this chat is too long for it, the chat is emptied and starts anew.`, later: false }
    return this.conversations.useModel(agentId, conversationId, model, confirmed)
  }
}
