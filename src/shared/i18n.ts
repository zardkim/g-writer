// 화면의 말. 한국어 원문이 곧 열쇠이고, 다른 언어는 원문을 찾아 바꾼다. 번역이 빠지면 tests/i18n.test.ts가 알려 준다.
import type { Lang } from './api.ts'
import { EN } from './en.ts'

let lang: Lang = 'ko'
export const setLang = (l: Lang): void => void (lang = l)
export const getLang = (): Lang => lang
/** 설정이 자동이면 컴퓨터의 언어를 따른다. 한국어가 아니면 영어다 */
export const pickLang = (set: 'auto' | Lang, system: string): Lang => (set === 'auto' ? (/^ko\b/i.test(system) ? 'ko' : 'en') : set)
/** t('{0}자', 3). 영어의 'one|many'는 첫 값이 1인지로 고른다 */
export function t(key: string, ...args: unknown[]): string {
  const [one, many] = lang === 'ko' ? [key] : (EN[key] ?? key).split('|')
  return (many === undefined || String(args[0]) === '1' ? one! : many).replace(/\{(\d)\}/g, (_, n: string) => String(args[Number(n)] ?? ''))
}
/** 나중에 t()로 바꿀 말. 앱을 켤 때 한 번만 만드는 상수에 쓴다 */
export const m = (key: string): string => key
