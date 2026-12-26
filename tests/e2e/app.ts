// 빌드한 앱을 실제로 띄워 연결, 작성, 발행, 수정까지 조작한다. scripts/e2e.sh 로 실행한다.
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { _electron, type ElectronApplication, type Page } from 'playwright-core'
import { GhostClient } from '../../src/main/ghost.ts'
import { plainLexical } from '../../src/shared/api.ts'

const { GHOST_URL: url = '', GHOST_KEY: key = '', SHOTS: shots = '' } = process.env
const ghost = url ? new GhostClient(url, key, fetch) : undefined as never // 주소가 없으면 연결 전까지만 시험한다
const work = await mkdtemp(join(tmpdir(), 'g-writer-e2e-'))
const folder = join(work, `long-folder-name-${'x'.repeat(50)}`, 'posts') // 긴 경로가 창을 밀어내지 않는지도 본다
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const picture = join(work, '화면 캡처.png')
await writeFile(picture, PNG)
const [end, toStart] = process.platform === 'darwin' ? ['Meta+ArrowRight', 'Meta+Shift+ArrowLeft'] as const : ['End', 'Shift+Home'] as const
// 시험 컴퓨터의 언어와 상관없이 한국어로 시작한다
await mkdir(join(work, 'profile'))
await writeFile(join(work, 'profile', 'config.json'), JSON.stringify({ settings: { language: 'ko' } }))
// 가짜 업데이트 서버. 설치 파일 대신 실행되면 표시를 남기는 스크립트를 준다
const mark = join(work, '설치됨')
const setup = Buffer.from(`#!/bin/sh\necho "$@" > '${mark}'\n#${'x'.repeat(3_000_000)}\n`)
let release = '0.0.1'
// 시험용 서명 키. 처음에는 다른 키로 서명한 목록을 준다
const [right, other] = [generateKeyPairSync('ed25519'), generateKeyPairSync('ed25519')]
let forged = true
const sums = () => { const body = `${createHash('sha256').update(setup).digest('hex')}  g-writer-${release}-x64.exe\n`; return `${body}# ed25519 ${sign(null, Buffer.from(body), (forged ? other : right).privateKey).toString('base64')}\n` }
let broken = true
const updates = createServer((q, r) => {
  const base = `http://127.0.0.1:${(updates.address() as AddressInfo).port}`
  if (q.url === '/v/SHA256SUMS.txt') return void r.end(sums())
  if (q.url !== '/latest') return void r.end(broken ? Buffer.alloc(setup.length) : setup)
  r.end(JSON.stringify({ tag_name: `v${release}`, assets: [{ name: `g-writer-${release}-x64.exe`, size: setup.length, browser_download_url: `${base}/v/setup.exe` }, { name: 'SHA256SUMS.txt', size: 1, browser_download_url: `${base}/v/SHA256SUMS.txt` }] }))
})
await new Promise<void>((ok) => updates.listen(0, '127.0.0.1', ok))
const errors: string[] = []
let app: ElectronApplication
let page: Page
async function launch(profile = 'profile'): Promise<void> {
  app = await _electron.launch({ colorScheme: null, args: ['--no-sandbox', `--user-data-dir=${join(work, profile)}`, '.'], env: { ...process.env as Record<string, string>, G_WRITER_TEST_FOLDER: folder, G_WRITER_TEST_MENU: '1', G_WRITER_TEST_KEY: right.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), G_WRITER_TEST_UPDATE: `http://127.0.0.1:${(updates.address() as AddressInfo).port}` } })
  page = await app.firstWindow()
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('filechooser', () => {}) // 켤 때부터 가로챈다. 메뉴 막대로 열면 기다리기 시작할 때는 이미 늦을 수 있다
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await page.route('https://fonts.bunny.net/**', (r) => { fonts.push(r.request().url()); return r.fulfill({ contentType: 'text/css', headers: { 'Access-Control-Allow-Origin': '*' }, body: '' }) })
  await body().waitFor()
}
const fonts: string[] = []
/** 맥의 메뉴 막대에서 고른다 */
const bar = (id: string) => app.evaluate(({ Menu }, id) => { const i = Menu.getApplicationMenu()!.getMenuItemById(id)!; if (!i.enabled) throw new Error(`꺼진 메뉴: ${id}`); i.click() }, id)
const barState = (...ids: string[]) => app.evaluate(({ Menu }, ids) => ids.map((id) => { const i = Menu.getApplicationMenu()!.getMenuItemById(id)!; return [i.enabled, i.checked] }), ids)
const body = () => page.locator('.paper [contenteditable=true]').first()
const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const tab = (name: string) => page.getByRole('tab', { name, exact: true }).click()
const menu = async (name: string) => { await button('파일').first().click(); await page.getByRole('menuitem', { name, exact: true }).click() }
/** 창의 폭을 바꿔도 리본의 단추가 잘리지 않는다 */
const fits = async () => {
  const size = (w?: number) => app.evaluate(({ BrowserWindow }, w) => { const b = BrowserWindow.getAllWindows()[0]!; const [now, h] = b.getSize(); b.setSize(w ?? b.getMinimumSize()[0]!, h!); return now! }, w)
  const start = await size(1400)
  for (const w of [1400, 1361, 1300, 1296, 1201, 1120, 1096, 1001, undefined]) {
    await size(w)
    await page.waitForTimeout(150)
    const names = ['홈', '삽입', '블로그 계정', 'Home', 'Insert', 'Blog account']
    for (const n of names) {
      const b = page.getByRole('tab', { name: n, exact: true })
      if (!(await b.count())) continue
      await b.click()
      const [need, have, win] = await page.evaluate(() => { const e = document.querySelector('.tools')!; return [e.scrollWidth, e.clientWidth, innerWidth] })
      if (process.env.WIDTHS) console.log('폭', n, win, need, have)
      assert.ok(need! <= have!, `${n}: 창 ${win}, 리본 ${need} > ${have}`)
    }
    if (!w) await shot('10-좁은 창')
  }
  await size(start)
  await tab(await page.getByRole('tab', { name: '홈', exact: true }).count() ? '홈' : 'Home')
}
/** 편집기 안을 뺀 모든 단추와 칸에 설명이 있다. 화면이 나올 때마다 확인한다 */
const tips = async (where: string) => assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#root :is(button,input:not([type=file]),select,textarea,summary,[role=tab],[role=menuitem])')]
  .filter((e) => (!e.closest('.paper') || e.matches('.title')) && !e.closest('[data-tip]')).map((e) => e.outerHTML.slice(0, 120))), [], where)
const shot = async (n: string) => { if (n !== '실패') await tips(n); if (shots) await page.screenshot({ path: join(shots, `${n}.png`) }) }
const saved = () => page.locator('.status').getByText('저장됨', { exact: true }).waitFor()
type N = { type: string; tag?: string; text?: string; format?: number; src?: string; children?: N[]; [k: string]: unknown }
const disk = async () => { const d = (await readdir(folder)).sort(); return Promise.all(d.map(async (n) => JSON.parse(await readFile(join(folder, n, 'post.json'), 'utf8')) as { title: string; lexical: string; font: string; size: number; remote?: { id: string }; tags: { name: string }[] })) }
const nodes = async (title: string) => { await saved(); return (JSON.parse((await disk()).find((p) => p.title === title)!.lexical) as { root: N }).root.children! }
const step = async (name: string, f: () => Promise<void>) => { const t = Date.now(); const n = errors.length; try { await f() } catch (e) { await shot('실패'); console.log(`✖ ${name}\n`, errors.slice(0, 5)); throw e } console.log(`✔ ${name} (${Date.now() - t}ms)`); assert.deepEqual(errors.slice(n).filter((e) => !/Content Security Policy|Failed to load resource/.test(e)), [], name) }

/** 결과를 알리는 창에서 단추를 누른다 */
const message = async (name: string, press: string, text?: string) => {
  const d = page.getByRole('alertdialog', { name })
  await d.waitFor()
  if (text) await d.getByText(text).waitFor()
  await shot(`3-${name}`)
  await d.getByRole('button', { name: press, exact: true }).click()
  await d.waitFor({ state: 'detached' })
}
const wrong = `${key.slice(0, 25)}${'0'.repeat(64)}`

try {
  if (url) await step('마법사로 블로그를 연결한다', async () => {
    await mkdir(join(work, 'wizard'))
    await writeFile(join(work, 'wizard', 'config.json'), JSON.stringify({ settings: { language: 'ko' } }))
    await launch('wizard')
    const d = page.getByRole('dialog')
    const next = () => d.getByRole('button', { name: '다음', exact: true }).click()
    await next()
    await next() // 주소가 비어 있으면 넘어가지 않는다
    await d.getByLabel('블로그 주소').fill(`${url}/ghost/`)
    await shot('0-마법사 2')
    await page.keyboard.press('Enter')
    await d.getByLabel('Admin API 키').fill(wrong)
    await shot('0-마법사 3')
    await page.keyboard.press('Enter')
    await message('블로그에 연결하지 못했습니다', '다시 입력', 'API 키가 맞지 않습니다')
    await d.getByLabel('Admin API 키').fill(key)
    await d.getByRole('button', { name: '연결', exact: true }).click()
    await message('블로그에 연결했습니다', '확인', url)
    await page.locator('.status').getByText('온라인').waitFor()
    assert.equal(await d.count(), 0)
    await app.close()
    await launch('wizard')
    await page.waitForTimeout(300)
    assert.equal(await page.getByRole('dialog').count(), 0) // 다시 켜면 나오지 않는다
    await app.close()
  })
  await launch()
  await step('연결하지 않고도 글을 쓴다', async () => {
    const d = page.getByRole('dialog', { name: 'g-writer를 시작합니다' })
    await d.waitFor()
    await shot('0-마법사 1')
    await d.getByRole('button', { name: '나중에 연결' }).click()
    await d.waitFor({ state: 'detached' })
    await page.waitForTimeout(1000)
    await shot('1-시작')
    assert.equal((await readdir(folder).catch(() => [])).length, 0) // 아무것도 쓰지 않으면 저장하지 않는다
    await page.getByLabel('제목', { exact: true }).fill('앱 소개 글')
    await page.getByLabel('제목', { exact: true }).press('Enter')
    await page.keyboard.type('첫 문단입니다')
    await page.locator('.status').getByText('6자').waitFor()
    assert.equal((await nodes('앱 소개 글'))[0]!.children![0]!.text, '첫 문단입니다')
  })
  await step('단추와 메뉴에 마우스를 올리면 설명이 나온다', async () => {
    const tip = page.getByRole('tooltip')
    const see = async (at: ReturnType<typeof button>, text: string, name: string) => {
      await page.mouse.move(700, 520)
      await page.mouse.move(702, 522)
      await at.hover({ force: true })
      await tip.getByText(text).waitFor()
      await shot(name)
    }
    await see(button('굵게'), '두껍게 씁니다', 't-단추')
    await tab('블로그 계정')
    assert.ok(await button('웹에서 보기').isDisabled())
    await see(button('웹에서 보기'), '이 글을 브라우저로 엽니다', 't-꺼진 단추')
    await button('파일').first().click()
    await see(page.getByRole('menuitem', { name: '옵션', exact: true }), '언어, 화면', 't-메뉴')
    await page.keyboard.press('Escape')
    await menu('옵션')
    assert.ok(await page.locator('dialog[open]').evaluate((e) => e.scrollWidth <= e.clientWidth), '옵션 창이 옆으로 넘친다')
    await see(button('폴더 열기'), '글이 저장되는 폴더', 't-대화상자') // 대화상자보다 위에 보인다
    assert.ok(await tip.evaluate((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.right <= innerWidth && b.bottom <= innerHeight }))
    await page.keyboard.press('Escape')
    await tab('홈')
    await page.getByLabel('제목', { exact: true }).press('Enter')
    await page.keyboard.press(end)
  })
  await step('리본으로 서식을 넣고 단추에 표시한다', async () => {
    await page.keyboard.press(toStart)
    await button('굵게').click()
    await page.locator('button[aria-label=굵게][aria-pressed=true]').waitFor()
    await button('제목 1').click()
    await page.locator('button.style.h2[aria-pressed=true]').waitFor()
    let n = (await nodes('앱 소개 글'))[0]!
    assert.deepEqual([n.type, n.tag, n.children![0]!.format], ['extended-heading', 'h2', 1])
    await button('인용').click()
    assert.match((await nodes('앱 소개 글'))[0]!.type, /quote/)
    await button('번호 목록').click()
    n = (await nodes('앱 소개 글'))[0]!
    assert.deepEqual([n.type, n.listType], ['list', 'number'])
    await button('글머리 목록').click()
    assert.equal((await nodes('앱 소개 글'))[0]!.listType, 'bullet')
    await button('본문').click()
    assert.equal((await nodes('앱 소개 글'))[0]!.type, 'paragraph')
    for (const f of ['밑줄', '위 첨자', '형광펜']) await button(f).click()
    assert.equal((await nodes('앱 소개 글'))[0]!.children![0]!.format, 1 + 8 + 64 + 128)
    await button('서식 지우기').click()
    assert.equal((await nodes('앱 소개 글'))[0]!.children![0]!.format, 0)
    await button(/^실행 취소/).click()
    assert.notEqual((await nodes('앱 소개 글'))[0]!.children![0]!.format, 0)
    await button(/^다시 실행/).click()
    assert.equal((await nodes('앱 소개 글'))[0]!.children![0]!.format, 0)
    // 화면이 작은 컴퓨터에서는 이 단추가 숨는다
    if (await button('모두 선택').isVisible()) await button('모두 선택').click()
    else await page.keyboard.press('ControlOrMeta+a')
    await button('복사').click()
    assert.equal((await app.evaluate(({ clipboard }) => clipboard.readText())).trim(), '첫 문단입니다')
    // 사람이 빠르게 칠 때의 간격이다. 더 짧으면 편집기가 선택이 풀린 것을 알기 전에 Enter가 들어간다
    await page.keyboard.press(end)
    await page.waitForTimeout(40)
    assert.equal(await page.evaluate(() => getSelection()!.isCollapsed), true)
  })
  await step('사진과 카드를 넣는다', async () => {
    await page.keyboard.press(end)
    await page.keyboard.press('Enter')
    await page.getByTestId('picture-file').setInputFiles(picture)
    await page.locator('.paper img[src^="gwmedia:"]').waitFor()
    await page.waitForFunction(() => document.querySelector<HTMLImageElement>('.paper img[src^="gwmedia:"]')!.naturalWidth === 1)
    await page.locator('.below').click()
    await tab('삽입')
    await button('구분선').click()
    // 비어 있는 카드는 벗어날 때 편집기가 지우므로 넣은 순간에 확인한다
    for (const [name, type] of [['토글', 'toggle'], ['마크다운', 'markdown'], ['HTML', 'html'], ['코드', 'codeblock'], ['북마크', 'bookmark'], ['임베드', 'embed'], ['갤러리', 'gallery'], ['콜아웃', 'callout']] as const) {
      await button(name).click()
      await page.locator(`.paper [data-kg-card=${type}]`).waitFor()
      if (type === 'markdown') {
        await page.waitForFunction(() => document.activeElement?.closest('[data-kg-card=markdown] .CodeMirror')) // 편집기가 늦게 뜬다
        await page.keyboard.type('| a | b |')
      }
      await page.waitForTimeout(100)
      await page.keyboard.press('Escape')
      await page.waitForTimeout(80)
    }
    await shot('2-카드')
    const types = (await nodes('앱 소개 글')).map((n) => n.type)
    for (const t of ['image', 'horizontalrule', 'callout', 'markdown']) assert.ok(types.includes(t), `${t}: ${types}`)
  })
  await step('화면 캡처를 붙여넣고 파일을 끌어 놓는다', async () => {
    const count = () => page.locator('.paper img[src^="gwmedia:"]').count()
    const media = async () => (await readdir(join(folder, (await readdir(folder))[0]!, 'media'))).length
    const [n, files] = [await count(), await media()]
    await page.locator('.paper [contenteditable=true] p').first().click()
    await app.evaluate(({ clipboard, ClipboardItem, nativeImage }) => clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(nativeImage.createFromBitmap(Buffer.alloc(16 * 16 * 4, 200), { width: 16, height: 16 }).toPNG())], { type: 'image/png' }) })]))
    await page.keyboard.press('ControlOrMeta+v')
    await page.waitForFunction((n) => document.querySelectorAll('.paper img[src^="gwmedia:"]').length === n, n + 1)
    assert.equal(await media(), files + 1)
    await page.evaluate(() => {
      const c = Object.assign(document.createElement('canvas'), { width: 8, height: 8 })
      const d = new DataTransfer()
      d.items.add(new File([Uint8Array.from(atob(c.toDataURL('image/png').split(',')[1]!), (x) => x.charCodeAt(0))], '끌어 놓기.png', { type: 'image/png' }))
      document.querySelector('.paper [contenteditable=true]')!.dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true }))
    })
    await page.waitForFunction((n) => document.querySelectorAll('.paper img[src^="gwmedia:"]').length === n, n + 2)
    assert.equal(await media(), files + 2)
  })
  await step('선택한 글자에 링크를 단다', async () => {
    await tab('삽입')
    await page.locator('.paper [contenteditable=true] p').first().click()
    await page.keyboard.press(end)
    await page.keyboard.press(toStart)
    await button('하이퍼링크').click()
    await page.keyboard.type('https://example.com')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(200)
    assert.match(JSON.stringify((await nodes('앱 소개 글'))[0]), /"type":"link".*https:\/\/example\.com/)
  })
  await step('글 전체의 글꼴과 글자 크기를 바꾼다', async () => {
    await tab('홈')
    assert.deepEqual(fonts, []) // 고르기 전에는 받지 않는다
    const p = page.locator('.paper [contenteditable=true] p').first()
    const css = () => p.evaluate((e) => { const c = getComputedStyle(e); return [c.fontFamily.split(',')[0], c.fontSize] })
    const before = await css()
    await page.locator('select[aria-label=글꼴]').selectOption({ label: '나눔고딕' })
    await page.getByLabel('글자 크기', { exact: true }).selectOption('24')
    assert.deepEqual(await css(), ['"Nanum Gothic"', '24px'])
    assert.equal(await page.evaluate(() => !!document.activeElement?.closest('.paper')), true) // 이어서 글을 쓸 수 있다
    await shot('11-글꼴')
    await saved()
    assert.deepEqual((await disk()).map((x) => [x.font, x.size]), [['nanum-gothic', 24]])
    assert.deepEqual([...new Set(fonts)], ['https://fonts.bunny.net/css?family=nanum-gothic:400,700&display=swap'])
    await bar('font:')
    await bar('size:0')
    await page.waitForFunction(() => document.querySelector<HTMLSelectElement>('select[aria-label="글자 크기"]')!.value === '0')
    assert.deepEqual(await css(), before)
    await bar('font:gowun-batang')
    await bar('size:20')
    await page.waitForFunction(() => document.querySelector<HTMLSelectElement>('select[aria-label="글꼴"]')!.value === 'gowun-batang')
  })
  await step('코드 카드를 넣고 바로 쓴다', async () => {
    await page.locator('.below').click()
    await tab('삽입')
    await button('코드').click()
    await page.waitForFunction(() => document.activeElement?.closest('[data-kg-card=codeblock]'))
    await page.keyboard.type('let a = 1')
    await page.locator('.paper [data-kg-card=codeblock]').last().getByText('let a = 1').waitFor()
    await page.keyboard.press('Escape')
    await tab('홈')
  })
  await step('문단을 누르면 + 단추가 나오고, 그 자리에 카드를 넣는다', async () => {
    const plus = page.locator('.rail button')
    const native = page.locator('.paper [data-kg-plus-button] button')
    const types = () => page.locator('.paper [data-lexical-editor=true]').first().evaluate((e) => [...e.children].map((c) => (c.tagName === 'DIV' ? c.querySelector('[data-kg-card]')?.getAttribute('data-kg-card') ?? 'div' : `${c.tagName} ${c.textContent}`)))
    const start = await types()
    const first = page.locator('.paper [contenteditable=true] p').first()
    await first.click()
    await page.keyboard.press(end)
    await plus.waitFor()
    await shot('13-더하기')
    await plus.click()
    const menu = page.locator('[data-kg-plus-menu]')
    await menu.getByRole('menuitem', { name: '구분선' }).waitFor()
    assert.ok(await menu.getByRole('menuitem', { name: '사진' }).isVisible())
    await shot('13-더하기 메뉴')
    await menu.getByRole('menuitem', { name: '구분선' }).click()
    await page.waitForFunction((n) => document.querySelector('.paper [data-lexical-editor=true]')!.children.length === n, start.length + 2)
    assert.deepEqual((await types()).slice(0, 3), [start[0], 'horizontalrule', 'P ']) // 이어서 쓸 빈 문단
    // 사진은 파일을 고르는 창이 열린다
    await first.click()
    await page.keyboard.press(end)
    await plus.click()
    const [pick] = await Promise.all([page.waitForEvent('filechooser'), menu.getByRole('menuitem', { name: '사진' }).click()])
    await pick.setFiles(picture)
    await page.waitForFunction(() => document.querySelector('.paper [data-lexical-editor=true]')!.children[1]?.querySelector('img[src^="gwmedia:"]'))
    // 쓰지 않고 떠나면 빈 문단이 남지 않는다
    await first.click()
    await page.waitForTimeout(400)
    const after = await types()
    assert.equal(after.length, start.length + 2) // 구분선과 사진
    // 글이 글자로 끝나도 아래의 빈 곳을 누르면 이어서 쓸 빈 문단과 + 단추가 생긴다. 쓰지 않으면 없어진다
    await page.locator('.below').click()
    await native.waitFor()
    await page.keyboard.type('끝')
    const full = await types()
    assert.equal(full.at(-1), 'P 끝')
    await page.locator('.below').click()
    await native.waitFor()
    assert.deepEqual(await types(), [...full, 'P '])
    await first.click()
    await page.waitForTimeout(400)
    assert.deepEqual(await types(), full)
    await page.locator('.paper p').filter({ hasText: /^끝$/ }).click()
    await page.keyboard.press(end)
    await page.keyboard.press('Backspace')
    await first.click()
    // 글자를 치면 숨는다
    await page.keyboard.press(end)
    await plus.waitFor()
    await page.keyboard.type('.')
    await plus.waitFor({ state: 'detached' })
    await page.keyboard.press('Backspace')
  })
  await step('어두운 화면에서 제목과 커서가 보인다', async () => {
    await app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'dark' })
    await page.waitForFunction(() => document.querySelector('.koenig-lexical.dark'))
    const p = page.locator('.paper [contenteditable=true] p').first()
    await p.click()
    await tab('홈')
    for (const name of ['제목 1', '제목 2', '제목 3', '코드 글자'] as const) {
      await page.keyboard.press(end)
      await page.keyboard.press(toStart)
      await button(name).click()
      await page.locator(`button[aria-pressed=true]:is([aria-label="${name}"],:text-is("${name}"))`).waitFor()
      const low = await page.evaluate(() => {
        const n = (c: string) => c.match(/[\d.]+/g)!.slice(0, 3).map(Number).reduce((a, b) => a + b) / 3
        const e = getSelection()!.anchorNode!.parentElement!
        const c = getComputedStyle(e)
        return [n(c.color), n(c.caretColor)]
      })
      assert.ok(low.every((x) => x > 150), `${name}: 글자와 커서의 밝기 ${low}`)
    }
    await shot('14-어두운 제목')
    await button('코드 글자').click()
    await button('본문').click()
    if (process.platform === 'darwin') assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--logo')), '#14202c')
    await app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'light' })
    await page.waitForFunction(() => !document.querySelector('.koenig-lexical.dark'))
  })
  await step('메뉴 막대에 홈, 삽입, 블로그가 있고 리본과 같이 움직인다', async () => {
    const all = await app.evaluate(({ Menu }) => {
      const walk = (m: Electron.Menu): Electron.MenuItem[] => m.items.flatMap((i) => [i, ...(i.submenu ? walk(i.submenu) : [])])
      const m = Menu.getApplicationMenu()!
      return { top: m.items.map((i) => i.label), bare: walk(m).filter((i) => i.type !== 'separator' && !i.toolTip && !m.items.includes(i)).map((i) => i.label) }
    })
    assert.deepEqual(all, { top: ['g-writer', '파일', '편집', '홈', '삽입', '블로그', '윈도우'], bare: [] })
    const p = page.locator('.paper [contenteditable=true] p').first()
    await p.click()
    await page.keyboard.press(end)
    await page.keyboard.press(toStart)
    await bar('format:italic')
    await page.locator('button[aria-label=기울임][aria-pressed=true]').waitFor()
    await page.waitForTimeout(100)
    assert.deepEqual(await barState('format:italic', 'format:bold', 'block:paragraph', 'font:gowun-batang', 'blog:web', 'blog:tags', 'blog:connect'), [[true, true], [true, false], [true, true], [true, true], [false, false], [false, false], [true, false]])
    await bar('clear:clear')
    await page.locator('button[aria-label=기울임][aria-pressed=false]').waitFor()
    // 파일을 고르는 창은 사용자가 누른 것으로 봐야 열린다
    const [pick] = await Promise.all([page.waitForEvent('filechooser'), bar('insert:picture')])
    assert.ok(pick.isMultiple())
    await bar('blog:connect')
    const d = page.getByRole('dialog', { name: '블로그 연결' })
    await d.waitFor()
    await bar('blog:remote') // 창이 열려 있으면 아무것도 하지 않는다
    assert.equal(await page.getByRole('dialog').count(), 1)
    await page.keyboard.press('Escape')
    await d.waitFor({ state: 'detached' })
  })
  if (!url) {
    await step('이 컴퓨터의 글꼴로도 리본이 잘리지 않는다', async () => {
      await fits()
      await menu('옵션')
      await page.getByRole('dialog').getByLabel('언어').selectOption('en')
      await page.keyboard.press('Escape')
      await fits()
    })
    await app!.close()
    process.exit(0)
  }
  await step('블로그를 연결한다', async () => {
    await tab('홈')
    await button('초안 전송').click()
    const d = page.getByRole('dialog', { name: '블로그 연결' })
    await d.getByLabel('블로그 주소').fill(url)
    await d.getByLabel('Admin API 키').fill(wrong)
    await d.getByRole('button', { name: '연결', exact: true }).click()
    await message('블로그에 연결하지 못했습니다', '다시 입력', 'API 키가 맞지 않습니다')
    assert.equal(await d.getByLabel('블로그 주소').inputValue(), url)
    await d.getByLabel('Admin API 키').fill(key)
    await shot('3-연결')
    await d.getByRole('button', { name: '연결', exact: true }).click()
    await message('블로그에 연결했습니다', '확인', url)
    await d.waitFor({ state: 'detached' })
    await page.locator('.status').getByText('온라인').waitFor()
    const config = await readFile(join(work, 'profile', 'config.json'), 'utf8')
    assert.ok(!config.includes(key.split(':')[1]!))
  })
  await step('블로그에 닿지 않으면 오프라인으로 바뀐다', async () => {
    const net = (offline: boolean) => app.evaluate(({ net }, offline) => { const g = globalThis as { online?: typeof net.fetch }; g.online ??= net.fetch; net.fetch = offline ? async () => { throw new TypeError('끊김') } : g.online }, offline)
    await shot('12-온라인')
    await net(true)
    await page.evaluate(() => dispatchEvent(new Event('offline')))
    await page.locator('.status .line-off').getByText('오프라인').waitFor()
    await shot('12-오프라인')
    await net(false)
    await page.evaluate(() => dispatchEvent(new Event('online')))
    await page.locator('.status .line-on').getByText('온라인').waitFor()
  })
  let id = ''
  await step('태그와 대표 이미지를 정하고 초안을 보낸다', async () => {
    const tag = page.locator('.tags input')
    await tag.fill('앱 소개')
    await tag.press('Enter')
    await button('모두 보기').click()
    await page.getByTestId('feature-file').setInputFiles(picture)
    await page.locator('.feature img').waitFor()
    await button('초안 전송').click()
    await page.getByText('초안을 보냈습니다').waitFor()
    id = (await disk())[0]!.remote!.id
    const g = await ghost.get(id)
    assert.deepEqual([g.title, g.status, g.tags!.map((t) => t.name)], ['앱 소개 글', 'draft', ['앱 소개']])
    assert.ok(g.feature_image && !g.lexical!.includes('gwmedia'))
    assert.ok(await page.getByLabel('주소(slug)').inputValue())
    await page.locator('.paper img[src^="gwmedia:"]').first().waitFor()
  })
  await step('확인을 받고 발행한 뒤 고친다', async () => {
    await button('발행').click()
    const d = page.getByRole('dialog', { name: '글을 발행할까요?' })
    await shot('4-발행')
    assert.equal((await ghost.get(id)).status, 'draft')
    await d.getByRole('button', { name: '발행', exact: true }).click()
    await page.getByText('발행했습니다').waitFor()
    assert.equal((await ghost.get(id)).status, 'published')
    assert.match((await ghost.get(id)).codeinjection_head!, /data-font="gowun-batang" data-size="20"/)
    assert.ok(await button('초안 전송').isDisabled())
    await page.getByLabel('제목', { exact: true }).fill('고친 소개 글')
    await page.getByText('보내지 않은 수정 있음').waitFor()
    await button('수정 발행').click()
    await page.getByRole('dialog').getByRole('button', { name: '수정 발행' }).click()
    await page.getByText('발행했습니다').waitFor()
    assert.equal((await ghost.get(id)).title, '고친 소개 글')
  })
  await step('웹에서 먼저 고친 글을 알리고 가져온다', async () => {
    await page.waitForTimeout(1100)
    const g = await ghost.get(id)
    await ghost.edit(id, { title: '웹에서 고친 글', updated_at: g.updated_at })
    await page.getByLabel('제목', { exact: true }).fill('앱에서도 고침')
    await button('수정 발행').click()
    await page.getByRole('dialog').getByRole('button', { name: '수정 발행' }).click()
    await page.getByRole('dialog', { name: '웹에서 먼저 고친 글입니다' }).waitFor()
    await shot('5-충돌')
    assert.equal((await ghost.get(id)).title, '웹에서 고친 글')
    await button(/^블로그 글 가져오기/).click()
    await page.waitForFunction(() => document.querySelector<HTMLTextAreaElement>('.title')!.value === '웹에서 고친 글')
  })
  await step('블로그의 글을 열고, 모르는 카드가 있으면 막는다', async () => {
    await ghost.create({ title: '웹에서 쓴 글', lexical: JSON.stringify({ root: { children: [{ type: 'paragraph', version: 1, children: [{ type: 'extended-text', version: 1, text: '웹 본문', detail: 0, format: 0, mode: 'normal', style: '' }], direction: 'ltr', format: '', indent: 0 }], type: 'root', version: 1, direction: 'ltr', format: '', indent: 0 } }) })
    await tab('블로그 계정')
    await button('블로그 글 열기').click()
    await page.getByRole('dialog').getByText('웹에서 쓴 글').waitFor()
    await shot('6-글 목록')
    await page.getByRole('dialog').getByText('웹에서 쓴 글').click()
    await body().getByText('웹 본문').waitFor()
    await page.waitForTimeout(900)
    assert.equal(await page.getByText('보내지 않은 수정 있음').count(), 0) // 열기만 했다
    const dir = join(folder, '2026-01-01-0123456789ab')
    const one = (await disk())[0]!
    await mkdir(dir)
    await writeFile(join(dir, 'post.json'), JSON.stringify({ ...one, id: '2026-01-01-0123456789ab', title: '낯선 카드', lexical: '{"root":{"type":"root","version":1,"children":[{"type":"new-card","version":1}]}}' }))
    await page.keyboard.press('Control+o')
    await page.getByRole('dialog').getByText('낯선 카드').click()
    await page.getByText('이 글은 앱에서 고칠 수 없습니다').waitFor()
  })
  await step('여러 카드가 있는 글을 열고 제목만 고쳐도 본문이 그대로다', async () => {
    const text = (t: string) => ({ detail: 0, format: 0, mode: 'normal', style: '', text: t, type: 'extended-text', version: 1 })
    const block = { direction: 'ltr', format: '', indent: 0, version: 1 }
    const src = await ghost.upload('r-1.png', PNG)
    // 예전에 쓴 글처럼 새로 생긴 항목(visibility 등)이 없는 카드
    const lexical = JSON.stringify({ root: { ...block, type: 'root', children: [
      { ...block, type: 'extended-heading', tag: 'h2', children: [text('제목')] },
      { ...block, type: 'list', listType: 'bullet', start: 1, tag: 'ul', children: [{ ...block, type: 'listitem', value: 1, children: [text('항목')] }] },
      { type: 'image', version: 1, src, width: 1, height: 1, title: '', alt: '설명', caption: '', cardWidth: 'regular', href: '' },
      { type: 'callout', version: 1, calloutText: '<p dir="ltr"><span style="white-space: pre-wrap;">알림</span></p>', calloutEmoji: '💡', backgroundColor: 'blue' },
      { type: 'markdown', version: 1, markdown: '|가|나|\n|---|---|\n|1|2|' },
      { type: 'html', version: 1, html: '<b>직접</b>' },
      { type: 'bookmark', version: 1, url: 'https://example.com', metadata: { icon: '', title: 'Example', description: '', author: '', publisher: '', thumbnail: '' }, caption: '' },
      { ...block, type: 'paragraph', children: [text('끝')] },
    ] } })
    const g = await ghost.create({ title: '카드 왕복', lexical, status: 'published' })
    await page.keyboard.press('Control+o')
    await page.getByRole('dialog').getByRole('button', { name: '블로그', exact: true }).click()
    await page.getByRole('dialog').getByText('카드 왕복').click()
    await body().getByText('알림').waitFor()
    await page.waitForTimeout(1200)
    assert.equal(await page.getByText('보내지 않은 수정 있음').count(), 0, '열기만 했는데 고친 글이 됐다')
    await tab('홈')
    await page.getByLabel('제목', { exact: true }).fill('카드 왕복 2')
    await button('수정 발행').click()
    await page.getByRole('dialog').getByRole('button', { name: '수정 발행' }).click()
    await page.getByText('발행했습니다').waitFor()
    const h = await ghost.get(g.id)
    assert.equal(h.title, '카드 왕복 2')
    assert.equal(plainLexical(h.lexical!), plainLexical(g.lexical!))
  })
  await step('임베드의 스크립트는 컴퓨터의 파일이어도 실행하지 않는다', async () => {
    const script = join(work, 'x.js')
    await writeFile(script, "parent.document.documentElement.dataset.ran = '1'; document.documentElement.dataset.ran = '1'")
    const one = (await disk())[0]!
    const para = (s: string) => ({ type: 'paragraph', version: 1, direction: null, format: '', indent: 0, children: [{ type: 'extended-text', version: 1, detail: 0, format: 0, mode: 'normal', style: '', text: s }] })
    await mkdir(join(folder, '2026-01-02-0123456789ab'))
    await writeFile(join(folder, '2026-01-02-0123456789ab', 'post.json'), JSON.stringify({ ...one, id: '2026-01-02-0123456789ab', title: '섞인 글', remote: undefined, uploads: {}, featureImage: '', lexical: JSON.stringify({ root: { type: 'root', version: 1, direction: null, format: '', indent: 0, children: [para('앞 문단'), { type: 'image', version: 1, src: 'data:image/png;base64,' + PNG.toString('base64'), width: 1, height: 1, title: '', alt: '', caption: '', cardWidth: 'regular', href: '' }, { type: 'embed', version: 1, url: 'https://example.com', embedType: 'rich', html: `<p>임베드</p><script src="${pathToFileURL(script).href}"></script><script>parent.document.documentElement.dataset.ran = '1'</script>`, metadata: {}, caption: '' }, para('뒤 문단')] } }) }))
    await page.keyboard.press('Control+o')
    await page.getByRole('dialog').getByText('섞인 글').click()
    await page.frameLocator('[data-testid=embed-iframe]').getByText('임베드').waitFor()
    await page.waitForTimeout(500)
    assert.deepEqual(await Promise.all(page.frames().map((f) => f.evaluate(() => document.documentElement.dataset.ran))), page.frames().map(() => undefined))
    assert.match(page.url(), /^app:/)
    // 막았다는 알림은 오류로 세지 않는다
    for (const x of ['Not allowed to load local resource', 'Executing inline script violates']) {
      const told = errors.findIndex((e) => e.startsWith(x))
      assert.ok(told >= 0, x)
      errors.splice(told, 1)
    }
  })
  await step('카드가 섞인 선택에도 스타일을 바꾼다', async () => {
    await tab('홈')
    await body().locator('p').first().click()
    await page.keyboard.press('Control+a')
    await button('제목 2').click()
    await body().locator('h3').nth(1).waitFor()
    assert.deepEqual(await body().locator('h3').allInnerTexts(), ['앞 문단', '뒤 문단'])
    await saved()
  })
  await step('보내는 동안 다른 글을 열어도 보낸 글에만 답한다', async () => {
    const [mine, title] = ['2026-01-02-0123456789ab', '섞인 글']
    await button('초안 전송').click()
    await page.getByText('초안을 보냈습니다').waitFor()
    const sentId = (await disk()).find((p) => p.title === title)!.remote!.id
    await page.waitForTimeout(1100)
    await ghost.edit(sentId, { title: '웹에서 바꿈', updated_at: (await ghost.get(sentId)).updated_at })
    // 답을 늦춰, 다른 글을 연 뒤에 충돌이 오게 한다
    await app.evaluate(({ ipcMain }) => {
      const all = (ipcMain as unknown as { _invokeHandlers: Map<string, (e: unknown, name: string, ...a: unknown[]) => Promise<unknown>> })._invokeHandlers
      const old = all.get('api')!
      const g = globalThis as { calls?: unknown[][] }
      g.calls = []
      all.set('api', async (e, name, ...a) => {
        const r = await old(e, name, ...a)
        if (name === 'sendPost' && g.calls!.push(a) === 1) await new Promise((ok) => setTimeout(ok, 1500))
        return r
      })
    })
    await page.getByLabel('제목', { exact: true }).fill('섞인 글 2')
    await button('초안 전송').click()
    await page.keyboard.press('Control+o')
    await page.getByRole('dialog').locator('.go').filter({ hasText: '카드 왕복 2' }).click()
    const d = page.getByRole('dialog', { name: '웹에서 먼저 고친 글입니다' })
    await d.getByText('섞인 글 2', { exact: true }).waitFor()
    assert.equal(await page.getByLabel('제목', { exact: true }).inputValue(), '카드 왕복 2')
    await shot('5-다른 글의 충돌')
    await d.getByRole('button', { name: /^내 글을 새 초안으로 보내기/ }).click()
    await d.waitFor({ state: 'detached' })
    await page.waitForFunction(() => !document.querySelector('.status')?.textContent?.includes('보내는 중'))
    await button('수정 발행').waitFor()
    for (const end = Date.now() + 5000; (await app.evaluate(() => (globalThis as { calls?: unknown[][] }).calls!.length)) < 2 && Date.now() < end;) await page.waitForTimeout(100)
    assert.deepEqual((await app.evaluate(() => (globalThis as { calls?: unknown[][] }).calls!)).map((a) => [a[0], a[2] ?? null]), [[mine, null], [mine, 'new']])
    assert.equal((await ghost.get(sentId)).title, '웹에서 바꿈')
  })
  await step('저장하지 못하면 창을 닫지 않고 묻는다', async () => {
    const answer = (n: number) => app.evaluate(({ dialog }, response) => { dialog.showMessageBox = (async () => { (globalThis as { asked?: number }).asked = ((globalThis as { asked?: number }).asked ?? 0) + 1; return { response, checkboxChecked: false } }) as typeof dialog.showMessageBox }, n)
    await answer(0)
    await page.keyboard.press('Control+n')
    await rename(folder, `${folder}-옮김`)
    await writeFile(folder, '폴더가 아님')
    await page.getByLabel('제목', { exact: true }).fill('저장 못 한 글')
    await page.getByRole('alert').getByText('저장하지 못했습니다').waitFor()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close())
    await page.waitForTimeout(600)
    assert.equal(await app.evaluate(() => (globalThis as { asked?: number }).asked), 1)
    assert.equal(await page.getByLabel('제목', { exact: true }).inputValue(), '저장 못 한 글')
    await rm(folder)
    await rename(`${folder}-옮김`, folder)
    await page.keyboard.press('Control+s') // 막힌 것이 풀리면 다시 저장된다
    await saved()
    assert.ok((await disk()).some((p) => p.title === '저장 못 한 글'))
    assert.equal(await page.getByRole('alert').count(), 0)
  })
  await step('어두운 화면과 새 글', async () => {
    await menu('앱 정보')
    await page.getByRole('dialog').getByText('@tryghost/koenig-lexical').waitFor()
    await page.keyboard.press('Escape')
    await button('파일').first().click()
    await page.getByRole('menuitem', { name: '카드 왕복 2' }).waitFor()
    await shot('8-파일 메뉴')
    await page.keyboard.press('Escape')
    await menu('옵션')
    await page.getByRole('dialog').getByLabel('화면').selectOption('dark')
    await page.waitForFunction(() => getComputedStyle(document.querySelector('main')!).backgroundColor === 'rgb(39, 39, 39)')
    await button('닫기').last().click()
    await menu('글 열기')
    await page.getByRole('dialog').getByText('웹에서 고친 글').click()
    await body().waitFor()
    await tab('홈')
    await shot('7-어둡게')
    await fits() // 발행된 글은 단추의 글자가 가장 길다
    await page.keyboard.press('Control+n')
    await page.getByLabel('제목', { exact: true }).fill('닫기 직전에 쓴 글')
  })
  await step('바로 닫아도 저장되고, 갑자기 꺼져도 마지막 글이 열린다', async () => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close()).catch(() => {})
    await new Promise((ok) => setTimeout(ok, 1200))
    assert.ok((await disk()).some((p) => p.title === '닫기 직전에 쓴 글'))
    await launch()
    assert.equal(await page.getByLabel('제목', { exact: true }).inputValue(), '닫기 직전에 쓴 글')
    await body().click()
    await page.keyboard.type('꺼지기 전')
    await saved()
    app.process().kill('SIGKILL')
    await new Promise((ok) => setTimeout(ok, 500))
    await launch()
    await body().getByText('꺼지기 전').waitFor()
  })
  await step('영어로 바꾸면 화면에 한글이 남지 않는다', async () => {
    await page.keyboard.press('Control+n')
    await menu('옵션')
    await page.getByRole('dialog').getByLabel('언어').selectOption('en')
    await page.getByRole('dialog', { name: 'Options' }).waitFor()
    /** 블로그 이름과 글 제목은 사용자의 말이라 뺀다 */
    const korean = () => page.evaluate(() => {
      const out: string[] = []
      const skip = (e: Element) => !!e.closest('.combo,.recent [role=menuitem],.posts,.doc,datalist,[lang=ko],dd')
      const w = document.createTreeWalker(document.getElementById('root')!, NodeFilter.SHOW_ELEMENT)
      for (let e = w.nextNode() as Element | null; e; e = w.nextNode() as Element | null) {
        if (skip(e)) continue
        for (const s of [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent!).concat(['data-tip', 'aria-label', 'placeholder', 'alt'].map((a) => e!.getAttribute(a) ?? ''))) if (/[가-힣]/.test(s.replaceAll('시험 블로그', ''))) out.push(s)
      }
      return out
    })
    assert.deepEqual(await korean(), [])
    await tips('옵션')
    await page.keyboard.press('Escape')
    for (const n of ['Insert', 'Blog account', 'Home']) { await tab(n); assert.deepEqual(await korean(), [], n) }
    await shot('9-영어')
    await fits()
    for (const n of ['Connect blog', 'Open post', 'About']) {
      if (n === 'Connect blog') { await tab('Blog account'); await page.locator('.tools').getByRole('button', { name: n }).click() } else { await button('File').click(); await page.getByRole('menuitem', { name: n, exact: true }).click() }
      await page.getByRole('dialog').waitFor()
      assert.deepEqual(await korean(), [], n)
      await tips(n)
      await page.keyboard.press('Escape')
    }
  })
  // Windows와 Mac은 win-install.ts와 mac-update.ts에서 진짜 파일로 확인한다
  await step('업데이트: 감지, 손상된 파일 거부, 저장하지 못하면 미룸, 저장하고 설치', async () => {
    const start = async () => { // 앞에서 영어로 바꾼 언어를 되돌린다
      await button('File').click()
      await page.getByRole('menuitem', { name: 'Options', exact: true }).click()
      await page.getByRole('dialog').getByLabel('Language').selectOption('ko')
    }
    await start()
    const d = page.getByRole('dialog')
    await d.getByRole('button', { name: '업데이트 확인' }).click()
    await d.getByText('최신 버전입니다').waitFor()
    release = '99.0.0'
    await d.getByRole('button', { name: '업데이트 확인' }).click()
    await d.getByRole('button', { name: '99.0.0 버전으로 업데이트' }).waitFor()
    await shot('u-옵션')
    await page.keyboard.press('Escape')
    const go = page.locator('.ribbon').getByRole('button', { name: '99.0.0 버전으로 업데이트' })
    await shot('u-단추')
    await fits()
    await go.click()
    await page.getByRole('alert').getByText('업데이트의 서명이 맞지 않아').waitFor()
    assert.ok(!existsSync(mark))
    forged = false
    await go.click()
    await page.getByRole('alert').getByText('받은 파일이 올바르지 않아').waitFor()
    assert.ok(!existsSync(mark))
    broken = false
    await page.keyboard.press('Control+n')
    // 저장하지 못하면 묻고, 계속 편집하면 설치하지 않는다
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as typeof dialog.showMessageBox })
    await rename(folder, `${folder}-옮김`)
    await writeFile(folder, '폴더가 아님')
    await page.getByLabel('제목', { exact: true }).fill('업데이트 직전에 쓴 글')
    await go.click()
    const again = button('다시 시작해 업데이트')
    await again.waitFor()
    assert.ok(!existsSync(mark))
    assert.equal(await page.getByLabel('제목', { exact: true }).inputValue(), '업데이트 직전에 쓴 글')
    await rm(folder)
    await rename(`${folder}-옮김`, folder)
    const gone = new Promise((ok) => app.process().once('exit', ok))
    await again.click()
    await gone
    for (const until = Date.now() + 5000; !existsSync(mark); await new Promise((ok) => setTimeout(ok, 50))) assert.ok(Date.now() < until)
    assert.equal((await readFile(mark, 'utf8')).trim(), '/S --updated --force-run')
    assert.ok((await disk()).some((p) => p.title === '업데이트 직전에 쓴 글'))
  })
  await step('켜기만 해도 새 버전을 알리고, 자동 확인을 끄면 알리지 않는다', async () => {
    const go = () => page.locator('.ribbon').getByRole('button', { name: '99.0.0 버전으로 업데이트' })
    for (let i = 0; i < 3; i++) {
      await launch()
      await go().waitFor()
      if (i === 2) {
        await menu('옵션')
        const auto = page.getByRole('dialog').getByRole('checkbox')
        await auto.click()
        await page.waitForFunction(() => !document.querySelector<HTMLInputElement>('dialog input[type=checkbox]')!.checked)
      }
      await app.close()
    }
    await launch()
    await page.waitForTimeout(1000)
    assert.equal(await go().count(), 0)
  })
  const bad = errors.filter((e) => !/Failed to load resource|(bootstrapcdn|jsdelivr).*violates|violates.*(bootstrapcdn|jsdelivr)/s.test(e)) // 마크다운 카드가 외부에서 아이콘과 사전을 받으려는 것은 일부러 막는다
  assert.deepEqual([...new Set(bad)], [])
  console.log('모두 통과')
} finally {
  await app!.close().catch(() => {})
  updates.close()
}
process.exit(process.exitCode ?? 0)
