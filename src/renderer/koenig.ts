// 리본과 Ghost 편집기를 잇는다. 편집기 내부(_nodes, _pendingEditorState)를 만지는 코드는 이 파일에만 둔다.
// 공개 패키지에는 Lexical 명령이 나와 있지 않다. 카드는 노드의 kgMenu로, 서식은 선택 영역과 편집기의 단축키로 다룬다.
// 편집기 버전을 올리면 tests/e2e/app.ts로 다시 확인한다.
import { DEFAULT_NODES } from '@tryghost/koenig-lexical'
import { m, t } from '../shared/i18n.ts'
import { toMarkdown, type SNode } from '../shared/markdown.ts'

type Node = {
  getKey(): string; getType(): string; getTag?(): string; getListType?(): string; getTopLevelElement(): Node | null; getChildren?(): Node[]; getTextContent(): string; hasFormat?(f: Format): boolean
  replace(n: Node, withChildren?: boolean): Node; insertAfter(n: Node): Node; insertBefore(n: Node): Node; getPreviousSibling(): Node | null; getParent(): Node | null; append(...n: Node[]): Node; remove(): void; getNextSibling(): Node | null; selectEnd?(): unknown; exportJSON(): SNode; isParentRequired?(): boolean
}
type Point = { key: string; offset: number; type: 'text' | 'element'; getNode(): Node }
type Selection = {
  anchor: Point; focus: Point; dirty: boolean; isBackward?(): boolean; isCollapsed?(): boolean; clone(): Selection; getTextContent(): string; insertNodes(n: Node[]): void; insertText?(s: string): void
  getNodes(): Node[]; formatText?(f: Format): void; hasFormat?(f: Format): boolean
}
type MenuItem = { insertCommand?: object; insertParams?: unknown; label?: string; matches?: string[]; /** 편집기의 원래 이름 */ name?: string }
type Klass = { new (tag?: string): Node; getType(): string; importJSON(j: SNode): Node; kgMenu?: MenuItem | MenuItem[] }
type EditorState = { _nodeMap: Map<string, Node>; _selection: Selection | null; read<T>(f: () => T): T }
type Lexical = {
  _nodes: Map<string, { klass: Klass }>; _pendingEditorState: EditorState | null
  getEditorState(): EditorState; update(f: () => void, o?: { tag?: string; discrete?: boolean }): void; getElementByKey(k: string): HTMLElement | null; dispatchCommand(c: object, payload: unknown): boolean; getRootElement(): HTMLElement | null
  registerUpdateListener(f: () => void): () => void; focus(): void; isComposing(): boolean
}
export type KoenigApi = { editorInstance: Lexical; focusEditor(o?: { position?: 'top' | 'bottom' }): void; insertFiles(files: File[]): void }
export type Format = 'bold' | 'italic' | 'underline' | 'strikethrough' | 'subscript' | 'superscript' | 'highlight' | 'code'
export type Block = 'paragraph' | 'h2' | 'h3' | 'h4' | 'quote' | 'bullet' | 'number'
export type Card = 'gallery' | 'horizontalrule' | 'codeblock' | 'bookmark' | 'video' | 'callout' | 'toggle' | 'html' | 'markdown' | 'file' | 'audio' | 'button' | 'embed'
/** 질문할 때 선택했던 부분. cards는 글자가 아닌 카드가 섞였다는 뜻이다 */
export type Picked = { sel: Selection; text: string; markdown: string; cards: boolean; last: string; /** 문단이나 목록을 통째로 선택했으면 그 노드들 */ whole?: string[]; /** 목록의 일부만 선택했다 */ list: boolean }
export type Look = { formats: Format[]; block: Block | '' }

const FORMATS: Format[] = ['bold', 'italic', 'underline', 'strikethrough', 'subscript', 'superscript', 'highlight', 'code']
const isMac = /Mac/.test(navigator.platform)

/** 글 바로 아래의 노드. 편집기의 getTopLevelElement는 고른 카드에서 오류를 낸다 */
function topOf(n: Node | null | undefined): Node | undefined {
  for (let p = n?.getParent(); n && p; n = p, p = n.getParent()) if (p.getType() === 'root') return n
  return undefined
}
/** 편집기가 아는 노드의 이름. 모르는 것이 있으면 글을 열지 않는다 */
const KNOWN = new Set(['root', 'text', 'linebreak', 'paragraph', 'tab', ...DEFAULT_NODES.map((n) => ((n as { replace?: Klass }).replace ?? (n as Klass)).getType())])
export function unknownCards(lexical: string): string[] {
  const found = new Set<string>()
  const walk = (n: { type: string; children?: [] }): void => {
    if (!KNOWN.has(n.type)) found.add(n.type)
    n.children?.forEach(walk)
  }
  walk((JSON.parse(lexical) as { root: { type: string } }).root)
  return [...found]
}

/** + 단추와 /를 누르면 나오는 편집기의 메뉴. 영어 이름만 있어 앱의 말로 바꾼다 */
const MENU: Record<string, string> = { Image: m('사진'), Divider: m('구분선'), Button: m('단추'), Bookmark: m('북마크'), Gallery: m('갤러리'), 'Public preview': m('공개 미리보기'), 'Call to action': m('행동 유도'), 'Email content': m('메일에만 보이는 내용'), 'Email call to action': m('메일의 행동 유도'), Callout: m('콜아웃'), Signup: m('가입 양식'), Header: m('머리글'), Toggle: m('토글'), Video: m('동영상'), Audio: m('소리'), File: m('파일'), Product: m('상품'), Markdown: m('마크다운'), 'Other...': m('그 밖의 임베드') }
export function nameMenu(): void {
  for (const n of DEFAULT_NODES) {
    for (const i of [((n as { replace?: Klass }).replace ?? (n as Klass)).kgMenu ?? []].flat()) {
      i.name ??= i.label ?? ''
      const ko = MENU[i.name]
      if (!ko) continue
      i.label = t(ko)
      if (Array.isArray(i.matches) && !i.matches.includes(ko)) i.matches.push(ko) // /사진으로도 찾는다
    }
  }
}

export class Ribbon {
  #api: KoenigApi
  constructor(api: KoenigApi) {
    this.#api = api
  }
  get #ed(): Lexical {
    return this.#api.editorInstance
  }
  #ready(): boolean {
    const has = () => !!this.#ed.getEditorState()._selection
    if (!has()) this.#api.focusEditor({ position: 'bottom' })
    return has()
  }
  /** 편집기가 스스로 처리하는 단축키를 누른 것처럼 한다 */
  #key(code: string, key: string, o: KeyboardEventInit = { ctrlKey: true }): void {
    const e = new KeyboardEvent('keydown', { code, key, keyCode: key.toUpperCase().charCodeAt(0), bubbles: true, cancelable: true, ...o } as KeyboardEventInit)
    this.#ed.getRootElement()?.dispatchEvent(e)
  }
  #cmd = (more: KeyboardEventInit = {}): KeyboardEventInit => ({ ...(isMac ? { metaKey: true } : { ctrlKey: true }), ...more })

  undo(): void { this.#key('KeyZ', 'z', this.#cmd()) }
  redo(): void { this.#key('KeyZ', 'z', this.#cmd({ shiftKey: true })) }
  /** 선택한 글자에 링크를 단다. 편집기의 주소 입력칸이 열린다 */
  link(): void { this.#key('KeyK', 'k', this.#cmd()) }
  format(f: Format): void {
    if (this.#ready()) this.#ed.update(() => this.#ed._pendingEditorState?._selection?.formatText?.(f))
  }
  /** 글자 서식을 모두 지운다 */
  clear(): void {
    if (!this.#ready()) return
    this.#ed.update(() => {
      const sel = this.#ed._pendingEditorState?._selection
      if (!sel?.formatText || !sel.hasFormat) return
      for (const f of FORMATS) {
        if (!sel.hasFormat(f) && !sel.getNodes().some((n) => n.hasFormat?.(f))) continue
        sel.formatText(f)
        if (sel.hasFormat(f)) sel.formatText(f) // 일부에만 있던 서식은 먼저 전체에 켜진다
      }
    })
  }
  block(b: Block): void {
    if (!this.#ready()) return
    const now = this.look().block
    const list = now === 'bullet' || now === 'number'
    if (list) {
      this.#key('KeyL', 'l') // 목록을 문단으로
      if (b === now || b === 'paragraph') return
    }
    if (b === 'bullet' || b === 'number') return this.#key('KeyL', 'l', { ctrlKey: true, altKey: b === 'number' })
    // 같은 단추를 다시 누르면 문단으로 돌아간다
    const type = b === now ? 'paragraph' : b
    const ed = this.#ed
    ed.update(() => {
      const sel = ed._pendingEditorState?._selection
      if (!sel?.anchor) return
      const tops = new Map<string, Node>()
      for (const n of [sel.anchor.getNode(), ...sel.getNodes()]) {
        const top = n.getTopLevelElement()
        if (top) tops.set(top.getKey(), top)
      }
      const klass = (...names: string[]) => names.map((n) => ed._nodes.get(n)?.klass).find((k) => k)!
      for (const top of tops.values()) {
        if (!/^(paragraph|(extended-)?(heading|quote)|aside)$/.test(top.getType())) continue
        top.replace(type === 'paragraph' ? new (klass('paragraph'))() : type === 'quote' ? new (klass('extended-quote', 'quote'))() : new (klass('extended-heading', 'heading'))(type), true)
      }
    })
  }
  card(c: Card, payload?: unknown): void {
    if (!this.#ready()) return
    const menu = [this.#ed._nodes.get(c)?.klass.kgMenu ?? []].flat()[0]
    // 코드 카드는 메뉴에 없다. 마크다운처럼 ``` 를 치는 대신 노드를 직접 넣는다
    if (!menu?.insertCommand) return this.#insert(c, payload)
    this.#ed.dispatchCommand(menu.insertCommand, payload ?? menu.insertParams ?? {})
  }
  #insert(c: Card, payload: unknown): void {
    const ed = this.#ed
    const K = ed._nodes.get(c)?.klass as unknown as (new (d: unknown) => Node) | undefined
    if (!K) return
    const html = [ed._nodes.get('html')?.klass.kgMenu ?? []].flat()[0]?.insertCommand
    if (!html) return
    // 카드를 넣고 커서를 안에 두는 명령은 밖에서 쓸 수 없다. HTML 카드를 넣는 명령이 그것을 부를 때 카드만 바꾼다
    const own = Object.getOwnPropertyDescriptor(ed, 'dispatchCommand')
    const real = ed.dispatchCommand
    ed.dispatchCommand = (command, p) => real.call(ed, command, p && typeof p === 'object' && 'cardNode' in p ? { ...p, cardNode: new K(payload ?? {}) } : p)
    try {
      ed.update(() => { ed.dispatchCommand(html, {}) }, { discrete: true })
    } finally {
      if (own) Object.defineProperty(ed, 'dispatchCommand', own)
      else delete (ed as Partial<Lexical>).dispatchCommand
    }
  }
  /** 지금 선택한 글. 없으면 undefined */
  picked(): Picked | undefined {
    const s = this.#ed.getEditorState()
    return s.read(() => {
      const now = s._selection
      if (!now?.anchor || !now.focus || !now.insertText || now.isCollapsed?.()) return
      const sel = now.clone()
      const text = sel.getTextContent()
      if (!text.trim()) return
      const nodes = sel.getNodes()
      const keys = new Set(nodes.map((n) => n.getKey()))
      const [from, to] = sel.isBackward?.() ? [sel.focus, sel.anchor] : [sel.anchor, sel.focus]
      let cards = false
      // 선택에 든 글자만 남긴 사본. 첫 글자 노드와 끝 글자 노드는 선택한 만큼만 자른다
      const copy = (n: Node): SNode | undefined => {
        const j = n.exportJSON()
        const kids = n.getChildren?.()
        if (kids) {
          const inside = kids.map(copy).filter((x) => x !== undefined)
          return inside.length ? { ...j, children: inside } : undefined
        }
        if (!keys.has(n.getKey())) return
        if (typeof j.text !== 'string') { if (!/^(linebreak|tab)$/.test(n.getType())) cards = true; return j }
        const a = from.type === 'text' && from.key === n.getKey() ? from.offset : 0
        const b = to.type === 'text' && to.key === n.getKey() ? to.offset : j.text.length
        return a < b ? { ...j, text: j.text.slice(a, b) } : undefined
      }
      const tops = new Map<string, Node>()
      for (const n of nodes) { const top = n.getTopLevelElement(); if (top) tops.set(top.getKey(), top) }
      const list = [...tops.values()].map((n) => ({ n, part: copy(n) }))
      // 세 번 눌러 고르면 다음 문단의 맨 앞까지 선택된다. 글자가 들지 않은 앞뒤의 문단은 뺀다
      while (list.length && !list.at(-1)!.part) list.pop()
      while (list.length && !list[0]!.part) list.shift()
      if (!list.length) return
      const full = (n: Node): SNode => { const kids = n.getChildren?.(); return kids ? { ...n.exportJSON(), children: kids.map(full) } : n.exportJSON() }
      const whole = list.every(({ n, part }) => !part || toMarkdown([part]) === toMarkdown([full(n)]))
      return { sel, text, markdown: toMarkdown(list.map((x) => x.part).filter((x) => x !== undefined)), cards, list: !whole && list.some((x) => x.n.getType() === 'list'), last: list.at(-1)!.n.getKey(), ...(whole ? { whole: list.map((x) => x.n.getKey()) } : {}) }
    })
  }
  /** 질문한 뒤에 그 부분이 바뀌지 않았는지 */
  same(p: Picked): boolean {
    const s = this.#ed.getEditorState()
    if (p.cards || !s._nodeMap.has(p.sel.anchor.key) || !s._nodeMap.has(p.sel.focus.key)) return false
    try { return s.read(() => p.sel.clone().getTextContent() === p.text) } catch { return false }
  }
  #make(j: SNode): Node {
    const { children, ...own } = j
    const alias: Record<string, string> = { 'extended-text': 'text', 'extended-heading': 'heading', 'extended-quote': 'quote' }
    const n = (this.#ed._nodes.get(j.type) ?? this.#ed._nodes.get(alias[j.type] ?? ''))!.klass.importJSON(own as SNode)
    if (children?.length) n.append(...children.map((c) => this.#make(c)))
    return n
  }
  /** 글자만 넣으면 되는 답이면 그 글자. 목록의 한 항목은 한 항목짜리 목록으로 돌아온다 */
  #inline(p: Picked, nodes: SNode[], block?: string): SNode[] | undefined {
    const [only, more] = nodes
    if (!only?.children || more) return
    if (only.type === 'list') return p.list && only.children.length === 1 ? only.children[0]!.children : undefined
    return only.type === 'paragraph' || only.type === block ? only.children : undefined
  }
  /** 이 답으로 바꿀 수 있는지. 목록의 여러 항목을 일부만 고른 것은 목록이 깨질 수 있어 바꾸지 않는다 */
  fits(p: Picked, nodes: SNode[]): boolean {
    return nodes.length > 0 && this.same(p) && (!p.list || (!p.markdown.includes('\n') && !!this.#inline(p, nodes)))
  }
  /** 선택했던 부분을 새 글로 바꾼다. 한 번의 실행 취소로 돌아간다 */
  replace(p: Picked, nodes: SNode[]): boolean {
    if (!this.fits(p, nodes)) return false
    const ed = this.#ed
    ed.update(() => {
      const map = ed._pendingEditorState!._nodeMap
      const old = p.whole?.map((k) => map.get(k)).filter((n) => n !== undefined)
      if (old && old.length === p.whole!.length) {
        // 통째로 선택한 문단은 새 문단으로 갈아 끼운다
        let after = old.at(-1)!
        for (const j of nodes) { after.insertAfter(this.#make(j)); after = after.getNextSibling()! }
        after.selectEnd?.()
        for (const n of old) n.remove()
        return
      }
      const sel = p.sel.clone()
      sel.dirty = true
      ed._pendingEditorState!._selection = sel
      // 문단 하나로 바꿀 때는 글자만 넣어 앞뒤의 글과 이어지게 한다
      sel.insertNodes((this.#inline(p, nodes, sel.anchor.getNode().getTopLevelElement()?.getType()) ?? nodes).map((n) => this.#make(n)))
    }, { tag: 'history-push', discrete: true })
    return true
  }
  /** 선택했던 부분이나 커서가 있는 문단의 아래에 넣는다 */
  below(nodes: SNode[], p?: Picked): void {
    if (!nodes.length) return
    const ed = this.#ed
    let last = ''
    ed.update(() => {
      const s = ed._pendingEditorState!
      const tops = s._nodeMap.get('root')!.getChildren!()
      const at = (p && tops.find((n) => n.getKey() === p.last)) ?? topOf(s._selection?.getNodes()[0]) ?? tops.at(-1)
      if (!at) return
      let after = at
      for (const j of nodes) { const n = this.#make(j); after.insertAfter(n); after = n }
      if (at.getType() === 'paragraph' && !at.getChildren!().length) at.remove()
      last = after.getKey()
    }, { tag: 'history-push', discrete: true })
    ed.getElementByKey(last)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }
  /** + 단추를 보일 자리. 커서가 있는 문단이나 고른 카드이고, 빈 문단은 편집기가 맡는다 */
  #spot(): { top: Node; before: boolean } | undefined {
    const s = this.#ed.getEditorState()
    return s.read(() => {
      const sel = s._selection
      if (!sel || this.#ed.isComposing() || (sel.anchor && !sel.isCollapsed?.())) return
      const node = sel.anchor?.getNode() ?? sel.getNodes()[0]
      const top = node && topOf(node)
      if (!top || this.#blank(top)) return
      let before = !!sel.anchor && sel.anchor.offset === 0
      for (let n: Node | null = node!; before && n && n.getKey() !== top.getKey(); n = n.getParent()) before = !n.getPreviousSibling()
      return { top, before }
    })
  }
  #blank = (n: Node) => n.getType() === 'paragraph' && !n.getChildren?.().length
  spot(): { y: number; before: boolean } | undefined {
    if (!this.#ed.getRootElement()?.contains(document.activeElement)) return
    const at = this.#spot()
    const box = at && this.#ed.getElementByKey(at.top.getKey())?.getBoundingClientRect()
    // 카드의 왼쪽 위에는 카드의 아이콘이 있을 수 있어 아래쪽에 둔다
    return box && { y: /^(paragraph|list|aside|(extended-)?(heading|quote))$/.test(at.top.getType()) ? box.y - 2 : box.bottom - 12, before: at.before }
  }
  /** 커서가 있는 문단의 아래(맨 앞이면 위)에 빈 문단을 만들고 편집기의 + 메뉴를 연다 */
  add(): void {
    const at = this.#spot()
    if (!at) return
    this.#room(at.top.getKey(), at.before)
    let tries = 30
    const open = () => {
      const plus = document.querySelector<HTMLElement>('.paper [data-kg-plus-button] button')
      if (plus) plus.click()
      else if (tries-- > 0) requestAnimationFrame(open)
    }
    requestAnimationFrame(open)
  }
  /** 글 아래의 빈 곳을 눌렀다. 이어서 쓰거나 넣을 빈 문단을 만든다 */
  end(): void {
    this.focus('bottom')
    this.#ed.update(() => {}, { discrete: true }) // 쓰던 카드를 편집기가 먼저 정리한다. 바로 이어서 치는 글자를 놓치지 않게 기다리지 않는다
    const s = this.#ed.getEditorState()
    const last = s.read(() => { const n = s._nodeMap.get('root')!.getChildren!().at(-1); return n && !this.#blank(n) ? n.getKey() : undefined })
    if (last) this.#room(last, false)
  }
  /** 빈 문단을 만들고 커서를 옮긴다. 아무것도 쓰지 않고 떠나면 없앤다 */
  #room(key: string, before: boolean): void {
    const ed = this.#ed
    let mine = ''
    ed.getRootElement()?.focus({ preventScroll: true })
    ed.update(() => {
      const top = ed._pendingEditorState!._nodeMap.get(key)
      if (!top) return
      const p = new (ed._nodes.get('paragraph')!.klass)()
      if (before) top.insertBefore(p)
      else top.insertAfter(p)
      p.selectEnd?.()
      mine = p.getKey()
    }, { tag: 'history-push', discrete: true })
    ed.getElementByKey(mine)?.scrollIntoView({ block: 'nearest' })
    /** 아직 비었는지, 커서가 떠났는지 */
    const state = () => { const s = ed.getEditorState(); return s.read(() => { const n = s._nodeMap.get(mine); return !n || !this.#blank(n) || !n.getParent() ? 'used' : s._selection?.anchor?.key === mine || document.querySelector('[data-kg-plus-menu]') ? 'here' : 'left' }) }
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = ed.registerUpdateListener(() => {
      clearTimeout(timer)
      if (state() === 'used') return off()
      timer = setTimeout(() => {
        if (state() !== 'left') return
        off()
        ed.update(() => { const n = ed._pendingEditorState!._nodeMap.get(mine); if (n && (n.getPreviousSibling() || n.getNextSibling())) n.remove() }, { tag: 'history-merge' })
      }, 150)
    })
  }
  /** 사진은 여러 장을 한 번에 넣을 수 있다 */
  files(files: File[]): void {
    if (this.#ready()) this.#api.insertFiles(files)
  }
  /** 글꼴을 고른 뒤에 쓰던 자리로 돌아간다 */
  back(): void { this.#ed.focus() }
  focus(position: 'top' | 'bottom' = 'top'): void { this.#api.focusEditor({ position }) }
  length(): number {
    return this.#ed.getEditorState().read(() => this.#ed.getEditorState()._nodeMap.get('root')?.getTextContent().replace(/\s/g, '').length ?? 0)
  }
  /** 커서가 있는 곳의 서식. 리본 단추의 눌린 모양에 쓴다 */
  look(): Look {
    const s = this.#ed.getEditorState()
    return s.read(() => {
      const sel = s._selection
      if (!sel?.hasFormat || !sel.anchor) return { formats: [], block: '' }
      const top = sel.anchor.getNode().getTopLevelElement()
      const type = top?.getType() ?? ''
      const block = type === 'list' ? (top!.getListType?.() ?? '') : type.endsWith('heading') ? (top!.getTag?.() ?? '') : type.endsWith('quote') ? 'quote' : type
      return { formats: FORMATS.filter((f) => sel.hasFormat!(f)), block: block as Block }
    })
  }
  onChange(f: () => void): () => void { return this.#ed.registerUpdateListener(f) }
}
