// AI 기능에서 메인과 화면이 함께 쓰는 형식
export type AiModel = 'claude-sonnet-5-6' | 'claude-opus-5-6' | 'claude-haiku-5-5'
/** 100만 토큰의 가격(달러). 2026-12-26 https://platform.claude.com/docs/en/about-claude/pricing */
export const MODELS: Record<AiModel, { name: string; input: number; write: number; read: number; output: number }> = {
  'claude-sonnet-5-6': { name: 'Claude Sonnet 5.6', input: 2, write: 2.5, read: 0.1, output: 10 },
  'claude-opus-5-6': { name: 'Claude Opus 5.6', input: 4, write: 5, read: 0.2, output: 20 },
  'claude-haiku-5-5': { name: 'Claude Haiku 5.5', input: 0.1, write: 0.125, read: 0.01, output: 0.5 },
}
export const isModel = (x: unknown): x is AiModel => typeof x === 'string' && Object.hasOwn(MODELS, x)

/** 글에서 함께 보내는 부분 */
export type Scope = 'selection' | 'post' | 'none'
export type AiAsk = { text: string; scope: Scope; /** scope에 맞는 마크다운 */ material: string; title: string; /** 실패한 마지막 질문을 그대로 다시 보낸다. 나머지 항목은 보지 않는다 */ retry?: boolean }
export type AiErrorKind = 'key' | 'credit' | 'busy' | 'offline' | 'other'
export type AiProblem = { kind: AiErrorKind; text: string }
export type Answer = { role: 'assistant'; text: string; end: 'done' | 'stopped' | 'cut' | 'refused' | 'error'; error?: AiProblem; tokens?: number; usd?: number }
export type ChatTurn = { role: 'user'; text: string; scope: Scope } | Answer
/** live: 지금 받고 있는 답. 첫 글자 전에는 빈 문자열이다 */
export type ChatView = { turns: ChatTurn[]; live?: string }
export type Suggestion = { titles: string[]; excerpt: string; tags: string[]; metaTitle: string; metaDescription: string; usd: number }
export type Suggested = Suggestion | { error: AiProblem }
