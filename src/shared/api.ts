// 메인 프로세스와 화면이 함께 쓰는 형식
import type { MenuState } from './menu.ts'
import type { AiAsk, AiLink, AiLogin, ChatView, ModelInfo, Provider, Suggested } from './ai.ts'

export type Tag = { id?: string; name: string }
export type Visibility = 'public' | 'members' | 'paid' | 'tiers'
/** 사용자가 고치는 내용. 화면이 이것만 저장을 요청한다 */
export type Content = {
  title: string
  /** Ghost의 Lexical JSON. 바꾸지 않고 그대로 둔다. 올리지 않은 파일은 gwmedia: 주소다 */
  lexical: string
  tags: Tag[]
  featureImage: string
  slug: string
  excerpt: string
  metaTitle: string
  metaDescription: string
  visibility: Visibility
  /** 글 전체의 글꼴(look.ts의 id)과 글자 크기(px). 비었거나 0이면 블로그 기본 */
  font: string
  size: number
}
/** 이 컴퓨터나 같은 네트워크 안의 주소인지 */
export const nearHost = (h: string): boolean => h === 'localhost' || h === '[::1]' || /^(127|10)\.\d+\.\d+\.\d+$/.test(h) || /^192\.168\.\d+\.\d+$/.test(h) || /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(h)
export type Remote = { id: string; url: string; status: 'draft' | 'published' | 'scheduled' | 'sent'; updatedAt: string; /** 연결한 블로그 주소 */ blog: string }
export type Post = Content & {
  format: 1
  id: string
  createdAt: string
  savedAt: string
  remote?: Remote
  /** gwmedia: 주소와 블로그에 올린 주소 */
  uploads: Record<string, string>
  /** uploads의 파일을 올린 블로그. 0.6.0까지의 글에는 없다 */
  uploadsTo?: string
  /** 마지막으로 블로그와 같았던 내용의 해시 */
  sentHash?: string
  /** 새 글을 보냈지만 응답을 받지 못했다. 다음에 보내기 전에 블로그에 생겼는지 확인한다 */
  pending?: { at: string; hash: string; /** 새 초안으로 보내기 전에 이어져 있던 글 */ old?: { remote: Remote; slug: string } }
}
/** 화면이 받는 글. dirty는 블로그에 보내지 않은 수정이 있는지 */
export type PostView = Post & { dirty: boolean }
export type Summary = { id: string; title: string; savedAt: string; status: Remote['status'] | 'local'; dirty: boolean }
export type RemoteSummary = { id: string; title: string; status: Remote['status']; updatedAt: string; tags: string[]; localId?: string }

export type Lang = 'ko' | 'en'
export type Settings = { language: 'auto' | Lang; mode: 'system' | 'light' | 'dark'; panel: boolean; lastPost: string; autoUpdate: boolean; /** 처음 켰을 때의 연결 마법사를 마쳤다 */ welcomed: boolean; /** 오른쪽 창의 탭 */ side: 'info' | 'ai'; /** AI 기능을 보인다 */ ai: boolean; aiProvider: Provider; aiModels: Partial<Record<Provider, string>>; aiTone: string }
export type Blog = { url: string; title: string; version: string }
export type UpdateView = {
  current: string
  /** ready: 다 받았고 글을 보내는 중이라 기다린다 */
  phase: 'idle' | 'checking' | 'latest' | 'available' | 'downloading' | 'ready' | 'installing'
  next?: string; progress?: number; error?: string
  /** 스스로 바꿀 수 없어 내려받는 페이지를 연다 */
  manual: boolean
}
export type State = { update: UpdateView; /** 연결했거나 연결했던 AI */ ais: Partial<Record<Provider, AiLink>>; settings: Settings; lang: Lang; blog?: Blog; folder: string; version: string }

export type SendMode = 'draft' | 'publish'
export type SendResult =
  | { kind: 'sent'; post: PostView }
  /** 웹에서 먼저 고쳤다 */
  | { kind: 'conflict'; updatedAt: string; status: Remote['status'] }
  /** 웹에서 지웠다 */
  | { kind: 'gone' }
export type Resolve = 'overwrite' | 'new'
export type Added = { url: string; name: string }
export type EditCommand = 'cut' | 'copy' | 'paste' | 'selectAll'
export type Outside = 'post' | 'admin' | 'folder' | 'aiKeys' | 'aiBilling' | 'aiPolicy'

export type License = { name: string; version: string; license: string; text: string }

export type Api = {
  state(): Promise<State>
  setSettings(s: Partial<Omit<Settings, 'lastPost'>>): Promise<State>
  connect(url: string, key: string): Promise<State>
  disconnect(): Promise<State>
  /** 저장된 연결로 블로그에 닿는지 확인한다 */
  ping(): Promise<boolean>
  posts(): Promise<Summary[]>
  newPost(): Promise<PostView>
  openPost(id: string): Promise<PostView>
  savePost(id: string, createdAt: string, content: Content): Promise<PostView>
  trashPost(id: string): Promise<void>
  remotePosts(search: string, page: number): Promise<{ posts: RemoteSummary[]; more: boolean }>
  openRemote(remoteId: string): Promise<PostView>
  /** 내 컴퓨터의 글을 블로그의 글로 바꾼다. 바꾸기 전 글은 폴더에 남긴다 */
  pullPost(id: string): Promise<PostView>
  sendPost(id: string, mode: SendMode, resolve?: Resolve): Promise<SendResult>
  tags(): Promise<Tag[]>
  oembed(url: string, type?: string): Promise<unknown>
  /** id: 글의 ID. ai로 시작하면 제공자 */
  openOutside(what: Outside, id?: string): Promise<void>
  /** 연결하기 전에 그 블로그의 API 키 화면을 연다 */
  openKeys(url: string): Promise<void>
  licenses(): Promise<License[]>
  /** 연결을 확인하고 암호화해 저장한 뒤 그 AI를 쓴다. chatgpt는 브라우저로 로그인할 때까지 기다린다 */
  aiConnect(by: Provider, login: AiLogin): Promise<State>
  /** 브라우저로 하는 로그인을 그만둔다 */
  aiCancel(): Promise<void>
  /** ChatGPT에 끊었다고 알리지 못했으면 told가 false다 */
  aiDisconnect(by: Provider): Promise<{ state: State; told: boolean }>
  /** 연결한 AI에서 쓸 수 있는 모델 */
  aiModels(by: Provider): Promise<ModelInfo[]>
  aiChat(id: string): Promise<ChatView>
  /** 답을 다 받으면 끝난다. 받는 내용은 onChat으로 온다 */
  aiSend(id: string, ask: AiAsk): Promise<void>
  aiStop(id: string): Promise<void>
  aiClear(id: string): Promise<void>
  /** 모든 글의 대화 기록을 지운다 */
  aiForget(): Promise<void>
  aiSuggest(title: string, post: string, tags: string[]): Promise<Suggested>
  /** 화면에는 클립보드 권한을 주지 않아 메인이 복사한다 */
  copyText(text: string): Promise<void>
  /** 답에 있는 링크를 브라우저로 연다 */
  openLink(url: string): Promise<void>
  checkUpdate(): Promise<void>
  /** 새 버전을 받아 설치하고 다시 켠다. 스스로 바꿀 수 없으면 내려받는 페이지를 연다 */
  runUpdate(): Promise<void>
  /** 리본의 클립보드 단추. 지금 초점이 있는 곳에 한다 */
  edit(what: EditCommand): Promise<void>
  /** 맥의 메뉴 막대에 표시할 지금 상태 */
  menuState(s: MenuState): Promise<void>
  quit(): Promise<void>
  /** 창을 닫기 전 저장이 끝났다. 실패했으면 false */
  flushed(ok: boolean): Promise<void>
}
export type Command = 'flush' | 'new' | 'open' | 'save' | 'settings' | 'update'
export type Bridge = Api & {
  platform: string
  addFile(postId: string, file: File): Promise<Added>
  onCommand(listener: (c: Command) => void): () => void
  onUpdate(listener: (u: UpdateView) => void): () => void
  onChat(listener: (id: string, c: ChatView) => void): () => void
}

export const MEDIA = 'gwmedia'
export const EMPTY = '{"root":{"children":[{"children":[],"direction":null,"format":"","indent":0,"type":"paragraph","version":1}],"direction":null,"format":"","indent":0,"type":"root","version":1}}'

/** 비교용 본문. 편집기는 글을 열기만 해도 빈 문단의 direction과 항목의 순서를 바꾸므로 맞춰 놓고 비교한다 */
export function plainLexical(lexical: string): string {
  try {
    return JSON.stringify(JSON.parse(lexical, (k, v: unknown) => {
      if (k === 'direction') return undefined
      return v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v
    }))
  } catch {
    return lexical
  }
}
