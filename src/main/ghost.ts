// Ghost Admin API. 메인 프로세스에서만 쓴다.
import { createHmac } from 'node:crypto'
import type { Remote } from '../shared/api.ts'
import { t } from '../shared/i18n.ts'

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>
/** Ghost가 거부한 요청. status 0은 응답을 받지 못했다는 뜻이다 */
export class GhostError extends Error {
  readonly status: number
  readonly code: string
  constructor(message: string, status = 0, code = '') {
    super(message)
    this.status = status
    this.code = code
  }
}
export type GhostPost = {
  id: string; title: string; slug: string; url: string; status: Remote['status']; updated_at: string; created_at: string; lexical: string | null; mobiledoc?: string | null
  feature_image: string | null; custom_excerpt: string | null; meta_title: string | null; meta_description: string | null; codeinjection_head?: string | null; visibility: string; tags?: { id: string; name: string }[]
}
type Page = { meta?: { pagination?: { next: number | null } } }

/** 블로그 주소를 정리한다. API 키가 그대로 지나가므로 내 컴퓨터와 내부망 말고는 HTTPS만 받는다 */
export function blogAddress(input: string): string {
  let u: URL
  try {
    const s = input.trim()
    u = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`)
  } catch {
    throw new Error(t('블로그 주소를 확인하세요'))
  }
  if (u.username || u.password) throw new Error(t('블로그 주소에 아이디나 비밀번호를 넣지 마세요'))
  const h = u.hostname
  const near = h === 'localhost' || h === '[::1]' || /^(127|10)\.\d+\.\d+\.\d+$/.test(h) || /^192\.168\.\d+\.\d+$/.test(h) || /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(h)
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && near)) throw new Error(t('HTTPS 주소만 쓸 수 있습니다'))
  // 관리자 화면 주소를 그대로 붙여 넣어도 된다
  return `${u.origin}${u.pathname.replace(/\/ghost(\/.*)?$/, '').replace(/\/+$/, '')}`
}

const KEY = /^([0-9a-f]{24}):([0-9a-f]{64})$/
/** 요청마다 새로 만드는 5분짜리 토큰 */
export function token(key: string, now = Date.now()): string {
  const [, id, secret] = KEY.exec(key) ?? []
  if (!id || !secret) throw new Error(t('Admin API 키의 형식이 아닙니다'))
  const part = (x: unknown) => Buffer.from(JSON.stringify(x)).toString('base64url')
  const iat = Math.floor(now / 1000)
  const body = `${part({ alg: 'HS256', typ: 'JWT', kid: id })}.${part({ iat, exp: iat + 300, aud: '/admin/' })}`
  return `${body}.${createHmac('sha256', Buffer.from(secret, 'hex')).update(body).digest('base64url')}`
}

const IMAGE = /\.(jpe?g|png|gif|webp|svg|avif|ico)$/i
const MEDIA_FILE = /\.(mp4|webm|ogv|mp3|wav|ogg|m4a)$/i
const quote = (s: string) => `'${s.replace(/[\\']/g, '\\$&')}'`

export class GhostClient {
  readonly url: string
  #key: string
  #fetch: Fetch
  constructor(url: string, key: string, fetch: Fetch) {
    token(key) // 형식이 틀리면 여기서 알린다
    this.url = url
    this.#key = key
    this.#fetch = fetch
  }

  async #call<T>(method: string, path: string, body?: object | FormData, ms = 30_000): Promise<T> {
    const form = body instanceof FormData
    let res: Response
    let text: string
    try {
      res = await this.#fetch(`${this.url}/ghost/api/admin${path}`, {
        method, redirect: 'error', signal: AbortSignal.timeout(ms),
        headers: { Authorization: `Ghost ${token(this.#key)}`, 'Accept-Version': 'v6.0', ...(body && !form ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: form ? body : JSON.stringify(body) } : {}),
      })
      text = await res.text()
    } catch {
      throw new GhostError(t('블로그에 연결하지 못했습니다. 인터넷 연결과 블로그 주소를 확인하세요'))
    }
    let data: unknown
    try { data = JSON.parse(text) } catch {}
    if (res.ok && data) return data as T
    const e = (data as { errors?: { message?: string; context?: string; code?: string }[] } | undefined)?.errors?.[0]
    if (res.status === 413) throw new GhostError(t('파일이 너무 커서 서버가 거부했습니다. 리버스 프록시(NginxProxyGuard)의 업로드 크기 제한을 확인하세요'), 413)
    if (res.status === 401) throw new GhostError(t('API 키가 맞지 않습니다. 블로그 연결을 다시 확인하세요'), 401)
    // 프록시가 대신 답했으면 Ghost가 처리했는지 알 수 없다
    if (!e) throw new GhostError(t('블로그가 알 수 없는 응답을 보냈습니다 (HTTP {0})', res.status), res.status >= 500 || res.ok ? 0 : res.status)
    throw new GhostError([e.message, e.context].filter((x, i, a) => x && a.indexOf(x) === i).join(' '), res.status, e.code ?? '')
  }

  async site(): Promise<{ title: string; version: string }> {
    const { site } = await this.#call<{ site: { title: string; version: string } }>('GET', '/site/')
    await this.#call('GET', '/posts/?limit=1&fields=id') // /site/는 키가 틀려도 답한다
    return site
  }
  async list(search: string, page: number): Promise<{ posts: GhostPost[]; more: boolean }> {
    const q = new URLSearchParams({ limit: '30', page: String(page), order: 'updated_at desc', include: 'tags', fields: 'id,title,status,updated_at' })
    if (search) q.set('filter', `title:~${quote(search)}`)
    const r = await this.#call<{ posts: GhostPost[] } & Page>('GET', `/posts/?${q}`)
    return { posts: r.posts, more: !!r.meta?.pagination?.next }
  }
  async recent(): Promise<GhostPost[]> {
    return (await this.#call<{ posts: GhostPost[] }>('GET', '/posts/?limit=15&order=created_at%20desc&formats=lexical&include=tags')).posts
  }
  async get(id: string): Promise<GhostPost> {
    return (await this.#call<{ posts: GhostPost[] }>('GET', `/posts/${encodeURIComponent(id)}/?formats=lexical,mobiledoc&include=tags`)).posts[0]!
  }
  /** 뉴스레터 항목을 넣지 않으므로 메일은 나가지 않는다 */
  async create(post: object): Promise<GhostPost> {
    return (await this.#call<{ posts: GhostPost[] }>('POST', '/posts/?formats=lexical&include=tags', { posts: [post] }, 60_000)).posts[0]!
  }
  async edit(id: string, post: object): Promise<GhostPost> {
    return (await this.#call<{ posts: GhostPost[] }>('PUT', `/posts/${encodeURIComponent(id)}/?formats=lexical&include=tags`, { posts: [post] }, 60_000)).posts[0]!
  }
  async tags(): Promise<{ id: string; name: string }[]> {
    const all: { id: string; name: string }[] = []
    for (let page: number | null = 1; page; ) {
      const r: { tags: { id: string; name: string }[] } & Page = await this.#call('GET', `/tags/?limit=100&page=${page}&order=name%20asc&fields=id,name`)
      all.push(...r.tags)
      page = r.meta?.pagination?.next ?? null
    }
    return all
  }
  async upload(name: string, data: Uint8Array<ArrayBuffer>): Promise<string> {
    const kind = IMAGE.test(name) ? 'images' : MEDIA_FILE.test(name) ? 'media' : 'files'
    const form = new FormData()
    form.append('file', new Blob([data], { type: mime(name) }), name)
    if (kind === 'images') form.append('purpose', 'image')
    const r = await this.#call<Record<string, { url: string }[]>>('POST', `/${kind}/upload/`, form, 10 * 60_000)
    const url = r[kind]?.[0]?.url
    if (!url) throw new GhostError(t('올린 파일의 주소를 받지 못했습니다'))
    return url
  }
  oembed(url: string, type?: string): Promise<unknown> {
    return this.#call('GET', `/oembed/?${new URLSearchParams({ url, ...(type ? { type } : {}) })}`)
  }
}

const MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', ico: 'image/x-icon',
  mp4: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/x-m4a', pdf: 'application/pdf', zip: 'application/zip', json: 'application/json', txt: 'text/plain',
}
export const mime = (name: string): string => MIME[name.slice(name.lastIndexOf('.') + 1).toLowerCase()] ?? 'application/octet-stream'
