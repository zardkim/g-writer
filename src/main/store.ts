// 설정과 글을 파일로 저장한다. 글 하나가 폴더 하나다: <글 저장 폴더>/<글 ID>/post.json, media/
import { createHash, randomUUID } from 'node:crypto'
import { copyFile, mkdir, open, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import { EMPTY, MEDIA, plainLexical, type Added, type Blog, type Content, type Post, type PostView, type Settings, type Summary, type Tag } from '../shared/api.ts'
import { isModel, isProvider, PROVIDERS, type Provider } from '../shared/ai.ts'
import { t } from '../shared/i18n.ts'
import { cleanFont, cleanSize } from '../shared/look.ts'
import { replace } from './replace.ts'

/** 쓰다가 꺼져도 이전 파일이 남도록 새 파일에 쓰고 바꾼다. 이전 파일은 .bak으로 남긴다 */
export async function writeSafe(file: string, text: string, backup = true): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  const f = await open(tmp, 'w', 0o600)
  try {
    await f.writeFile(text)
    await f.sync()
  } finally {
    await f.close()
  }
  if (backup) await copyFile(file, `${file}.bak`).catch((e: NodeJS.ErrnoException) => { if (e.code !== 'ENOENT') throw e })
  await replace(tmp, file)
}

/** 파일을 읽는다. 깨졌으면 옆에 남겨 두고 사본에서 되살린다 */
export async function readSafe<T>(file: string, check: (x: unknown) => T): Promise<T | undefined> {
  for (const f of [file, `${file}.bak`]) {
    let text: string
    try {
      text = await readFile(f, 'utf8')
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue
      throw e
    }
    try {
      return check(JSON.parse(text))
    } catch {
      await rename(f, `${f}.broken`)
    }
  }
}

// ---- 설정 ----

export type SavedBlog = Blog & { /** OS 보안 저장소로 암호화한 API 키 */ secret: string }
/** secret: 암호화한 API 키나 ChatGPT 로그인. on이 아니면 로그아웃한 ChatGPT 계정이다 */
export type SavedAi = { on: boolean; secret?: string; account?: string; url?: string }
type Config = { settings: Settings; blog?: SavedBlog; ais: Partial<Record<Provider, SavedAi>>; /** ChatGPT가 이 설치본을 가리키는 번호 */ host?: string }
export class ConfigStore {
  data: Config = { settings: { language: 'auto', mode: 'system', panel: false, lastPost: '', autoUpdate: true, welcomed: false, side: 'info', ai: true, aiProvider: 'claude', aiModels: {}, aiTone: '' }, ais: {} }
  #file: string
  #writing: Promise<void> = Promise.resolve()
  constructor(file: string) {
    this.#file = file
  }
  async load(): Promise<void> {
    const d = await readSafe(this.#file, (x) => {
      if (!x || typeof x !== 'object') throw new Error()
      return x as Partial<Config>
    })
    if (!d) return
    const s = d.settings
    if (s && ['system', 'light', 'dark'].includes(s.mode)) this.data.settings.mode = s.mode
    if (s && ['auto', 'ko', 'en'].includes(s.language)) this.data.settings.language = s.language
    if (typeof s?.panel === 'boolean') this.data.settings.panel = s.panel
    if (typeof s?.autoUpdate === 'boolean') this.data.settings.autoUpdate = s.autoUpdate
    if (typeof s?.welcomed === 'boolean') this.data.settings.welcomed = s.welcomed
    if (s?.side === 'ai') this.data.settings.side = 'ai'
    if (typeof s?.ai === 'boolean') this.data.settings.ai = s.ai
    if (isProvider(s?.aiProvider)) this.data.settings.aiProvider = s.aiProvider
    for (const p of PROVIDERS) {
      const model = s?.aiModels?.[p]
      if (isModel(p, model)) this.data.settings.aiModels[p] = model
      const a = d.ais?.[p]
      if (a && typeof a.on === 'boolean' && [a.secret, a.account, a.url].every((x) => x === undefined || typeof x === 'string')) this.data.ais[p] = a
    }
    if (typeof d.host === 'string') this.data.host = d.host
    if (typeof s?.aiTone === 'string') this.data.settings.aiTone = s.aiTone.slice(0, 2000)
    if (typeof s?.lastPost === 'string') this.data.settings.lastPost = s.lastPost
    const b = d.blog
    if (b && [b.url, b.title, b.version, b.secret].every((v) => typeof v === 'string')) this.data.blog = b
  }
  save(): Promise<void> {
    // 끊은 블로그의 키가 사본에 남지 않도록 사본은 만들지 않는다
    const run = () => writeSafe(this.#file, JSON.stringify(this.data, null, 2), false)
    this.#writing = this.#writing.then(run, run)
    return this.#writing
  }
}

// ---- 글 ----

const ID = /^\d{4}-\d{2}-\d{2}-[0-9a-f]{12}$/
const NAME = /^[\w-]+(\.[a-z0-9]*)?$/ // 0.6.0까지는 확장자가 한글이면 점만 남았다
const VISIBILITY = ['public', 'members', 'paid', 'tiers']
const str = (x: unknown, max: number): string => {
  if (typeof x !== 'string' || x.length > max) throw new Error(t('잘못된 글입니다'))
  return x
}
/** 화면이나 파일에서 온 글을 확인한다 */
export function cleanContent(x: unknown): Content {
  const c = x as Content
  if (!c || typeof c !== 'object' || !Array.isArray(c.tags) || !VISIBILITY.includes(c.visibility)) throw new Error(t('잘못된 글입니다'))
  const lexical = str(c.lexical, 50_000_000)
  if (!Array.isArray((JSON.parse(lexical) as { root?: { children?: unknown } }).root?.children)) throw new Error(t('잘못된 글입니다'))
  return {
    title: str(c.title, 2000), lexical, featureImage: str(c.featureImage, 4000), slug: str(c.slug, 200), excerpt: str(c.excerpt, 2000), metaTitle: str(c.metaTitle, 2000), metaDescription: str(c.metaDescription, 2000), visibility: c.visibility, font: cleanFont(c.font), size: cleanSize(c.size), // 0.4.0까지의 글에는 글꼴과 크기가 없다
    tags: c.tags.map((t: Tag) => ({ ...(t.id ? { id: str(t.id, 50) } : {}), name: str(t.name, 200) })),
  }
}
export function contentHash(c: Content): string {
  return createHash('sha256').update(JSON.stringify([c.title, plainLexical(c.lexical), c.tags.map((t) => t.name), c.featureImage, c.slug, c.excerpt, c.metaTitle, c.metaDescription, c.visibility, ...(c.font || c.size ? [c.font, c.size] : [])])).digest('hex')
}
export const view = (p: Post): PostView => ({ ...p, dirty: contentHash(p) !== p.sentHash })

export class PostStore {
  readonly folder: string
  /** 글마다 차례로 읽고 쓴다. 자동 저장과 전송이 겹쳐도 서로 덮어쓰지 않는다 */
  #queue = new Map<string, Promise<unknown>>()
  constructor(folder: string) {
    this.folder = folder
  }
  dir(id: string): string {
    if (!ID.test(id)) throw new Error(t('잘못된 글입니다'))
    return join(this.folder, id)
  }
  #file = (id: string) => join(this.dir(id), 'post.json')
  #serial<T>(id: string, run: () => Promise<T>): Promise<T> {
    const next = (this.#queue.get(id) ?? Promise.resolve()).then(run, run)
    this.#queue.set(id, next)
    void next.catch(() => {}).then(() => { if (this.#queue.get(id) === next) this.#queue.delete(id) })
    return next
  }
  /** 저장이 모두 끝날 때까지 기다린다 */
  async idle(): Promise<void> {
    await Promise.allSettled(this.#queue.values())
  }

  /** 새 글. 처음 저장할 때 폴더가 생긴다 */
  blank(now = new Date()): Post {
    const day = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
    return { format: 1, id: `${day}-${randomUUID().replaceAll('-', '').slice(0, 12)}`, createdAt: now.toISOString(), savedAt: '', title: '', lexical: EMPTY, tags: [], featureImage: '', slug: '', excerpt: '', metaTitle: '', metaDescription: '', visibility: 'public', font: '', size: 0, uploads: {} }
  }
  async #read(id: string): Promise<Post | undefined> {
    return readSafe(this.#file(id), (x) => {
      const p = x as Post
      if (p?.format !== 1 || p.id !== id || typeof p.uploads !== 'object') throw new Error()
      return { ...p, ...cleanContent(p) }
    })
  }
  read(id: string): Promise<Post> {
    return this.#serial(id, async () => {
      const p = await this.#read(id)
      if (!p) throw new Error(t('글을 찾을 수 없습니다'))
      return p
    })
  }
  /** 지금 저장된 글을 읽어 고치고 저장한다. make는 아직 없는 글일 때 쓴다 */
  update(id: string, change: (p: Post) => Post, make?: () => Post): Promise<Post> {
    return this.#serial(id, async () => {
      const old = (await this.#read(id)) ?? make?.()
      if (!old) throw new Error(t('글을 찾을 수 없습니다'))
      const p = { ...change(old), id, savedAt: new Date().toISOString() }
      await writeSafe(this.#file(id), JSON.stringify(p, null, 1))
      return p
    })
  }
  async all(): Promise<Post[]> {
    const names = await readdir(this.folder).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return [] as string[]; throw e })
    const posts = await Promise.all(names.filter((n) => ID.test(n)).map((n) => this.read(n).catch(() => undefined)))
    return posts.filter((p) => p !== undefined).sort((a, b) => b.savedAt.localeCompare(a.savedAt))
  }
  async list(): Promise<Summary[]> {
    return (await this.all()).map((p) => ({ id: p.id, title: p.title, savedAt: p.savedAt, status: p.remote?.status ?? 'local', dirty: view(p).dirty }))
  }
  /** 블로그의 글로 바꾸기 전에 지금 글을 남긴다 */
  async keep(id: string): Promise<void> {
    await this.#serial(id, () => copyFile(this.#file(id), join(this.dir(id), `post-${new Date().toISOString().replace(/[:.]/g, '')}.json`)))
  }

  // ---- 올리기 전의 파일 ----

  /** 파일을 글 폴더에 복사하고 편집기가 쓸 주소를 만든다. 같은 파일은 한 번만 둔다 */
  async addFile(id: string, name: string, from: string | Uint8Array): Promise<Added> {
    const data = typeof from === 'string' ? await readFile(from) : from
    const ext = extname(name).toLowerCase().replace(/[^.a-z0-9]/g, '').replace(/^\.$/, '')
    const stem = name.slice(0, name.length - extname(name).length).replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'file'
    const safe = `${stem}-${createHash('sha256').update(data).digest('hex').slice(0, 10)}${ext}`
    const file = join(this.dir(id), 'media', safe)
    await mkdir(dirname(file), { recursive: true })
    if ((await stat(file).catch(() => undefined))?.size !== data.length) {
      await writeFile(`${file}.tmp`, data)
      await replace(`${file}.tmp`, file)
    }
    return { url: `${MEDIA}://post/${id}/${safe}`, name }
  }
  /** gwmedia://post/<글 ID>/<파일 이름> */
  mediaFile(url: string): string {
    const m = /^gwmedia:\/\/post\/([^/]+)\/([^/?#]+)$/.exec(url)
    if (!m || !NAME.test(m[2]!)) throw new Error(t('잘못된 파일 주소입니다'))
    return join(this.dir(m[1]!), 'media', m[2]!)
  }
}
