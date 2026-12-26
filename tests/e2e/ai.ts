// AI 창을 가짜 AI 서버로 시험한다. 비용이 들지 않고 인터넷도 쓰지 않는다
import assert from 'node:assert/strict'
import { createSign, generateKeyPairSync } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, type ElectronApplication, type Page } from 'playwright-core'

const shots = process.env.SHOTS ?? ''
const work = await mkdtemp(join(tmpdir(), 'g-writer-ai-'))
const folder = join(work, 'posts')
const KEY = 'sk-ant-api03-test_KEY-0123456789'
await mkdir(join(work, 'profile'))
await writeFile(join(work, 'profile', 'config.json'), JSON.stringify({ settings: { language: 'ko', welcomed: true, autoUpdate: false } }))

// ---- 가짜 Claude ----
type Body = { model: string; system: string; messages: { role: string; content: string }[]; fallbacks?: string; output_config: { format?: object } }
const calls: { url: string; key: unknown; body?: Body }[] = []
/** 다음 답. hold면 풀어 줄 때까지 끝내지 않는다 */
let reply: { text: string; stop?: string; hold?: boolean; cutLine?: boolean; status?: number } = { text: '' }
let release = () => {}
let gate = Promise.resolve()
let closed = 0
// ---- 가짜 ChatGPT, OpenAI, Gemini, Ollama ----
type Other = { path: string; key?: string; body: any }
const others: Other[] = []
let word = ''
let limited = false
let nonce = ''
const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
function other(path: string, key: string | undefined, raw: string, r: ServerResponse): boolean {
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const u = new URL(path, base)
  const json = (x: object, status = 200) => { r.writeHead(status, { 'content-type': 'application/json' }); r.end(JSON.stringify(x)); return true }
  const events = (...x: object[]) => { r.writeHead(200, { 'content-type': 'text/event-stream' }); r.end(x.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('')); return true }
  if (u.pathname === '/.well-known/openid-configuration') return json({ issuer: base, authorization_endpoint: `${base}/auth`, token_endpoint: `${base}/token`, revocation_endpoint: `${base}/revoke`, jwks_uri: `${base}/jwks` })
  if (u.pathname === '/jwks') return json({ keys: [{ ...rsa.publicKey.export({ format: 'jwk' }), kid: 'k' }] })
  if (u.pathname === '/auth') { nonce = u.searchParams.get('nonce')!; r.writeHead(302, { location: `${u.searchParams.get('redirect_uri')}?${new URLSearchParams({ code: 'c', client_id: 'oaiapp_1', state: u.searchParams.get('state')! })}` }); r.end(); return true }
  if (u.pathname === '/token') {
    const h = [{ alg: 'RS256', kid: 'k' }, { iss: base, aud: 'oaiapp_1', sub: 's', email: 'me@example.com', nonce, exp: Date.now() / 1000 + 600 }].map((x) => Buffer.from(JSON.stringify(x)).toString('base64url')).join('.')
    return json({ access_token: 'plan-token', refresh_token: 'plan-refresh', expires_in: 3600, scope: 'openid chatgpt.tokens.use.direct', id_token: `${h}.${createSign('RSA-SHA256').update(h).sign(rsa.privateKey, 'base64url')}` })
  }
  if (u.pathname === '/revoke') { others.push({ path, body: raw }); r.end(); return true }
  if (!/^\/(plan|openai|gemini|v1\/(models|chat))/.test(u.pathname) || (u.pathname === '/v1/models' && key?.startsWith('sk-ant'))) return false
  others.push({ path: u.pathname, ...(key ? { key } : {}), body: raw ? JSON.parse(raw) : undefined })
  if (u.pathname === '/plan/models') return json({ models: [{ slug: 'gpt-hidden', display_name: 'x', visibility: 'hide' }, { slug: 'gpt-6.2-sol', display_name: 'GPT-6.2 Sol', visibility: 'list' }] })
  if (u.pathname === '/v1/models') return json({ data: [{ id: 'gemma3:4b' }, { id: 'qwen3:8b' }] })
  if (u.pathname.endsWith('/models')) return json({ data: [] })
  if (limited) return json({ error: { code: 'subscription_sharing_usage_limit_exceeded' } }, 429)
  if (u.pathname.endsWith('/responses')) return events({ type: 'response.output_text.delta', delta: word }, { type: 'response.completed', response: { usage: { input_tokens: 100, output_tokens: 10 } } })
  return events({ choices: [{ delta: { content: word }, finish_reason: 'stop' }] }, { choices: [], usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } })
}

const server = createServer(async (q, r) => {
  let raw = ''
  for await (const c of q) raw += c
  if (other(q.url!, q.headers.authorization?.replace('Bearer ', ''), raw, r)) return
  calls.push({ url: q.url!, key: q.headers.authorization?.replace('Bearer ', ''), ...(raw ? { body: JSON.parse(raw) as Body } : {}) })
  const json = (status: number, x: object) => { r.writeHead(status, { 'content-type': 'application/json', 'x-should-retry': 'false' }); r.end(JSON.stringify(x)) }
  if (q.headers.authorization !== `Bearer ${KEY}`) return json(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } })
  if (q.url!.startsWith('/v1/models')) return json(200, { data: [], has_more: false, first_id: null, last_id: null })
  if (reply.status) return json(reply.status, { type: 'error', error: { type: 'billing_error', message: 'Your credit balance is too low' } })
  await stream(r, reply)
})
async function stream(r: ServerResponse, a: typeof reply) {
  const open = gate
  const send = (type: string, x: object) => r.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...x })}\n\n`)
  r.on('close', () => { if (!r.writableEnded) closed++ })
  r.writeHead(200, { 'content-type': 'text/event-stream' })
  send('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-sonnet-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } })
  send('content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } })
  send('content_block_delta', { index: 0, delta: { type: 'signature_delta', signature: 'c2ln' } })
  send('content_block_stop', { index: 0 })
  send('content_block_start', { index: 1, content_block: { type: 'text', text: '' } })
  for (const s of a.text.match(/[\s\S]{1,7}/g) ?? []) { send('content_block_delta', { index: 1, delta: { type: 'text_delta', text: s } }); await new Promise((ok) => setTimeout(ok, 5)) }
  if (a.hold) await Promise.race([open, new Promise((ok) => r.on('close', ok))])
  if (r.destroyed) return
  if (a.cutLine) return void r.destroy()
  send('content_block_stop', { index: 1 })
  send('message_delta', { delta: { stop_reason: a.stop ?? 'end_turn', stop_sequence: null }, usage: { output_tokens: 500 } })
  send('message_stop', {})
  r.end()
}
await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
const messages = () => calls.filter((c) => c.url.startsWith('/v1/messages'))

// ---- 앱 ----
const errors: string[] = []
let app: ElectronApplication
let page: Page
let stop = async () => {}
async function launch() {
  app = await _electron.launch({ colorScheme: null, args: ['--no-sandbox', `--user-data-dir=${join(work, 'profile')}`, '.'], env: { ...process.env as Record<string, string>, G_WRITER_TEST_FOLDER: folder, G_WRITER_TEST_AI: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, ANTHROPIC_API_KEY: 'sk-ant-other', ANTHROPIC_BASE_URL: 'http://127.0.0.1:1' } })
  stop = () => app.close().catch(() => {})
  page = await app.firstWindow()
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await body().waitFor()
}
const body = () => page.locator('.paper [contenteditable=true]').first()
const ai = () => page.locator('.ai')
const press = (name: string) => ai().getByRole('button', { name, exact: true }).click()
const tips = async (where: string) => assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#root :is(button,input:not([type=file]),select,textarea,summary,[role=tab])')].filter((e) => (!e.closest('.paper') || e.matches('.title')) && !e.closest('[data-tip]')).map((e) => e.outerHTML.slice(0, 120))), [], where)
const shot = async (n: string) => { if (n !== '실패') await tips(n); if (shots) await page.screenshot({ path: join(shots, `ai-${n}.png`) }) }
const step = async (name: string, f: () => Promise<void>) => { const t = Date.now(); try { await f() } catch (e) { await shot('실패').catch(() => {}); console.log(`✖ ${name}\n`, errors.slice(0, 5), calls.slice(-3).map((c) => [c.url, c.key])); throw e } console.log(`✔ ${name} (${Date.now() - t}ms)`) }
const input = () => ai().getByRole('textbox', { name: 'AI에 물어보기' })
const idle = () => ai().getByRole('button', { name: '보내기' }).waitFor()
const question = async (q: string, a: typeof reply) => { reply = a; gate = new Promise((ok) => { release = ok }); const n = messages().length; await input().fill(q); await input().press('Enter'); while (messages().length === n) await page.waitForTimeout(10); if (!a.hold) await idle() }
const text = () => body().innerText().then((s) => s.replace(/\n+/g, '\n').trim())
const saved = () => page.locator('.status').getByText('저장됨', { exact: true }).waitFor()
const undo = () => page.getByRole('button', { name: /^실행 취소/ }).click()
const select = async (n: number) => { await body().locator('p,h2').nth(n).click({ clickCount: 3 }); await page.waitForTimeout(250) }
const posts = async () => (await readdir(folder)).sort()

try {
  await launch()
  await step('동의하고 연결하기 전에는 아무것도 보내지 않는다', async () => {
    await page.locator('.ribbon').getByRole('button', { name: 'AI', exact: true }).click()
    await ai().getByText('연결하기 전에는').waitFor()
    await shot('1-연결 전')
    await press('AI 설정')
    const d = page.getByRole('dialog', { name: 'AI 설정' })
    await d.getByLabel('Claude API 키').fill('sk-ant-wrong')
    assert.ok(await d.getByRole('button', { name: '연결', exact: true }).isDisabled())
    await page.keyboard.press('Enter')
    await page.waitForTimeout(200)
    assert.equal(calls.length, 0)
    await d.getByLabel('위 내용을 Anthropic에').check()
    await shot('2-동의')
    await d.getByRole('button', { name: '연결', exact: true }).click()
    const bad = page.getByRole('alertdialog', { name: 'AI에 연결하지 못했습니다' })
    await bad.getByText('API 키가 맞지 않습니다').waitFor()
    await bad.getByRole('button', { name: '돌아가기' }).click()
    await d.getByLabel('Claude API 키').fill(KEY)
    await d.getByRole('button', { name: '연결', exact: true }).click()
    await page.getByRole('alertdialog', { name: 'AI에 연결했습니다' }).getByRole('button', { name: '확인' }).click()
    assert.equal(messages().length, 0)
    assert.ok(!(await readFile(join(work, 'profile', 'config.json'), 'utf8')).includes('sk-ant'))
    assert.ok(!JSON.stringify(await page.evaluate(() => window.gw.state())).includes('sk-ant'))
  })
  await step('저장하지 않은 새 글에서 묻고 답을 받는다', async () => {
    await page.getByLabel('제목', { exact: true }).fill('AI 시험')
    await question('무엇을 쓸까?', { text: '**여행** 이야기를 써 보세요.\n\n<draft>\n## 첫날\n\n바다를 *봤다*.\n\n- 하나\n- 둘\n</draft>\n<img src=x onerror=alert(1)>', hold: true })
    await ai().getByText('바다를').waitFor()
    assert.equal(await ai().getByRole('button', { name: '아래에 넣기' }).count(), 0) // 다 받기 전에는 넣을 수 없다
    await shot('3-받는 중')
    release()
    await idle()
    const { body: b, key } = messages()[0]!
    assert.deepEqual([key, b!.model, b!.fallbacks, b!.messages.length], [KEY, 'claude-sonnet-5-6', 'default', 1])
    assert.match(b!.messages[0]!.content, /<post>\n# AI 시험[\s\S]*무엇을 쓸까\?$/)
    assert.equal(await ai().locator('img').count(), 0)
    await ai().getByText(/1,500토큰 · 예상 \$0\.0070/).waitFor()
    const [id] = await posts()
    assert.ok(existsSync(join(folder, id!, 'post.json')) && existsSync(join(folder, id!, 'chat.json')))
    await press('아래에 넣기')
    assert.equal(await text(), '첫날\n바다를 봤다.\n하나\n둘')
    await shot('4-넣은 뒤')
    await undo()
    await page.waitForTimeout(100)
    assert.equal(await text(), '')
  })
  await step('선택한 글을 바꾸고 한 번에 되돌린다', async () => {
    await body().click()
    await page.keyboard.type('첫 문단은 그대로 둔다.')
    await page.keyboard.press('Enter')
    await page.keyboard.type('둘째 문단은 고친다.')
    await page.keyboard.press('Enter')
    await page.keyboard.type('끝')
    const before = await text()
    await select(1)
    reply = { text: '다듬었습니다.\n<draft>\n둘째 문단을 **고쳤다**.\n</draft>' }
    await shot('5-선택')
    await press('다듬기')
    await ai().getByRole('button', { name: '선택한 글 바꾸기' }).waitFor()
    assert.match(messages().at(-1)!.body!.messages.at(-1)!.content, /^<selection>\n둘째 문단은 고친다\.\n<\/selection>/)
    assert.deepEqual(messages().at(-1)!.body!.messages[0], messages()[0]!.body!.messages[0]) // 앞의 대화는 그대로다
    await shot('5-답')
    await press('선택한 글 바꾸기')
    assert.equal(await text(), '첫 문단은 그대로 둔다.\n둘째 문단을 고쳤다.\n끝')
    assert.equal(await body().locator('strong').innerText(), '고쳤다')
    await undo()
    await page.waitForTimeout(200)
    assert.equal(await text(), before)
    // 방금 친 글자는 되돌리지 않는다
    await body().locator('p').nth(2).click()
    await page.keyboard.press('End')
    await page.keyboard.type('말')
    await ai().getByRole('button', { name: '아래에 넣기' }).last().click()
    await undo()
    await page.waitForTimeout(200)
    assert.equal(await text(), `${before}말`)
  })
  await step('질문한 뒤에 고친 부분과 잘린 답으로는 바꾸지 못한다', async () => {
    const replace = ai().getByRole('button', { name: '선택한 글 바꾸기' })
    await replace.waitFor() // 되돌렸으므로 다시 바꿀 수 있다
    await body().locator('p').nth(1).click()
    await page.keyboard.press('Home')
    await page.keyboard.type('새 ')
    await replace.waitFor({ state: 'detached' })
    await select(0)
    await question('다시 써줘', { text: '<draft>\n잘린 글', stop: 'max_tokens' })
    await ai().getByText('여기서 잘렸습니다').waitFor()
    assert.equal(await replace.count(), 0)
    reply = { text: '나머지\n</draft>\n덧붙인 말' }
    await input().fill('쓰던 질문')
    await press('이어서 쓰기')
    await ai().getByText('덧붙인 말').waitFor()
    await idle()
    assert.equal(await input().inputValue(), '쓰던 질문') // 단추를 눌러도 쓰던 질문은 남는다
    assert.ok(!(await ai().innerText()).includes('draft>'))
    const was = await text()
    await ai().getByRole('button', { name: '아래에 넣기' }).last().click()
    assert.ok((await text()).includes('나머지') && !(await text()).match(/draft|덧붙인/))
    await undo()
    await page.waitForTimeout(200)
    assert.equal(await text(), was)
    await ai().getByRole('button', { name: '복사' }).last().click()
    await ai().getByText('복사했습니다').waitFor()
    assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), '나머지')
  })
  await step('여러 문단, 제목, 목록을 바꾼다', async () => {
    type N = { type: string; text?: string; tag?: string; children?: N[] }
    const shape = async () => {
      await page.waitForTimeout(100)
      await page.keyboard.press('ControlOrMeta+s') // 자동 저장을 기다리지 않는다
      await saved()
      const walk = (n: N): unknown => n.text ?? [n.type.replace('extended-', '') + (n.tag ?? ''), ...(n.children ?? []).map(walk)]
      const p = JSON.parse(await readFile(join(folder, (await posts())[0]!, 'post.json'), 'utf8')) as { lexical: string }
      return (JSON.parse(p.lexical) as { root: N }).root.children!.map(walk)
    }
    const first = await shape()
    const all = async () => { await body().click(); await page.keyboard.press('ControlOrMeta+a'); await page.waitForTimeout(250) }
    const swap = async (draft: string) => {
      const before = await shape()
      await all()
      await question('바꿔', { text: `<draft>\n${draft}\n</draft>` })
      await ai().getByRole('button', { name: '선택한 글 바꾸기' }).last().click()
      const after = await shape()
      await undo()
      await page.waitForTimeout(150)
      assert.deepEqual(await shape(), before)
      await page.getByRole('button', { name: /^다시 실행/ }).click()
      await page.waitForTimeout(150)
      assert.deepEqual(await shape(), after)
      return after
    }
    assert.deepEqual(await swap('가\n\n나'), [['paragraph', '가'], ['paragraph', '나']])
    assert.deepEqual(await swap('## 제목\n\n본문'), [['headingh2', '제목'], ['paragraph', '본문']])
    assert.deepEqual(await swap('## 새 제목\n\n새 본문'), [['headingh2', '새 제목'], ['paragraph', '새 본문']])
    const list = [['listul', ['listitem', '하나'], ['listitem', '둘']]]
    assert.deepEqual(await swap('- 하나\n- 둘'), list)
    // 목록에서 한 항목만 고친다
    await body().locator('li').nth(1).click()
    await page.keyboard.press('Home')
    await page.keyboard.press('Shift+End')
    await page.waitForTimeout(250)
    await question('이 항목만', { text: '<draft>- **둘째**</draft>' })
    assert.match(messages().at(-1)!.body!.messages.at(-1)!.content, /<selection>\n- 둘\n/)
    await ai().getByRole('button', { name: '선택한 글 바꾸기' }).last().click()
    assert.deepEqual(await shape(), [['listul', ['listitem', '하나'], ['listitem', '둘째']]])
    await undo()
    await page.waitForTimeout(150)
    assert.deepEqual(await shape(), list)
    // 두 문단의 가운데에서 가운데까지
    await swap('앞문단\n\n뒷문단')
    await body().locator('p').nth(0).click()
    await page.keyboard.press('Home')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Shift+ArrowDown')
    await page.waitForTimeout(250)
    await question('이어지게', { text: '<draft>\n하나\n\n둘\n</draft>' })
    await ai().getByRole('button', { name: '선택한 글 바꾸기' }).last().click()
    assert.deepEqual(await shape(), [['paragraph', '앞하나'], ['paragraph', '둘문단']])
    await undo()
    await page.waitForTimeout(150)
    assert.deepEqual(await swap('- 하나\n- 둘'), list)
    assert.match(calls.filter((c) => c.body?.messages.at(-1)!.content.includes('새 본문')).at(-1)!.body!.messages.at(-1)!.content, /## 새 제목\n\n새 본문/)
    assert.deepEqual(await swap('- 셋\n- 넷'), [['listul', ['listitem', '셋'], ['listitem', '넷']]])
    assert.deepEqual(await swap('문단 하나'), [['paragraph', '문단 하나']])
    await swap('첫 문단은 그대로 둔다.\n\n새 둘째 문단은 고친다.\n\n끝말')
    assert.deepEqual(await shape(), first)
  })
  await step('선택한 부분의 앞뒤를 잘라 보내고, 가운데만 바꾼다', async () => {
    await body().locator('p').nth(0).click()
    await page.keyboard.press('Home')
    for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowRight')
    for (let i = 0; i < 2; i++) await page.keyboard.press('Shift+ArrowRight')
    await page.waitForTimeout(250)
    await question('바꿔줘', { text: '<draft>단락</draft>' })
    assert.match(messages().at(-1)!.body!.messages.at(-1)!.content, /^<selection>\n문단\n<\/selection>/)
    await press('선택한 글 바꾸기')
    assert.match(await text(), /^첫 단락은 그대로 둔다\.\n/)
    await undo()
  })
  await step('오류, 거절, 끊김, 멈추기', async () => {
    await question('돈', { text: '', status: 402 })
    await ai().getByText('API 크레딧이 부족합니다').waitFor()
    await ai().getByRole('button', { name: '충전 페이지 열기' }).waitFor()
    await shot('6-오류')
    const asked = messages().at(-1)!.body!.messages
    reply = { text: '반쯤 받은 답', cutLine: true }
    await press('다시 시도')
    await ai().getByText('연결이 끊겼습니다').waitFor()
    assert.deepEqual(messages().at(-1)!.body!.messages, asked)
    await ai().getByText('반쯤 받은 답').waitFor()
    await question('거절', { text: '일부', stop: 'refusal' })
    await ai().getByText('이 질문에는 답하지 않았습니다').waitFor()
    assert.equal(await ai().getByText('일부', { exact: true }).count(), 0)
    const n = closed
    await question('멈춤', { text: '여기까지', hold: true })
    await ai().getByText('여기까지').waitFor()
    await press('멈추기')
    await ai().getByText('멈췄습니다').waitFor()
    await page.waitForTimeout(100)
    assert.equal(closed, n + 1) // 서버와의 연결도 끊는다
  })
  await step('제목과 글 정보를 제안받아 항목마다 적용한다', async () => {
    await body().locator('p').last().click()
    await page.keyboard.press('End')
    await page.keyboard.type('방금')
    reply = { text: JSON.stringify({ titles: ['바다의 첫날', '둘', '셋'], excerpt: '요약입니다', tags: ['여행', '바다'], metaTitle: '검색 제목', metaDescription: '검색 설명' }) }
    await press('제목·글 정보')
    await ai().getByRole('button', { name: '제목 적용' }).first().click()
    await press('태그 적용')
    await press('요약문 적용')
    await shot('7-글 정보')
    assert.ok(messages().at(-1)!.body!.output_config.format)
    assert.match(messages().at(-1)!.body!.messages[0]!.content, /끝말방금/)
    assert.equal(await page.getByLabel('제목', { exact: true }).inputValue(), '바다의 첫날')
    await saved()
    const p = JSON.parse(await readFile(join(folder, (await posts())[0]!, 'post.json'), 'utf8')) as { excerpt: string; metaTitle: string; tags: { name: string }[] }
    assert.deepEqual([p.excerpt, p.metaTitle, p.tags.map((t) => t.name)], ['요약입니다', '', ['여행', '바다']])
  })
  await step('답을 받는 중에 다른 글을 열어도 섞이지 않는다', async () => {
    await question('늦은 답', { text: '늦게 온 답', hold: true })
    await page.getByRole('button', { name: /^새 글/ }).first().click()
    await page.waitForTimeout(300)
    assert.equal(await ai().getByText('늦게 온 답').count(), 0)
    release()
    await page.waitForTimeout(200)
    await question('새 글 질문', { text: '새 글의 답' })
    assert.equal(messages().at(-1)!.body!.messages.length, 1)
    assert.equal(await ai().getByText('늦게 온 답').count(), 0)
    await page.getByRole('button', { name: '파일' }).first().click()
    await page.getByRole('menuitem', { name: /바다의 첫날/ }).click()
    await ai().getByText('늦게 온 답').waitFor()
    assert.equal(await ai().getByText('새 글의 답').count(), 0)
  })
  await step('받는 중에 닫으면 받은 데까지 남고, 다시 켜면 이어진다', async () => {
    await question('닫기', { text: '닫기 전 답', hold: true })
    await ai().getByText('닫기 전 답').waitFor()
    await app.close()
    await launch()
    await ai().getByText('닫기 전 답').waitFor()
    assert.equal(await ai().getByRole('button', { name: '선택한 글 바꾸기' }).count(), 0)
    await question('이어서', { text: '이어진 답' })
    assert.match(JSON.stringify(messages().at(-1)!.body!.messages), /닫기 전 답/)
    assert.equal(messages().at(-1)!.key, KEY)
  })
  await step('ChatGPT 구독, OpenAI, Gemini, 로컬 AI로 바꿔 쓴다', async () => {
    const d = () => page.getByRole('dialog', { name: 'AI 설정' })
    const setup = async (value: string) => { await press('AI 설정'); await d().getByLabel('쓸 AI').selectOption(value) }
    const ok = (name: string) => page.getByRole('alertdialog', { name }).getByRole('button', { name: '확인' }).click()
    const say = async (q: string) => { word = `${q}의 답`; await input().fill(q); await input().press('Enter'); await ai().getByText(word, { exact: true }).waitFor(); await idle(); return others.at(-1)! }
    const claude = messages().length

    await setup('chatgpt')
    await d().getByLabel('위 내용을 OpenAI에').check()
    await shot('11-ChatGPT')
    await d().getByRole('button', { name: 'ChatGPT로 계속하기' }).click()
    await ok('ChatGPT 구독을 사용합니다')
    const plan = await say('구독')
    assert.deepEqual([plan.path, plan.key, plan.body.model, plan.body.store], ['/plan/responses', 'plan-token', 'gpt-6.2-sol', false])
    assert.match(JSON.stringify(plan.body.input), /닫기 전 답/) // 하던 대화가 이어진다
    await ai().getByText('110토큰', { exact: true }).waitFor()
    await ai().getByText('ChatGPT 구독 사용 중').waitFor()
    await shot('12-구독 대화')
    limited = true
    await input().fill('한도')
    await input().press('Enter')
    await ai().getByText('사용 한도에 닿았습니다').waitFor()
    await ai().locator('.trouble').getByRole('button', { name: '사용량 관리' }).waitFor()
    limited = false

    await setup('openai')
    assert.equal((await page.evaluate(() => window.gw.state())).settings.aiProvider, 'chatgpt') // 연결하기 전에는 바꾸지 않는다
    await d().getByLabel('OpenAI API 키').fill('sk-proj-1')
    await d().getByLabel('위 내용을 OpenAI에').check()
    await d().getByRole('button', { name: '연결', exact: true }).click()
    await ok('AI에 연결했습니다')
    const api = await say('오픈')
    assert.deepEqual([api.path, api.key], ['/openai/responses', 'sk-proj-1'])

    await setup('gemini')
    await d().getByLabel('Gemini API 키').fill('AIzaSy_0123456789-abcdefg')
    await d().getByLabel('위 내용을 Google에').check()
    await shot('13-Gemini')
    await d().getByRole('button', { name: '연결', exact: true }).click()
    await ok('AI에 연결했습니다')
    const gem = await say('구글')
    assert.deepEqual([gem.path, gem.body.model], ['/gemini/chat/completions', 'gemini-helium'])

    await setup('local')
    await d().getByLabel('서버 주소').fill('127.0.0.1:1')
    await d().getByLabel('위 내용을 로컬 AI 서버에').check()
    await shot('14-로컬')
    await d().getByRole('button', { name: '연결', exact: true }).click()
    await page.getByRole('alertdialog').getByText('로컬 AI 서버에 연결하지 못했습니다').waitFor()
    await page.getByRole('alertdialog').getByRole('button', { name: '돌아가기' }).click()
    await d().getByLabel('서버 주소').fill(`127.0.0.1:${(server.address() as AddressInfo).port}`)
    await d().getByRole('button', { name: '연결', exact: true }).click()
    await ok('AI에 연결했습니다')
    await press('AI 설정')
    await d().getByLabel('모델').selectOption('qwen3:8b')
    await shot('15-로컬 설정')
    await d().getByRole('button', { name: '닫기', exact: true }).last().click()
    const home = await say('로컬')
    assert.deepEqual([home.path, home.key, home.body.model], ['/v1/chat/completions', undefined, 'qwen3:8b'])
    word = '제안입니다.\n```json\n' + JSON.stringify({ titles: ['로컬 제목'], excerpt: '', tags: [], metaTitle: '', metaDescription: '' }) + '\n```'
    await press('제목·글 정보')
    await ai().getByText('로컬 제목').waitFor()

    // 다시 켜도 고른 AI와 로그인이 남는다
    await app.close()
    await launch()
    assert.equal((await say('다시')).body.model, 'qwen3:8b')
    await setup('chatgpt')
    await d().getByText('me@example.com').waitFor()
    await d().getByRole('button', { name: '닫기', exact: true }).last().click()
    assert.equal((await say('구독 다시')).key, 'plan-token')
    const file = await readFile(join(work, 'profile', 'config.json'), 'utf8')
    assert.ok(!/plan-(token|refresh)|sk-proj|AIza/.test(file + JSON.stringify(await page.evaluate(() => window.gw.state()))))
    await press('AI 설정')
    await d().getByRole('button', { name: '로그아웃' }).click()
    await d().getByRole('button', { name: '새로 로그인' }).waitFor()
    assert.match(String(others.at(-1)!.body), /token=plan-refresh/)
    await d().getByLabel('쓸 AI').selectOption('claude')
    await d().getByRole('button', { name: '닫기', exact: true }).last().click()
    assert.equal(messages().length, claude)
  })
  await step('사진이 섞인 글을 모두 선택해 묻는다', async () => {
    const one = JSON.parse(await readFile(join(folder, (await posts())[0]!, 'post.json'), 'utf8')) as object
    const para = (s: string) => ({ type: 'paragraph', version: 1, direction: null, format: '', indent: 0, children: [{ type: 'extended-text', version: 1, detail: 0, format: 0, mode: 'normal', style: '', text: s }] })
    await mkdir(join(folder, '2026-01-02-0123456789ab'))
    await writeFile(join(folder, '2026-01-02-0123456789ab', 'post.json'), JSON.stringify({ ...one, id: '2026-01-02-0123456789ab', title: '섞인 글', remote: undefined, uploads: {}, featureImage: '', lexical: JSON.stringify({ root: { type: 'root', version: 1, direction: null, format: '', indent: 0, children: [para('앞 문단'), { type: 'image', version: 1, src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', width: 1, height: 1, title: '', alt: '산', caption: '', cardWidth: 'regular', href: '' }, para('뒤 문단')] } }) }))
    await page.keyboard.press('Control+o')
    await page.getByRole('dialog').getByText('섞인 글').click()
    await body().locator('p').first().click()
    await page.keyboard.press('Control+a')
    await page.waitForTimeout(250)
    reply = { text: '<draft>\n다듬은 글\n</draft>' }
    await press('다듬기')
    await ai().getByRole('button', { name: '아래에 넣기' }).waitFor()
    assert.match(messages().at(-1)!.body!.messages.at(-1)!.content, /^<selection>\n앞 문단\n\n\[image: 산\]\n\n뒤 문단\n<\/selection>/)
    assert.equal(await ai().getByRole('button', { name: '선택한 글 바꾸기' }).count(), 0) // 사진이 지워지지 않게 바꾸기는 막는다
  })
  await step('좁은 창, 새 대화, 영어, 끄기', async () => {
    await app.evaluate(({ BrowserWindow }) => { const b = BrowserWindow.getAllWindows()[0]!; b.setSize(b.getMinimumSize()[0]!, b.getSize()[1]!) })
    await page.waitForTimeout(250)
    await shot('8-좁은 창')
    await press('새 대화')
    await press('기록을 지우고 새 대화')
    await ai().getByText('글에 대해 묻거나').waitFor()
    await page.evaluate(() => window.gw.setSettings({ language: 'en' }))
    await app.close()
    await launch()
    reply = { text: 'Hello' }
    await ai().getByRole('textbox', { name: 'Ask the AI' }).fill('hi')
    await page.keyboard.press('Enter')
    await ai().getByRole('button', { name: 'Insert below' }).waitFor()
    assert.ok(!/[가-힣]/.test(await page.evaluate(() => [...document.querySelectorAll('.ai .bar,.ai .quick,.ai form label,.ai .uses')].map((e) => (e as HTMLElement).innerText).join())))
    await shot('9-영어')
    await ai().getByRole('button', { name: 'AI settings' }).click()
    const d = page.getByRole('dialog', { name: 'AI settings' })
    await shot('10-설정')
    await d.getByLabel('Tone').fill('Friendly')
    await d.getByLabel('Use AI').click()
    await ai().waitFor({ state: 'detached' })
    await d.getByRole('button', { name: 'Close', exact: true }).last().click()
    assert.equal(await page.locator('.ribbon').getByRole('button', { name: 'AI', exact: true }).count(), 0)
    const n = calls.length
    await assert.rejects(page.evaluate(() => window.gw.aiSend('2026-01-01-000000000000', { text: 'x', scope: 'none', material: '', title: '' })))
    assert.equal(calls.length, n)
  })
  assert.deepEqual(errors, [])
  console.log('AI 시험을 모두 통과했습니다')
} finally {
  await stop()
  server.closeAllConnections()
  server.close()
  await rm(work, { recursive: true, force: true })
}
