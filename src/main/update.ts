// 앱 업데이트. GitHub의 최신 릴리스를 확인하고, 이 컴퓨터용 파일을 받아 서명과 해시를 확인한 뒤 설치한다.
import { createHash, createPublicKey, verify } from 'node:crypto'
import { accessSync, constants, existsSync } from 'node:fs'
import { mkdir, open, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import type { UpdateView } from '../shared/api.ts'
import { t } from '../shared/i18n.ts'

export type Source = { latest: string; downloads: string; page: string }
const REPO = 'zardkim/g-writer'
export const GITHUB: Source = {
  latest: `https://api.github.com/repos/${REPO}/releases/latest`,
  downloads: `https://github.com/${REPO}/releases/download/`,
  page: `https://github.com/${REPO}/releases/latest`,
}
/** 업데이트에 서명한 키의 공개 키. 개인 키는 릴리스하는 서버에만 있다(scripts/sign.ts). 바꾸면 이미 설치한 앱은 업데이트를 받지 못한다 */
export const UPDATE_KEY = 'MCowBQYDK2VwAyEA3SZiUCYNuDHNiBUqiQy8aUtYNiOXAdKKzGX/t2c7Vt4='
/** 파일의 해시 목록. 마지막 줄이 그 위 전체의 서명이다 */
export const SUMS = 'SHA256SUMS.txt'
export const SIGNATURE = '# ed25519 '
export type Found = { version: string; name: string; url: string; size: number; /** 해시 목록의 주소 */ sums: string }
type Fetch = (url: string, init?: RequestInit) => Promise<Response>

const parse = (v: string) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number)
export function newer(a: string, b: string): boolean {
  const [x, y] = [parse(a), parse(b)]
  if (!x || !y) return false
  const i = x.findIndex((n, k) => n !== y[k])
  return i >= 0 && x[i]! > y[i]!
}

/** 서명이 맞는 해시 목록만 읽는다. 파일 이름에 버전이 있어 예전 릴리스의 목록은 새 버전에 쓸 수 없다 */
export function readSums(text: string, key: string): Map<string, string> {
  const at = text.lastIndexOf(`\n${SIGNATURE}`) + 1
  const body = text.slice(0, at)
  const signature = Buffer.from(text.slice(at + SIGNATURE.length).trim(), 'base64')
  if (!at || !verify(null, Buffer.from(body), createPublicKey({ key: Buffer.from(key, 'base64'), type: 'spki', format: 'der' }), signature)) throw new UserError(t('업데이트의 서명이 맞지 않아 설치하지 않았습니다'))
  return new Map([...body.matchAll(/^([0-9a-f]{64}) {2}(\S+)$/gm)].map((m) => [m[2]!, m[1]!]))
}

/** 릴리스에서 이 컴퓨터용 새 버전을 고른다. 파일이 아직 안 올라왔으면 없는 것으로 본다 */
export function pick(release: unknown, current: string, platform: string, arch: string, source: Source): Found | undefined {
  const r = release as { tag_name?: unknown; assets?: { name?: unknown; browser_download_url?: unknown; size?: unknown }[] }
  if (typeof r?.tag_name !== 'string' || !newer(r.tag_name, current)) return
  const version = r.tag_name.replace(/^v/, '')
  const name = platform === 'darwin' ? `g-writer-${version}-mac-${arch}.zip` : `g-writer-${version}-x64.exe`
  const find = (n: string) => {
    const a = Array.isArray(r.assets) ? r.assets.find((x) => x.name === n) : undefined
    return typeof a?.size === 'number' && typeof a.browser_download_url === 'string' && a.browser_download_url.startsWith(source.downloads) ? { size: a.size, url: a.browser_download_url } : undefined
  }
  const [a, sums] = [find(name), find(SUMS)]
  return a && sums && { version, name, ...a, sums: sums.url }
}

export async function download(f: Found, sha256: string, file: string, fetch: Fetch, progress: (done: number) => void, idleMs = 60_000): Promise<void> {
  const stop = new AbortController()
  let timer = setTimeout(() => stop.abort(), idleMs)
  const out = await open(file, 'w', 0o700)
  try {
    const res = await fetch(f.url, { signal: stop.signal })
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
    const hash = createHash('sha256')
    let got = 0
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      clearTimeout(timer)
      timer = setTimeout(() => stop.abort(), idleMs)
      got += chunk.length
      if (got > f.size) break
      hash.update(chunk)
      await out.writeFile(chunk)
      progress(got)
    }
    if (got !== f.size || hash.digest('hex') !== sha256) throw new UserError(t('받은 파일이 올바르지 않아 설치하지 않았습니다. 다시 시도하세요'))
    await out.sync()
  } finally {
    clearTimeout(timer)
    await out.close()
  }
}
class UserError extends Error {}

/** $1 앱의 pid, $2 받은 zip, $3 바꿀 앱. 실패하면 원래 앱을 되돌려 다시 연다 */
export const MAC_SWAP = `#!/bin/bash
exec >>"$HOME/Library/Logs/g-writer-update.log" 2>&1
echo "$(date) $3"
for _ in $(seq 100); do kill -0 "$1" 2>/dev/null || break; sleep 0.3; done
if kill -0 "$1" 2>/dev/null; then echo "still running"; exit 1; fi
tmp=$(mktemp -d) || exit 1
new="$tmp/g-writer.app"
if ditto -x -k "$2" "$tmp" && [ -d "$new" ] && xattr -cr "$new" && codesign --force --deep -s - "$new"; then
  rm -rf "$3.old"
  if mv "$3" "$3.old" && mv "$new" "$3"; then rm -rf "$3.old"; echo "done"
  else echo "swap failed"; if [ -d "$3.old" ]; then rm -rf "$3"; mv "$3.old" "$3"; fi; fi
else echo "prepare failed"; fi
rm -rf "$tmp" "$2" "$0"
open "$3"
`

/** 스스로 바꿀 수 있는 설치인지. 아니면 내려받는 페이지를 연다 */
export function target(platform: string, exe: string): string | undefined {
  if (platform === 'win32') return existsSync(join(dirname(exe), 'Uninstall g-writer.exe')) ? exe : undefined // zip으로 푼 것은 설치본이 아니다
  if (platform !== 'darwin') return
  const bundle = resolve(exe, '..', '..', '..')
  if (!bundle.endsWith('.app') || bundle.includes('/AppTranslocation/')) return
  try {
    accessSync(dirname(bundle), constants.W_OK)
    accessSync(bundle, constants.W_OK)
    return bundle
  } catch {
    return
  }
}

export type UpdaterOptions = {
  current: string; platform: string; arch: string; folder: string; source: Source; /** 서명을 확인할 공개 키 */ key: string; fetch: Fetch
  /** 바꿀 설치본. 없으면 직접 내려받게 한다 */
  target?: string
  changed: () => void
}
export class Updater {
  view: UpdateView
  #o: UpdaterOptions
  #found?: Found
  #file?: string
  #checking?: Promise<void>
  constructor(o: UpdaterOptions) {
    this.#o = o
    this.view = { current: o.current, phase: 'idle', manual: !o.target }
  }
  #set(v: Partial<UpdateView>): void {
    this.view = { ...this.view, error: undefined, ...v }
    this.#o.changed()
  }

  /** 지난 업데이트에서 남은 파일을 지운다 */
  clean(): Promise<void> {
    return rm(this.#o.folder, { recursive: true, force: true }).catch(() => {})
  }

  /** quiet: 자동 확인. 실패해도 알리지 않는다 */
  check(quiet: boolean): Promise<void> {
    if (['downloading', 'ready', 'installing'].includes(this.view.phase)) return Promise.resolve()
    return (this.#checking ??= this.#check(quiet).finally(() => (this.#checking = undefined)))
  }
  async #check(quiet: boolean): Promise<void> {
    const { source, fetch, current, platform, arch } = this.#o
    const before = this.view
    if (!quiet) this.#set({ phase: 'checking' })
    try {
      const res = await fetch(source.latest, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20_000) })
      // 404: 공개된 릴리스가 아직 없다
      if (!res.ok && res.status !== 404) throw new Error(`HTTP ${res.status}`)
      this.#found = res.ok ? pick(await res.json(), current, platform, arch, source) : undefined
      this.#set(this.#found ? { phase: 'available', next: this.#found.version } : { phase: 'latest', next: undefined })
    } catch {
      if (quiet) this.#set({ phase: before.phase })
      else this.#set({ phase: this.#found ? 'available' : 'idle', error: t('업데이트를 확인하지 못했습니다. 인터넷 연결을 확인하세요') })
    }
  }

  async download(): Promise<void> {
    const f = this.#found
    if (this.view.phase !== 'available' || !f) return
    this.#set({ phase: 'downloading', progress: 0 })
    const file = join(this.#o.folder, f.name)
    try {
      await mkdir(this.#o.folder, { recursive: true, mode: 0o700 })
      const res = await this.#o.fetch(f.sums, { signal: AbortSignal.timeout(20_000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const sha256 = readSums(await res.text(), this.#o.key).get(f.name)
      if (!sha256) throw new UserError(t('업데이트의 서명이 맞지 않아 설치하지 않았습니다'))
      await download(f, sha256, file, this.#o.fetch, (done) => {
        const progress = Math.floor((done / f.size) * 100)
        if (progress !== this.view.progress) this.#set({ progress })
      })
      this.#file = file
      this.#set({ phase: 'ready', progress: undefined })
    } catch (e) {
      await rm(file, { force: true }).catch(() => {})
      const full = (e as NodeJS.ErrnoException).code === 'ENOSPC'
      this.#set({ phase: 'available', progress: undefined, error: full ? t('디스크에 남은 공간이 없습니다') : e instanceof UserError ? e.message : t('업데이트를 내려받지 못했습니다. 다시 시도하세요') })
    }
  }

  installing(): void {
    this.#set({ phase: 'installing' })
  }
  /** 설치를 미룬다. 받은 파일은 남아 있다 */
  wait(): void {
    this.#set({ phase: 'ready' })
  }
  failed(): void {
    this.#set({ phase: 'ready', error: t('업데이트를 시작하지 못했습니다. 다시 시도하세요') })
  }
  /** 앱이 꺼진 뒤 파일을 바꾸고 다시 켜는 명령 */
  async command(pid: number): Promise<[string, string[]]> {
    if (!this.#file || !this.#o.target) throw new Error(t('받은 업데이트가 없습니다'))
    if (this.#o.platform !== 'darwin') return [this.#file, ['/S', '--updated', '--force-run']]
    const script = join(this.#o.folder, 'swap.sh')
    await writeFile(script, MAC_SWAP, { mode: 0o700 })
    return ['/bin/bash', [script, String(pid), this.#file, this.#o.target]]
  }
}
