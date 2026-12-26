import assert from 'node:assert/strict'
import test from 'node:test'
import { cleanFont, cleanSize, fontOf, fontUrl, KOREAN, LATIN, readLook, withLook } from '../src/shared/look.ts'

test('글꼴과 크기를 head에 넣고, 바꾸고, 다시 읽는다', () => {
  const mine = '<script>직접 넣은 코드 $& $1</script>'
  assert.equal(withLook(mine, '', 0), mine)
  const a = withLook(mine, 'nanum-gothic', 20)
  assert.ok(a.startsWith(`${mine}\n`))
  assert.deepEqual(readLook(a), { font: 'nanum-gothic', size: 20 })
  assert.equal(withLook(a, 'nanum-gothic', 20), a) // 바꾸지 않았으면 그대로다
  const b = withLook(`${a}\n<style>뒤의 코드</style>`, '', 16)
  assert.deepEqual(readLook(b), { font: '', size: 16 })
  assert.ok(b.startsWith(mine) && b.endsWith('<style>뒤의 코드</style>') && !b.includes('fonts.bunny.net'))
  assert.equal(withLook(a, '', 0), mine)
  assert.equal(withLook('', '', 0), '')
})
test('모르는 글꼴과 크기는 블로그 기본으로 본다', () => {
  assert.deepEqual([cleanFont('</style><script>'), cleanFont(undefined), cleanSize('99'), cleanSize('20')], ['', '', 0, 20])
  assert.deepEqual(readLook('<!-- g-writer:look --><style data-font="none" data-size="1"></style><!-- /g-writer:look -->'), { font: '', size: 0 })
  assert.deepEqual(readLook(null), { font: '', size: 0 })
})
test('글꼴의 주소', () => {
  assert.equal(fontUrl(fontOf('jua')!), 'https://fonts.bunny.net/css?family=jua:400&display=swap')
  const all = [...KOREAN, ...LATIN].map((f) => f.id)
  assert.equal(new Set(all).size, all.length)
})
