import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, protocol, safeStorage, session, shell, type MenuItemConstructorOptions } from 'electron'
import { MEDIA, type Added, type Api, type Command, type EditCommand, type License, type Outside, type PostView, type SendMode, type Settings, type State } from '../shared/api.ts'
import { getLang, pickLang, setLang, t } from '../shared/i18n.ts'
import { THEMES, themeKey } from '../shared/themes.ts'
import { blogAddress, GhostClient, GhostError, mime } from './ghost.ts'
import { Publisher } from './publisher.ts'
import { cleanContent, ConfigStore, PostStore, view } from './store.ts'

const isMac = process.platform === 'darwin'
const root = join(import.meta.dirname, '..')
const page = join(root, 'renderer', 'index.html')
const BAR = 42

// 편집기가 글 폴더의 그림과 동영상을 읽는 주소
protocol.registerSchemesAsPrivileged([{ scheme: MEDIA, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }])

let win: BrowserWindow | undefined
let config: ConfigStore
let posts: PostStore
let publisher: Publisher
let client: GhostClient | undefined

if (!app.requestSingleInstanceLock()) app.quit()
else void app.whenReady().then(start)

async function start(): Promise<void> {
  config = new ConfigStore(join(app.getPath('userData'), 'config.json'))
  await config.load()
  // 개발 중에만 시험용 폴더를 쓴다
  const test = app.isPackaged ? undefined : process.env.G_WRITER_TEST_FOLDER
  posts = new PostStore(test ?? join(app.getPath('documents'), 'g-writer'))
  publisher = new Publisher(posts)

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
      if (ok) await posts.idle()
      else {
        const r = await dialog.showMessageBox(w, { type: 'warning', message: t('글을 저장하지 못했습니다'), detail: t('지금 닫으면 마지막으로 저장한 뒤에 쓴 내용이 사라집니다.'), buttons: [t('계속 편집'), t('저장하지 않고 닫기')], defaultId: 0, cancelId: 0, noLink: true })
        if (r.response === 0) {
          flushed = undefined
          quitting = false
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
    if (quitting) app.quit()
  })
  void w.loadFile(page)
}
let quitting = false
app.on('before-quit', () => { quitting = true })
app.on('window-all-closed', () => { if (!isMac) app.quit() })

function setMenu(): void {
  if (!isMac) return Menu.setApplicationMenu(null)
  const send = (c: Command) => () => win?.webContents.send('command', c)
  const template: MenuItemConstructorOptions[] = [
    { label: 'g-writer', submenu: [{ role: 'about', label: t('g-writer에 관하여') }, { type: 'separator' }, { label: t('설정…'), accelerator: 'Cmd+,', click: send('settings') }, { type: 'separator' }, { role: 'hide', label: t('가리기') }, { role: 'quit', label: t('종료') }] },
    { label: t('파일'), submenu: [{ label: t('새 글'), accelerator: 'Cmd+N', click: send('new') }, { label: t('글 열기…'), accelerator: 'Cmd+O', click: send('open') }, { type: 'separator' }, { label: t('저장'), accelerator: 'Cmd+S', click: send('save') }] },
    { label: t('편집'), submenu: [{ role: 'undo', label: t('실행 취소') }, { role: 'redo', label: t('다시 실행') }, { type: 'separator' }, { role: 'cut', label: t('잘라내기') }, { role: 'copy', label: t('복사') }, { role: 'paste', label: t('붙여넣기') }, { role: 'selectAll', label: t('모두 선택') }] },
    { label: t('윈도우'), submenu: [{ role: 'minimize', label: t('최소화') }, { role: 'zoom', label: t('확대/축소') }, { role: 'close', label: t('닫기') }] },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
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
  return { settings: config.data.settings, lang: getLang(), ...(b ? { blog: { url: b.url, title: b.title, version: b.version } } : {}), folder: posts.folder, version: app.getVersion() }
}
async function ghost(): Promise<GhostClient> {
  const b = config.data.blog
  if (!b) throw new Error(t('먼저 블로그를 연결하세요'))
  if (!client) {
    const key = await safeStorage.decryptStringAsync(Buffer.from(b.secret, 'base64')).then((r) => r.result, () => { throw new Error(t('저장된 API 키를 읽을 수 없습니다. 블로그를 다시 연결하세요')) })
    client = new GhostClient(b.url, key, (u, i) => net.fetch(u, i))
  }
  return client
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
    await config.save()
    return state()
  },
  async connect(url, key) {
    const address = blogAddress(text(url))
    const secret = text(key).trim()
    const next = new GhostClient(address, secret, (u, i) => net.fetch(u, i))
    const site = await next.site().catch((e: unknown) => { throw e instanceof GhostError && e.status === 404 ? new Error(t('Ghost 블로그를 찾을 수 없습니다. 주소를 확인하세요')) : e })
    if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error(t('이 컴퓨터의 보안 저장소를 쓸 수 없어 API 키를 저장하지 못했습니다'))
    config.data.blog = { url: address, title: String(site.title), version: String(site.version), secret: (await safeStorage.encryptStringAsync(secret)).toString('base64') }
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
  sendPost: async (id, mode, resolve) => publisher.send(await ghost(), text(id), oneOf<SendMode>(mode, 'draft', 'publish'), resolve === undefined ? undefined : oneOf(resolve, 'overwrite', 'new')),
  tags: async () => (await ghost()).tags(),
  oembed: async (url, type) => (await ghost()).oembed(text(url), type === undefined ? undefined : text(type, 50)),
  async openOutside(what, id) {
    const w = oneOf<Outside>(what, 'post', 'admin', 'integrations', 'folder')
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
    const url = w === 'post' ? p!.url : w === 'integrations' ? `${b!.url}/ghost/#/settings/integrations` : `${b!.url}/ghost/${p ? `#/editor/post/${p.id}` : ''}`
    if (!/^https?:\/\//.test(url)) throw new Error(t('열 수 없는 주소입니다'))
    await shell.openExternal(url)
  },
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
