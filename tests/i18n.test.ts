import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, test } from 'node:test'
import { parseAst } from 'rolldown/parseAst'
import { EN } from '../src/shared/en.ts'
import { pickLang, setLang, t } from '../src/shared/i18n.ts'

const KO = /[가-힣]/
const src = join(import.meta.dirname, '..', 'src')
type Node = { type: string; [k: string]: any }
/** 코드에 있는 한글. used는 t()나 m()에 넣은 것, raw는 번역되지 않는 것 */
const used = new Set<string>()
const raw: string[] = []
for (const f of ['main', 'renderer', 'preload', 'shared'].flatMap((d) => readdirSync(join(src, d)).filter((f) => /\.tsx?$/.test(f) && f !== 'en.ts').map((f) => join(d, f)))) {
  const walk = (n: Node): void => {
    let skip: unknown
    if (n.type === 'CallExpression' && ['t', 'm'].includes(n.callee.name) && n.arguments[0]?.type === 'Literal') { skip = n.arguments[0]; used.add(n.arguments[0].value) }
    const s = n.type === 'Literal' ? n.value : n.type === 'JSXText' ? n.value : n.type === 'TemplateLiteral' ? n.quasis.map((q: Node) => q.value.cooked).join('') : ''
    if (typeof s === 'string' && KO.test(s) && s !== '한국어') raw.push(`${f}: ${s.trim()}`)
    for (const v of Object.values(n).flat()) if (v && v !== skip && typeof v === 'object' && typeof (v as Node).type === 'string') walk(v as Node)
  }
  walk(parseAst(readFileSync(join(src, f), 'utf8'), { lang: f.endsWith('x') ? 'tsx' : 'ts' }) as unknown as Node)
}
afterEach(() => setLang('ko'))

test('화면의 모든 말에 영어가 있고, 남는 번역이 없다', () => {
  if (process.env.LIST) console.log([...used].filter((k) => !Object.hasOwn(EN, k)).join('\n'))
  assert.deepEqual(raw, [])
  assert.deepEqual([...used].filter((k) => !Object.hasOwn(EN, k)), [])
  assert.deepEqual(Object.keys(EN).filter((k) => !used.has(k)), [])
  for (const [k, v] of Object.entries(EN)) {
    assert.ok(!KO.test(v), v)
    for (const form of v.split('|')) assert.deepEqual([...new Set(form.match(/\{\d\}/g))].sort(), [...new Set(k.match(/\{\d\}/g))].sort(), `${k} → ${v}`)
  }
})
test('언어를 고르고 값을 넣는다', () => {
  assert.deepEqual([pickLang('auto', 'ko-KR'), pickLang('auto', 'en-US'), pickLang('auto', 'ja'), pickLang('ko', 'en')], ['ko', 'en', 'en', 'ko'])
  assert.equal(t('{0}자', 3), '3자')
  setLang('en')
  assert.equal(t('{0}자', 1), '1 character')
  assert.equal(t('{0}자', '1,240'), '1,240 characters')
})
