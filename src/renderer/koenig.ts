// 리본과 Ghost 편집기를 잇는다. 편집기 내부(_nodes, _pendingEditorState)를 만지는 코드는 이 파일에만 둔다.
// 공개 패키지에는 Lexical 명령이 나와 있지 않다. 카드는 노드의 kgMenu로, 서식은 선택 영역과 편집기의 단축키로 다룬다.
// 편집기 버전을 올리면 tests/e2e/app.ts로 다시 확인한다.
import { DEFAULT_NODES } from '@tryghost/koenig-lexical'

type Node = {
  getKey(): string; getType(): string; getTag?(): string; getListType?(): string; getTopLevelElement(): Node | null; getChildren?(): Node[]; getTextContent(): string; hasFormat?(f: Format): boolean
  replace(n: Node, withChildren?: boolean): Node
}
type Selection = { anchor: { getNode(): Node }; getNodes(): Node[]; formatText?(f: Format): void; hasFormat?(f: Format): boolean }
type MenuItem = { insertCommand?: object; insertParams?: unknown }
type Klass = { new (tag?: string): Node; getType(): string; kgMenu?: MenuItem | MenuItem[] }
type EditorState = { _nodeMap: Map<string, Node>; _selection: Selection | null; read<T>(f: () => T): T }
type Lexical = {
  _nodes: Map<string, { klass: Klass }>; _pendingEditorState: EditorState | null
  getEditorState(): EditorState; update(f: () => void): void; dispatchCommand(c: object, payload: unknown): boolean; getRootElement(): HTMLElement | null
  registerUpdateListener(f: () => void): () => void; focus(): void; isComposing(): boolean
}
export type KoenigApi = { editorInstance: Lexical; focusEditor(o?: { position?: 'top' | 'bottom' }): void; insertFiles(files: File[]): void }
export type Format = 'bold' | 'italic' | 'underline' | 'strikethrough' | 'subscript' | 'superscript' | 'highlight' | 'code'
export type Block = 'paragraph' | 'h2' | 'h3' | 'h4' | 'quote' | 'bullet' | 'number'
export type Card = 'gallery' | 'horizontalrule' | 'codeblock' | 'bookmark' | 'video' | 'callout' | 'toggle' | 'html' | 'markdown' | 'file' | 'audio' | 'button' | 'embed'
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
