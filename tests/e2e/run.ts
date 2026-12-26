// 시험용 Ghost와 앱 컨테이너를 함께 띄운다. 앱 컨테이너는 Ghost의 네트워크만 쓴다.
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { startGhost } from '../ghost-server.ts'

const out = process.argv[2] ? resolve(process.argv[2]) : ''
if (out) mkdirSync(out, { recursive: true })
const IMAGE = 'mcr.microsoft.com/playwright:v1.64.0-noble'
// 처음에는 이미지를 받는 데 오래 걸리므로 시험 시간에 넣지 않는다
if (spawnSync('docker', ['image', 'inspect', IMAGE], { stdio: 'ignore' }).status !== 0) spawnSync('docker', ['pull', '-q', IMAGE], { stdio: 'inherit' })
const ghost = await startGhost()
try {
  const r = spawnSync('docker', ['run', '--rm', '--init', '--network', `container:${ghost.name}`, '--ipc', 'host', '-v', `${process.cwd()}:/app:ro`, ...(out ? ['-v', `${out}:/shots`, '-e', 'SHOTS=/shots'] : []), '-e', `GHOST_URL=${ghost.url}`, '-e', `GHOST_KEY=${ghost.key}`, '-w', '/app',
    IMAGE, 'xvfb-run', '-a', '-s', '-screen 0 1400x900x24', 'node', 'tests/e2e/app.ts'], { stdio: 'inherit', timeout: 90_000 })
  process.exitCode = r.status ?? 1
} finally {
  ghost.stop()
}
