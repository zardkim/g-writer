import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after } from 'node:test'
import { EMPTY, plainLexical } from '../src/shared/api.ts'
import { ConfigStore, PostStore, view } from '../src/main/store.ts'

const work = await mkdtemp(join(tmpdir(), 'g-writer-'))
after(() => rm(work, { recursive: true, force: true }))
const store = new PostStore(join(work, 'posts'))

test('저장하고 다시 읽는다', async () => {
  const b = store.blank()
  await assert.rejects(store.read(b.id), /찾을 수 없습니다/)
  await store.update(b.id, (p) => ({ ...p, title: '첫 글' }), () => b)
  assert.equal((await store.read(b.id)).title, '첫 글')
  assert.deepEqual((await store.list()).map((p) => [p.title, p.status, p.dirty]), [['첫 글', 'local', true]])
})

test('파일이 깨지면 바로 앞 저장본으로 되살리고 깨진 파일은 남긴다', async () => {
  const b = store.blank()
  await store.update(b.id, (p) => ({ ...p, title: '하나' }), () => b)
  await store.update(b.id, (p) => ({ ...p, title: '둘' }))
  await writeFile(join(store.dir(b.id), 'post.json'), '{"format":1,')
  assert.equal((await store.read(b.id)).title, '하나')
  assert.ok((await readdir(store.dir(b.id))).includes('post.json.broken'))
})

test('글꼴이 없던 때의 글을 열어도 고친 글이 되지 않는다', async () => {
  const b = store.blank()
  const { font: _f, size: _s, ...old } = await store.update(b.id, (p) => ({ ...p, title: '예전 글' }), () => b)
  // 0.4.0이 적은 해시와 같아야 한다
  const hash = createHash('sha256').update(JSON.stringify([old.title, plainLexical(old.lexical), [], '', '', '', '', '', 'public'])).digest('hex')
  await writeFile(join(store.dir(b.id), 'post.json'), JSON.stringify({ ...old, sentHash: hash }))
  const p = await store.read(b.id)
  assert.deepEqual([p.font, p.size, view(p).dirty, view({ ...p, size: 20 }).dirty], ['', 0, false, true])
})

test('겹친 저장은 차례로 처리한다', async () => {
  const b = store.blank()
  await store.update(b.id, (p) => p, () => b)
  await Promise.all(Array.from({ length: 20 }, (_, i) => store.update(b.id, (p) => ({ ...p, title: p.title + String.fromCharCode(65 + i) }))))
  assert.equal((await store.read(b.id)).title, 'ABCDEFGHIJKLMNOPQRST')
})

test('폴더 밖은 가리킬 수 없다', () => {
  assert.throws(() => store.dir('../x'))
  for (const u of ['gwmedia://post/../../etc/passwd', 'gwmedia://post/2026-12-26-0123456789ab/..', 'gwmedia://post/2026-12-26-0123456789ab/%2e%2e', 'file:///etc/passwd']) assert.throws(() => store.mediaFile(u), u)
})

test('넣은 파일의 이름을 안전하게 바꾼다', async () => {
  const b = store.blank()
  const a = await store.addFile(b.id, '화면 캡처 (1).PNG', new Uint8Array([1, 2, 3]))
  assert.match(a.url, /^gwmedia:\/\/post\/[\w-]+\/1-[0-9a-f]{10}\.png$/)
  assert.equal(a.name, '화면 캡처 (1).PNG')
  assert.deepEqual([...await readFile(store.mediaFile(a.url))], [1, 2, 3])
  assert.match((await store.addFile(b.id, '사진', new Uint8Array([4]))).url, /\/file-[0-9a-f]{10}$/)
})

test('확장자가 한글이거나 점으로 끝나는 파일도 다시 찾는다', async () => {
  const b = store.blank()
  for (const n of ['문서.한글', 'a.', 'a.tar.gz']) {
    const a = await store.addFile(b.id, n, Buffer.from(n))
    assert.equal(await readFile(store.mediaFile(a.url), 'utf8'), n)
    assert.doesNotMatch(a.url, /\.$/)
  }
  assert.ok(store.mediaFile(`gwmedia://post/${b.id}/file-0123456789.`)) // 0.6.0까지 만든 이름
})

test('편집기가 direction만 바꾸면 고친 것으로 보지 않는다', async () => {
  const p = { ...store.blank() }
  const { contentHash } = await import('../src/main/store.ts')
  p.sentHash = contentHash(p)
  assert.equal(view({ ...p, lexical: EMPTY.replaceAll('null', '"ltr"') }).dirty, false)
  assert.equal(view({ ...p, title: 'x' }).dirty, true)
  assert.equal(plainLexical('{"b":[{"d":1,"c":2}],"a":1}'), plainLexical('{"a":1,"b":[{"c":2,"d":1}]}'))
})

test('설정을 저장하고, 끊은 블로그의 키를 남기지 않는다', async () => {
  const file = join(work, 'config.json')
  const c = new ConfigStore(file)
  await c.load()
  c.data.blog = { url: 'https://a.b', title: 't', version: '6', secret: 'SECRET' }
  c.data.settings.mode = 'dark'
  await c.save()
  const d = new ConfigStore(file)
  await d.load()
  assert.equal(d.data.blog?.secret, 'SECRET')
  assert.equal(d.data.settings.mode, 'dark')
  delete d.data.blog
  await d.save()
  for (const n of (await readdir(work)).filter((n) => n.startsWith('config'))) assert.ok(!(await readFile(join(work, n), 'utf8')).includes('SECRET'), n)
})
test('AI 연결과 고른 모델을 읽고, 잘못된 값은 버린다', async () => {
  const file = join(work, 'config.json')
  await writeFile(file, JSON.stringify({ settings: { aiProvider: 'gemini', aiModels: { openai: 'claude-opus-5-6', claude: 'claude-opus-5-6', local: 'a:1' } }, ais: { gemini: { on: 1 }, claude: { on: true, secret: 'S' }, local: { on: true, url: 'http://a/v1' }, other: { on: true } } }))
  const c = new ConfigStore(file)
  await c.load()
  assert.deepEqual([c.data.ais, c.data.settings.aiProvider, c.data.settings.aiModels], [{ claude: { on: true, secret: 'S' }, local: { on: true, url: 'http://a/v1' } }, 'gemini', { claude: 'claude-opus-5-6', local: 'a:1' }])
})
