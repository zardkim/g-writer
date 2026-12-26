// OpenAI의 API와, 같은 형식을 쓰는 서버(Gemini, Ollama, LM Studio 등)에 요청한다
import { modelsOf, type ModelInfo } from '../shared/ai.ts'
import { t } from '../shared/i18n.ts'
import { AiError, badKey, busy, cutOff, failed, noRight, price, SUGGESTION, tooLong, type Ai, type Fetch, type Reply, type Request } from './ai-model.ts'

type By = 'chatgpt' | 'openai' | 'gemini' | 'local'
/** force: 가지고 있는 토큰이 거절되어 새로 받아야 한다 */
export type Token = (force?: boolean) => Promise<string>
export const OPENAI = 'https://api.openai.com/v1'
export const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/openai'

/** 서버가 알린 오류를 사용자에게 할 말로 바꾼다. 서버의 글에는 보낸 내용이 들어 있을 수 있어 보이지 않는다 */
export function explain(by: By, status: number, body: unknown): AiError {
  const x = (Array.isArray(body) ? body[0] : body) as { error?: unknown; code?: unknown; message?: unknown; detail?: unknown } | undefined
  const e = (x?.error && typeof x.error === 'object' ? x.error : typeof x?.error === 'string' ? { message: x.error } : x ?? {}) as { code?: unknown; type?: unknown; message?: unknown }
  const code = `${typeof e.code === 'string' ? e.code : ''} ${typeof e.type === 'string' ? e.type : ''}`
  const message = typeof e.message === 'string' ? e.message : ''
  if (by === 'chatgpt') {
    if (code.includes('usage_limit_exceeded')) return new AiError('credit', t('ChatGPT 구독의 사용 한도에 닿았습니다. ChatGPT의 사용량 설정에서 한도를 확인하세요'))
    if (code.includes('user_not_eligible')) return new AiError('other', t('이 ChatGPT 요금제나 워크스페이스에서는 구독을 쓸 수 없습니다. Plus나 Pro인지 확인하거나 API 키로 연결하세요'))
    if (status === 401) return new AiError('key', t('ChatGPT 로그인이 끝났습니다. AI 설정에서 다시 로그인하세요'))
    if (status === 403) return new AiError('other', t('ChatGPT가 이 요청을 허용하지 않았습니다. API 키로 연결해 보세요'))
  }
  if (status === 401 || (status === 400 && /api key/i.test(message))) return badKey()
  if (status === 402 || /insufficient_quota|credit_balance|billing|spend_limit|usage_limit/.test(code)) return new AiError('credit', t('API 크레딧이 부족합니다. 충전한 뒤에 다시 시도하세요'))
  if (status === 403) return noRight()
  if (status === 404) return new AiError('other', t('고른 모델을 찾을 수 없습니다. AI 설정에서 다른 모델을 고르세요'))
  if (status === 413 || code.includes('context_length') || /context (length|window|size)|too (long|large|many tokens)|exceeds the .*context/i.test(message)) return tooLong()
  if (status === 429 && by === 'gemini') return new AiError('busy', t('Gemini의 사용 한도를 넘었습니다. 잠시 뒤 다시 시도하세요. 계속되면 Google AI Studio에서 결제를 켜세요'))
  if (status === 429 || status >= 500 || /rate_limit|server_error|overloaded/.test(code)) return busy()
  return failed(status || code.trim() || '?')
}

/** 서버가 보내는 이벤트(SSE)를 하나씩 읽는다 */
export async function* events(r: Response): AsyncGenerator<unknown> {
  let rest = ''
  const read = r.body!.pipeThrough(new TextDecoderStream() as ReadableWritablePair<string, Uint8Array<ArrayBuffer>>)
  for await (const s of read as unknown as AsyncIterable<string>) {
    const all = (rest + s).split(/\r?\n/)
    rest = all.pop()! // 이벤트마다 data가 한 줄이다
    for (const line of all) {
      const data = /^data: ?(.*)$/.exec(line)?.[1]
      if (data === '[DONE]') return
      if (data) yield JSON.parse(data)
    }
  }
}

abstract class Server implements Ai {
  readonly by: By
  #token: Token
  #fetch: Fetch
  #base: string
  constructor(by: By, token: Token, fetch: Fetch, base: string) {
    this.by = by
    this.#token = token
    this.#fetch = fetch
    this.#base = base
  }
  async #ask(path: string, body: object | undefined, signal: AbortSignal | undefined, force: boolean): Promise<Response> {
    const token = await this.#token(force)
    return this.#fetch(this.#base + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', // 글을 다른 주소로 넘기지 않는다
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}), ...(signal ? { signal } : {}),
    }).catch(() => {
      throw new AiError('offline', this.by === 'local' ? t('로컬 AI 서버에 연결하지 못했습니다. Ollama나 LM Studio의 서버가 켜져 있는지, 주소가 맞는지 확인하세요') : t('AI 서버에 연결하지 못했습니다. 인터넷 연결을 확인하세요'))
    })
  }
  protected async ask(path: string, body?: object, signal?: AbortSignal): Promise<Response> {
    let r = await this.#ask(path, body, signal, false)
    if (r.status === 401 && this.by === 'chatgpt') r = await this.#ask(path, body, signal, true)
    if (!r.ok) throw explain(this.by, r.status, await r.json().catch(() => undefined))
    return r
  }
  async models(): Promise<ModelInfo[]> {
    const x = (await (await this.ask('/models', undefined, AbortSignal.timeout(20_000))).json().catch(() => undefined)) as { data?: { id?: unknown }[]; models?: { slug?: unknown; display_name?: unknown; visibility?: unknown }[] } | undefined
    if (this.by === 'openai' || this.by === 'gemini') return modelsOf(this.by)
    const list = this.by === 'chatgpt'
      ? x?.models?.filter((m) => m.visibility === 'list').map((m) => ({ id: m.slug, name: m.display_name }))
      : x?.data?.map((m) => ({ id: m.id, name: m.id })).filter((m) => !/embed/i.test(String(m.id))) // 글을 쓰지 못하는 모델
    if (!Array.isArray(list)) throw new AiError('other', t('이 주소는 AI 서버가 아닙니다. 주소를 확인하세요'))
    const good = list.filter((m): m is ModelInfo => typeof m.id === 'string' && !!m.id && typeof m.name === 'string')
    // Ollama의 클라우드 모델은 글을 밖으로 보낸다. 저절로 고르지 않도록 뒤에 두고 표시한다
    const cloud = (m: ModelInfo) => this.by === 'local' && /[:-]cloud$/.test(m.id)
    return [...good.filter((m) => !cloud(m)), ...good.filter(cloud).map((m) => ({ ...m, name: t('{0} (클라우드)', m.name) }))]
  }
  abstract chat(r: Request): Promise<Reply>
  /** 스트림을 읽다가 끊기면 알기 쉬운 오류로 바꾼다 */
  protected async read(r: Response, each: (x: any) => void): Promise<void> {
    try {
      for await (const x of events(r)) each(x)
    } catch (e) {
      throw e instanceof AiError ? e : cutOff()
    }
  }
}

/** OpenAI의 Responses API. API 키와 ChatGPT 구독이 함께 쓴다 */
export class OpenAi extends Server {
  constructor(by: 'chatgpt' | 'openai', token: Token, fetch: Fetch, base = OPENAI) {
    super(by, token, fetch, base)
  }
  async chat(r: Request): Promise<Reply> {
    // 구독으로는 store: false와 stream: true만 되고, 답의 길이 같은 항목은 넣을 수 없다
    const res = await this.ask('/responses', {
      model: r.model, instructions: r.system, input: r.messages, store: false, stream: true,
      ...(r.json ? { text: { format: { type: 'json_schema', name: 'post_details', strict: true, schema: SUGGESTION } } } : {}),
    }, r.signal)
    let text = ''
    let refused = false
    let end: Reply['end'] | undefined
    let u: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number } } = {}
    await this.read(res, (x) => {
      if (x.type === 'response.output_text.delta') r.onText?.((text += x.delta))
      else if (x.type === 'response.refusal.delta') refused = true
      else if (x.type === 'response.failed') throw explain(this.by, 0, x.response)
      else if (x.type === 'error') throw explain(this.by, 0, x)
      else if (x.type === 'response.completed' || x.type === 'response.incomplete') {
        u = x.response?.usage ?? {}
        end = refused || x.response?.incomplete_details?.reason === 'content_filter' ? 'refused' : x.type === 'response.completed' ? 'done' : 'cut'
      }
    })
    if (!end) throw cutOff()
    const [read, write] = [u.input_tokens_details?.cached_tokens ?? 0, u.input_tokens_details?.cache_write_tokens ?? 0]
    const [input, output] = [Math.max(0, (u.input_tokens ?? 0) - read - write), u.output_tokens ?? 0]
    return { text, end, ...(this.by === 'chatgpt' ? { tokens: input + read + write + output } : price(r.model, { input, read, write, output })) }
  }
}

/** 여러 서버가 따라 만든 Chat Completions API */
export class Compatible extends Server {
  constructor(by: 'gemini' | 'local', key: string, fetch: Fetch, base = GEMINI) {
    super(by, async () => key, fetch, base)
  }
  async chat(r: Request): Promise<Reply> {
    const res = await this.ask('/chat/completions', {
      model: r.model, messages: [{ role: 'system', content: r.system }, ...r.messages], stream: true, stream_options: { include_usage: true },
      ...(r.json ? { response_format: { type: 'json_schema', json_schema: { name: 'post_details', strict: true, schema: SUGGESTION } } } : {}),
    }, r.signal)
    let all = ''
    let text = ''
    let reason = ''
    let u: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } } = {}
    await this.read(res, (x) => {
      const one = Array.isArray(x) ? x[0] : x
      if (one.error) throw explain(this.by, Number(one.error.code) || 0, one)
      const c = one.choices?.[0]
      if (typeof c?.delta?.content === 'string' && c.delta.content) {
        all += c.delta.content
        // 생각한 내용을 답에 섞어 보내는 로컬 모델이 있다
        text = this.by === 'local' ? all.replace(/^\s*<think>[\s\S]*?(<\/think>\s*|$)/, '') : all
        r.onText?.(text)
      }
      if (c?.delta?.refusal) reason = 'content_filter'
      reason ||= c?.finish_reason ?? ''
      if (one.usage) u = one.usage
    })
    if (!reason) throw cutOff()
    const input = u.prompt_tokens ?? 0
    const read = u.prompt_tokens_details?.cached_tokens ?? 0
    // Gemini는 생각한 토큰을 completion_tokens에 넣지 않을 때가 있어 합계에서 구한다
    const output = Math.max(u.completion_tokens ?? 0, (u.total_tokens ?? 0) - input)
    const end = reason === 'stop' ? 'done' : reason === 'length' ? 'cut' : 'refused'
    return { text, end, ...(this.by === 'local' ? { tokens: input + output } : price(r.model, { input: Math.max(0, input - read), read, write: 0, output })) }
  }
}

/** 로컬 서버의 주소를 다듬는다. 주소만 적으면 http와 /v1을 붙인다 */
export function serverAddress(x: string): string {
  const s = x.trim()
  const u = URL.parse(/^[a-z]+:\/\//i.test(s) ? s : `http://${s}`)
  if (!s || !u || !/^https?:$/.test(u.protocol) || u.username || u.password) throw new Error(t('주소가 올바르지 않습니다. 예: http://localhost:11434'))
  return u.origin + (u.pathname.replace(/\/+$/, '') || '/v1')
}
