import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, net, protocol, safeStorage, session, shell, type MenuItemConstructorOptions } from 'electron'
import { MEDIA, type Added, type Api, type Command, type EditCommand, type License, type Outside, type PostView, type SendMode, type Settings, type State } from '../shared/api.ts'
import { getLang, m, pickLang, setLang, t } from '../shared/i18n.ts'
import { KOREAN, LATIN, SIZES, type Font } from '../shared/look.ts'
import { BLOG, checked, FORMATS, INSERTS, LISTS, STYLES, usable, type Entry, type MenuState } from '../shared/menu.ts'
import { THEMES, themeKey } from '../shared/themes.ts'
import { isModel, modelOf, PROVIDERS, type AiAsk, type AiLogin, type Provider } from '../shared/ai.ts'
import { safeUrl } from '../shared/markdown.ts'
import { Chats } from './ai.ts'
import { ChatGpt, type Account } from './ai-chatgpt.ts'
import { Claude } from './ai-claude.ts'
import type { Ai } from './ai-model.ts'
import { Compatible, OpenAi, serverAddress } from './ai-openai.ts'
import { blogAddress, GhostClient, GhostError, mime } from './ghost.ts'
import { Publisher } from './publisher.ts'
import { cleanContent, ConfigStore, PostStore, view, type SavedAi } from './store.ts'
import { GITHUB, target, UPDATE_KEY, Updater } from './update.ts'

const isMac = process.platform === 'darwin'
const root = join(import.meta.dirname, '..')
/** 화면의 파일을 읽는 주소. file://로 열면 글에 넣은 임베드가 컴퓨터의 스크립트를 앱의 권한으로 실행할 수 있다 */
const PAGE = 'app://g-writer/'
const BAR = 42

// 화면의 파일과, 편집기가 글 폴더의 그림과 동영상을 읽는 주소
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }, { scheme: MEDIA, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }])

let win: BrowserWindow | undefined
let config: ConfigStore
let posts: PostStore
let publisher: Publisher
let client: GhostClient | undefined
let updater: Updater
let chats: Chats
/** 연결한 AI. 처음 쓸 때 키를 풀어 만든다 */
const ais = new Map<Provider, Ai>()
let chatgpt: Promise<ChatGpt> | undefined
let signing: AbortController | undefined
/** 블로그로 보내는 중인 글의 수. 보내는 동안에는 업데이트하지 않는다 */
let sends = 0

if (!app.requestSingleInstanceLock()) app.quit()
else void app.whenReady().then(start)

async function start(): Promise<void> {
  config = new ConfigStore(join(app.getPath('userData'), 'config.json'))
  await config.load()
  // 개발 중에만 시험용 폴더를 쓴다
  const test = app.isPackaged ? undefined : process.env.G_WRITER_TEST_FOLDER
  posts = new PostStore(test ?? join(app.getPath('documents'), 'g-writer'))
  publisher = new Publisher(posts)
  chats = new Chats((id) => posts.dir(id), aiSetup, (id, view) => { if (win && !win.isDestroyed()) win.webContents.send('chat', id, view) })
  // 개발 중에만 시험용 주소로 바꿀 수 있다. 설치본은 항상 GitHub를 본다
  const source = app.isPackaged ? undefined : process.env.G_WRITER_TEST_UPDATE
  updater = new Updater({
    current: app.getVersion(), platform: process.platform, arch: process.arch, folder: join(app.getPath('userData'), 'update'),
    source: source ? { latest: `${source}/latest`, downloads: `${source}/`, page: source } : GITHUB,
    key: (source && process.env.G_WRITER_TEST_KEY) || UPDATE_KEY,
    fetch: (url, init) => net.fetch(url, init),
    target: source ? app.getPath('exe') : app.isPackaged ? target(process.platform, app.getPath('exe')) : undefined,
    changed: () => { if (win && !win.isDestroyed()) win.webContents.send('update', updater.view) },
  })

  protocol.handle('app', async (r) => {
    // 화면의 파일은 index.html과 assets 안의 파일뿐이다
    const name = r.url.slice(PAGE.length).replace(/[?#].*$/, '')
    if (!r.url.startsWith(PAGE) || !/^(index\.html|assets\/[\w-][\w.-]*)$/.test(name)) return new Response(null, { status: 404 })
    return net.fetch(pathToFileURL(join(root, 'renderer', name)).href).catch(() => new Response(null, { status: 404 }))
  })
  protocol.handle(MEDIA, async (r) => {
    try {
      const file = posts.mediaFile(r.url)
      const res = await net.fetch(pathToFileURL(file).href, { headers: r.headers })
      const headers = new Headers(res.headers)
      headers.set('Content-Type', mime(file))
      return new Response(res.body, { status: res.status, headers })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
  session.defaultSession.setPermissionRequestHandler((_w, p, done) => done(p === 'fullscreen'))
  session.defaultSession.setPermissionCheckHandler(() => false)
  readLang()
  nativeTheme.themeSource = config.data.settings.mode
  nativeTheme.on('updated', paint)
  dock()
  nativeTheme.on('updated', dock)
  setMenu()
  ipcMain.handle('api', async (e, name: unknown, ...args: unknown[]) => {
    // 글에 넣은 다른 사이트의 화면(iframe)은 부를 수 없다
    if (!win || e.senderFrame !== win.webContents.mainFrame) return { error: t('허용하지 않은 요청입니다') }
    try {
      if (typeof name !== 'string' || !Object.hasOwn(handlers, name)) throw new Error(t('잘못된 요청입니다'))
      return { value: await (handlers as Record<string, (...a: unknown[]) => unknown>)[name]!(...args) }
    } catch (x) {
      return { error: explain(x) }
    }
  })
  openWindow()
  void updater.clean().then(() => {
    if (!app.isPackaged && !source) return
    const check = () => void (config.data.settings.autoUpdate && updater.check(true))
    check()
    setInterval(check, 6 * 3600_000)
  })
  app.on('second-instance', openWindow)
  app.on('activate', openWindow)
}

const readLang = () => setLang(pickLang(config.data.settings.language, app.getPreferredSystemLanguages()[0] ?? app.getLocale()))

function explain(x: unknown): string {
  const e = x as NodeJS.ErrnoException
  if (e?.code === 'ENOSPC') return t('디스크에 남은 공간이 없습니다')
  if (e?.code === 'EACCES' || e?.code === 'EPERM') return t('글 저장 폴더에 쓸 수 없습니다. 폴더 권한을 확인하세요')
  if (e?.code && e.syscall && e.path) return t('파일을 읽거나 쓰지 못했습니다 ({0})', e.code)
  return x instanceof Error ? x.message : t('알 수 없는 오류입니다')
}

// ---- 창 ----

const theme = () => THEMES[themeKey(nativeTheme.shouldUseDarkColors, process.platform)]
/** 앱이 켜져 있는 동안의 Dock 아이콘. 꺼져 있을 때는 macOS가 build/icon.icon에서 고른다 */
const dock = () => app.dock?.setIcon(join(root, 'icons', nativeTheme.shouldUseDarkColors ? 'mac-dark.png' : 'mac-light.png'))
function paint(): void {
  if (!win || win.isDestroyed()) return
  const c = theme()
  win.setBackgroundColor(c.surface)
  if (!isMac) win.setTitleBarOverlay({ color: c.bar, symbolColor: c.text, height: BAR })
}
let flushed: ((ok: boolean) => void) | undefined
function openWindow(): void {
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore()
    win.focus()
    return
  }
  const c = theme()
  const w = win = new BrowserWindow({
    width: 1300, height: 840, minWidth: 900, minHeight: 560, title: 'g-writer', backgroundColor: c.surface, show: false,
    icon: isMac ? undefined : join(root, 'icons', 'icon.png'),
    titleBarStyle: 'hidden',
    ...(isMac ? { trafficLightPosition: { x: 16, y: 14 } } : { titleBarOverlay: { color: c.bar, symbolColor: c.text, height: BAR } }),
    webPreferences: { preload: join(root, 'preload', 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, devTools: !app.isPackaged },
  })
  w.once('ready-to-show', () => w.show())
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\/(www\.|docs\.)?ghost\.org\//.test(url)) void shell.openExternal(url) // 편집기의 도움말
    return { action: 'deny' }
  })
  w.webContents.on('will-navigate', (e) => e.preventDefault())
  // 닫기 전에 화면에 남은 글을 저장한다. 저장하지 못했거나 화면이 답하지 않으면 사용자가 정한다
  let saved = false
  w.on('close', (e) => {
    if (saved) return
    e.preventDefault()
    if (flushed) return
    const done = async (ok: boolean) => {
      clearTimeout(timer)
      await chats.close()
      if (ok) await posts.idle()
      else {
        const r = await dialog.showMessageBox(w, { type: 'warning', message: t('글을 저장하지 못했습니다'), detail: t('지금 닫으면 마지막으로 저장한 뒤에 쓴 내용이 사라집니다.'), buttons: [t('계속 편집'), t('저장하지 않고 닫기')], defaultId: 0, cancelId: 0, noLink: true })
        if (r.response === 0) {
          flushed = undefined
          quitting = false
          if (installing) { installing = false; updater.wait() }
          return
        }
      }
      flushed = undefined
      saved = true
      if (!w.isDestroyed()) w.close()
    }
    const once = (ok: boolean) => { flushed = () => {}; void done(ok) }
    const timer = setTimeout(() => once(false), 5000)
    flushed = once
    w.webContents.send('command', 'flush' satisfies Command)
  })
  w.on('closed', () => {
    if (win === w) win = undefined
    if (installing) void launchUpdate()
    else if (quitting) app.quit()
  })
  void w.loadURL(`${PAGE}index.html`)
}
let quitting = false
app.on('before-quit', () => { quitting = true })
app.on('window-all-closed', () => { if (!isMac && !installing) app.quit() })

// ---- 업데이트 ----

let installing = false
/** 받기부터 다시 시작까지. 글을 보내는 중이면 받아만 두고, 한 번 더 누르면 설치한다 */
async function runUpdate(): Promise<void> {
  if (updater.view.manual) {
    if (updater.view.phase === 'available') await shell.openExternal(GITHUB.page)
    return
  }
  if (updater.view.phase === 'available') await updater.download()
  if (updater.view.phase !== 'ready' || sends || installing) return
  installing = true
  updater.installing()
  // 창을 닫으면서 쓰던 글을 저장한다. 저장하지 못해 계속 편집하기로 하면 설치를 미룬다
  if (win && !win.isDestroyed()) win.close()
  else await launchUpdate()
}
async function launchUpdate(): Promise<void> {
  try {
    const [file, args] = await updater.command(process.pid)
    const child = spawn(file, args, { detached: true, stdio: 'ignore' })
    await once(child, 'spawn') // 실행하지 못하면 여기서 오류가 난다
    child.unref()
    app.quit()
  } catch {
    installing = quitting = false
    updater.failed()
    openWindow()
  }
}

// 메뉴 막대는 맥에만 있다. 시험은 다른 컴퓨터에서도 메뉴를 만들어 본다
const hasMenu = isMac || (!app.isPackaged && !!process.env.G_WRITER_TEST_MENU)
let menuNow: MenuState = { editor: false, blog: false, remote: false, live: false, sending: false, ai: false, aiOpen: false, formats: [], block: '', font: '', size: 0 }
/** 쓸 수 없는 것을 끄고 지금 서식에 표시한다 */
function showMenu(): void {
  const walk = (m: Menu | null | undefined): void => m?.items.forEach((i) => {
    if (i.submenu) return walk(i.submenu)
    if (!i.id?.includes(':')) return
    i.enabled = usable(i.id, menuNow)
    if (i.type === 'checkbox') i.checked = checked(i.id, menuNow)
  })
  walk(Menu.getApplicationMenu())
}
function setMenu(): void {
  if (!hasMenu) return Menu.setApplicationMenu(null)
  // 파일을 고르는 창은 사용자가 누른 것으로 알려야 열린다
  const run = (what: string) => () => {
    showMenu() // 표시는 화면의 상태만 따른다
    void win?.webContents.executeJavaScript(`dispatchEvent(new CustomEvent('menu', { detail: ${JSON.stringify(what)} }))`, true).catch(() => {})
  }
  const item = (group: string, [id, label, desc]: Entry, mark = false): MenuItemConstructorOptions => ({ id: `${group}:${id}`, label: t(label), toolTip: t(desc), type: mark ? 'checkbox' : 'normal', click: run(`${group}:${id}`) })
  const line: MenuItemConstructorOptions = { type: 'separator' }
  const groups = (group: string, all: typeof INSERTS) => all.flatMap(([, items], i) => [...(i ? [line] : []), ...items.map((x) => item(group, x))])
  const fonts = (all: Font[]) => all.map((f) => item('font', [f.id, f.label, m('글 전체의 글꼴을 바꿉니다')], true))
  const send = (c: Command) => () => win?.webContents.send('command', c)
  const template: MenuItemConstructorOptions[] = [
    { label: 'g-writer', submenu: [{ role: 'about', label: t('g-writer에 관하여'), toolTip: t('앱의 이름과 버전을 봅니다') }, { label: t('업데이트 확인…'), toolTip: t('GitHub에 새 버전이 있는지 확인합니다'), click: send('update') }, { type: 'separator' }, { label: t('설정…'), toolTip: t('언어, 화면, 블로그, 업데이트를 바꿉니다'), accelerator: 'Cmd+,', click: send('settings') }, { type: 'separator' }, { role: 'hide', label: t('가리기'), toolTip: t('g-writer의 창을 숨깁니다') }, { role: 'quit', label: t('종료'), toolTip: t('글을 저장하고 앱을 닫습니다') }] },
    { label: t('파일'), submenu: [{ label: t('새 글'), accelerator: 'Cmd+N', toolTip: t('빈 글을 엽니다. 지금 글은 저장됩니다'), click: send('new') }, { label: t('글 열기…'), toolTip: t('내 컴퓨터나 블로그의 글을 엽니다'), accelerator: 'Cmd+O', click: send('open') }, { type: 'separator' }, { label: t('저장'), accelerator: 'Cmd+S', toolTip: t('지금 바로 저장합니다. 쓰는 동안에도 자동으로 저장됩니다'), click: send('save') }] },
    { label: t('편집'), submenu: [{ role: 'undo', label: t('실행 취소'), toolTip: t('방금 고친 것을 되돌립니다') }, { role: 'redo', label: t('다시 실행'), toolTip: t('되돌린 것을 다시 합니다') }, { type: 'separator' }, { role: 'cut', label: t('잘라내기'), toolTip: t('선택한 것을 옮기려고 떼어 냅니다') }, { role: 'copy', label: t('복사'), toolTip: t('선택한 것을 복사합니다') }, { role: 'paste', label: t('붙여넣기'), toolTip: t('복사한 글이나 화면 캡처를 넣습니다') }, { role: 'selectAll', label: t('모두 선택'), toolTip: t('본문 전체를 선택합니다') }] },
    { label: t('홈'), submenu: [
      item('send', ['publish', m('발행…'), m('확인 창에서 한 번 더 묻습니다')]), item('send', ['draft', m('초안 전송'), m('공개하지 않고 블로그에 초안으로 보냅니다')]), item('ai', ['ai', m('AI 대화 창'), m('오른쪽에 AI 대화 창을 열거나 닫습니다')], true), line,
      ...STYLES.map((x) => item('block', x, true)), line, ...LISTS.map((x) => item('block', x, true)), line,
      { label: t('글꼴'), toolTip: t('글 전체의 글꼴을 바꿉니다'), submenu: [item('font', ['', m('블로그 기본'), m('블로그의 디자인 설정을 따릅니다')], true), line, ...fonts(KOREAN), line, ...fonts(LATIN)] },
      { label: t('글자 크기'), toolTip: t('글 전체의 글자 크기를 바꿉니다'), submenu: [item('size', ['0', m('블로그 기본'), m('블로그의 디자인 설정을 따릅니다')], true), line, ...SIZES.map((n) => item('size', [String(n), `${n}px`, m('글 전체의 글자 크기를 바꿉니다')], true))] }, line,
      ...FORMATS.map((x) => item('format', x, true)), item('clear', ['clear', m('서식 지우기'), m('선택한 글자의 서식을 모두 없앱니다')]),
    ] },
    { label: t('삽입'), submenu: groups('insert', INSERTS) },
    { label: t('블로그'), submenu: groups('blog', BLOG) },
    { label: t('윈도우'), submenu: [{ role: 'minimize', label: t('최소화'), toolTip: t('창을 Dock으로 내립니다') }, { role: 'zoom', label: t('확대/축소'), toolTip: t('창의 크기를 화면에 맞춥니다') }, { role: 'close', label: t('닫기'), toolTip: t('글을 저장하고 창을 닫습니다') }] },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
  showMenu()
}

// ---- 화면의 요청 ----

const text = (x: unknown, max = 8192): string => {
  if (typeof x !== 'string' || x.length > max) throw new Error(t('잘못된 요청입니다'))
  return x
}
const oneOf = <T extends string>(x: unknown, ...all: T[]): T => {
  if (!all.includes(x as T)) throw new Error(t('잘못된 요청입니다'))
  return x as T
}
const state = (): State => {
  const b = config.data.blog
  return { settings: config.data.settings, lang: getLang(), ...(b ? { blog: { url: b.url, title: b.title, version: b.version } } : {}), folder: posts.folder, version: app.getVersion(), ais: Object.fromEntries(Object.entries(config.data.ais).map(([p, { secret: _s, ...a }]) => [p, a])), update: updater.view }
}
const decrypt = (secret: string, wrong: string) => safeStorage.decryptStringAsync(Buffer.from(secret, 'base64')).then((r) => r.result, () => { throw new Error(wrong) })
async function encrypt(secret: string): Promise<string> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error(t('이 컴퓨터의 보안 저장소를 쓸 수 없어 연결 정보를 저장하지 못했습니다'))
  return (await safeStorage.encryptStringAsync(secret)).toString('base64')
}
const testAi = app.isPackaged ? undefined : process.env.G_WRITER_TEST_AI
const aiFetch: typeof fetch = (u, i) => net.fetch(u as string, i)
function makeAi(by: Exclude<Provider, 'chatgpt'>, key: string, url = ''): Ai {
  if (by === 'claude') return new Claude(key, aiFetch, testAi)
  if (by === 'openai') return new OpenAi(by, async () => key, aiFetch, testAi && `${testAi}/openai`)
  return new Compatible(by, key, aiFetch, by === 'local' ? url : testAi && `${testAi}/gemini`)
}
const badSecret = () => t('저장된 AI 연결 정보를 읽을 수 없습니다. AI 설정에서 다시 연결하세요')
/** ChatGPT 로그인. 토큰이 바뀔 때마다 암호화해 저장한다 */
function chatGpt(): Promise<ChatGpt> {
  chatgpt ??= (async () => {
    const saved = config.data.ais.chatgpt?.secret
    config.data.host ??= `urn:uuid:${randomUUID()}`
    await config.save()
    // 읽을 수 없으면 처음부터 로그인한다
    const account = saved ? await decrypt(saved, '').then((s) => JSON.parse(s) as Account, () => undefined) : undefined
    return new ChatGpt(config.data.host, account, async (a) => {
      config.data.ais.chatgpt = { on: !!a.tokens, secret: await encrypt(JSON.stringify(a)), ...(a.email ? { account: a.email } : {}) }
      await config.save()
    }, aiFetch, testAi)
  })()
  chatgpt.catch(() => { chatgpt = undefined })
  return chatgpt
}
const planAi = (c: ChatGpt): Ai => new OpenAi('chatgpt', c.token, aiFetch, testAi && `${testAi}/plan`)
async function aiOf(by: Provider): Promise<Ai> {
  const a = config.data.ais[by]
  if (!a?.on) throw new Error(t('먼저 AI를 연결하세요'))
  let ai = ais.get(by)
  if (!ai) ais.set(by, (ai = by === 'chatgpt' ? planAi(await chatGpt()) : makeAi(by, a.secret ? await decrypt(a.secret, badSecret()) : '', a.url)))
  return ai
}
async function aiSetup() {
  const s = config.data.settings
  if (!s.ai) throw new Error(t('먼저 AI를 연결하세요'))
  return { ai: await aiOf(s.aiProvider), by: s.aiProvider, model: modelOf(s), tone: s.aiTone }
}
async function ghost(): Promise<GhostClient> {
  const b = config.data.blog
  if (!b) throw new Error(t('먼저 블로그를 연결하세요'))
  if (!client) {
    const key = await decrypt(b.secret, t('저장된 API 키를 읽을 수 없습니다. 블로그를 다시 연결하세요'))
    client = new GhostClient(b.url, key, (u, i) => net.fetch(u, i))
  }
  return client
}

/** 키를 만들거나 연결을 준비하는 곳, 충전하거나 사용량을 보는 곳, 보낸 내용을 다루는 정책 */
const AI_PAGES: Record<Provider, Partial<Record<'aiKeys' | 'aiBilling' | 'aiPolicy', string>>> = {
  claude: { aiKeys: 'https://platform.claude.com/keys/api-keys', aiBilling: 'https://platform.claude.com/spending/billing', aiPolicy: 'https://platform.claude.com/docs/en/manage-claude/api-and-data-retention' },
  chatgpt: { aiBilling: 'https://chatgpt.com/settings/usage', aiPolicy: 'https://openai.com/policies/' },
  openai: { aiKeys: 'https://platform.openai.com/api-keys', aiBilling: 'https://platform.openai.com/settings/organization/billing', aiPolicy: 'https://platform.openai.com/docs/guides/your-data' },
  gemini: { aiKeys: 'https://aistudio.google.com/apikey', aiBilling: 'https://aistudio.google.com/apikey', aiPolicy: 'https://ai.google.dev/gemini-api/terms' },
  local: { aiKeys: 'https://ollama.com/download' },
}

/** 다음에 켤 때 열 글. 글을 저장한 응답보다 먼저 적어, 바로 닫아도 남는다 */
async function remember(p: PostView): Promise<PostView> {
  if (config.data.settings.lastPost !== p.id) {
    config.data.settings.lastPost = p.id
    await config.save()
  }
  return p
}

const handlers: { [K in keyof Api]: (...a: unknown[]) => ReturnType<Api[K]> } & { addPath(...a: unknown[]): Promise<Added>; addBytes(...a: unknown[]): Promise<Added> } = {
  state: async () => state(),
  async menuState(x) {
    const s = (x ?? {}) as MenuState
    if (!hasMenu || !Array.isArray(s.formats)) return
    menuNow = s
    showMenu()
  },
  async setSettings(x) {
    const s = (x ?? {}) as Partial<Settings>
    const mine = config.data.settings
    if (s.mode !== undefined) nativeTheme.themeSource = mine.mode = oneOf(s.mode, 'system', 'light', 'dark')
    if (s.language !== undefined) {
      mine.language = oneOf(s.language, 'auto', 'ko', 'en')
      readLang()
      setMenu()
    }
    if (s.panel !== undefined) mine.panel = s.panel === true
    if (s.autoUpdate !== undefined) mine.autoUpdate = s.autoUpdate === true
    if (s.side !== undefined) mine.side = oneOf(s.side, 'info', 'ai')
    if (s.ai !== undefined) {
      mine.ai = s.ai === true
      if (!mine.ai) await chats.close()
    }
    if (s.aiProvider !== undefined) mine.aiProvider = oneOf(s.aiProvider, ...PROVIDERS)
    for (const p of PROVIDERS) if (isModel(p, s.aiModels?.[p])) mine.aiModels[p] = s.aiModels[p]
    if (s.aiTone !== undefined) mine.aiTone = text(s.aiTone, 2000)
    if (s.welcomed !== undefined) mine.welcomed = s.welcomed === true
    await config.save()
    return state()
  },
  async connect(url, key) {
    const address = blogAddress(text(url))
    const secret = text(key).trim()
    const next = new GhostClient(address, secret, (u, i) => net.fetch(u, i))
    const site = await next.site().catch((e: unknown) => { throw e instanceof GhostError && e.status === 404 ? new Error(t('Ghost 블로그를 찾을 수 없습니다. 주소를 확인하세요')) : e })
    const saved = await encrypt(secret)
    config.data.settings.welcomed = true
    config.data.blog = { url: address, title: String(site.title), version: String(site.version), secret: saved }
    client = next
    await config.save()
    return state()
  },
  async disconnect() {
    delete config.data.blog
    client = undefined
    await config.save()
    return state()
  },
  async ping() {
    if (!config.data.blog) return false
    return (await ghost()).site().then(() => true, (e: unknown) => { if (e instanceof GhostError && e.status === 0) return false; throw e })
  },
  posts: () => posts.list(),
  newPost: async () => view(posts.blank()),
  openPost: async (id) => remember(view(await posts.read(text(id)))),
  async savePost(id, createdAt, content) {
    const c = cleanContent(content)
    const blank = () => ({ ...posts.blank(), id: text(id), createdAt: text(createdAt, 40) })
    return remember(view(await posts.update(text(id), (p) => ({ ...p, ...c }), blank)))
  },
  async trashPost(id) {
    await chats.drop(text(id))
    await shell.trashItem(posts.dir(text(id)))
  },
  async remotePosts(search, n) {
    const r = await (await ghost()).list(text(search, 200).trim(), Math.max(1, Math.trunc(Number(n)) || 1))
    const url = config.data.blog!.url
    const mine = new Map((await posts.all()).filter((p) => p.remote?.blog === url).map((p) => [p.remote!.id, p.id]))
    return { more: r.more, posts: r.posts.map((p) => ({ id: p.id, title: p.title, status: p.status, updatedAt: p.updated_at, tags: (p.tags ?? []).map((t) => t.name), ...(mine.has(p.id) ? { localId: mine.get(p.id)! } : {}) })) }
  },
  openRemote: async (id) => remember(await publisher.open(await ghost(), text(id, 50))),
  pullPost: async (id) => publisher.pull(await ghost(), text(id)),
  async sendPost(id, mode, resolve) {
    sends++
    try {
      return await publisher.send(await ghost(), text(id), oneOf<SendMode>(mode, 'draft', 'publish'), resolve === undefined ? undefined : oneOf(resolve, 'overwrite', 'new'))
    } finally {
      sends--
    }
  },
  tags: async () => (await ghost()).tags(),
  oembed: async (url, type) => (await ghost()).oembed(text(url), type === undefined ? undefined : text(type, 50)),
  async openOutside(what, id) {
    const w = oneOf<Outside>(what, 'post', 'admin', 'folder', 'aiKeys', 'aiBilling', 'aiPolicy')
    if (w === 'aiKeys' || w === 'aiBilling' || w === 'aiPolicy') {
      const url = AI_PAGES[oneOf<Provider>(id, ...PROVIDERS)][w]
      if (url) await shell.openExternal(url)
      return
    }
    if (w === 'folder') {
      await mkdir(posts.folder, { recursive: true })
      const e = await shell.openPath(posts.folder)
      if (e) throw new Error(e)
      return
    }
    const p = id === undefined ? undefined : (await posts.read(text(id))).remote
    const b = config.data.blog
    if (w === 'post' && !p) throw new Error(t('아직 블로그에 보내지 않은 글입니다'))
    if (w !== 'post' && !b) throw new Error(t('먼저 블로그를 연결하세요'))
    const url = w === 'post' ? p!.url : `${b!.url}/ghost/${p ? `#/editor/post/${p.id}` : ''}`
    if (!/^https?:\/\//.test(url)) throw new Error(t('열 수 없는 주소입니다'))
    await shell.openExternal(url)
  },
  openKeys: async (url) => shell.openExternal(`${blogAddress(text(url))}/ghost/#/settings/integrations`),
  async aiConnect(p, login) {
    const by = oneOf<Provider>(p, ...PROVIDERS)
    const { key = '', url = '', fresh } = (login ?? {}) as AiLogin
    const secret = text(key, 500).trim()
    let ai: Ai
    let next: SavedAi | undefined
    if (by === 'chatgpt') {
      if (signing) throw new Error(t('이미 로그인하는 중입니다'))
      const stop = (signing = new AbortController())
      const late = setTimeout(() => stop.abort(), 600_000)
      try {
        const c = await chatGpt()
        // 시험에서는 브라우저 대신 주소를 바로 부른다
        await c.signIn((u) => (testAi ? net.fetch(u).then(() => {}) : shell.openExternal(u)), stop.signal, fresh === true)
        ai = planAi(c)
      } catch (e) {
        throw stop.signal.aborted ? new Error(t('로그인을 그만뒀습니다')) : e
      } finally {
        clearTimeout(late)
        signing = undefined
      }
      win?.show()
      win?.focus()
    } else {
      if (by === 'claude' && !/^sk-ant-[\w-]+$/.test(secret)) throw new Error(t('Claude API 키의 형식이 아닙니다. sk-ant- 로 시작합니다'))
      if (by === 'openai' && !/^sk-(?!ant-)[\w-]+$/.test(secret)) throw new Error(t('OpenAI API 키의 형식이 아닙니다. sk- 로 시작합니다'))
      if (by === 'gemini' && !/^[\w.-]{20,}$/.test(secret)) throw new Error(t('Gemini API 키의 형식이 아닙니다'))
      if (!/^[\x21-\x7e]*$/.test(secret)) throw new Error(t('API 키에 쓸 수 없는 글자가 있습니다'))
      const address = by === 'local' ? serverAddress(text(url, 2000)) : undefined
      ai = makeAi(by, secret, address)
      next = { on: true, ...(secret ? { secret: await encrypt(secret) } : {}), ...(address ? { url: address } : {}) }
    }
    const list = await ai.models()
    if (!list.length) throw new Error(by === 'local' ? t('서버에 모델이 없습니다. Ollama나 LM Studio에서 모델을 먼저 받으세요') : t('쓸 수 있는 모델이 없습니다'))
    if (next) config.data.ais[by] = next
    ais.set(by, ai)
    const s = config.data.settings
    s.aiProvider = by
    if (!list.some((m) => m.id === modelOf(s, by))) s.aiModels[by] = list[0]!.id
    await config.save()
    return state()
  },
  async aiCancel() { signing?.abort() },
  async aiDisconnect(p) {
    const by = oneOf<Provider>(p, ...PROVIDERS)
    if (by === config.data.settings.aiProvider) await chats.close()
    ais.delete(by)
    let told = true
    if (by === 'chatgpt') told = await (await chatGpt()).signOut()
    else delete config.data.ais[by]
    await config.save()
    return { state: state(), told }
  },
  aiModels: async (p) => (await aiOf(oneOf<Provider>(p, ...PROVIDERS))).models(),
  aiChat: (id) => chats.view(text(id)),
  aiSend: (id, ask) => {
    const a = ask as AiAsk
    return chats.send(text(id), { text: text(a?.text, 100_000), scope: oneOf(a.scope, 'selection', 'post', 'none'), material: text(a.material, 5_000_000), title: text(a.title, 2000), retry: a.retry === true })
  },
  aiStop: (id) => chats.stop(text(id)),
  aiClear: (id) => chats.clear(text(id)),
  async aiForget() {
    for (const p of await posts.all()) await chats.clear(p.id)
  },
  aiSuggest: (title, post, tags) => chats.suggest(text(title, 2000), text(post, 5_000_000), (Array.isArray(tags) ? tags : []).slice(0, 300).map((x) => text(x, 200))),
  async copyText(s) { clipboard.writeText(text(s, 5_000_000)) },
  async openLink(url) {
    if (!safeUrl(text(url, 4000))) throw new Error(t('열 수 없는 주소입니다'))
    await shell.openExternal(text(url, 4000))
  },
  checkUpdate: () => updater.check(false),
  runUpdate,
  licenses: async () => JSON.parse(await readFile(join(root, 'licenses.json'), 'utf8')) as License[],
  async edit(what) { win?.webContents[oneOf<EditCommand>(what, 'cut', 'copy', 'paste', 'selectAll')]() },
  async quit() { app.quit() },
  async flushed(ok) { flushed?.(ok === true) },
  // preload만 부른다. 경로는 사용자가 고르거나 끌어 놓은 파일에서만 나온다
  addPath: (id, name, path) => posts.addFile(text(id), text(name, 500), text(path)),
  addBytes: (id, name, data) => {
    if (!(data instanceof Uint8Array)) throw new Error(t('잘못된 요청입니다'))
    return posts.addFile(text(id), text(name, 500), data)
  },
}
