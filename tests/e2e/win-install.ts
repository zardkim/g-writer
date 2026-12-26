// 실제 Windows에서 설치 파일을 확인한다: 설치, 실행, 앱 내 업데이트와 같은 방식의 교체, 제거.
// 이 컴퓨터에 설치하고 지우므로 GitHub Actions에서만 실행한다.
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

assert.ok(process.platform === 'win32' && process.env.GITHUB_ACTIONS)
const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }
const setup = `release/g-writer-${version}-x64.exe`
const dir = join(process.env.LOCALAPPDATA!, 'Programs', 'g-writer')
const exe = join(dir, 'g-writer.exe')
const until = async (what: string, f: () => boolean) => {
  for (const end = Date.now() + 90_000; !f(); await new Promise((ok) => setTimeout(ok, 500))) if (Date.now() > end) throw new Error(`되지 않음: ${what}`)
  console.log(`ok   ${what}`)
}
const running = () => spawnSync('tasklist', ['/FI', 'IMAGENAME eq g-writer.exe', '/NH'], { encoding: 'utf8' }).stdout.includes('g-writer.exe')

execFileSync(setup, ['/S'])
await until('설치', () => existsSync(exe))
assert.ok(existsSync(join(dir, 'LICENSES.chromium.html')))

// 설치본은 Node 실행기나 디버거로 쓸 수 없어야 한다. 그래서 Playwright도 화면에만 붙는다
const fuses = execFileSync('npx', ['@electron/fuses', 'read', '--app', `"${exe}"`], { encoding: 'utf8', shell: true })
for (const x of ['RunAsNode is Disabled', 'EnableNodeOptionsEnvironmentVariable is Disabled', 'EnableNodeCliInspectArguments is Disabled', 'EnableEmbeddedAsarIntegrityValidation is Enabled', 'OnlyLoadAppFromAsar is Enabled', 'GrantFileProtocolExtraPrivileges is Disabled']) assert.ok(fuses.includes(x), `${x}\n${fuses}`)
console.log('ok   실행 파일 보호 설정')
spawn(exe, ['--remote-debugging-port=9333', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'gw-install-'))}`], { stdio: 'ignore' })
const port = () => spawnSync('curl', ['-sf', '-m', '2', 'http://127.0.0.1:9333/json/version']).status === 0
await until('실행', port)
const browser = await chromium.connectOverCDP('http://127.0.0.1:9333')
const context = browser.contexts()[0]!
const page = context.pages()[0] ?? (await context.waitForEvent('page'))
// 처음 켜면 연결 마법사가 나온다
await page.getByRole('dialog').waitFor()
const state = await page.evaluate(() => window.gw.state())
assert.deepEqual([state.update.current, state.update.manual], [version, false]) // 설치본은 스스로 업데이트할 수 있다
console.log('ok   실행')
// X와 같은 닫기 신호를 보내면 앱이 끝난다 (/F가 없으면 창에 WM_CLOSE를 보낸다)
console.log(`     ${spawnSync('taskkill', ['/IM', 'g-writer.exe'], { encoding: 'utf8' }).stdout.trim()}`)
await until('종료', () => !running())

// 앱 안의 업데이트가 쓰는 것과 같은 방식. 끝나면 앱이 다시 켜져야 한다
execFileSync(setup, ['/S', '--updated', '--force-run'])
await until('교체한 뒤 다시 실행', running)
spawnSync('taskkill', ['/F', '/T', '/IM', 'g-writer.exe'])
await until('종료', () => !running())
execFileSync(join(dir, 'Uninstall g-writer.exe'), ['/S'])
await until('제거', () => !existsSync(exe))
