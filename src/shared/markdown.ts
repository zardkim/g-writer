// AI가 쓰는 마크다운과 편집기 형식(직렬화한 Lexical 노드)을 서로 바꾼다
import { lexer, type Token, type Tokens } from 'marked'

export type SNode = { type: string; version?: number; children?: SNode[]; [k: string]: unknown }

const BOLD = 1, ITALIC = 2, STRIKE = 4, CODE = 16
const el = (type: string, children: SNode[], more: object = {}): SNode => ({ type, version: 1, direction: null, format: '', indent: 0, ...more, children })
const txt = (text: string, format: number): SNode => ({ type: 'extended-text', version: 1, detail: 0, format, mode: 'normal', style: '', text })
/** 앱과 글에서 열어도 되는 주소 */
export const safeUrl = (u: string): boolean => /^(https?:\/\/|mailto:)/i.test(u)
const unescape = (s: string) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, n: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[n]!)

function inline(list: Token[] | undefined, format = 0): SNode[] {
  return (list ?? []).flatMap((k): SNode[] => {
    switch (k.type) {
      case 'strong': return inline(k.tokens, format | BOLD)
      case 'em': return inline(k.tokens, format | ITALIC)
      case 'del': return inline(k.tokens, format | STRIKE)
      case 'codespan': return [txt((k as Tokens.Codespan).text, format | CODE)]
      case 'br': return [{ type: 'linebreak', version: 1 }]
      case 'link': {
        const kids = inline(k.tokens, format)
        const url = (k as Tokens.Link).href
        return safeUrl(url) && kids.length ? [el('link', kids, { rel: null, target: null, title: null, url })] : kids
      }
      case 'image': return (k as Tokens.Image).text ? [txt((k as Tokens.Image).text, format)] : [] // 사진은 넣지 않는다
      case 'text': if (k.tokens) return inline(k.tokens, format) // 아래로
      default: {
        // 문단 안의 줄바꿈은 그대로 줄을 바꾼다
        const lines = unescape(String((k as { text?: string }).text ?? k.raw)).split('\n')
        return lines.flatMap((s, i) => [...(i ? [{ type: 'linebreak', version: 1 }] : []), ...(s ? [txt(s, format)] : [])])
      }
    }
  })
}
function list(l: Tokens.List, indent = 0): SNode {
  const items = l.items.flatMap((it, i): SNode[] => {
    const own = it.tokens.filter((x) => x.type !== 'list' && x.type !== 'space' && x.type !== 'checkbox')
    const kids = own.flatMap((x, n) => [...(n ? [{ type: 'linebreak', version: 1 }] : []), ...inline('tokens' in x && x.tokens ? x.tokens : [x])])
    return [el('listitem', kids, { indent, value: Number(l.start || 1) + i }), ...it.tokens.filter((x) => x.type === 'list').map((x) => el('listitem', [list(x as Tokens.List, indent + 1)], { indent, value: Number(l.start || 1) + i + 1 }))]
  })
  return el('list', items, { listType: l.ordered ? 'number' : 'bullet', start: Number(l.start || 1), tag: l.ordered ? 'ol' : 'ul' })
}
/** 표는 마크다운 카드에 넣는다. 카드의 HTML은 블로그에서 실행되므로 글자로 바꾸고 줄바꿈만 남긴다 */
function table(k: Tokens.Table): string {
  const plain = (n: SNode): SNode => {
    if (n.children) return { ...n, children: n.children.map(plain), ...(n.url ? { url: String(n.url).replace(/[\s<>()|\\]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`) } : {}) }
    if (typeof n.text !== 'string') return n
    const code = Number(n.format) & CODE && !n.text.includes('`')
    return code ? n : { ...n, format: Number(n.format) & ~CODE, text: n.text.replace(/[\\`*[\]]/g, '\\$&').replace(/&(?=#?\w+;)/g, '&amp;').replace(/</g, '&lt;').replace(/&lt;br\s*\/?>/gi, '<br>') }
  }
  const row = (cells: string[]) => `| ${cells.join(' | ')} |`
  const cell = (c: Tokens.TableCell) => line(inline(c.tokens).map(plain)).replace(/\n/g, ' ').replace(/\|/g, '\\|')
  return [row(k.header.map(cell)), row(k.align.map((a) => (a === 'center' ? ':---:' : a === 'right' ? '---:' : a === 'left' ? ':---' : '---'))), ...k.rows.map((r) => row(r.map(cell)))].join('\n')
}
export function fromMarkdown(md: string): SNode[] {
  return lexer(md.trim()).flatMap((k): SNode[] => {
    switch (k.type) {
      case 'space': case 'def': return []
      case 'heading': return [el('extended-heading', inline(k.tokens), { tag: `h${Math.min(6, Math.max(2, (k as Tokens.Heading).depth))}` })] // h1은 글의 제목이다
      case 'blockquote': return [el('extended-quote', (k.tokens ?? []).filter((x) => x.type !== 'space').flatMap((x, i) => [...(i ? [{ type: 'linebreak', version: 1 }] : []), ...inline('tokens' in x && x.tokens ? x.tokens : [x])]))]
      case 'list': return [list(k as Tokens.List)]
      case 'code': return [{ type: 'codeblock', version: 1, code: (k as Tokens.Code).text, language: (k as Tokens.Code).lang ?? '', caption: '' }]
      case 'hr': return [{ type: 'horizontalrule', version: 1 }]
      case 'table': return [{ type: 'markdown', version: 1, markdown: table(k as Tokens.Table) }] // 편집기에 표가 없다
      default: {
        const kids = inline('tokens' in k && k.tokens ? k.tokens : [k])
        return kids.length ? [el('paragraph', kids)] : []
      }
    }
  })
}

const strip = (html: unknown) => unescape(String(html ?? '').replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]*>/g, '')).trim()
function line(nodes: SNode[] = []): string {
  return nodes.map((n) => {
    if (n.type === 'linebreak') return '\n'
    if (n.type === 'tab') return '\t'
    if (n.children) { const s = line(n.children); return /link$/.test(n.type) && s ? `[${s}](${String(n.url)})` : s }
    const s = String(n.text ?? '')
    const f = Number(n.format) || 0
    const [, a, b, c] = /^(\s*)([\s\S]*?)(\s*)$/.exec(s)!
    if (!b) return s
    const w = [...(f & BOLD ? ['**'] : []), ...(f & ITALIC ? ['*'] : []), ...(f & STRIKE ? ['~~'] : []), ...(f & CODE ? ['`'] : [])]
    return a + w.join('') + b + [...w].reverse().join('') + c
  }).join('')
}
function items(l: SNode, pad = ''): string {
  let n = Number(l.start) || 1
  return (l.children ?? []).map((i) => {
    const inner = i.children?.find((x) => x.type === 'list')
    return inner ? items(inner, `${pad}   `) : `${pad}${l.listType === 'number' ? `${n++}.` : '-'} ${line(i.children)}`
  }).join('\n')
}
/** 글을 AI가 읽을 마크다운으로 바꾼다. 사진과 파일은 설명만 남긴다 */
export function toMarkdown(nodes: SNode[]): string {
  return nodes.map((n) => {
    switch (n.type) {
      case 'extended-heading': case 'heading': return `${'#'.repeat(Number(String(n.tag).slice(1)) || 2)} ${line(n.children)}`
      case 'extended-quote': case 'quote': case 'aside': return line(n.children).split('\n').map((s) => `> ${s}`).join('\n')
      case 'list': return items(n)
      case 'horizontalrule': return '---'
      case 'codeblock': return `\`\`\`${String(n.language ?? '')}\n${String(n.code ?? '')}\n\`\`\``
      case 'markdown': return String(n.markdown ?? '')
      case 'callout': return `> ${strip(n.calloutText)}`
      case 'toggle': return `${strip(n.heading)}\n${strip(n.content)}`
      case 'bookmark': return `[${strip((n.metadata as { title?: string })?.title) || String(n.url)}](${String(n.url)})`
      default: return n.children ? line(n.children) : `[${n.type}${n.alt ? `: ${strip(n.alt)}` : ''}]`
    }
  }).filter((s) => s.trim()).join('\n\n')
}
export const postMarkdown = (lexical: string): string => toMarkdown((JSON.parse(lexical) as { root: SNode }).root.children ?? [])

/** 답에서 글에 넣을 부분(<draft>)과 설명을 나눈다. 아직 받는 중이면 닫히지 않은 것도 나눈다. open: 앞의 답이 초안 중간에서 잘렸고 이 답이 그것을 잇는다 */
export function splitDraft(text: string, open = false): { draft: boolean; text: string }[] {
  const s = (open && !/^\s*<draft>/.test(text) ? '<draft>' : '') + text.replace(/<\/?[draft]{0,5}$/, '')
  return s.split(/(<draft>[\s\S]*?(?:<\/draft>|$))/).filter((x) => x.trim()).map((x) => (x.startsWith('<draft>') ? { draft: true, text: x.replace(/^<draft>|<\/draft>$/g, '').trim() } : { draft: false, text: x.replaceAll('</draft>', '').trim() })).filter((x) => x.text)
}
/** 답이 초안 중간에서 끝났는지 */
export const draftOpen = (text: string, open = false): boolean => {
  const last = Math.max(text.lastIndexOf('<draft>'), open ? 0 : -1)
  return last >= 0 && !text.includes('</draft>', last)
}
