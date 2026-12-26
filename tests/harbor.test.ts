import assert from 'node:assert/strict'
import test from 'node:test'
import { old } from '../scripts/harbor-clean.ts'

const image = (name: string, day: number, latest = false) => ({ digest: `sha256:${name}`, push_time: `2026-12-${String(day).padStart(2, '0')}T00:00:00Z`, tags: [{ name }, ...(latest ? [{ name: 'latest' }] : [])] })
test('최근 3개와 latest를 남긴다', () => {
  const names = (l: ReturnType<typeof old>) => l.map((a) => a.tags![0]!.name)
  assert.deepEqual(names(old([image('1', 1), image('2', 2)], 3)), [])
  assert.deepEqual(names(old([image('2', 2), image('4', 4, true), image('1', 1), image('3', 3)], 3)), ['1'])
  assert.deepEqual(names(old([image('1', 1, true), image('2', 2), image('3', 3), image('4', 4)], 3)), ['2']) // 예전 버전으로 되돌려 둔 경우
})
