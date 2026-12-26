// 시험용 Ghost를 Docker로 띄우고 Admin API 키를 만든다. 실제 블로그는 쓰지 않는다.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'

const IMAGE = 'ghost:6.85.0-alpine'
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim()

export type TestGhost = { name: string; url: string; key: string; stop: () => void }
export async function startGhost(): Promise<TestGhost> {
  const name = `g-writer-test-${randomUUID().slice(0, 8)}`
  // 주소가 응답에 그대로 나오므로 빈 포트를 먼저 정한다
  const { createServer } = await import('node:net')
  const port = await new Promise<number>((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)) }) })
  const url = `http://127.0.0.1:${port}`
  docker('run', '-d', '--rm', '--name', name, '-p', `127.0.0.1:${port}:${port}`, '-e', `url=${url}`, '-e', `server__port=${port}`, '-e', 'NODE_ENV=development', '-e', 'database__client=sqlite3', '-e', 'database__connection__filename=/tmp/ghost.db', '-e', 'database__useNullAsDefault=true', '-e', 'security__staffDeviceVerification=false', '-e', 'mail__transport=stub', IMAGE)
  const stop = () => { try { docker('rm', '-f', name) } catch {} }
  try {
    const api = `${url}/ghost/api/admin`
    const until = Date.now() + 50_000
    for (;;) {
      const r = await fetch(`${api}/site/`).catch(() => undefined)
      if (r?.ok) break
      if (Date.now() > until) throw new Error(`Ghost가 뜨지 않습니다\n${docker('logs', '--tail', '30', name)}`)
      await new Promise((ok) => setTimeout(ok, 300))
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Origin: url, 'Accept-Version': 'v6.0' }
    const post = async (path: string, body: unknown) => {
      const r = await fetch(`${api}${path}`, { method: 'POST', headers, body: JSON.stringify(body) })
      const text = await r.text()
      if (!r.ok) throw new Error(`${path} ${r.status} ${text}`)
      return { r, text }
    }
    const [username, password] = ['owner@example.com', 'g-writer-Test-9274!']
    await post('/authentication/setup/', { setup: [{ name: 'Owner', email: username, password, blogTitle: '시험 블로그' }] })
    const login = await post('/session/', { username, password })
    headers.Cookie = login.r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
    const made = JSON.parse((await post('/integrations/?include=api_keys', { integrations: [{ name: 'g-writer' }] })).text) as { integrations: { api_keys: { type: string; secret: string }[] }[] }
    return { name, url, key: made.integrations[0]!.api_keys.find((k) => k.type === 'admin')!.secret, stop }
  } catch (e) {
    stop()
    throw e
  }
}
