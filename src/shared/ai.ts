// AI 기능에서 메인과 화면이 함께 쓰는 형식
import { nearHost } from './api.ts'

/** chatgpt는 ChatGPT 구독으로, openai는 API 키로 쓴다 */
export type Provider = 'claude' | 'chatgpt' | 'openai' | 'gemini' | 'local'
export const PROVIDERS: Provider[] = ['claude', 'chatgpt', 'openai', 'gemini', 'local']
/** 암호화하지 않고 내 네트워크 밖으로 보내는 주소인지. 점이 없는 이름과 .local은 안쪽이다 */
export function exposed(address: string): boolean {
  const s = address.trim()
  const u = URL.parse(/^[a-z]+:\/\//i.test(s) ? s : `http://${s}`)
  return u?.protocol === 'http:' && u.hostname.includes('.') && !u.hostname.endsWith('.local') && !nearHost(u.hostname)
}
export const isProvider = (x: unknown): x is Provider => PROVIDERS.includes(x as Provider)
/** 100만 토큰의 가격(달러). long: 입력이 over보다 길면 요청 전체에 곱한다 */
type Model = { by: Provider; name: string; input: number; write: number; read: number; output: number; long?: { over: number; input: number; output: number } }
const GPT_LONG = { over: 272_000, input: 2, output: 1.5 }
/**
 * 제공자마다 맨 앞이 기본 모델이다. chatgpt와 local의 모델은 연결한 뒤에 서버에서 받는다. 2026-12-26 확인
 * https://platform.claude.com/docs/en/about-claude/pricing
 * https://developers.openai.com/api/docs/pricing
 * https://ai.google.dev/gemini-api/docs/pricing
 */
export const MODELS: Record<string, Model> = {
  'claude-sonnet-5-6': { by: 'claude', name: 'Claude Sonnet 5.6', input: 2, write: 2.5, read: 0.1, output: 10 },
  'claude-opus-5-6': { by: 'claude', name: 'Claude Opus 5.6', input: 4, write: 5, read: 0.2, output: 20 },
  'claude-haiku-5-5': { by: 'claude', name: 'Claude Haiku 5.5', input: 0.1, write: 0.125, read: 0.01, output: 0.5, long: { over: 100_000, input: 5, output: 5 } },
  'gpt-6.2-sol': { by: 'openai', name: 'GPT-6.2 Sol', input: 2, write: 2.5, read: 0.1, output: 10, long: GPT_LONG },
  'gpt-6.1-terra': { by: 'openai', name: 'GPT-6.1 Terra', input: 1, write: 1.25, read: 0.05, output: 5, long: GPT_LONG },
  'gpt-6-luna': { by: 'openai', name: 'GPT-6 Luna', input: 0.1, write: 0.125, read: 0.01, output: 0.5, long: GPT_LONG },
  'gpt-6.3-astra': { by: 'openai', name: 'GPT-6.3 Astra', input: 8, write: 10, read: 0.4, output: 40, long: GPT_LONG },
  'gemini-helium': { by: 'gemini', name: 'Gemini Helium', input: 1.5, write: 1.5, read: 0.075, output: 7.5 },
  'gemini-4-neon': { by: 'gemini', name: 'Gemini Neon', input: 3, write: 3, read: 0.15, output: 15 },
  'gemini-4-carbon': { by: 'gemini', name: 'Gemini Carbon', input: 4, write: 4, read: 0.2, output: 20 },
}
export type ModelInfo = { id: string; name: string }
export const modelsOf = (p: Provider): ModelInfo[] => Object.entries(MODELS).filter(([, m]) => m.by === p).map(([id, m]) => ({ id, name: m.name }))
/** 앱에 목록이 있는 제공자는 목록에 있는 모델만, 나머지는 서버가 알려 준 이름을 그대로 쓴다 */
export const isModel = (p: Provider, x: unknown): x is string => typeof x === 'string' && (p === 'chatgpt' || p === 'local' ? /^[^\s\p{C}]{1,200}$/u.test(x) : Object.hasOwn(MODELS, x) && MODELS[x]!.by === p)
type Chosen = { aiProvider: Provider; aiModels: Partial<Record<Provider, string>> }
export const modelOf = (s: Chosen, p = s.aiProvider): string => s.aiModels[p] ?? modelsOf(p)[0]?.id ?? ''
export const modelName = (id: string): string => (Object.hasOwn(MODELS, id) ? MODELS[id]!.name : id)
/** 연결에 쓰는 것. key: API 키(local은 없어도 된다), url: local의 주소, fresh: ChatGPT에 다른 계정으로 로그인한다 */
export type AiLogin = { key?: string; url?: string; fresh?: boolean }
/** account: ChatGPT 계정의 이메일, url: 로컬 서버의 주소. on이 아니면 전에 연결했던 것이다 */
export type AiLink = { on: boolean; account?: string; url?: string }

/** 글에서 함께 보내는 부분 */
export type Scope = 'selection' | 'post' | 'none'
export type AiAsk = { text: string; scope: Scope; /** scope에 맞는 마크다운 */ material: string; title: string; /** 실패한 마지막 질문을 그대로 다시 보낸다. 나머지 항목은 보지 않는다 */ retry?: boolean }
export type AiErrorKind = 'key' | 'credit' | 'busy' | 'offline' | 'other'
/** by: 충전이나 사용량 페이지를 열 제공자 */
export type AiProblem = { kind: AiErrorKind; text: string; by?: Provider }
/** usd: 구독과 로컬 AI에는 없다 */
export type Answer = { role: 'assistant'; text: string; end: 'done' | 'stopped' | 'cut' | 'refused' | 'error'; error?: AiProblem; tokens?: number; usd?: number }
export type ChatTurn = { role: 'user'; text: string; scope: Scope } | Answer
/** live: 지금 받고 있는 답. 첫 글자 전에는 빈 문자열이다 */
export type ChatView = { turns: ChatTurn[]; live?: string }
export type Suggestion = { titles: string[]; excerpt: string; tags: string[]; metaTitle: string; metaDescription: string; usd?: number }
export type Suggested = Suggestion | { error: AiProblem }
