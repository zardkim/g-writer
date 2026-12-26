import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Chats, type Setup } from '../src/main/ai.ts'
import { AiError, Claude, parseSuggestion, price, type Request } from '../src/main/ai-claude.ts'
import type { AiAsk, ChatView } from '../src/shared/ai.ts'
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
  const u = { input_tokens: 1000, output_tokens: 1000, cache_creation_input_tokens: 1000, cache_read_input_tokens: 10_000 }
  assert.equal(price('claude-sonnet-5-6', u).usd.toFixed(6), '0.015500')
  assert.equal(price('claude-haiku-5-5', { ...u, input_tokens: 200_000 }).usd.toFixed(6), (5 * (0.02 + 0.000125 + 0.0001 + 0.0005)).toFixed(6))
  assert.equal(parseSuggestion('{"titles":["a"]}'), undefined)
  assert.equal(parseSuggestion('{'), undefined)
  assert.deepEqual(parseSuggestion(JSON.stringify({ titles: ['a', 'a', ' b\n'], excerpt: 'x'.repeat(400), tags: [], metaTitle: '', metaDescription: '' }))?.titles, ['a', 'b'])
})
test('오류의 종류를 가린다', async () => {
  const kind = async (status: number, error: object, extra = {}) => {
    const c = new Claude('k', async () => new Response(JSON.stringify({ type: 'error', error }), { status, headers: { 'content-type': 'application/json', 'x-should-retry': 'false', ...extra } }), 'http://x')
    return c.check().then(() => 'ok', (e: AiError) => e.kind)
  }
  assert.deepEqual(await Promise.all([kind(401, { type: 'authentication_error', message: 'x' }), kind(402, { type: 'billing_error', message: 'x' }), kind(400, { type: 'invalid_request_error', message: 'Your credit balance is too low' }), kind(429, { type: 'rate_limit_error', message: 'x' }), kind(529, { type: 'overloaded_error', message: 'x' }), kind(400, { type: 'invalid_request_error', message: 'x' })]), ['key', 'credit', 'credit', 'busy', 'busy', 'other'])
})

const ask = (text: string, material = '본문', more: Partial<AiAsk> = {}): AiAsk => ({ text, scope: 'post', material, title: '제목', ...more })
test('대화는 뒤에만 덧붙이고, 같은 글은 다시 보내지 않고, 실패한 질문은 뺀다', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'g-writer-ai-'))
  const seen: Request[] = []
  let next: (r: Request) => Promise<{ text: string; end: 'done' | 'cut' | 'refused' }> = async () => ({ text: '답', end: 'done' })
  const claude = { chat: async (r: Request) => { seen.push(structuredClone({ ...r, signal: undefined, onText: undefined }) as never); return { ...(await next(r)), tokens: 1, usd: 1 } } } as unknown as Claude
  const views: ChatView[] = []
  const make = () => new Chats((id) => join(dir, id), async (): Promise<Setup> => ({ claude, model: 'claude-sonnet-5-6', tone: '존댓말' }), (_id, v) => views.push(structuredClone(v)))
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
  next = async (r) => { r.onText('반'); throw new AiError('busy', '바쁨') }
  await chats.send('a', ask('넷', '또 고친 본문'))
  const failed = (await chats.view('a')).turns.at(-1)!
  assert.ok(failed.role === 'assistant' && failed.end === 'error' && failed.text === '반' && failed.error?.kind === 'busy')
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
  next = (r) => new Promise((_ok, no) => { r.onText('받은 데'); r.signal.addEventListener('abort', () => no(new Error('abort'))) })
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
