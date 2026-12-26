import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKey, type ReactNode } from 'react'
import { plainLexical, type Content, type EditCommand, type PostView, type Resolve, type SendMode, type SendResult, type Settings, type State, type Summary, type Tag } from '../shared/api.ts'
import { getLang, setLang, t } from '../shared/i18n.ts'
import { fontOf, fontUrl, KOREAN, LATIN, SIZES } from '../shared/look.ts'
import { BLOG, FORMATS, INSERTS, LINK, LISTS, PICTURE, STYLES, usable, type Entry, type MenuState } from '../shared/menu.ts'
import { THEMES, themeKey } from '../shared/themes.ts'
import { Adder } from './Adder.tsx'
import { AiDialog, AiPanel } from './AiPanel.tsx'
import { AboutDialog, ConflictDialog, ConnectDialog, OpenDialog, OptionsDialog, PublishDialog, UpdateButton, WelcomeDialog } from './dialogs.tsx'
import { Editor, IMAGE_ACCEPT } from './Editor.tsx'
import { Icon, Logo, type IconName } from './icons.tsx'
import { unknownCards, type Block, type Card, type Format, type Look, type Ribbon } from './koenig.ts'
import { Band, Panel } from './Panel.tsx'
import { Tooltips } from './Tooltip.tsx'
import { errorText, STATUS } from './ui.tsx'

const mac = window.gw.platform === 'darwin'
const keys = (k: string) => (mac ? `⌘${k}` : `Ctrl+${k}`)
const contentOf = (p: PostView): Content => ({ title: p.title, lexical: p.lexical, tags: p.tags, featureImage: p.featureImage, slug: p.slug, excerpt: p.excerpt, metaTitle: p.metaTitle, metaDescription: p.metaDescription, visibility: p.visibility, font: p.font, size: p.size })

type Ask = { kind: 'connect' } | { kind: 'about' } | { kind: 'ai' } | { kind: 'options' } | { kind: 'welcome' } | { kind: 'open'; first: 'local' | 'blog' } | { kind: 'publish' } | { kind: 'conflict'; /** 보낸 글. 그사이 다른 글을 열었을 수 있다 */ id: string; title: string; mode: SendMode; result: Exclude<SendResult, { kind: 'sent' }> }
type Tab = 'home' | 'insert' | 'blog'
type SaveState = 'saved' | 'waiting' | 'saving' | 'failed'

export function App({ first, start }: { first: State; start: PostView }) {
  const [state, setState] = useState(first)
  setLang(state.lang) // 아래에서 그리는 모든 말에 쓴다
  const [post, setPost] = useState(start)
  const [content, setContent] = useState(() => contentOf(start))
  /** 다른 글을 열 때마다 바뀐다. 편집기를 새로 만든다 */
  const [epoch, setEpoch] = useState(0)
  const [ribbon, setRibbon] = useState<Ribbon>()
  const [tab, setTab] = useState<Tab>('home')
  const [ask, setAsk] = useState<Ask | undefined>(first.blog || first.settings.welcomed ? undefined : { kind: 'welcome' })
  const [update, setUpdate] = useState(first.update)
  const [saving, setSaving] = useState<SaveState>('saved')
  const [sending, setSending] = useState<SendMode>()
  const [notice, setNotice] = useState<{ text: string; bad?: boolean; save?: boolean }>()
  const [online, setOnline] = useState<boolean>()
  const [tags, setTags] = useState<Tag[]>([])
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  const title = useRef<HTMLTextAreaElement>(null)

  // ---- 저장 ----

  const now = useRef({ post: start, content: contentOf(start), json: undefined as object | undefined, changed: false, edited: false, touched: false, base: '' })
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const running = useRef<Promise<void>>(Promise.resolve())
  /** 남은 수정을 모두 저장한다. 실패하면 오류를 던지고 수정은 화면에 남는다 */
  const flush = useCallback((): Promise<void> => {
    clearTimeout(timer.current)
    const run = async () => {
      const n = now.current
      if (!n.changed) return
      n.changed = false
      if (n.json) { n.content = { ...n.content, lexical: JSON.stringify(n.json) }; n.json = undefined }
      setSaving('saving')
      try {
        const p = await window.gw.savePost(n.post.id, n.post.createdAt, n.content)
        n.post = p
        setPost(p)
        setSaving(now.current.changed ? 'waiting' : 'saved')
        setNotice((x) => (x?.save ? undefined : x))
      } catch (e) {
        n.changed = true
        setSaving('failed')
        setNotice({ text: t('저장하지 못했습니다. {0}', errorText(e)), bad: true, save: true })
        throw e
      }
    }
    return (running.current = running.current.then(run, run))
  }, [])
  const touch = useCallback(() => {
    now.current.changed = true
    setSaving('waiting')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush().catch(() => {}), 700)
  }, [flush])
  const change = useCallback((c: Partial<Content>) => {
    now.current.content = { ...now.current.content, ...c }
    setContent((old) => ({ ...old, ...c }))
    touch()
  }, [touch])
  /** 편집기는 글을 열 때 예전 카드에 새 항목을 채우고 바뀌었다고 알린다. 사용자가 조작하기 전의 변화는 기준으로만 삼는다 */
  const typed = useCallback((json: object) => {
    const n = now.current
    if (!n.edited) {
      const plain = plainLexical(JSON.stringify(json))
      if (!n.touched) { n.base = plain; return }
      if (plain === (n.base || plainLexical(n.content.lexical))) return
    }
    n.edited = true
    n.json = json
    touch()
  }, [touch])
  useEffect(() => {
    const on = () => { now.current.touched = true }
    const events = ['keydown', 'beforeinput', 'pointerdown', 'paste', 'drop'] as const
    for (const e of events) addEventListener(e, on, true)
    return () => { for (const e of events) removeEventListener(e, on, true) }
  }, [])

  const show = useCallback((p: PostView) => {
    clearTimeout(timer.current)
    now.current = { post: p, content: contentOf(p), json: undefined, changed: false, edited: false, touched: false, base: '' }
    setPost(p)
    setContent(contentOf(p))
    setSaving('saved')
    setNotice(undefined)
    setEpoch((e) => e + 1)
  }, [])
  /** 지금 글을 저장한 뒤 다른 글로 바꾼다. 저장하지 못하면 바꾸지 않는다 */
  const go = useCallback(async (load: () => Promise<PostView>) => {
    await flush()
    const p = await load()
    while (now.current.changed && now.current.post.id !== p.id) await flush() // 불러오는 동안 친 글자
    show(p)
  }, [flush, show])
  const blank = useCallback(() => void go(() => window.gw.newPost()).then(() => title.current?.focus(), () => {}), [go])

  // ---- 블로그 ----

  const blogUrl = state.blog?.url
  const loadTags = useCallback(() => window.gw.tags().then(setTags), [])
  useEffect(() => {
    if (!blogUrl) { setOnline(undefined); setTags([]); return }
    const look = () => void window.gw.ping().then(setOnline, (e: unknown) => { setOnline(false); setNotice({ text: errorText(e), bad: true }) })
    look()
    loadTags().catch(() => {})
    const id = setInterval(look, 60_000)
    addEventListener('online', look)
    addEventListener('offline', look)
    return () => { clearInterval(id); removeEventListener('online', look); removeEventListener('offline', look) }
  }, [blogUrl, loadTags])

  const live = post.remote?.status === 'published' || post.remote?.status === 'sent'
  const send = useCallback(async (mode: SendMode, resolve?: Resolve, to?: { id: string; title: string }) => {
    setAsk(undefined)
    setNotice(undefined)
    setSending(mode)
    try {
      try { await flush() } catch { return } // 저장 실패는 flush가 알린다
      const before = now.current.content
      const { id, title } = to ?? { id: now.current.post.id, title: before.title }
      const r = await window.gw.sendPost(id, mode, resolve)
      setOnline(true)
      if (r.kind !== 'sent') return setAsk({ kind: 'conflict', id, title, mode, result: r })
      const n = now.current
      if (n.post.id !== id) return
      // 보내는 동안 고친 항목은 그대로 두고, Ghost가 정한 주소와 태그만 받는다
      const got: Partial<Content> = { ...(n.content.slug === before.slug ? { slug: r.post.slug } : {}), ...(n.content.tags === before.tags ? { tags: r.post.tags } : {}) }
      n.content = { ...n.content, ...got }
      n.post = r.post
      setContent((c) => ({ ...c, ...got }))
      setPost(r.post)
      setNotice({ text: r.post.remote?.status === 'published' ? t('발행했습니다') : t('초안을 보냈습니다') })
      loadTags().catch(() => {})
    } catch (e) {
      setNotice({ text: t('보내지 못했습니다. {0} 글은 내 컴퓨터에 그대로 있습니다.', errorText(e)), bad: true })
    } finally {
      setSending(undefined)
    }
  }, [flush, loadTags])
  const wantSend = (mode: SendMode) => {
    if (!state.blog) return setAsk({ kind: 'connect' })
    if (mode === 'draft') return void send('draft')
    if (!content.title.trim()) { setNotice({ text: t('제목을 입력하세요'), bad: true }); title.current?.focus(); return }
    setAsk({ kind: 'publish' })
  }

  // ---- 설정, 단축키 ----

  const set = useCallback((s: Partial<Settings>) => { window.gw.setSettings(s).then(setState, (e: unknown) => setNotice({ text: errorText(e), bad: true })) }, [])
  useEffect(() => {
    const m = matchMedia('(prefers-color-scheme: dark)')
    const on = () => setDark(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  useEffect(() => {
    for (const [k, v] of Object.entries(THEMES[themeKey(dark, window.gw.platform)])) document.documentElement.style.setProperty(`--${k}`, v)
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
  }, [dark])
  useEffect(() => window.gw.onCommand((c) => {
    if (c === 'flush') void flush().then(() => true, () => false).then((ok) => window.gw.flushed(ok))
    else if (document.querySelector('dialog[open]')) return
    else if (c === 'new') blank()
    else if (c === 'open') setAsk({ kind: 'open', first: 'local' })
    else if (c === 'save') { now.current.changed = true; void flush().catch(() => {}) }
    else {
      setAsk({ kind: 'options' })
      if (c === 'update') void window.gw.checkUpdate()
    }
  }), [blank, flush])
  useEffect(() => {
    if (mac) return // 맥은 메뉴 막대가 처리한다
    const on = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey || document.querySelector('dialog[open]')) return
      if (e.code === 'KeyS') { now.current.changed = true; void flush().catch(() => {}) } else if (e.code === 'KeyN') blank()
      else if (e.code === 'KeyO') setAsk({ kind: 'open', first: 'local' })
      else return
      e.preventDefault()
    }
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [blank, flush])
  useEffect(() => {
    if (!notice || notice.bad) return
    const id = setTimeout(() => setNotice(undefined), 5000)
    return () => clearTimeout(id)
  }, [notice])
  useEffect(() => {
    const off = window.gw.onUpdate(setUpdate)
    void window.gw.state().then((s) => setUpdate(s.update)) // 화면을 그리는 동안 온 것을 놓치지 않는다
    return off
  }, [])
  const seen = useRef(false)
  seen.current = ask?.kind === 'options' // 옵션 창은 오류를 그 안에서 보여 준다
  useEffect(() => { if (update.error && !seen.current) setNotice({ text: update.error, bad: true }) }, [update.error])
  const runUpdate = () => void window.gw.runUpdate().catch((e: unknown) => setNotice({ text: errorText(e), bad: true }))
  useEffect(() => { document.documentElement.lang = state.lang }, [state.lang])
  useEffect(() => { document.title = `${content.title || t('제목 없음')} - g-writer` }, [content.title])

  const unknown = useMemo(() => { try { return unknownCards(post.lexical) } catch { return [t('읽을 수 없는 본문')] }
  }, [epoch])
  const toTitle = useCallback(() => title.current?.focus(), [])
  const outside = (what: Parameters<typeof window.gw.openOutside>[0]) => void window.gw.openOutside(what, what === 'folder' ? undefined : post.savedAt ? post.id : undefined).catch((e: unknown) => setNotice({ text: errorText(e), bad: true }))
  const feature = (f: File) => void window.gw.addFile(post.id, f).then((a) => change({ featureImage: a.url }), (e: unknown) => setNotice({ text: errorText(e), bad: true }))

  const ai = state.settings.ai
  const side = !state.settings.panel ? undefined : ai ? state.settings.side : 'info'
  const toggle = (s: Settings['side']) => set(side === s ? { panel: false } : { panel: true, side: s })
  const saveNow = useCallback(() => { now.current.changed ||= !now.current.post.savedAt; return flush() }, [flush])
  const save = () => { now.current.changed = true; void flush().catch(() => {}) }
  const pictures = useRef<HTMLInputElement>(null)
  const font = fontOf(content.font)
  /** 글꼴은 고른 글에서만 받는다 */
  useEffect(() => {
    if (!font) return
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: fontUrl(font) })
    document.head.append(link)
    return () => link.remove()
  }, [font])
  const family = font && `'${font.name}',${font.kind === 'serif' ? 'serif' : font.kind === 'monospace' ? 'monospace' : 'var(--font)'}`
  // 편집기의 본문은 배율이 1일 때 20px이다
  const paper = { '--menu-cards': JSON.stringify(t('카드')), '--menu-embeds': JSON.stringify(t('임베드')), ...(family ? { '--kg-font-body': family, '--kg-font-heading': family, '--title-font': family } : {}), ...(content.size ? { '--kg-font-body-scale': content.size / 20, '--kg-font-heading-scale': content.size / 20 } : {}) } as CSSProperties
  /** 리본과 맥의 메뉴 막대가 함께 쓰는 명령 */
  const run = (what: string) => {
    const at = what.indexOf(':')
    const [group, id] = [what.slice(0, at), what.slice(at + 1)]
    if (group === 'send') wantSend(id as SendMode)
    else if (group === 'ai') toggle('ai')
    else if (group === 'format') ribbon?.format(id as Format)
    else if (group === 'clear') ribbon?.clear()
    else if (group === 'block') ribbon?.block(id as Block)
    else if (group === 'font') { change({ font: id }); ribbon?.back() }
    else if (group === 'size') { change({ size: Number(id) }); ribbon?.back() }
    else if (id === 'link') ribbon?.link()
    else if (id === 'picture') pictures.current?.click()
    else if (group === 'insert') ribbon?.card(id as Card)
    else if (id === 'remote') setAsk(state.blog ? { kind: 'open', first: 'blog' } : { kind: 'connect' })
    else if (id === 'web') outside('post')
    else if (id === 'admin') outside('admin')
    else if (id === 'tags') void loadTags().then(() => setNotice({ text: t('태그를 새로 가져왔습니다') }), (e: unknown) => setNotice({ text: errorText(e), bad: true }))
    else if (id === 'connect') setAsk({ kind: 'connect' })
  }
  const can: Omit<MenuState, 'formats' | 'block'> = { editor: !!ribbon && unknown.length === 0, blog: !!state.blog, remote: !!post.remote, live, sending: !!sending, ai, aiOpen: side === 'ai', font: content.font, size: content.size }
  const publishLabel = sending === 'publish' ? t('발행하는 중…') : live ? t('수정 발행') : t('발행')

  return (
    <div className="app">
      <div className="titlebar">
        <span className="brand"><Logo /></span>
        <Quick icon="save" label={t('저장 ({0})', keys('S'))} desc={t('지금 바로 저장합니다. 쓰는 동안에도 자동으로 저장됩니다')} onClick={save} />
        <Quick icon="undo" label={t('실행 취소 ({0})', keys('Z'))} desc={t('방금 고친 것을 되돌립니다')} onClick={() => ribbon?.undo()} />
        <Quick icon="redo" label={t('다시 실행 ({0})', mac ? '⇧⌘Z' : 'Ctrl+Shift+Z')} desc={t('되돌린 것을 다시 합니다')} onClick={() => ribbon?.redo()} />
        <i className="line" />
        <Quick icon="newPost" label={t('새 글 ({0})', keys('N'))} desc={t('빈 글을 엽니다. 지금 글은 저장됩니다')} onClick={blank} />
        <Quick icon="open" label={t('글 열기 ({0})', keys('O'))} desc={t('내 컴퓨터나 블로그의 글을 엽니다')} onClick={() => setAsk({ kind: 'open', first: 'local' })} />
        <Quick icon="publish" label={t('블로그에 발행')} desc={t('확인 창에서 한 번 더 묻습니다')} disabled={!!sending} onClick={() => wantSend('publish')} />
        <span className="doc clip" data-tip={content.title || t('제목 없음')}>{content.title || t('제목 없음')} - g-writer</span>
      </div>

      <input ref={pictures} type="file" hidden multiple accept={IMAGE_ACCEPT} data-testid="picture-file" onChange={(e) => { ribbon?.files([...(e.target.files ?? [])]); e.target.value = '' }} />
      <MenuBar ribbon={ribbon} can={can} onRun={run} />
      {/* 리본을 눌러도 본문의 선택이 풀리지 않게 한다 */}
      <div className="ribbon" onMouseDown={(e) => { if (!(e.target as Element).closest('input,select')) e.preventDefault() }}>
        <div className="tabrow">
          <FileMenu current={post.id} onOpen={(id) => void go(() => window.gw.openPost(id)).catch((e: unknown) => setNotice({ text: errorText(e), bad: true }))} items={[
            ['newPost', t('새 글'), blank, t('빈 글을 엽니다. 지금 글은 저장됩니다')], ['open', t('글 열기'), () => setAsk({ kind: 'open', first: 'local' }), t('내 컴퓨터나 블로그의 글을 엽니다')], ['save', t('저장'), save, t('지금 바로 저장합니다. 쓰는 동안에도 자동으로 저장됩니다')], undefined,
            ['publish', live ? t('수정 발행') : t('발행'), () => wantSend('publish'), t('확인 창에서 한 번 더 묻습니다')], ...(live ? [] : [['draft', t('초안 전송'), () => wantSend('draft'), t('공개하지 않고 블로그에 초안으로 보냅니다')] as MenuItem]), undefined,
            ['settings', t('옵션'), () => setAsk({ kind: 'options' }), t('언어, 화면, 블로그, 업데이트를 바꿉니다')], ['file', t('앱 정보'), () => setAsk({ kind: 'about' }), t('버전과 사용한 오픈소스를 봅니다')], ['quit', t('끝내기'), () => void window.gw.quit(), t('글을 저장하고 앱을 닫습니다')],
          ]} />
          <div role="tablist" aria-label={t('리본')}>{([['home', t('홈'), t('서식을 넣고 글을 보냅니다')], ['insert', t('삽입'), t('사진, 동영상, 북마크 같은 카드를 넣습니다')], ['blog', t('블로그 계정'), t('블로그를 연결하고 블로그의 글을 엽니다')]] as const).map(([k, l, d]) => <button key={k} type="button" data-tip={tipOf(l, d)} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
          <UpdateButton update={update} disabled={!!sending} onRun={runUpdate} />
        </div>
        <div className="tools" role="tabpanel">
          {tab === 'home' && <Home ribbon={ribbon} can={can} onRun={run} ai={ai && <Group name="AI"><Big icon="ai" label="AI" on={side === 'ai'} desc={side === 'ai' ? t('오른쪽의 AI 대화 창을 닫습니다') : t('오른쪽에 AI 대화 창을 엽니다. 글을 다듬고 초안과 제목을 받습니다')} onClick={() => toggle('ai')} /></Group>} publish={
            <Group name={t('게시')}>
              <Big icon="publish" label={publishLabel} desc={live ? t('블로그의 글을 지금 내용으로 바꿉니다. 확인 창에서 한 번 더 묻습니다') : t('블로그에 공개합니다. 확인 창에서 한 번 더 묻습니다')} disabled={!!sending} onClick={() => wantSend('publish')} />
              <div className="stack">
                <button type="button" className="combo" data-tip={state.blog ? tipOf(state.blog.title, t('글을 보낼 블로그입니다. 누르면 연결을 바꿉니다')) : t('블로그 연결\n블로그 주소와 API 키를 넣거나 바꿉니다')} onClick={() => setAsk({ kind: 'connect' })}><Icon name="web" size={15} /><span className="clip">{state.blog?.title ?? t('블로그 연결')}</span><Icon name="down" size={13} /></button>
                <Small icon="draft" label={sending === 'draft' ? t('보내는 중…') : t('초안 전송')} desc={live ? t('이미 발행한 글입니다. 수정 발행을 쓰세요') : t('공개하지 않고 블로그에 초안으로 보냅니다')} disabled={!!sending || live} onClick={() => wantSend('draft')} />
              </div>
            </Group>} />}
          {tab === 'insert' && <Groups all={INSERTS} group="insert" can={can} onRun={run} />}
          {tab === 'blog' && <Groups all={BLOG} group="blog" can={can} onRun={run} />}
        </div>
      </div>
      {unknown.length === 0 && <Band key={epoch} content={content} tags={tags} open={side === 'info'} onChange={change} onOpen={() => toggle('info')} />}

      {notice && <div className={`notice${notice.bad ? ' bad' : ''}`} role={notice.bad ? 'alert' : 'status'}><span>{notice.text}</span><button type="button" className="plain square" data-tip={t('알림 닫기')} aria-label={t('알림 닫기')} onClick={() => setNotice(undefined)}><Icon name="close" size={14} /></button></div>}

      <div className="body">
        <main>
          {unknown.length > 0
            ? <div className="blocked"><h2>{t('이 글은 앱에서 고칠 수 없습니다')}</h2><p>{t('앱이 모르는 카드가 있습니다: {0}', unknown.join(', '))}<br />{t('내용이 빠지지 않도록 열지 않았습니다. Ghost 관리자에서 고치세요.')}</p><button type="button" data-tip={t('Ghost 관리자 열기\n이 글을 브라우저에서 고칩니다')} onClick={() => outside('admin')}>{t('Ghost 관리자 열기')}</button></div>
            : <div className="paper" style={paper}>
              <textarea data-tip={t('제목\nEnter를 누르면 본문으로 넘어갑니다')} ref={title} className="title" rows={1} aria-label={t('제목')} placeholder={t('제목을 입력하세요')} maxLength={255} value={content.title} onChange={(e) => change({ title: e.target.value.replace(/\n/g, ' ') })}
                onKeyDown={(e) => { if (!e.nativeEvent.isComposing && (e.key === 'Enter' || (e.key === 'ArrowDown' && e.currentTarget.selectionStart === content.title.length))) { e.preventDefault(); ribbon?.focus('top') } }} />
              <Adder ribbon={ribbon} />
              <Editor key={epoch} postId={post.id} lexical={now.current.content.lexical} dark={dark} siteUrl={blogUrl ?? ''} placeholder={t('본문을 입력하세요. / 를 누르면 카드를 넣을 수 있습니다')} onRibbon={setRibbon} onChange={typed} onTop={toTitle} />
              <div className="below" onClick={() => ribbon?.end()} />
            </div>}
        </main>
        {unknown.length === 0 && <aside className="side" hidden={!side}>
          {ai && <div role="tablist" aria-label={t('오른쪽 창')}>{([['info', t('글 설정'), t('대표 이미지, 주소, 요약문, 검색용 정보를 고칩니다')], ['ai', 'AI', t('AI와 대화하면서 글을 고칩니다')]] as const).map(([k, l, d]) => <button key={k} type="button" role="tab" aria-selected={side === k} data-tip={tipOf(l, d)} onClick={() => set({ side: k })}>{l}</button>)}</div>}
          {side === 'info' && <Panel key={epoch} content={content} onChange={change} onImage={feature} />}
          {ai && <AiPanel key={`ai${epoch}`} postId={post.id} hidden={side !== 'ai'} content={content} allTags={tags} state={state} ribbon={ribbon} onSave={saveNow} lexical={() => now.current.content.lexical} onChange={change} onSetup={() => setAsk({ kind: 'ai' })} />}
        </aside>}
      </div>

      <footer className="status">
        <span data-tip={post.remote ? t('글의 상태\n블로그에 보낸 글입니다') : t('글의 상태\n아직 블로그에 보내지 않은 글입니다')}>{t(STATUS[post.remote?.status ?? 'local'])}{post.remote && (post.dirty || saving !== 'saved') ? t(' · 보내지 않은 수정 있음') : ''}</span>
        <span role="status" data-tip={t('저장 상태\n입력을 멈추면 내 컴퓨터에 자동으로 저장됩니다')}>{{ saved: post.savedAt ? t('저장됨') : t('새 글'), waiting: t('저장 중…'), saving: t('저장 중…'), failed: t('저장하지 못함') }[saving]}</span>
        <Count ribbon={ribbon} />
        {state.blog
          ? <button type="button" className={`plain line-${online === undefined ? 'wait' : online ? 'on' : 'off'}`} data-tip={online === undefined ? t('블로그 연결\n블로그에 닿는지 확인하고 있습니다') : online ? t('온라인\n블로그에 연결되어 있습니다. 누르면 연결을 바꿉니다') : t('오프라인\n블로그에 닿지 않습니다. 글은 내 컴퓨터에 저장되고, 다시 연결되면 보낼 수 있습니다')} onClick={() => setAsk({ kind: 'connect' })}><Icon name={online === false ? 'offline' : 'online'} size={16} /><b>{online === undefined ? t('확인 중') : online ? t('온라인') : t('오프라인')}</b><span className="clip">{state.blog.title}</span></button>
          : <button type="button" className="plain" data-tip={t('블로그 연결\n블로그 주소와 API 키를 넣거나 바꿉니다')} onClick={() => setAsk({ kind: 'connect' })}><Icon name="offline" size={16} />{t('블로그를 연결하세요')}</button>}
      </footer>

      {ask?.kind === 'options' && <OptionsDialog state={state} update={update} sending={!!sending} onUpdate={runUpdate} onSet={set} onConnect={() => setAsk({ kind: 'connect' })} onAi={() => setAsk({ kind: 'ai' })} onFolder={() => outside('folder')} onClose={() => setAsk(undefined)} />}
      {ask?.kind === 'welcome' && <WelcomeDialog state={state} onState={setState} onSet={set} onClose={() => { set({ welcomed: true }); setAsk(undefined); title.current?.focus() }} />}
      {ask?.kind === 'ai' && <AiDialog state={state} onState={setState} onSet={set} onClose={() => setAsk(undefined)} />}
      {ask?.kind === 'about' && <AboutDialog version={state.version} onClose={() => setAsk(undefined)} />}
      {ask?.kind === 'connect' && <ConnectDialog state={state} onState={setState} onClose={() => setAsk(undefined)} />}
      {ask?.kind === 'open' && <OpenDialog connected={!!state.blog} first={ask.first} current={post.id} onOpen={go} onClose={() => setAsk(undefined)} />}
      {ask?.kind === 'publish' && <PublishDialog content={content} blog={state.blog!.title} live={live} onGo={() => void send('publish')} onClose={() => setAsk(undefined)} />}
      {ask?.kind === 'conflict' && <ConflictDialog title={ask.title} result={ask.result} mode={ask.mode} onSend={(m, r) => void send(m, r, ask)} onClose={() => setAsk(undefined)} onPull={() => go(() => window.gw.pullPost(ask.id)).catch((e: unknown) => setNotice({ text: errorText(e), bad: true })).finally(() => setAsk(undefined))} />}
      <Tooltips />
    </div>
  )
}

// ---- 리본 ----

type MenuItem = [IconName, string, () => void, string]
/** 파란 파일 단추의 메뉴. 왼쪽은 명령, 오른쪽은 최근 글이다 */
function FileMenu({ items, current, onOpen }: { items: (MenuItem | undefined)[]; current: string; onOpen: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const [recent, setRecent] = useState<Summary[]>([])
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    window.gw.posts().then((l) => setRecent(l.slice(0, 9)), () => {})
    box.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus()
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    addEventListener('pointerdown', out, true)
    return () => removeEventListener('pointerdown', out, true)
  }, [open])
  const key = (e: ReactKey) => {
    if (e.key === 'Escape') { setOpen(false); box.current?.querySelector('button')?.focus() }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!step || !open) return
    e.preventDefault()
    const all = [...box.current!.querySelectorAll<HTMLElement>('[role=menuitem]')]
    all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length]?.focus()
  }
  const run = (f: () => void) => { setOpen(false); f() }
  return (
    <div className="filemenu" ref={box} onKeyDown={key}>
      <button type="button" className="file" data-tip={tipOf(t('파일'), t('새 글, 열기, 저장, 발행, 옵션과 최근 글'))} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>{t('파일')}<Icon name="down" size={13} /></button>
      {open && <div className="menu" role="menu" aria-label={t('파일')}>
        <div>{items.map((i, n) => (i ? <button key={n} type="button" role="menuitem" data-tip={tipOf(i[1], i[3])} onClick={() => run(i[2])}><Icon name={i[0]} size={20} />{i[1]}</button> : <hr key={n} />))}</div>
        <div className="recent"><h3>{t('최근 글')}</h3>{recent.map((p) => <button key={p.id} type="button" role="menuitem" data-tip={tipOf(p.title || t('제목 없음'), p.id === current ? t('지금 열려 있는 글입니다') : t('이 글을 엽니다'))} disabled={p.id === current} onClick={() => run(() => onOpen(p.id))}><span className="clip">{p.title || t('제목 없음')}</span></button>)}</div>
      </div>}
    </div>
  )
}
const tipOf = (name: string, desc?: string) => (desc ? `${name}\n${desc}` : name)
function Quick({ icon, label, desc, disabled, onClick }: { icon: IconName; label: string; desc: string; disabled?: boolean; onClick: () => void }) {
  return <button type="button" className="plain square quick" aria-label={label} data-tip={tipOf(label, desc)} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onClick}><Icon name={icon} size={16} /></button>
}
/** less: 창이 좁을 때 숨기는 순서. 다른 탭이나 단축키로도 할 수 있는 것에만 쓴다 */
function Group({ name, less, children }: { name: string; less?: 1 | 2 | 3; children: ReactNode }) {
  return <div className={`group${less ? ` less${less}` : ''}`} role="group" aria-label={name}><div>{children}</div><small aria-hidden="true">{name}</small></div>
}
function Big({ icon, label, tip, desc, on, disabled, onClick }: { icon: IconName; label: string; tip?: string; desc: string; on?: boolean; disabled?: boolean; onClick: () => void }) {
  return <button type="button" className="big" aria-pressed={on} disabled={disabled} data-tip={tipOf(tip ? `${label} (${tip})` : label, desc)} onClick={onClick}><Icon name={icon} size={26} /><span>{label}</span></button>
}
function Small({ icon, label, tip, desc, disabled, onClick }: { icon: IconName; label: string; tip?: string; desc: string; disabled?: boolean; onClick: () => void }) {
  return <button type="button" className="small" data-tip={tipOf(tip ? `${label} (${tip})` : label, desc)} disabled={disabled} onClick={onClick}><Icon name={icon} size={16} />{label}</button>
}
function Toggle({ icon, label, desc, on, disabled, onClick }: { icon: IconName; label: string; desc: string; on?: boolean; disabled: boolean; onClick: () => void }) {
  return <button type="button" className="toggle" aria-label={label} data-tip={tipOf(label, desc)} aria-pressed={on} disabled={disabled} onClick={onClick}><Icon name={icon} size={17} /></button>
}
function useLook(ribbon: Ribbon | undefined): Look {
  const [look, setLook] = useState<Look>({ formats: [], block: '' })
  useEffect(() => {
    if (!ribbon) return
    const read = () => setLook((old) => { const l = ribbon.look(); return JSON.stringify(l) === JSON.stringify(old) ? old : l })
    read()
    return ribbon.onChange(read)
  }, [ribbon])
  return look
}
function Home({ ribbon, can, publish, ai, onRun }: { ribbon: Ribbon | undefined; can: Omit<MenuState, 'formats' | 'block'>; publish: ReactNode; ai: ReactNode; onRun: (what: string) => void }) {
  const look = useLook(ribbon)
  const off = !ribbon
  const edit = (c: EditCommand) => void window.gw.edit(c)
  return <>
    <Group name={t('클립보드')} less={3}><Big icon="paste" label={t('붙여넣기')} desc={t('복사한 글이나 화면 캡처를 넣습니다')} tip={keys('V')} onClick={() => edit('paste')} /><div className="stack"><Small icon="cut" label={t('잘라내기')} tip={keys('X')} desc={t('선택한 것을 옮기려고 떼어 냅니다')} onClick={() => edit('cut')} /><Small icon="copy" label={t('복사')} tip={keys('C')} desc={t('선택한 것을 복사합니다')} onClick={() => edit('copy')} /></div></Group>
    {publish}
    {ai}
    <Group name={t('글꼴')}><div className="stack fonts">
      <div>
        <select value={can.font} disabled={!can.editor} aria-label={t('글꼴')} data-tip={t('글꼴\n글 전체의 글꼴입니다. 블로그에도 이 글꼴로 나옵니다')} onChange={(e) => onRun(`font:${e.target.value}`)}><option value="">{t('블로그 기본')}</option><optgroup label={t('한글')}>{KOREAN.map((f) => <option key={f.id} value={f.id}>{t(f.label)}</option>)}</optgroup><optgroup label={t('영문 (한글에는 적용되지 않음)')}>{LATIN.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</optgroup></select>
        <select value={can.size} disabled={!can.editor} aria-label={t('글자 크기')} data-tip={t('글자 크기\n글 전체의 글자 크기입니다. 일부만 크게 하려면 제목 1~3을 쓰세요')} onChange={(e) => onRun(`size:${e.target.value}`)}><option value={0}>{t('기본')}</option>{SIZES.map((n) => <option key={n} value={n}>{n}</option>)}</select>
      </div>
      {[FORMATS.slice(0, 4), FORMATS.slice(4)].map((row, i) => <div key={i}>{row.map(([f, l, d]) => <Toggle key={f} icon={f} label={t(l)} desc={t(d)} on={look.formats.includes(f)} disabled={off} onClick={() => onRun(`format:${f}`)} />)}{i === 0 && <Toggle icon="clear" label={t('서식 지우기')} desc={t('선택한 글자의 서식을 모두 없앱니다')} disabled={off} onClick={() => onRun('clear:')} />}</div>)}
    </div></Group>
    <Group name={t('단락')}>{LISTS.map(([b, l, d]) => <Toggle key={b} icon={b} label={t(l)} desc={t(d)} on={look.block === b} disabled={off} onClick={() => onRun(`block:${b}`)} />)}</Group>
    <Group name={t('HTML 스타일')}><div className="gallery">{STYLES.map(([b, l, d]) => <button key={b} type="button" data-tip={tipOf(t(l), t(d))} className={`style ${b}`} aria-pressed={look.block === b} disabled={off} onClick={() => onRun(`block:${b}`)}>{t(l)}</button>)}</div></Group>
    <Group name={t('삽입')} less={2}>{[LINK, PICTURE, INSERTS[1]![1].find((x) => x[0] === 'video')!].map((x) => <Item key={x[0]} group="insert" entry={x} can={can} onRun={onRun} />)}</Group>
    <Group name={t('편집')} less={1}><Big icon="selectAll" label={t('모두 선택')} desc={t('본문 전체를 선택합니다')} tip={keys('A')} onClick={() => edit('selectAll')} /></Group>
  </>
}
/** 삽입 탭과 블로그 계정 탭 */
function Groups({ all, group, can, onRun }: { all: typeof INSERTS; group: string; can: Omit<MenuState, 'formats' | 'block'>; onRun: (what: string) => void }) {
  return all.map(([name, items]) => <Group key={name} name={t(name)}>{items.map((x) => <Item key={x[0]} group={group} entry={x} can={can} onRun={onRun} />)}</Group>)
}
const ICONS: Record<string, IconName> = { picture: 'image', horizontalrule: 'line', remote: 'download', tags: 'refresh', connect: 'settings' }
function Item({ group, entry: [id, label, desc], can, onRun }: { group: string; entry: Entry; can: Omit<MenuState, 'formats' | 'block'>; onRun: (what: string) => void }) {
  const what = `${group}:${id}`
  return <Big icon={ICONS[id] ?? (id as IconName)} label={t(label)} tip={id === 'link' ? keys('K') : undefined} desc={t(desc)} disabled={!usable(what, { ...can, formats: [], block: '' })} onClick={() => onRun(what)} />
}
/** 맥의 메뉴 막대에 지금 상태를 알리고, 거기서 고른 명령을 받는다 */
function MenuBar({ ribbon, can, onRun }: { ribbon: Ribbon | undefined; can: Omit<MenuState, 'formats' | 'block'>; onRun: (what: string) => void }) {
  const now = JSON.stringify({ ...can, ...useLook(ribbon) } satisfies MenuState)
  useEffect(() => void window.gw.menuState(JSON.parse(now) as MenuState), [now])
  const run = useRef(onRun)
  run.current = onRun
  useEffect(() => {
    const on = (e: Event) => { if (!document.querySelector('dialog[open]')) run.current((e as CustomEvent<string>).detail) }
    addEventListener('menu', on)
    return () => removeEventListener('menu', on)
  }, [])
  return null
}
function Count({ ribbon }: { ribbon: Ribbon | undefined }) {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!ribbon) return
    let id: ReturnType<typeof setTimeout> | undefined
    const read = () => { id ??= setTimeout(() => { id = undefined; setN(ribbon.length()) }, 200) }
    read()
    const off = ribbon.onChange(read)
    return () => { off(); clearTimeout(id) }
  }, [ribbon])
  return <span data-tip={t('글자 수\n빈칸을 뺀 본문의 글자 수입니다')}>{t('{0}자', n.toLocaleString(getLang()))}</span>
}
