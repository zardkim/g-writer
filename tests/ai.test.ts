import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Chats, type Setup } from '../src/main/ai.ts'
import { createSign, createHash, generateKeyPairSync } from 'node:crypto'
import { ChatGpt, ISSUER, type Account } from '../src/main/ai-chatgpt.ts'
import { Claude } from '../src/main/ai-claude.ts'
import { AiError, parseSuggestion, price, type Ai, type Request } from '../src/main/ai-model.ts'
import { Compatible, events, explain, OpenAi, serverAddress } from '../src/main/ai-openai.ts'
import { exposed, isModel, type AiAsk, type ChatView } from '../src/shared/ai.ts'
import { draftOpen, fromMarkdown, postMarkdown, splitDraft, toMarkdown } from '../src/shared/markdown.ts'

const MD = `## 제목

문단 **굵게** *기울임* ~~지움~~ \`a &lt; b\` [링크](https://a.example/?a=1&b=2)
둘째 줄

- 하나
- 둘
   1. 안쪽
   2. 안쪽 둘
- 셋

> 인용

\`\`\`js
if (a &lt; b) {}
\`\`\`

---`
test('마크다운을 편집기 형식으로 바꾸고 되돌린다', () => {
  assert.equal(toMarkdown(fromMarkdown(MD)), MD)
  assert.equal(postMarkdown(JSON.stringify({ root: { type: 'root', children: fromMarkdown(MD) } })), MD)
  const h = fromMarkdown('# 큰 제목\n\n![그림](https://x/y.png) <script>1</script>\n\n| a |\n|---|\n| 1 |\n\n[나쁨](javascript:alert) &lt;태그&gt;')
  assert.deepEqual([h[0]!.tag, h.at(-2)!.type], ['h2', 'markdown'])
  assert.ok(!JSON.stringify(h).match(/javascript|y\.png|"html"/))
  assert.match(toMarkdown(h), /나쁨 <태그>/)
  assert.equal(toMarkdown([{ type: 'image', src: 'gwmedia://post/x/비밀.png', alt: '산' }]), '[image: 산]') // 파일 주소는 보내지 않는다
})
test('AI가 쓴 표의 HTML은 글자로 넣는다', () => {
  const [n] = fromMarkdown('| <script src=https://x.test/a.js></script> | b |\n|:-:|--:|\n| **굵게 <img src=x onerror=alert(1)>** | `a<b>` |\n| \\`<i>\\` | [가](https://x/"<b>) |\n| 한 줄<br>두 줄 | `x\\|y` |')
  const md = String(n!.markdown)
  assert.equal(n!.type, 'markdown')
  assert.deepEqual(md.match(/<[^>]*>/g), ['<b>', '<br>']) // 코드 안의 글자와 줄바꿈만 남는다
  assert.ok(md.includes('`a<b>`') && md.includes('| :---: | ---: |') && md.includes('`x\\|y`') && md.includes('&lt;script'))
})
test('암호화하지 않고 밖으로 보내는 주소를 가린다', () => {
  assert.deepEqual(['localhost:11434', 'http://192.168.0.5:1234', 'http://nas:11434', 'http://mac.local', 'https://ai.example.com', '', 'http://ai.example.com', '203.0.113.5:11434'].map(exposed), [false, false, false, false, false, false, true, true])
})
test('답에서 글에 넣을 부분을 나눈다', () => {
  assert.deepEqual(splitDraft('설명\n<draft>\n글\n</draft>\n끝'), [{ draft: false, text: '설명' }, { draft: true, text: '글' }, { draft: false, text: '끝' }])
  assert.deepEqual(splitDraft('<draft>받는 중</dra'), [{ draft: true, text: '받는 중' }])
  assert.deepEqual(splitDraft('a <dr'), [{ draft: false, text: 'a' }])
  assert.deepEqual(splitDraft('나머지\n</draft>\n설명', true), [{ draft: true, text: '나머지' }, { draft: false, text: '설명' }])
  assert.deepEqual(splitDraft('나머지</draft> 설명'), [{ draft: false, text: '나머지 설명' }])
  assert.deepEqual([draftOpen('<draft>a'), draftOpen('<draft>a</draft>'), draftOpen('a', true), draftOpen('a</draft>', true), draftOpen('a')], [true, false, true, false, false])
  assert.deepEqual(splitDraft('1 < 2 이고 3'), [{ draft: false, text: '1 < 2 이고 3' }])
})
test('금액을 계산하고 형식이 틀린 제안을 버린다', () => {
  const u = { input: 1000, output: 1000, write: 1000, read: 10_000 }
  assert.equal(price('claude-sonnet-5-6', u).usd.toFixed(6), '0.015500')
  assert.equal(price('claude-haiku-5-5', { ...u, input: 200_000 }).usd.toFixed(6), (5 * (0.02 + 0.000125 + 0.0001 + 0.0005)).toFixed(6))
  assert.equal(price('gpt-6.2-sol', { input: 300_000, output: 1000, write: 0, read: 0 }).usd.toFixed(6), '1.215000') // 긴 입력은 두 배, 답은 1.5배
  assert.equal(parseSuggestion('{"titles":["a"]}'), undefined)
  assert.equal(parseSuggestion('{'), undefined)
  const s = JSON.stringify({ titles: ['a', 'a', ' b\n'], excerpt: 'x'.repeat(400), tags: [], metaTitle: '', metaDescription: '' })
  assert.deepEqual(parseSuggestion(s)?.titles, ['a', 'b'])
  assert.deepEqual(parseSuggestion(`여기 있습니다.\n\`\`\`json\n${s}\n\`\`\``)?.titles, ['a', 'b'])
})
test('오류의 종류를 가린다', async () => {
  const kind = async (status: number, error: object, extra = {}) => {
    const c = new Claude('k', async () => new Response(JSON.stringify({ type: 'error', error }), { status, headers: { 'content-type': 'application/json', 'x-should-retry': 'false', ...extra } }), 'http://x')
    return c.models().then(() => 'ok', (e: AiError) => e.kind)
  }
  assert.deepEqual(await Promise.all([kind(401, { type: 'authentication_error', message: 'x' }), kind(402, { type: 'billing_error', message: 'x' }), kind(400, { type: 'invalid_request_error', message: 'Your credit balance is too low' }), kind(429, { type: 'rate_limit_error', message: 'x' }), kind(529, { type: 'overloaded_error', message: 'x' }), kind(400, { type: 'invalid_request_error', message: 'x' })]), ['key', 'credit', 'credit', 'busy', 'busy', 'other'])
  const why = (by: Parameters<typeof explain>[0], status: number, body: unknown) => explain(by, status, body).kind
  assert.deepEqual([
    why('openai', 401, { error: { code: 'invalid_api_key', message: 'x' } }), why('openai', 429, { error: { type: 'insufficient_quota', code: 'credit_balance_exhausted' } }), why('openai', 429, { error: { code: 'rate_limit_exceeded' } }), why('openai', 0, { error: { code: 'server_error' } }),
    why('gemini', 400, [{ error: { code: 400, message: 'Please pass a valid API key', status: 'INVALID_ARGUMENT' } }]), why('gemini', 429, [{ error: { code: 429, message: 'You exceeded your current quota, please check your plan and billing details' } }]),
    why('chatgpt', 429, { error: { code: 'subscription_sharing_usage_limit_exceeded' } }), why('chatgpt', 401, { detail: 'x' }), why('chatgpt', 403, { error: { code: 'subscription_sharing_user_not_eligible' } }), why('chatgpt', 503, { error: { code: 'subscription_sharing_usage_unavailable' } }), why('local', 404, { error: 'model "x" not found' }),
  ], ['key', 'credit', 'busy', 'busy', 'key', 'busy', 'credit', 'key', 'other', 'busy', 'other'])
  assert.match(explain('local', 400, { error: 'the input exceeds the available context size' }).message, /너무 깁니다/)
})
const sse = (...x: (object | string)[]) => new Response(x.map((e) => `data: ${typeof e === 'string' ? e : JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } })
const req = (more: Partial<Request> = {}): Request => ({ model: 'gpt-6.2-sol', system: 'S', messages: [{ role: 'user', content: '안녕' }], signal: new AbortController().signal, ...more })
test('OpenAI의 답을 읽고 금액을 계산한다', async () => {
  const sent: { url: string; init: RequestInit }[] = []
  let res = (): Response => sse({ type: 'response.output_text.delta', delta: '가' }, { type: 'response.output_text.delta', delta: '나' }, { type: 'response.completed', response: { usage: { input_tokens: 1000, output_tokens: 100, input_tokens_details: { cached_tokens: 400, cache_write_tokens: 100 } } } })
  const get = (by: 'openai' | 'chatgpt', token = async () => 'k') => new OpenAi(by, token, async (u, i) => { sent.push({ url: String(u), init: i! }); return res() }, 'http://x')
  const seen: string[] = []
  const r = await get('openai').chat(req({ onText: (s) => seen.push(s) }))
  assert.deepEqual([r.text, r.end, r.tokens, r.usd!.toFixed(6), seen], ['가나', 'done', 1100, '0.002290', ['가', '가나']])
  const body = JSON.parse(String(sent[0]!.init.body)) as Record<string, unknown>
  assert.deepEqual([sent[0]!.url, body.store, body.stream, body.instructions, Object.keys(body).length, sent[0]!.init.redirect], ['http://x/responses', false, true, 'S', 5, 'error'])
  assert.equal((await get('chatgpt').chat(req())).usd, undefined)
  res = () => sse({ type: 'response.output_text.delta', delta: '가' }, { type: 'response.incomplete', response: { incomplete_details: { reason: 'max_output_tokens' } } })
  assert.equal((await get('openai').chat(req())).end, 'cut')
  res = () => sse({ type: 'response.output_text.delta', delta: '가' }) // 끝났다는 말 없이 끊겼다
  await assert.rejects(get('openai').chat(req()), (e: AiError) => e.kind === 'offline')
  res = () => sse({ type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded', message: '비밀 글' } } })
  await assert.rejects(get('chatgpt').chat(req()), (e: AiError) => e.kind === 'credit' && !e.message.includes('비밀'))
  // 토큰이 거절되면 한 번만 새로 받아 다시 보낸다
  const forced: boolean[] = []
  res = () => (forced.at(-1) ? sse({ type: 'response.completed', response: {} }) : new Response('{}', { status: 401 }))
  await get('chatgpt', async (f?: boolean) => { forced.push(!!f); return 'k' }).chat(req())
  assert.deepEqual(forced, [false, true])
})
test('Gemini와 로컬 서버의 답을 읽는다', async () => {
  let sent: RequestInit = {}
  let res = (): Response => sse({ choices: [{ delta: { role: 'assistant', content: '가' } }] }, { choices: [{ delta: { content: '나' }, finish_reason: 'stop' }] }, { choices: [], usage: { prompt_tokens: 1000, completion_tokens: 10, total_tokens: 1100, prompt_tokens_details: { cached_tokens: 200 } } }, '[DONE]')
  const get = (by: 'gemini' | 'local', key = 'k') => new Compatible(by, key, async (_u, i) => { sent = i!; return res() }, 'http://x')
  const g = await get('gemini').chat(req({ model: 'gemini-helium' }))
  assert.deepEqual([g.text, g.end, g.tokens, g.usd!.toFixed(6)], ['가나', 'done', 1100, ((800 * 1.5 + 200 * 0.075 + 100 * 7.5) / 1e6).toFixed(6)])
  res = () => sse({ choices: [{ delta: { content: '<think>음' } }] }, { choices: [{ delta: { content: '…</think>\n답' }, finish_reason: 'stop' }] })
  const seen: string[] = []
  const l = await get('local', '').chat(req({ model: 'qwen3', onText: (s) => seen.push(s) }))
  assert.deepEqual([l.text, l.usd, seen], ['답', undefined, ['', '답']])
  assert.ok(!('authorization' in (sent.headers as object)))
  res = () => sse([{ error: { code: 503, message: 'overloaded' } }])
  await assert.rejects(get('gemini').chat(req()), (e: AiError) => e.kind === 'busy')
  res = () => Response.json({ data: [{ id: 'gemma4:31b-cloud' }, { id: 'gemma3:4b' }, { id: 'nomic-embed-text' }, { x: 1 }] })
  assert.deepEqual(await get('local').models(), [{ id: 'gemma3:4b', name: 'gemma3:4b' }, { id: 'gemma4:31b-cloud', name: 'gemma4:31b-cloud (클라우드)' }])
  res = () => new Response('<html>')
  await assert.rejects(get('local').models())
  assert.deepEqual([serverAddress('localhost:11434'), serverAddress(' http://192.168.0.5:1234/v1/ '), serverAddress('https://a.example/api/v1')], ['http://localhost:11434/v1', 'http://192.168.0.5:1234/v1', 'https://a.example/api/v1'])
  for (const x of ['', 'file:///etc', 'http://a:b@c']) assert.throws(() => serverAddress(x))
  assert.deepEqual([isModel('claude', 'gpt-6.2-sol'), isModel('openai', 'gpt-6.2-sol'), isModel('local', 'hf.co/a/b:Q4'), isModel('local', 'a b'), isModel('openai', 'toString')], [false, true, true, false, false])
})
test('조각난 이벤트를 이어 읽는다', async () => {
  const bytes = new TextEncoder().encode('event: x\r\ndata: {"a":"한글"}\r\n\r\n: 쉼\n\ndata:{"a":2}\n\n')
  const got: unknown[] = []
  for await (const e of events(new Response(new ReadableStream({ start(c) { for (const b of bytes) c.enqueue(new Uint8Array([b])); c.close() } })))) got.push(e)
  assert.deepEqual(got, [{ a: '한글' }, { a: 2 }])
})

test('ChatGPT에 로그인하고, 토큰을 새로 받고, 로그아웃한다', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const b64 = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url')
  const forms: Record<string, string>[] = []
  const saved: Account[] = []
  const asked: URLSearchParams[] = []
  let claims: object = {}
  let scope = 'openid chatgpt.tokens.use.direct'
  let status = 200
  const fetch = (async (u: string, i?: RequestInit) => {
    if (u.endsWith('openid-configuration')) return Response.json({ issuer: ISSUER, authorization_endpoint: `${ISSUER}/authorize`, token_endpoint: `${ISSUER}/token`, revocation_endpoint: `${ISSUER}/revoke`, jwks_uri: `${ISSUER}/keys` })
    if (u.endsWith('/keys')) return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'one' }] })
    const f = Object.fromEntries(new URLSearchParams(String(i!.body)))
    forms.push(f)
    if (u.endsWith('/revoke')) return new Response('')
    if (status !== 200) return Response.json({ error: 'invalid_grant' }, { status })
    const q = asked.at(-1)!
    if (f.code_verifier) assert.equal(createHash('sha256').update(f.code_verifier).digest('base64url'), q.get('code_challenge'))
    const head = `${b64({ alg: 'RS256', kid: 'one' })}.${b64({ iss: ISSUER, aud: 'oaiapp_1', sub: 'me', email: 'me@example.com', nonce: q.get('nonce'), exp: Date.now() / 1000 + 60, ...claims })}`
    return Response.json({ access_token: `a${forms.length}`, refresh_token: `r${forms.length}`, expires_in: 3600, scope, id_token: `${head}.${createSign('RSA-SHA256').update(head).sign(privateKey, 'base64url')}` })
  }) as typeof globalThis.fetch
  const c = new ChatGpt('urn:uuid:1', undefined, async (a) => { saved.push(structuredClone(a)) }, fetch)
  const browser = (more: Record<string, string>) => async (url: string) => {
    const q = new URL(url).searchParams
    asked.push(q)
    const back = q.get('redirect_uri')!
    assert.match(back, /^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/)
    assert.equal((await globalThis.fetch(`${back}?code=c&state=bad`)).status, 404)
    void globalThis.fetch(`${back}?${new URLSearchParams({ state: q.get('state')!, ...more })}`)
  }
  const signIn = (more: Record<string, string> = { code: 'c', client_id: 'oaiapp_1' }, fresh = false) => c.signIn(browser(more), new AbortController().signal, fresh)
  await assert.rejects(signIn({ error: 'access_denied' }))
  assert.equal(saved.length, 0)
  // 등록한 뒤에 실패하면 등록된 번호로 다시 로그인한다. 다른 사람의 토큰, 허용하지 않은 구독은 받지 않는다
  claims = { nonce: 'other' }
  await assert.rejects(signIn(), /확인할 수 없습니다/)
  assert.deepEqual([asked[0]!.get('client_id'), asked[0]!.get('agent_name_hint'), c.account], ['dynamic_agent_client', 'g-writer', { client: 'oaiapp_1' }])
  claims = {}
  scope = 'openid'
  await assert.rejects(signIn({ code: 'c' }), /허용하지 않았습니다/)
  assert.deepEqual([asked.at(-1)!.get('client_id'), asked.at(-1)!.get('agent_name_hint'), c.account!.tokens], ['oaiapp_1', null, undefined])
  await assert.rejects(c.token())
  scope = 'openid chatgpt.tokens.use.direct'
  await signIn({ code: 'c' })
  assert.equal(asked.at(-1)!.get('prompt'), 'consent')
  assert.equal(c.account!.email, 'me@example.com')
  claims = { sub: 'you' }
  await assert.rejects(signIn({ code: 'c' }), /다릅니다/)
  claims = {}
  // 토큰은 끝나기 전에, 동시에 물어도 한 번만 새로 받는다
  const first = await c.token()
  assert.equal(await c.token(), first)
  c.account!.tokens!.until = Date.now() + 1000
  const n = forms.length
  const [x, y] = await Promise.all([c.token(), c.token()])
  assert.ok(x === y && x !== first && forms.length === n + 1 && forms.at(-1)!.grant_type === 'refresh_token')
  assert.equal(saved.at(-1)!.tokens!.access, x)
  status = 503 // 잠깐의 장애로는 로그아웃되지 않는다
  await assert.rejects(c.token(true), (e: AiError) => e.kind === 'busy')
  assert.ok(c.account!.tokens)
  status = 400
  await assert.rejects(c.token(true), (e: AiError) => e.kind === 'key')
  assert.deepEqual(saved.at(-1), { client: 'oaiapp_1', sub: 'me', email: 'me@example.com' })
  status = 200
  await signIn({ code: 'c' })
  const { refresh } = c.account!.tokens!
  assert.equal(await c.signOut(), true)
  assert.deepEqual([forms.at(-1)!.token, c.account!.tokens, c.account!.client], [refresh, undefined, 'oaiapp_1'])
  const stop = new AbortController()
  await assert.rejects(c.signIn(async () => stop.abort(), stop.signal))
})

const ask = (text: string, material = '본문', more: Partial<AiAsk> = {}): AiAsk => ({ text, scope: 'post', material, title: '제목', ...more })
test('대화는 뒤에만 덧붙이고, 같은 글은 다시 보내지 않고, 실패한 질문은 뺀다', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'g-writer-ai-'))
  const seen: Request[] = []
  let next: (r: Request) => Promise<{ text: string; end: 'done' | 'cut' | 'refused' }> = async () => ({ text: '답', end: 'done' })
  const claude = { chat: async (r: Request) => { seen.push(structuredClone({ ...r, signal: undefined, onText: undefined }) as never); return { ...(await next(r)), tokens: 1, usd: 1 } } } as unknown as Ai
  const views: ChatView[] = []
  const make = () => new Chats((id) => join(dir, id), async (): Promise<Setup> => ({ ai: claude, by: 'claude', model: 'claude-sonnet-5-6', tone: '존댓말' }), (_id, v) => views.push(structuredClone(v)))
  let chats = make()
  await chats.send('a', ask('하나'))
  await chats.send('a', ask('둘'))
  await chats.send('a', ask('셋', '고친 본문'))
  const [one, two, three] = seen.map((r) => r.messages)
  assert.deepEqual(two!.slice(0, 1), one)
  assert.deepEqual(three!.slice(0, 3), two)
  assert.deepEqual([two![2]!.content, three![4]!.content.includes('고친 본문')], ['둘', true])
  assert.match(seen[0]!.system, /존댓말/)
  // 오류 뒤에 다시 시도하면 같은 내용을 보낸다
  next = async (r) => { r.onText!('반'); throw new AiError('busy', '바쁨') }
  await chats.send('a', ask('넷', '또 고친 본문'))
  const failed = (await chats.view('a')).turns.at(-1)!
  assert.ok(failed.role === 'assistant' && failed.end === 'error' && failed.text === '반' && failed.error?.kind === 'busy' && failed.error.by === 'claude')
  chats = make() // 다시 켜도 기록이 있다
  next = async () => ({ text: '', end: 'refused' })
  await chats.send('a', ask('', '', { retry: true }))
  assert.deepEqual(seen.at(-1)!.messages, seen.at(-2)!.messages)
  assert.equal((await chats.view('a')).turns.length, 8)
  next = async () => ({ text: '답', end: 'done' })
  await chats.send('a', ask('다섯', '또 고친 본문'))
  assert.equal(seen.at(-1)!.messages.length, 7) // 거절된 질문은 빠진다
  assert.match(seen.at(-1)!.messages.at(-1)!.content, /또 고친 본문/)
  // 멈추면 받은 데까지 남고, 받는 중에는 또 보내지 못한다
  next = (r) => new Promise((_ok, no) => { r.onText!('받은 데'); r.signal.addEventListener('abort', () => no(new Error('abort'))) })
  const run = chats.send('a', ask('여섯'))
  while (!(await chats.view('a')).live) await new Promise((ok) => setTimeout(ok, 5))
  await assert.rejects(chats.send('a', ask('겹침')))
  await chats.close()
  await run
  const stopped = (await chats.view('a')).turns.at(-1)!
  assert.ok(stopped.role === 'assistant' && stopped.end === 'stopped' && stopped.text === '받은 데')
  // 받는 중에 글을 지우면 파일을 다시 만들지 않는다
  const run2 = chats.send('b', ask('일곱'))
  while (!(await chats.view('b')).live) await new Promise((ok) => setTimeout(ok, 5))
  await chats.drop('b')
  await run2
  await assert.rejects(readFile(join(dir, 'b', 'chat.json')))
  await chats.clear('a')
  assert.deepEqual(JSON.parse(await readFile(join(dir, 'a', 'chat.json'), 'utf8')), { format: 1, turns: [] })
  await rm(dir, { recursive: true })
})
