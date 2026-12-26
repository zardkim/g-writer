// 리본과 Ghost 편집기를 잇는다. 편집기 내부(_nodes, _pendingEditorState)를 만지는 코드는 이 파일에만 둔다.
// 공개 패키지에는 Lexical 명령이 나와 있지 않다. 카드는 노드의 kgMenu로, 서식은 선택 영역과 편집기의 단축키로 다룬다.
// 편집기 버전을 올리면 tests/e2e/app.ts로 다시 확인한다.
import { DEFAULT_NODES } from '@tryghost/koenig-lexical'
import { toMarkdown, type SNode } from '../shared/markdown.ts'

type Node = {
  getKey(): string; getType(): string; getTag?(): string; getListType?(): string; getTopLevelElement(): Node | null; getChildren?(): Node[]; getTextContent(): string; hasFormat?(f: Format): boolean
  replace(n: Node, withChildren?: boolean): Node; insertAfter(n: Node): Node; append(...n: Node[]): Node; remove(): void; exportJSON(): SNode; isParentRequired?(): boolean
}
type Point = { key: string; offset: number; type: 'text' | 'element'; getNode(): Node }
type Selection = {
  anchor: Point; focus: Point; dirty: boolean; isBackward?(): boolean; isCollapsed?(): boolean; clone(): Selection; getTextContent(): string; insertNodes(n: Node[]): void; insertText?(s: string): void
  getNodes(): Node[]; formatText?(f: Format): void; hasFormat?(f: Format): boolean
}
type MenuItem = { insertCommand?: object; insertParams?: unknown }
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
export type Picked = { sel: Selection; text: string; markdown: string; cards: boolean; last: string }
export type Look = { formats: Format[]; block: Block | '' }

const FORMATS: Format[] = ['bold', 'italic', 'underline', 'strikethrough', 'subscript', 'superscript', 'highlight', 'code']
const isMac = /Mac/.test(navigator.platform)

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
    ed.update(() => {
      const top = ed._pendingEditorState?._selection?.anchor?.getNode().getTopLevelElement() as (Node & { insertAfter(n: Node): void }) | null | undefined
      top?.insertAfter(new K(payload ?? {}))
    })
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
      const markdown = toMarkdown([...tops.values()].map(copy).filter((x) => x !== undefined))
      return { sel, text, markdown, cards, last: [...tops.keys()].at(-1)! }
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
  /** 선택했던 부분을 새 글로 바꾼다. 한 번의 실행 취소로 돌아간다 */
  replace(p: Picked, nodes: SNode[]): boolean {
    if (!nodes.length || !this.same(p)) return false
    const ed = this.#ed
    ed.update(() => {
      const sel = p.sel.clone()
      sel.dirty = true
      ed._pendingEditorState!._selection = sel
      const [only] = nodes
      // 문단 하나로 바꿀 때는 글자만 넣어 앞뒤의 글과 이어지게 한다
      const inline = nodes.length === 1 && only!.children && (only!.type === 'paragraph' || only!.type === sel.anchor.getNode().getTopLevelElement()?.getType() && only!.type !== 'list')
      sel.insertNodes((inline ? only!.children! : nodes).map((n) => this.#make(n)))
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
      const at = (p && tops.find((n) => n.getKey() === p.last)) ?? s._selection?.getNodes()[0]?.getTopLevelElement() ?? tops.at(-1)
      if (!at) return
      let after = at
      for (const j of nodes) { const n = this.#make(j); after.insertAfter(n); after = n }
      if (at.getType() === 'paragraph' && !at.getChildren!().length) at.remove()
      last = after.getKey()
    }, { tag: 'history-push', discrete: true })
    ed.getElementByKey(last)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }
  /** 사진은 여러 장을 한 번에 넣을 수 있다 */
  files(files: File[]): void {
    if (this.#ready()) this.#api.insertFiles(files)
  }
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
