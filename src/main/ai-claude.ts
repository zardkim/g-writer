// Claude에 요청한다. 제공자에 매인 코드는 이 파일에만 둔다
import Anthropic from '@anthropic-ai/sdk'
import { MODELS, type AiErrorKind, type AiModel, type Suggestion } from '../shared/ai.ts'
import { t } from '../shared/i18n.ts'

export type Message = { role: 'user' | 'assistant'; content: string }
export type Request = { model: AiModel; system: string; messages: Message[]; signal: AbortSignal; onText: (all: string) => void }
export type Reply = { text: string; end: 'done' | 'cut' | 'refused'; tokens: number; usd: number }

export class AiError extends Error {
  readonly kind: AiErrorKind
  constructor(kind: AiErrorKind, message: string) {
    super(message)
    this.kind = kind
  }
}
function explain(e: unknown): unknown {
  if (e instanceof Anthropic.APIUserAbortError || e instanceof AiError) return e
  if (e instanceof Anthropic.APIConnectionError) return new AiError('offline', t('AI 서버에 연결하지 못했습니다. 인터넷 연결을 확인하세요'))
  if (!(e instanceof Anthropic.APIError)) return new AiError('offline', t('답을 받다가 연결이 끊겼습니다')) // 스트림 도중의 네트워크 오류
  if (e.status === 401) return new AiError('key', t('API 키가 맞지 않습니다. AI 설정을 확인하세요'))
  if (e.status === 402 || /credit balance/i.test(e.message)) return new AiError('credit', t('API 크레딧이 부족합니다. Claude Console에서 충전하세요'))
  if (e.status === 403) return new AiError('key', t('이 API 키로는 쓸 수 없는 기능입니다. Claude Console에서 권한을 확인하세요'))
  if (e.status === 429 || (e.status ?? 0) >= 500 || ['overloaded_error', 'api_error', 'rate_limit_error'].includes(e.type ?? '')) return new AiError('busy', t('AI 서버에 요청이 몰려 있습니다. 잠시 뒤 다시 시도하세요'))
  if (e.status === 413 || /too long/i.test(e.message)) return new AiError('other', t('보낼 내용이 너무 깁니다. 새 대화를 시작하거나 일부만 선택하세요'))
  return new AiError('other', t('AI가 요청을 처리하지 못했습니다 ({0})', e.status ?? e.type ?? '?'))
}

type Usage = Pick<Anthropic.Beta.BetaUsage, 'input_tokens' | 'output_tokens' | 'cache_creation_input_tokens' | 'cache_read_input_tokens'>
export function price(model: AiModel, u: Usage): { tokens: number; usd: number } {
  const p = MODELS[model]
  const [write, read] = [u.cache_creation_input_tokens ?? 0, u.cache_read_input_tokens ?? 0]
  const input = u.input_tokens + write + read
  const more = model === 'claude-haiku-5-5' && input > 100_000 ? 5 : 1 // 긴 입력은 다섯 배다
  return { tokens: input + u.output_tokens, usd: (more * (u.input_tokens * p.input + write * p.write + read * p.read + u.output_tokens * p.output)) / 1e6 }
}
const SUGGESTION = {
  type: 'object', additionalProperties: false, required: ['titles', 'excerpt', 'tags', 'metaTitle', 'metaDescription'],
  properties: { titles: { type: 'array', items: { type: 'string' } }, excerpt: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, metaTitle: { type: 'string' }, metaDescription: { type: 'string' } },
}

export class Claude {
  #c: Anthropic
  constructor(apiKey: string, fetch: typeof globalThis.fetch, baseURL = 'https://api.anthropic.com') {
    // 키와 주소를 직접 주면 SDK가 이 컴퓨터의 환경 변수를 보지 않는다
    this.#c = new Anthropic({ apiKey, baseURL, fetch })
  }
  /** 키를 확인한다. 비용이 들지 않는다 */
  async check(): Promise<void> {
    try {
      await this.#c.models.list({ limit: 1 })
    } catch (e) {
      throw explain(e)
    }
  }
  #params(model: AiModel, system: string, messages: Message[]) {
    return {
      model, system, messages, max_tokens: 32_000,
      output_config: { effort: 'medium' as const },
      cache_control: { type: 'ephemeral' as const },
      // 안전 검사에서 거절되면 서버가 다른 모델로 다시 시도한다. Haiku에는 이 기능이 없다
      ...(model === 'claude-haiku-5-5' ? {} : { betas: ['server-side-fallback-2026-07-01' as const], fallbacks: 'default' as const }),
    }
  }
  async chat(r: Request): Promise<Reply> {
    try {
      const s = this.#c.beta.messages.stream(this.#params(r.model, r.system, r.messages), { signal: r.signal })
      let text = ''
      s.on('text', (d) => { text += d; r.onText(text) })
      const m = await s.finalMessage()
      return { text, end: m.stop_reason === 'refusal' ? 'refused' : m.stop_reason === 'end_turn' || m.stop_reason === 'stop_sequence' ? 'done' : 'cut', ...price(r.model, m.usage) }
    } catch (e) {
      throw explain(e)
    }
  }
  /** 제목, 요약문, 태그를 정해진 형식으로 받는다 */
  async suggest(model: AiModel, system: string, content: string, signal: AbortSignal): Promise<Suggestion> {
    try {
      const p = this.#params(model, system, [{ role: 'user', content }])
      const m = await this.#c.beta.messages.stream({ ...p, output_config: { ...p.output_config, format: { type: 'json_schema', schema: SUGGESTION } } }, { signal }).finalMessage()
      if (m.stop_reason === 'refusal') throw new AiError('other', t('AI가 이 요청에는 답하지 않았습니다'))
      const s = m.stop_reason === 'end_turn' ? parseSuggestion(m.content.map((b) => (b.type === 'text' ? b.text : '')).join('')) : undefined
      if (!s) throw new AiError('other', t('AI의 답이 형식에 맞지 않습니다. 다시 시도하세요'))
      return { ...s, usd: price(model, m.usage).usd }
    } catch (e) {
      throw explain(e)
    }
  }
}
export function parseSuggestion(json: string): Omit<Suggestion, 'usd'> | undefined {
  try {
    const x = JSON.parse(json) as Suggestion
    const text = (v: unknown, max: number) => { if (typeof v !== 'string') throw new Error(); return v.replace(/\s+/g, ' ').trim().slice(0, max) }
    const many = (v: unknown, n: number, max: number) => { if (!Array.isArray(v)) throw new Error(); return [...new Set(v.map((s) => text(s, max)).filter(Boolean))].slice(0, n) }
    return { titles: many(x.titles, 5, 255), excerpt: text(x.excerpt, 300), tags: many(x.tags, 8, 100), metaTitle: text(x.metaTitle, 300), metaDescription: text(x.metaDescription, 500) }
  } catch {
    return
  }
}
