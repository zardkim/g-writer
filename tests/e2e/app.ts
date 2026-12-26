// 빌드한 앱을 실제로 띄워 연결, 작성, 발행, 수정까지 조작한다. scripts/e2e.sh 로 실행한다.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, type ElectronApplication, type Page } from 'playwright-core'
import { GhostClient } from '../../src/main/ghost.ts'
import { plainLexical } from '../../src/shared/api.ts'

const { GHOST_URL: url = '', GHOST_KEY: key = '', SHOTS: shots = '' } = process.env
const ghost = url ? new GhostClient(url, key, fetch) : undefined as never // 주소가 없으면 연결 전까지만 시험한다
const work = await mkdtemp(join(tmpdir(), 'g-writer-e2e-'))
const folder = join(work, 'posts')
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const picture = join(work, '화면 캡처.png')
await writeFile(picture, PNG)
const [end, toStart] = process.platform === 'darwin' ? ['Meta+ArrowRight', 'Meta+Shift+ArrowLeft'] as const : ['End', 'Shift+Home'] as const
// 시험 컴퓨터의 언어와 상관없이 한국어로 시작한다
await mkdir(join(work, 'profile'))
await writeFile(join(work, 'profile', 'config.json'), JSON.stringify({ settings: { language: 'ko' } }))
const errors: string[] = []
let app: ElectronApplication
let page: Page
async function launch(): Promise<void> {
  app = await _electron.launch({ colorScheme: null, args: ['--no-sandbox', `--user-data-dir=${join(work, 'profile')}`, '.'], env: { ...process.env as Record<string, string>, G_WRITER_TEST_FOLDER: folder } })
  page = await app.firstWindow()
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await body().waitFor()
}
const body = () => page.locator('.paper [contenteditable=true]').first()
const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const tab = (name: string) => page.getByRole('tab', { name, exact: true }).click()
const menu = async (name: string) => { await button('파일').first().click(); await page.getByRole('menuitem', { name, exact: true }).click() }
/** 창의 폭을 바꿔도 리본의 단추가 잘리지 않는다 */
const fits = async () => {
  const size = (w?: number) => app.evaluate(({ BrowserWindow }, w) => { const b = BrowserWindow.getAllWindows()[0]!; const [now, h] = b.getSize(); b.setSize(w ?? b.getMinimumSize()[0]!, h!); return now! }, w)
  const start = await size(1400)
  for (const w of [1400, 1280, 1266, 1201, 1100, 1001, undefined]) {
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
const shot = async (n: string) => { if (shots) await page.screenshot({ path: join(shots, `${n}.png`) }) }
const saved = () => page.locator('.status').getByText('저장됨', { exact: true }).waitFor()
type N = { type: string; tag?: string; text?: string; format?: number; src?: string; children?: N[]; [k: string]: unknown }
const disk = async () => { const d = (await readdir(folder)).sort(); return Promise.all(d.map(async (n) => JSON.parse(await readFile(join(folder, n, 'post.json'), 'utf8')) as { title: string; lexical: string; remote?: { id: string }; tags: { name: string }[] })) }
const nodes = async (title: string) => { await saved(); return (JSON.parse((await disk()).find((p) => p.title === title)!.lexical) as { root: N }).root.children! }
const step = async (name: string, f: () => Promise<void>) => { const t = Date.now(); try { await f() } catch (e) { await shot('실패'); console.log(`✖ ${name}\n`, errors.slice(0, 5)); throw e } console.log(`✔ ${name} (${Date.now() - t}ms)`) }

try {
  await launch()
  await step('연결하지 않고도 글을 쓴다', async () => {
    await page.waitForTimeout(1000)
    await shot('1-시작')
    assert.equal((await readdir(folder).catch(() => [])).length, 0) // 아무것도 쓰지 않으면 저장하지 않는다
    await page.getByLabel('제목', { exact: true }).fill('앱 소개 글')
    await page.getByLabel('제목', { exact: true }).press('Enter')
    await page.keyboard.type('첫 문단입니다')
    await page.locator('.status').getByText('6자').waitFor()
    assert.equal((await nodes('앱 소개 글'))[0]!.children![0]!.text, '첫 문단입니다')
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
      if (type === 'markdown') await page.keyboard.type('| a | b |')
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
    await d.getByLabel('Admin API 키').fill(`${key.slice(0, 25)}${'0'.repeat(64)}`)
    await d.getByRole('button', { name: '연결', exact: true }).click()
    await d.getByRole('alert').getByText('API 키').waitFor()
    await d.getByLabel('Admin API 키').fill(key)
    await shot('3-연결')
    await d.getByRole('button', { name: '연결', exact: true }).click()
    await d.waitFor({ state: 'detached' })
    await page.locator('.status').getByText('연결됨').waitFor()
    const config = await readFile(join(work, 'profile', 'config.json'), 'utf8')
    assert.ok(!config.includes(key.split(':')[1]!))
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
        for (const s of [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent!).concat(['title', 'aria-label', 'placeholder', 'alt'].map((a) => e!.getAttribute(a) ?? ''))) if (/[가-힣]/.test(s.replaceAll('시험 블로그', ''))) out.push(s)
      }
      return out
    })
    assert.deepEqual(await korean(), [])
    await page.keyboard.press('Escape')
    for (const n of ['Insert', 'Blog account', 'Home']) { await tab(n); assert.deepEqual(await korean(), [], n) }
    await shot('9-영어')
    await fits()
    for (const n of ['Connect blog', 'Open post', 'About']) {
      if (n === 'Connect blog') { await tab('Blog account'); await page.locator('.tools').getByRole('button', { name: n }).click() } else { await button('File').click(); await page.getByRole('menuitem', { name: n, exact: true }).click() }
      await page.getByRole('dialog').waitFor()
      assert.deepEqual(await korean(), [], n)
      await page.keyboard.press('Escape')
    }
  })
  const bad = errors.filter((e) => !/Failed to load resource|(bootstrapcdn|jsdelivr).*violates|violates.*(bootstrapcdn|jsdelivr)/s.test(e)) // 마크다운 카드가 외부에서 아이콘과 사전을 받으려는 것은 일부러 막는다
  assert.deepEqual([...new Set(bad)], [])
  console.log('모두 통과')
} finally {
  await app!.close().catch(() => {})
}
process.exit(process.exitCode ?? 0)
