// 글을 블로그로 보내고 가져온다. 실패해도 내 컴퓨터의 글은 바꾸지 않는다.
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { plainLexical, type Content, type Post, type PostView, type Remote, type Resolve, type SendMode, type SendResult } from '../shared/api.ts'
import { t } from '../shared/i18n.ts'
import { readLook, withLook } from '../shared/look.ts'
import { GhostError, type GhostClient, type GhostPost } from './ghost.ts'
import { contentHash, view, type PostStore } from './store.ts'

const LOCAL = /gwmedia:\/\/post\/[\w-]+\/[\w.-]+/g
const isLive = (s: Remote['status']) => s === 'published' || s === 'sent'

/** Ghost의 글을 앱의 글로 바꾼다 */
export function fromGhost(g: GhostPost): Content {
  if (!g.lexical && g.mobiledoc) throw new Error(t('예전 편집기로 쓴 글입니다. Ghost 관리자에서 한 번 열어 저장한 뒤 다시 시도하세요'))
  return {
    title: g.title, lexical: g.lexical || '{"root":{"children":[],"direction":null,"format":"","indent":0,"type":"root","version":1}}',
    tags: (g.tags ?? []).map((t) => ({ id: t.id, name: t.name })), featureImage: g.feature_image ?? '', slug: g.slug, excerpt: g.custom_excerpt ?? '',
    metaTitle: g.meta_title ?? '', metaDescription: g.meta_description ?? '', visibility: (['public', 'members', 'paid'] as const).find((v) => v === g.visibility) ?? 'tiers',
    ...readLook(g.codeinjection_head),
  }
}
/** 앱이 다루는 항목만 보낸다. 나머지는 Ghost에 있는 값이 그대로 남는다 */
function toGhost(c: Content, now?: GhostPost): object {
  const old = now?.codeinjection_head ?? ''
  const head = withLook(old, c.font, c.size)
  return {
    title: c.title.trim() || t('(제목 없음)'), lexical: c.lexical, tags: c.tags, feature_image: c.featureImage || null, custom_excerpt: c.excerpt || null, meta_title: c.metaTitle || null, meta_description: c.metaDescription || null,
    ...(c.slug ? { slug: c.slug } : {}), ...(c.visibility === 'tiers' ? {} : { visibility: c.visibility }), ...(head === old ? {} : { codeinjection_head: head || null }),
  }
}

export class Publisher {
  #store: PostStore
  #busy = new Set<string>()
  constructor(store: PostStore) {
    this.#store = store
  }
  #remote = (g: GhostPost, client: GhostClient): Remote => ({ id: g.id, url: g.url, status: g.status, updatedAt: g.updated_at, blog: client.url })

  async send(client: GhostClient, id: string, mode: SendMode, resolve?: Resolve): Promise<SendResult> {
    if (this.#busy.has(id)) throw new Error(t('이미 보내는 중입니다'))
    this.#busy.add(id)
    try {
      return await this.#send(client, id, mode, resolve)
    } finally {
      this.#busy.delete(id)
    }
  }

  async #send(client: GhostClient, id: string, mode: SendMode, resolve?: Resolve): Promise<SendResult> {
    let post = await this.#store.read(id)
    if (post.remote && post.remote.blog !== client.url && resolve !== 'new') throw new Error(t('다른 블로그에 보낸 글입니다. 처음 연결했던 블로그에서 고치세요'))
    // 새 글로 보낼 때는 주소가 겹치지 않게 비운다. 저장된 글의 연결은 보내기 직전에 끊는다
    const old = resolve === 'new' && post.remote ? { remote: post.remote, slug: post.slug } : undefined
    if (old) post = { ...post, remote: undefined, pending: undefined, slug: '' }
    let remote = post.remote
    if (!remote && post.pending) {
      const found = await this.#findLost(client, post)
      if (found) {
        remote = this.#remote(found, client)
        post = await this.#store.update(id, ({ pending: _p, ...p }) => ({ ...p, remote }))
      }
    }

    let now: GhostPost | undefined
    if (remote) {
      try {
        now = await client.get(remote.id)
      } catch (e) {
        if (e instanceof GhostError && e.status === 404) return { kind: 'gone' }
        throw e
      }
      if (now.updated_at !== remote.updatedAt && resolve !== 'overwrite') return { kind: 'conflict', updatedAt: now.updated_at, status: now.status }
      // 초안으로 알고 보낸 내용이 공개되지 않게 한다
      if (mode === 'draft' && isLive(now.status)) throw new Error(t('이미 발행된 글입니다. 발행 버튼으로 수정하세요'))
    }

    const body = toGhost(await this.#upload(client, post), now)
    let saved: GhostPost
    if (now) {
      try {
        // 이미 공개됐거나 예약한 글은 상태를 보내지 않아 그대로 둔다
        saved = await client.edit(now.id, { ...body, updated_at: now.updated_at, ...(mode === 'publish' && !isLive(now.status) ? { status: 'published' } : {}) })
      } catch (e) {
        if (e instanceof GhostError && e.code === 'UPDATE_COLLISION') {
          const g = await client.get(now.id)
          return { kind: 'conflict', updatedAt: g.updated_at, status: g.status }
        }
        throw e
      }
    } else {
      // 응답을 못 받으면 글이 생겼는지 알 수 없다. 보내기 전에 적어 두고 다음에 찾는다
      await this.#store.update(id, (p) => ({ ...p, ...(old ? { remote: undefined, slug: '' } : {}), pending: { at: new Date().toISOString(), hash: sentKey(body as { title: string; lexical: string }), ...(old ? { old } : {}) } }))
      try {
        saved = await client.create({ ...body, status: mode === 'publish' ? 'published' : 'draft' })
      } catch (e) {
        if (e instanceof GhostError && e.status !== 0) await this.#store.update(id, ({ pending: _p, ...p }) => ({ ...p, ...(old ?? {}) })) // 거부됐으니 생기지 않았다
        throw e
      }
    }

    const sent = post
    const result = await this.#store.update(id, ({ pending: _p, ...p }) => {
      // 보내는 동안 더 고친 내용은 그대로 두고, 고치지 않은 항목만 Ghost가 정한 값으로 맞춘다
      const slug = p.slug === sent.slug ? saved.slug : p.slug
      const tags = JSON.stringify(p.tags) === JSON.stringify(sent.tags) ? fromGhost(saved).tags : p.tags
      const base = { ...sent, slug: saved.slug, tags: fromGhost(saved).tags }
      return { ...p, slug, tags, remote: this.#remote(saved, client), sentHash: contentHash(base) }
    })
    return { kind: 'sent', post: view(result) }
  }

  /** 올리지 않은 파일을 올리고, 본문의 주소를 바꾼 사본을 돌려준다. 저장된 글은 내 컴퓨터의 파일을 계속 가리킨다 */
  async #upload(client: GhostClient, post: Post): Promise<Content> {
    // 다른 블로그에 올린 주소는 다시 쓰지 않는다. 블로그가 파일을 다른 주소(CDN)에 둘 수도 있다
    const uploads = Object.fromEntries(Object.entries(post.uploads).filter(([, u]) => post.uploadsTo === client.url || u.startsWith(`${client.url}/`)))
    for (const url of new Set(`${post.lexical}\n${post.featureImage}`.match(LOCAL))) {
      if (uploads[url]) continue
      const file = this.#store.mediaFile(url)
      const data = await readFile(file).catch(() => { throw new Error(t('글에 넣은 파일을 찾을 수 없습니다: {0}', basename(file))) })
      uploads[url] = await client.upload(basename(file), data)
      await this.#store.update(post.id, (p) => ({ ...p, uploads: { ...uploads }, uploadsTo: client.url })) // 중간에 실패해도 다시 올리지 않는다
    }
    const swap = (s: string) => s.replace(LOCAL, (u) => uploads[u]!)
    return { ...post, lexical: swap(post.lexical), featureImage: swap(post.featureImage) }
  }

  /** 지난번에 응답을 받지 못한 새 글이 블로그에 생겼는지 찾는다 */
  async #findLost(client: GhostClient, post: Post): Promise<GhostPost | undefined> {
    const used = new Set((await this.#store.all()).map((p) => p.remote?.id))
    const since = Date.parse(post.pending!.at) - 24 * 3600_000 // 서버와 내 컴퓨터의 시계가 다를 수 있다
    return (await client.recent()).find((g) => !used.has(g.id) && Date.parse(g.created_at) >= since && sentKey({ title: g.title, lexical: g.lexical ?? '' }) === post.pending!.hash)
  }

  /** 블로그의 글을 연다. 이미 가져온 글이면 내 컴퓨터의 글을 연다 */
  async open(client: GhostClient, remoteId: string): Promise<PostView> {
    const old = (await this.#store.all()).find((p) => p.remote?.id === remoteId && p.remote.blog === client.url)
    const g = await client.get(remoteId)
    if (old) {
      // 고친 것이 없으면 최신 글로 바꾼다. 고친 것이 있으면 보낼 때 충돌로 알린다
      return !view(old).dirty && old.remote!.updatedAt !== g.updated_at ? this.#take(client, old.id, g) : view(old)
    }
    const c = fromGhost(g)
    const blank = this.#store.blank()
    return view(await this.#store.update(blank.id, (p) => ({ ...p, ...c, remote: this.#remote(g, client), sentHash: contentHash(c) }), () => blank))
  }
  async pull(client: GhostClient, id: string): Promise<PostView> {
    const post = await this.#store.read(id)
    if (!post.remote || post.remote.blog !== client.url) throw new Error(t('이 블로그에 보낸 글이 아닙니다'))
    return this.#take(client, id, await client.get(post.remote.id))
  }
  async #take(client: GhostClient, id: string, g: GhostPost): Promise<PostView> {
    const c = fromGhost(g)
    await this.#store.keep(id)
    return view(await this.#store.update(id, ({ pending: _p, ...p }) => ({ ...p, ...c, remote: this.#remote(g, client), sentHash: contentHash(c) })))
  }
}

const sentKey = (p: { title: string; lexical: string }): string => contentHash({ title: p.title, lexical: plainLexical(p.lexical), tags: [], featureImage: '', slug: '', excerpt: '', metaTitle: '', metaDescription: '', visibility: 'public', font: '', size: 0 })
