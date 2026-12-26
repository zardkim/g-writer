// 실제 Ghost(Docker)로 보내고, 고치고, 가져온다. scripts/ghost-test.sh 로 실행한다.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after } from 'node:test'
import { plainLexical, type SendResult } from '../src/shared/api.ts'
import { GhostClient } from '../src/main/ghost.ts'
import { Publisher } from '../src/main/publisher.ts'
import { PostStore } from '../src/main/store.ts'
import { startGhost } from './ghost-server.ts'

const work = await mkdtemp(join(tmpdir(), 'g-writer-ghost-'))
const ghost = await startGhost()
after(async () => { ghost.stop(); await rm(work, { recursive: true, force: true }) })
const store = new PostStore(work)
const pub = new Publisher(store)
const client = new GhostClient(ghost.url, ghost.key, fetch)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const text = (t: string) => ({ children: [{ detail: 0, format: 0, mode: 'normal', style: '', text: t, type: 'extended-text', version: 1 }], direction: 'ltr', format: '', indent: 0, type: 'paragraph', version: 1 })
const doc = (...children: object[]) => JSON.stringify({ root: { children, direction: 'ltr', format: '', indent: 0, type: 'root', version: 1 } })
const image = (src: string) => ({ type: 'image', version: 1, src, width: 1, height: 1, title: '', alt: '', caption: '', cardWidth: 'regular', href: '' })
const make = async (title: string, lexical = doc(text('본문'))) => { const b = store.blank(); await store.update(b.id, (p) => ({ ...p, title, lexical }), () => b); return b.id }
function sent(r: SendResult) { assert.equal(r.kind, 'sent'); return (r as Extract<SendResult, { kind: 'sent' }>).post }

test('연결을 확인한다', async () => {
  assert.equal((await client.site()).title, '시험 블로그')
  await assert.rejects(new GhostClient(ghost.url, `${ghost.key.slice(0, 25)}${'0'.repeat(64)}`, fetch).site(), /API 키/)
})

test('초안, 발행, 수정을 이어서 한다', async () => {
  const id = await make('한글 제목')
  const a = await store.addFile(id, '사진.png', PNG)
  await store.update(id, (p) => ({ ...p, lexical: doc(text('본문'), image(a.url)), featureImage: a.url, tags: [{ name: '앱' }, { name: '소개' }], excerpt: '요약' }))
  const draft = sent(await pub.send(client, id, 'draft'))
  assert.equal(draft.remote?.status, 'draft')
  assert.equal(draft.dirty, false)
  assert.ok(draft.slug)
  assert.ok(draft.tags.every((t) => t.id))
  assert.ok(draft.lexical.includes(a.url)) // 내 컴퓨터의 글은 내 파일을 계속 가리킨다
  const g = await client.get(draft.remote!.id)
  assert.ok(!g.lexical!.includes('gwmedia:'))
  assert.equal((await fetch(g.feature_image!)).status, 200)
  assert.deepEqual(g.tags!.map((t) => t.name), ['앱', '소개'])

  const live = sent(await pub.send(client, id, 'publish'))
  assert.equal(live.remote?.status, 'published')
  assert.equal(live.remote.id, draft.remote!.id)
  assert.equal(Object.keys(live.uploads).length, 1)
  assert.ok((await (await fetch(live.remote.url)).text()).includes('본문'))
  await assert.rejects(pub.send(client, id, 'draft'), /이미 발행된/)

  await store.update(id, (p) => ({ ...p, title: '고친 제목', tags: p.tags.slice(1) }))
  assert.equal(sent(await pub.send(client, id, 'publish')).remote?.status, 'published')
  const h = await client.get(draft.remote!.id)
  assert.deepEqual([h.title, h.tags!.map((t) => t.name), h.custom_excerpt], ['고친 제목', ['소개'], '요약'])
})

test('웹에서 먼저 고친 글은 덮어쓰지 않는다', async () => {
  const id = await make('충돌')
  const p = sent(await pub.send(client, id, 'draft'))
  const web = async (title: string) => { await new Promise((ok) => setTimeout(ok, 1100)); const g = await client.get(p.remote!.id); await client.edit(g.id, { title, updated_at: g.updated_at }) }
  await web('웹에서 고침')
  await store.update(id, (p) => ({ ...p, title: '앱에서 고침' }))
  assert.equal((await pub.send(client, id, 'draft')).kind, 'conflict')
  assert.equal((await client.get(p.remote!.id)).title, '웹에서 고침')
  assert.equal((await store.read(id)).title, '앱에서 고침')

  assert.equal(sent(await pub.send(client, id, 'draft', 'overwrite')).remote!.id, p.remote!.id)
  assert.equal((await client.get(p.remote!.id)).title, '앱에서 고침')

  await web('다시 웹')
  const copy = sent(await pub.send(client, id, 'draft', 'new'))
  assert.notEqual(copy.remote!.id, p.remote!.id)
  assert.equal((await client.get(p.remote!.id)).title, '다시 웹')
})

test('블로그의 글을 가져와 고쳐 보내도 본문이 같다', async () => {
  const lexical = doc({ ...text('제목'), type: 'extended-heading', tag: 'h2' }, { type: 'markdown', version: 1, markdown: '|가|나|\n|---|---|\n|1|2|' }, { type: 'callout', version: 1, calloutText: '<p>알림</p>', calloutEmoji: '💡', backgroundColor: 'blue' }, { type: 'html', version: 1, html: '<b>직접</b>' })
  const g = await client.create({ title: '웹에서 쓴 글', lexical, status: 'published', codeinjection_head: '<!-- 남아야 함 -->' })
  const p = await pub.open(client, g.id)
  assert.equal(p.dirty, false)
  assert.equal(p.remote?.status, 'published')
  await store.update(p.id, (x) => ({ ...x, title: '앱에서 고친 글' }))
  sent(await pub.send(client, p.id, 'publish'))
  const h = await client.get(g.id) as Awaited<ReturnType<typeof client.get>> & { codeinjection_head: string }
  assert.equal(h.title, '앱에서 고친 글')
  assert.equal(plainLexical(h.lexical!), plainLexical(g.lexical!))
  assert.equal(h.codeinjection_head, '<!-- 남아야 함 -->')
  // 글꼴과 크기를 정해도 직접 넣은 코드는 남고, 발행한 화면에 나온다
  await store.update(p.id, (x) => ({ ...x, font: 'nanum-gothic', size: 20 }))
  sent(await pub.send(client, p.id, 'publish'))
  const i = await client.get(g.id)
  assert.ok(i.codeinjection_head!.startsWith('<!-- 남아야 함 -->\n'))
  const html = await (await fetch(i.url)).text()
  assert.ok(html.includes('family=nanum-gothic:400,700') && html.includes('--content-font-size:20px'))
  const again = await pub.pull(client, p.id)
  assert.deepEqual([again.font, again.size, again.dirty], ['nanum-gothic', 20, false])
  await store.update(p.id, (x) => ({ ...x, font: '', size: 0 }))
  sent(await pub.send(client, p.id, 'publish'))
  assert.equal((await client.get(g.id)).codeinjection_head, '<!-- 남아야 함 -->')
  assert.equal((await pub.open(client, g.id)).id, p.id) // 두 번 가져오지 않는다
})

test('응답이 끊겨도 글이 두 번 생기지 않는다', async () => {
  let cut = true
  const flaky = new GhostClient(ghost.url, ghost.key, async (u, i) => { const r = await fetch(u, i); if (cut && i?.method === 'POST' && u.includes('/posts/')) { cut = false; throw new TypeError('끊김') } return r })
  const id = await make('한 번만')
  const a = await store.addFile(id, 'x.png', PNG)
  await store.update(id, (p) => ({ ...p, lexical: doc(text('본문'), image(a.url)) }))
  await assert.rejects(pub.send(flaky, id, 'draft'), /연결하지 못했습니다/)
  assert.ok((await store.read(id)).pending)
  await store.update(id, (p) => ({ ...p, title: '한 번만 (더 씀)' })) // 다시 보내기 전에 글을 더 고쳤다
  sent(await pub.send(flaky, id, 'draft'))
  assert.deepEqual((await client.list('한 번만', 1)).posts.map((p) => p.title), ['한 번만 (더 씀)'])
  assert.equal((await store.read(id)).pending, undefined)
})

test('새 초안으로 보내다 실패하면 원래 글과의 연결을 지킨다', async () => {
  const id = await make('연결')
  const p = sent(await pub.send(client, id, 'draft'))
  const a = await store.addFile(id, 'y.png', Buffer.concat([PNG, Buffer.from('y')]))
  await store.update(id, (p) => ({ ...p, lexical: doc(image(a.url)) }))
  const refuse = (path: string) => new GhostClient(ghost.url, ghost.key, async (u, i) => (i?.method === 'POST' && u.includes(path) ? Response.json({ errors: [{ message: '거부' }] }, { status: 422 }) : fetch(u, i)))
  for (const path of ['/images/', '/posts/']) {
    await assert.rejects(pub.send(refuse(path), id, 'draft', 'new'), /거부/)
    const now = await store.read(id)
    assert.deepEqual([now.remote?.id, now.slug, now.pending], [p.remote!.id, p.slug, undefined])
  }
})

test('파일을 다른 주소에 두는 블로그에도 한 번만 올린다', async () => {
  let ups = 0
  const cdn = new GhostClient(ghost.url, ghost.key, async (u, i) => {
    const r = await fetch(u, i)
    if (!u.includes('/images/upload/')) return r
    ups++
    return Response.json(JSON.parse((await r.text()).replaceAll(ghost.url, 'https://cdn.example.com')), { status: r.status })
  })
  const id = await make('CDN')
  const a = await store.addFile(id, 'c.png', Buffer.concat([PNG, Buffer.from('c')]))
  await store.update(id, (p) => ({ ...p, lexical: doc(image(a.url)) }))
  const p = sent(await pub.send(cdn, id, 'draft'))
  await store.update(id, (p) => ({ ...p, title: 'CDN 2' }))
  sent(await pub.send(cdn, id, 'draft'))
  assert.equal(ups, 1)
  assert.ok((await client.get(p.remote!.id)).lexical!.includes('https://cdn.example.com/'))
  // 다른 블로그에 올린 주소는 쓰지 않는다
  await store.update(id, (p) => ({ ...p, uploadsTo: 'https://other.example.com' }))
  sent(await pub.send(cdn, id, 'draft'))
  assert.equal(ups, 2)
})

test('웹에서 지운 글은 알려 주고 새 글로 보낼 수 있다', async () => {
  const id = await make('지울 글')
  const p = sent(await pub.send(client, id, 'draft'))
  const { token } = await import('../src/main/ghost.ts')
  assert.equal((await fetch(`${ghost.url}/ghost/api/admin/posts/${p.remote!.id}/`, { method: 'DELETE', headers: { Authorization: `Ghost ${token(ghost.key)}` } })).status, 204)
  assert.equal((await pub.send(client, id, 'draft')).kind, 'gone')
  sent(await pub.send(client, id, 'draft', 'new'))
})

test('제목으로 찾고, 태그를 모두 가져온다', async () => {
  await make("따옴표's")
  await client.create({ title: "it's [a] test" })
  assert.equal((await client.list("it's", 1)).posts.length, 1)
  assert.ok((await client.tags()).some((t) => t.name === '소개'))
  assert.equal(await fetch(await client.upload('a-1.mp3', Buffer.from('ID3'))).then((r) => r.status), 200)
  assert.equal(await fetch(await client.upload('b-1.zip', Buffer.from('PK'))).then((r) => r.status), 200)
})
