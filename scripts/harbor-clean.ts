// Harbor에 최근 이미지 3개만 남긴다. latest가 붙은 이미지는 오래됐어도 지우지 않는다.
//   DOCKER_CONFIG=~/.docker-harbor/gwriter node scripts/harbor-clean.ts [--dry]
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

export type Artifact = { digest: string; push_time: string; tags: { name: string }[] | null }
/** 지울 이미지. latest도 keep개에 들어간다 */
export function old(all: Artifact[], keep: number): Artifact[] {
  const latest = (a: Artifact) => Number(!!a.tags?.some((t) => t.name === 'latest'))
  return [...all].sort((a, b) => latest(b) - latest(a) || Date.parse(b.push_time) - Date.parse(a.push_time)).slice(keep)
}
if (import.meta.main) {
  const HOST = 'localhost:8992' // 같은 서버라 프록시를 거치지 않는다
  const { auths } = JSON.parse(await readFile(join(process.env.DOCKER_CONFIG!, 'config.json'), 'utf8')) as { auths: Record<string, { auth: string }> }
  const headers = { Authorization: `Basic ${auths[HOST]!.auth}` }
  const base = `http://${HOST}/api/v2.0/projects/gwriter/repositories/g-writer/artifacts`
  const list = async () => {
    const r = await fetch(`${base}?page_size=100&with_tag=true`, { headers })
    if (!r.ok) throw new Error(`Harbor 목록을 읽지 못했습니다 (HTTP ${r.status})`)
    return (await r.json()) as Artifact[]
  }
  for (const a of old(await list(), 3)) {
    const name = a.tags?.map((t) => t.name).join(', ') || a.digest.slice(7, 19)
    if (process.argv.includes('--dry')) { console.log(`지울 이미지: ${name}`); continue }
    const r = await fetch(`${base}/${a.digest}`, { method: 'DELETE', headers })
    if (!r.ok) throw new Error(`${name}을(를) 지우지 못했습니다 (HTTP ${r.status}). 로봇 계정의 Artifact 삭제 권한을 확인하세요`)
    console.log(`지움: ${name}`)
  }
  console.log(`Harbor에 남은 이미지: ${(await list()).map((a) => a.tags?.map((t) => t.name).join('/') || a.digest.slice(7, 19)).join(', ')}`)
}
