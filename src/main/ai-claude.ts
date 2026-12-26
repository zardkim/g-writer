// Claude에 요청한다
import Anthropic from '@anthropic-ai/sdk'
import { modelsOf } from '../shared/ai.ts'
import { t } from '../shared/i18n.ts'
import { AiError, badKey, busy, cutOff, failed, noRight, price, SUGGESTION, tooLong, type Ai, type Fetch, type Reply, type Request } from './ai-model.ts'

function explain(e: unknown): unknown {
  if (e instanceof Anthropic.APIUserAbortError || e instanceof AiError) return e
  if (e instanceof Anthropic.APIConnectionError) return new AiError('offline', t('AI 서버에 연결하지 못했습니다. 인터넷 연결을 확인하세요'))
  if (!(e instanceof Anthropic.APIError)) return cutOff() // 스트림 도중의 네트워크 오류
  if (e.status === 401) return badKey()
  if (e.status === 402 || /credit balance/i.test(e.message)) return new AiError('credit', t('API 크레딧이 부족합니다. 충전한 뒤에 다시 시도하세요'))
  if (e.status === 403) return noRight()
  if (e.status === 429 || (e.status ?? 0) >= 500 || ['overloaded_error', 'api_error', 'rate_limit_error'].includes(e.type ?? '')) return busy()
  if (e.status === 413 || /too long/i.test(e.message)) return tooLong()
  return failed(e.status ?? e.type ?? '?')
}

export class Claude implements Ai {
  #c: Anthropic
  constructor(apiKey: string, fetch: Fetch, baseURL = 'https://api.anthropic.com') {
    // 키와 주소를 직접 주면 SDK가 이 컴퓨터의 환경 변수를 보지 않는다
    this.#c = new Anthropic({ apiKey, baseURL, fetch })
  }
  async models() {
    try {
      await this.#c.models.list({ limit: 1 })
      return modelsOf('claude')
    } catch (e) {
      throw explain(e)
    }
  }
  async chat(r: Request): Promise<Reply> {
    try {
      const s = this.#c.beta.messages.stream({
        model: r.model, system: r.system, messages: r.messages, max_tokens: 32_000,
        output_config: { effort: 'medium', ...(r.json ? { format: { type: 'json_schema' as const, schema: SUGGESTION } } : {}) },
        cache_control: { type: 'ephemeral' },
        // 안전 검사에서 거절되면 서버가 다른 모델로 다시 시도한다. Haiku에는 이 기능이 없다
        ...(r.model === 'claude-haiku-5-5' ? {} : { betas: ['server-side-fallback-2026-07-01' as const], fallbacks: 'default' as const }),
      }, { signal: r.signal })
      let text = ''
      s.on('text', (d) => { text += d; r.onText?.(text) })
      const { stop_reason: end, usage: u } = await s.finalMessage()
      return { text, end: end === 'refusal' ? 'refused' : end === 'end_turn' || end === 'stop_sequence' ? 'done' : 'cut', ...price(r.model, { input: u.input_tokens, write: u.cache_creation_input_tokens ?? 0, read: u.cache_read_input_tokens ?? 0, output: u.output_tokens }) }
    } catch (e) {
      throw explain(e)
    }
  }
}
