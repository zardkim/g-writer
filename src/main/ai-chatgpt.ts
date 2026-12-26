// ChatGPT 구독 로그인. OpenAI가 이 컴퓨터에서 도는 오픈소스 앱에 허용한 방법만 쓴다
// https://developers.openai.com/siwc/token-sharing-open-source/sign-in
import { createHash, createPublicKey, randomBytes, verify, type JsonWebKey } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { t } from '../shared/i18n.ts'
import { AiError, type Fetch } from './ai-model.ts'
import { OPENAI } from './ai-openai.ts'

export const ISSUER = 'https://auth.openai.com'
const USE_PLAN = 'chatgpt.tokens.use.direct'
const SCOPES = `openid profile email offline_access resource.invoke ${USE_PLAN}`
/** client: 이 계정에 등록된 앱의 번호. 로그아웃해도 남겨 다시 등록하지 않는다. declined: 구독 사용을 허용하지 않았다 */
export type Account = { client: string; sub?: string; email?: string; declined?: boolean; tokens?: { access: string; refresh: string; until: number } }
type Tokens = { access_token?: unknown; refresh_token?: unknown; id_token?: unknown; expires_in?: unknown; scope?: unknown; error?: unknown }
type Places = { authorization_endpoint: string; token_endpoint: string; revocation_endpoint: string; jwks_uri: string }
const random = () => randomBytes(32).toString('base64url')
const again = () => new AiError('key', t('ChatGPT 로그인이 끝났습니다. AI 설정에서 다시 로그인하세요'))
const wrong = () => new AiError('other', t('ChatGPT가 보낸 로그인 정보를 확인할 수 없습니다. 다시 로그인하세요'))

export class ChatGpt {
  account: Account | undefined
  #host: string
  #save: (a: Account) => Promise<void>
  #fetch: Fetch
  #issuer: string
  #places: Places | undefined
  #refreshing: Promise<string> | undefined
  /** host: 이 컴퓨터에 설치한 앱의 번호. 사용자를 알 수 있는 값이 아니다 */
  constructor(host: string, account: Account | undefined, save: (a: Account) => Promise<void>, fetch: Fetch, issuer = ISSUER) {
    this.#host = host
    this.account = account
    this.#save = save
    this.#fetch = fetch
    this.#issuer = issuer
  }
  async #set(a: Account): Promise<void> {
    this.account = a
    await this.#save(a)
  }
  async #json(url: string, form?: Record<string, string>): Promise<{ status: number; body: unknown }> {
    try {
      const r = await this.#fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20_000), ...(form ? { method: 'POST', body: new URLSearchParams(form).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } } : {}) })
      return { status: r.status, body: await r.json().catch(() => undefined) }
    } catch {
      throw new AiError('offline', t('AI 서버에 연결하지 못했습니다. 인터넷 연결을 확인하세요'))
    }
  }
  async #where(): Promise<Places> {
    if (this.#places) return this.#places
    const { body } = await this.#json(`${this.#issuer}/.well-known/openid-configuration`)
    const x = body as (Places & { issuer: string }) | undefined
    if (x?.issuer !== this.#issuer || ![x.authorization_endpoint, x.token_endpoint, x.revocation_endpoint, x.jwks_uri].every((u) => URL.parse(u)?.origin === this.#issuer)) throw wrong()
    return (this.#places = x)
  }

  /** 브라우저로 로그인한다. fresh면 전의 계정을 잊고 새로 등록한다 */
  async signIn(open: (url: string) => Promise<void>, signal: AbortSignal, fresh = false): Promise<void> {
    const old = fresh ? undefined : this.account
    const places = await this.#where()
    signal.throwIfAborted()
    const [state, nonce, verifier] = [random(), random(), random()]
    const server = createServer()
    try {
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      const back = `http://127.0.0.1:${(server.address() as AddressInfo).port}/auth/callback`
      const answer = new Promise<URLSearchParams>((ok, no) => {
        signal.addEventListener('abort', () => no(signal.reason), { once: true })
        server.on('request', (q, r) => {
          const u = URL.parse(q.url ?? '', back)
          // 로그인을 시작할 때 만든 값이 없는 요청은 받지 않는다
          if (q.method !== 'GET' || q.headers.host !== new URL(back).host || u?.pathname !== '/auth/callback' || u.searchParams.get('state') !== state) return void r.writeHead(404).end()
          r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'", connection: 'close' })
          r.end(`<!doctype html><meta charset="utf-8"><title>g-writer</title><h1>g-writer</h1><p>${t('g-writer로 돌아가세요. 이 탭은 닫아도 됩니다.')}</p>`, () => ok(u.searchParams))
        })
      })
      answer.catch(() => {})
      await open(`${places.authorization_endpoint}?${new URLSearchParams({
        client_id: old?.client ?? 'dynamic_agent_client', ...(old ? {} : { agent_name_hint: 'g-writer' }), ext_agent_host_id: this.#host,
        response_type: 'code', redirect_uri: back, scope: SCOPES, resource: OPENAI, state, nonce,
        code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        ...(old?.email ? { login_hint: old.email } : {}), ...(old?.declined ? { prompt: 'consent' } : {}),
      })}`)
      const got = await answer
      if (got.has('iss') && got.get('iss') !== this.#issuer) throw wrong()
      if (got.get('error') === 'access_denied') throw new AiError('other', t('ChatGPT에서 연결을 허용하지 않아 로그인하지 않았습니다'))
      const [code, client] = [got.get('code'), got.get('client_id') ?? old?.client]
      if (!code || !client || !/^[\w-]{1,200}$/.test(client) || client === 'dynamic_agent_client' || (old && client !== old.client)) throw wrong()
      if (!old) await this.#set({ client }) // 뒤에서 실패해도 다음에는 등록된 번호로 로그인한다
      const { status, body } = await this.#json(places.token_endpoint, { grant_type: 'authorization_code', client_id: client, code, code_verifier: verifier, redirect_uri: back, resource: OPENAI })
      const x = (body ?? {}) as Tokens
      if (status !== 200 || typeof x.id_token !== 'string') throw wrong()
      const who = await this.#identity(x.id_token, client, nonce)
      if (old?.sub && old.sub !== who.sub) throw new AiError('other', t('전에 연결한 계정과 다릅니다. 계정을 바꾸려면 새로 로그인을 누르세요'))
      const allowed = typeof x.scope === 'string' && x.scope.split(' ').includes(USE_PLAN)
      signal.throwIfAborted()
      if (!allowed) {
        await this.#set({ client, ...who, declined: true })
        throw new AiError('other', t('ChatGPT 구독 사용을 허용하지 않았습니다. 다시 로그인해 허용하거나 API 키로 연결하세요'))
      }
      await this.#set({ client, ...who, tokens: this.#tokens(x) })
    } finally {
      server.close()
      server.closeIdleConnections()
    }
  }
  #tokens(x: Tokens): NonNullable<Account['tokens']> {
    if (typeof x.access_token !== 'string' || typeof x.refresh_token !== 'string' || typeof x.expires_in !== 'number') throw wrong()
    return { access: x.access_token, refresh: x.refresh_token, until: Date.now() + x.expires_in * 1000 }
  }
  /** 누구의 로그인인지 OpenAI의 서명으로 확인한다 */
  async #identity(token: string, client: string, nonce: string): Promise<{ sub: string; email?: string }> {
    const { body } = await this.#json((await this.#where()).jwks_uri)
    try {
      const [head, claims, sign] = token.split('.') as [string, string, string]
      const read = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString()) as Record<string, unknown>
      const h = read(head)
      const jwk = (body as { keys: (JsonWebKey & { kid?: string })[] }).keys.find((k) => k.kid === h.kid && k.kty === 'RSA')
      if (h.alg !== 'RS256' || !jwk || !verify('RSA-SHA256', Buffer.from(`${head}.${claims}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(sign, 'base64url'))) throw new Error()
      const c = read(claims)
      // 컴퓨터의 시계가 조금 틀려도 된다
      if (c.iss !== this.#issuer || ![c.aud].flat().includes(client) || (c.azp !== undefined && c.azp !== client) || c.nonce !== nonce || typeof c.exp !== 'number' || c.exp * 1000 < Date.now() - 300_000 || typeof c.sub !== 'string' || !c.sub) throw new Error()
      return { sub: c.sub, ...(typeof c.email === 'string' ? { email: c.email } : {}) }
    } catch {
      throw wrong()
    }
  }

  /** 요청에 쓸 토큰. 한 시간마다 새로 받는다. 새로 받으면 전의 것은 못 쓰므로 한 번에 하나만 받는다 */
  token = async (force = false): Promise<string> => {
    const k = this.account?.tokens
    if (!k) throw again()
    if (!force && k.until - Date.now() > 300_000) return k.access
    return (this.#refreshing ??= this.#refresh().finally(() => { this.#refreshing = undefined }))
  }
  async #refresh(): Promise<string> {
    const a = this.account!
    const { status, body } = await this.#json((await this.#where()).token_endpoint, { grant_type: 'refresh_token', client_id: a.client, refresh_token: a.tokens!.refresh, resource: OPENAI })
    if (status === 429 || status >= 500) throw new AiError('busy', t('AI 서버에 요청이 몰려 있습니다. 잠시 뒤 다시 시도하세요'))
    const { tokens: _old, ...rest } = a
    if (status !== 200) {
      await this.#set(rest) // 다시 로그인해야 한다
      throw again()
    }
    const tokens = this.#tokens(body as Tokens)
    await this.#set({ ...rest, tokens })
    return tokens.access
  }
  /** 이 컴퓨터의 토큰을 지우고 OpenAI에도 끊었다고 알린다. 알리지 못했으면 false */
  async signOut(): Promise<boolean> {
    await this.#refreshing?.catch(() => {})
    const a = this.account
    if (!a?.tokens) return true
    const { tokens, ...rest } = a
    await this.#set(rest)
    return this.#where().then((p) => this.#json(p.revocation_endpoint, { token: tokens.refresh, token_type_hint: 'refresh_token', client_id: a.client })).then((r) => r.status === 200, () => false)
  }
}
