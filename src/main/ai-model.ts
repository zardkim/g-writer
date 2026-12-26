// 모든 AI 제공자가 맞추는 형식. 제공자에 매인 코드는 ai-claude.ts, ai-openai.ts, ai-chatgpt.ts에 둔다
import { MODELS, type AiErrorKind, type ModelInfo, type Suggestion } from '../shared/ai.ts'
import { t } from '../shared/i18n.ts'

export type Message = { role: 'user' | 'assistant'; content: string }
/** json: 답을 SUGGESTION 형식으로 받는다 */
export type Request = { model: string; system: string; messages: Message[]; signal: AbortSignal; onText?: (all: string) => void; json?: boolean }
export type Reply = { text: string; end: 'done' | 'cut' | 'refused'; tokens: number; usd?: number }
export type Fetch = typeof globalThis.fetch
export interface Ai {
  /** 연결을 확인하고 쓸 수 있는 모델을 알려 준다. 비용이 들지 않는다 */
  models(): Promise<ModelInfo[]>
  chat(r: Request): Promise<Reply>
}

export class AiError extends Error {
  readonly kind: AiErrorKind
  constructor(kind: AiErrorKind, message: string) {
    super(message)
    this.kind = kind
  }
}
export const busy = () => new AiError('busy', t('AI 서버에 요청이 몰려 있습니다. 잠시 뒤 다시 시도하세요'))
export const tooLong = () => new AiError('other', t('보낼 내용이 너무 깁니다. 새 대화를 시작하거나 일부만 선택하세요'))
export const badKey = () => new AiError('key', t('API 키가 맞지 않습니다. AI 설정을 확인하세요'))
export const noRight = () => new AiError('key', t('이 API 키로는 쓸 수 없는 기능입니다. 키를 만든 페이지에서 권한을 확인하세요'))
export const cutOff = () => new AiError('offline', t('답을 받다가 연결이 끊겼습니다'))
export const failed = (code: unknown) => new AiError('other', t('AI가 요청을 처리하지 못했습니다 ({0})', String(code)))

/** input에는 캐시에서 읽은 것과 쓴 것을 넣지 않는다 */
export function price(model: string, u: { input: number; write: number; read: number; output: number }): { tokens: number; usd: number } {
  const p = MODELS[model]!
  const all = u.input + u.write + u.read
  const more = p.long && all > p.long.over ? p.long : { input: 1, output: 1 }
  return { tokens: all + u.output, usd: (more.input * (u.input * p.input + u.write * p.write + u.read * p.read) + more.output * u.output * p.output) / 1e6 }
}

export const SUGGESTION = {
  type: 'object', additionalProperties: false, required: ['titles', 'excerpt', 'tags', 'metaTitle', 'metaDescription'],
  properties: { titles: { type: 'array', items: { type: 'string' } }, excerpt: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, metaTitle: { type: 'string' }, metaDescription: { type: 'string' } },
}
export function parseSuggestion(answer: string): Suggestion | undefined {
  try {
    // 형식을 지키지 않는 로컬 모델은 앞뒤에 설명이나 ```를 붙인다
    const x = JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1)) as Suggestion
    const text = (v: unknown, max: number) => { if (typeof v !== 'string') throw new Error(); return v.replace(/\s+/g, ' ').trim().slice(0, max) }
    const many = (v: unknown, n: number, max: number) => { if (!Array.isArray(v)) throw new Error(); return [...new Set(v.map((s) => text(s, max)).filter(Boolean))].slice(0, n) }
    return { titles: many(x.titles, 5, 255), excerpt: text(x.excerpt, 300), tags: many(x.tags, 8, 100), metaTitle: text(x.metaTitle, 300), metaDescription: text(x.metaDescription, 500) }
  } catch {
    return
  }
}
