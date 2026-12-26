// 글의 글꼴과 글자 크기. Ghost는 본문의 글자마다 정한 크기와 글꼴을 발행할 때 버린다.
// 그래서 글 전체에 하나를 정하고, 글의 codeinjection_head에 스타일로 넣는다.
import { m } from './i18n.ts'

/** 글꼴은 Ghost가 쓰는 곳에서 받는다. 이름은 그곳의 주소에 쓰는 것이다 */
const HOST = 'https://fonts.bunny.net'
type Kind = 'sans-serif' | 'serif' | 'monospace' | 'cursive'
export type Font = { id: string; name: string; label: string; kind: Kind; /** 굵은 글자가 따로 있다 */ bold: boolean }
const font = (name: string, label: string, kind: Kind, bold = true): Font => ({ id: name.toLowerCase().replaceAll(' ', '-'), name, label, kind, bold })
export const KOREAN: Font[] = [
  font('Noto Sans KR', 'Noto Sans KR', 'sans-serif'), font('IBM Plex Sans KR', 'IBM Plex Sans KR', 'sans-serif'), font('Nanum Gothic', m('나눔고딕'), 'sans-serif'), font('Gothic A1', 'Gothic A1', 'sans-serif'), font('Gowun Dodum', m('고운돋움'), 'sans-serif', false),
  font('Noto Serif KR', 'Noto Serif KR', 'serif'), font('Nanum Myeongjo', m('나눔명조'), 'serif'), font('Gowun Batang', m('고운바탕'), 'serif'), font('Hahmlet', m('함렛'), 'serif'), font('Song Myung', m('송명'), 'serif', false),
  font('Do Hyeon', m('도현'), 'sans-serif', false), font('Jua', m('주아'), 'sans-serif', false), font('Nanum Pen Script', m('나눔손글씨 펜'), 'cursive', false), font('Nanum Gothic Coding', m('나눔고딕코딩'), 'monospace'),
]
/** Ghost의 디자인 설정에서 본문에 고를 수 있는 글꼴. 한글은 들어 있지 않다 */
export const LATIN: Font[] = [
  ...['Fira Sans', 'Inter', 'Manrope', 'Noto Sans', 'Nunito', 'Poppins', 'Roboto'].map((n) => font(n, n, 'sans-serif')),
  ...['IBM Plex Serif', 'Lora', 'Merriweather', 'Noto Serif'].map((n) => font(n, n, 'serif')),
  ...['Fira Mono', 'JetBrains Mono', 'Space Mono'].map((n) => font(n, n, 'monospace')),
]
export const SIZES = [14, 15, 16, 17, 18, 19, 20, 22, 24]

export const fontOf = (id: unknown): Font | undefined => [...KOREAN, ...LATIN].find((f) => f.id === id)
/** 파일이나 블로그에서 온 값. 모르는 값은 블로그 기본으로 본다 */
export const cleanFont = (x: unknown): string => fontOf(x)?.id ?? ''
export const cleanSize = (x: unknown): number => (SIZES.includes(Number(x)) ? Number(x) : 0)
/** swap: 글꼴을 받는 동안에도 글자가 보인다 */
export const fontUrl = (f: Font): string => `${HOST}/css?family=${f.id}:${f.bold ? '400,700' : '400'}&display=swap`

const BLOCK = /<!-- g-writer:look -->[^]*?<!-- \/g-writer:look -->/
function block(id: string, size: number): string {
  const f = fontOf(id)
  if (!f && !size) return ''
  const css: string[] = []
  if (f) {
    const family = `'${f.name}',${f.kind}`
    css.push(`.gh-content,.gh-article-title,.article-title{--gh-font-body:${family};--gh-font-heading:${family};font-family:${family}!important}`, '.gh-content table{font-family:inherit!important}')
  }
  if (size) css.push(`.gh-content{--content-font-size:${size}px;font-size:${size}px!important}`)
  return `<!-- g-writer:look -->${f ? `<link rel="preconnect" href="${HOST}"><link rel="stylesheet" href="${fontUrl(f).replace('&', '&amp;')}">` : ''}<style data-font="${f?.id ?? ''}" data-size="${size || ''}">${css.join('')}</style><!-- /g-writer:look -->`
}
/** 글의 head에 넣을 코드. 사용자가 Ghost에서 직접 넣은 코드는 그대로 둔다 */
export function withLook(head: string, id: string, size: number): string {
  const next = block(id, size)
  if (BLOCK.test(head)) return next ? head.replace(BLOCK, () => next) : head.replace(BLOCK, '').trim()
  return next && head ? `${head}\n${next}` : next || head
}
export function readLook(head: string | null | undefined): { font: string; size: number } {
  const b = BLOCK.exec(head ?? '')?.[0] ?? ''
  return { font: cleanFont(/data-font="([\w-]*)"/.exec(b)?.[1]), size: cleanSize(/data-size="(\d*)"/.exec(b)?.[1]) }
}
