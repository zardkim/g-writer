import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import test from 'node:test'
import { blogAddress, GhostClient, GhostError, token } from '../src/main/ghost.ts'

const KEY = `${'a'.repeat(24)}:${'0f'.repeat(32)}`

test('블로그 주소', () => {
  assert.equal(blogAddress(' blog.nuripc.kr '), 'https://blog.nuripc.kr')
  assert.equal(blogAddress('https://a.kr/blog/ghost/#/posts'), 'https://a.kr/blog')
  assert.equal(blogAddress('http://192.168.0.9:2368/'), 'http://192.168.0.9:2368')
  for (const x of ['http://blog.nuripc.kr', 'ftp://a.kr', 'https://u:p@a.kr', '', 'http://192.168.0.9.evil.com']) assert.throws(() => blogAddress(x), x)
})

test('토큰은 5분 동안 유효하고 비밀 값으로 서명한다', () => {
  const [h, p, s] = token(KEY, 1_000_000).split('.')
  assert.deepEqual(JSON.parse(Buffer.from(h!, 'base64url').toString()), { alg: 'HS256', typ: 'JWT', kid: 'a'.repeat(24) })
  assert.deepEqual(JSON.parse(Buffer.from(p!, 'base64url').toString()), { iat: 1000, exp: 1300, aud: '/admin/' })
  assert.equal(s, createHmac('sha256', Buffer.from('0f'.repeat(32), 'hex')).update(`${h}.${p}`).digest('base64url'))
  assert.throws(() => token('abc'))
})

test('오류를 구분한다', async () => {
  const client = (r: () => Promise<Response>) => new GhostClient('https://a.kr', KEY, r)
  const status = async (r: () => Promise<Response>) => { const e = await client(r).get('x').catch((e: unknown) => e); assert.ok(e instanceof GhostError); return e }
  assert.equal((await status(async () => { throw new TypeError('x') })).status, 0)
  assert.equal((await status(async () => new Response('<html>', { status: 502 }))).status, 0) // Ghost가 처리했는지 모른다
  assert.match((await status(async () => new Response('', { status: 413 }))).message, /업로드 크기/)
  assert.equal((await status(async () => Response.json({ errors: [{ message: 'x', code: 'UPDATE_COLLISION' }] }, { status: 409 }))).code, 'UPDATE_COLLISION')
  assert.ok(!(await status(async () => new Response('', { status: 401 }))).message.includes('0f0f'))
})
