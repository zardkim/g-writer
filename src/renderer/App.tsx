import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKey, type ReactNode } from 'react'
import { plainLexical, type Content, type EditCommand, type PostView, type Resolve, type SendMode, type SendResult, type Settings, type State, type Summary, type Tag } from '../shared/api.ts'
import { getLang, m, setLang, t } from '../shared/i18n.ts'
import { THEMES, themeKey } from '../shared/themes.ts'
import { AboutDialog, ConflictDialog, ConnectDialog, OpenDialog, OptionsDialog, PublishDialog } from './dialogs.tsx'
import { Editor, IMAGE_ACCEPT } from './Editor.tsx'
import { Icon, Logo, type IconName } from './icons.tsx'
import { unknownCards, type Block, type Card, type Format, type Look, type Ribbon } from './koenig.ts'
import { Band, Panel } from './Panel.tsx'
import { errorText, STATUS } from './ui.tsx'

const mac = window.gw.platform === 'darwin'
const keys = (k: string) => (mac ? `⌘${k}` : `Ctrl+${k}`)
const contentOf = (p: PostView): Content => ({ title: p.title, lexical: p.lexical, tags: p.tags, featureImage: p.featureImage, slug: p.slug, excerpt: p.excerpt, metaTitle: p.metaTitle, metaDescription: p.metaDescription, visibility: p.visibility })

type Ask = { kind: 'connect' } | { kind: 'about' } | { kind: 'options' } | { kind: 'open'; first: 'local' | 'blog' } | { kind: 'publish' } | { kind: 'conflict'; mode: SendMode; result: Exclude<SendResult, { kind: 'sent' }> }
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
  const [ask, setAsk] = useState<Ask>()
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
  const go = useCallback(async (load: () => Promise<PostView>) => { await flush(); show(await load()) }, [flush, show])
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
  const send = useCallback(async (mode: SendMode, resolve?: Resolve) => {
    setAsk(undefined)
    setNotice(undefined)
    setSending(mode)
    try {
      try { await flush() } catch { return } // 저장 실패는 flush가 알린다
      const id = now.current.post.id
      const before = now.current.content
      const r = await window.gw.sendPost(id, mode, resolve)
      setOnline(true)
      if (r.kind !== 'sent') return setAsk({ kind: 'conflict', mode, result: r })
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
    else setAsk({ kind: 'options' })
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
  useEffect(() => { document.documentElement.lang = state.lang }, [state.lang])
  useEffect(() => { document.title = `${content.title || t('제목 없음')} - g-writer` }, [content.title])

  const unknown = useMemo(() => { try { return unknownCards(post.lexical) } catch { return [t('읽을 수 없는 본문')] }
  }, [epoch])
  const toTitle = useCallback(() => title.current?.focus(), [])
  const outside = (what: Parameters<typeof window.gw.openOutside>[0]) => void window.gw.openOutside(what, what === 'folder' ? undefined : post.savedAt ? post.id : undefined).catch((e: unknown) => setNotice({ text: errorText(e), bad: true }))
  const feature = (f: File) => void window.gw.addFile(post.id, f).then((a) => change({ featureImage: a.url }), (e: unknown) => setNotice({ text: errorText(e), bad: true }))

  const save = () => { now.current.changed = true; void flush().catch(() => {}) }
  const publishLabel = sending === 'publish' ? t('발행하는 중…') : live ? t('수정 발행') : t('발행')

  return (
    <div className="app">
      <div className="titlebar">
        <span className="brand"><Logo /></span>
        <Quick icon="save" label={t('저장 ({0})', keys('S'))} onClick={save} />
        <Quick icon="undo" label={t('실행 취소 ({0})', keys('Z'))} onClick={() => ribbon?.undo()} />
        <Quick icon="redo" label={t('다시 실행 ({0})', mac ? '⇧⌘Z' : 'Ctrl+Shift+Z')} onClick={() => ribbon?.redo()} />
        <i className="line" />
        <Quick icon="newPost" label={t('새 글 ({0})', keys('N'))} onClick={blank} />
        <Quick icon="open" label={t('글 열기 ({0})', keys('O'))} onClick={() => setAsk({ kind: 'open', first: 'local' })} />
        <Quick icon="publish" label={t('블로그에 발행')} disabled={!!sending} onClick={() => wantSend('publish')} />
        <span className="doc clip">{content.title || t('제목 없음')} - g-writer</span>
      </div>

      {/* 리본을 눌러도 본문의 선택이 풀리지 않게 한다 */}
      <div className="ribbon" onMouseDown={(e) => { if (!(e.target as Element).closest('input,select')) e.preventDefault() }}>
        <div className="tabrow">
          <FileMenu current={post.id} onOpen={(id) => void go(() => window.gw.openPost(id)).catch((e: unknown) => setNotice({ text: errorText(e), bad: true }))} items={[
            ['newPost', t('새 글'), blank], ['open', t('글 열기'), () => setAsk({ kind: 'open', first: 'local' })], ['save', t('저장'), save], undefined,
            ['publish', live ? t('수정 발행') : t('발행'), () => wantSend('publish')], ...(live ? [] : [['draft', t('초안 전송'), () => wantSend('draft')] as MenuItem]), undefined,
            ['settings', t('옵션'), () => setAsk({ kind: 'options' })], ['file', t('앱 정보'), () => setAsk({ kind: 'about' })], ['quit', t('끝내기'), () => void window.gw.quit()],
          ]} />
          <div role="tablist" aria-label={t('리본')}>{([['home', t('홈')], ['insert', t('삽입')], ['blog', t('블로그 계정')]] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
        </div>
        <div className="tools" role="tabpanel">
          {tab === 'home' && <Home ribbon={ribbon} publish={
            <Group name={t('게시')}>
              <Big icon="publish" label={publishLabel} disabled={!!sending} onClick={() => wantSend('publish')} />
              <div className="stack">
                <button type="button" className="combo" title={t('블로그 연결')} onClick={() => setAsk({ kind: 'connect' })}><Icon name="web" size={15} /><span className="clip">{state.blog?.title ?? t('블로그 연결')}</span><Icon name="down" size={13} /></button>
                <Small icon="draft" label={sending === 'draft' ? t('보내는 중…') : t('초안 전송')} disabled={!!sending || live} onClick={() => wantSend('draft')} />
              </div>
            </Group>} />}
          {tab === 'insert' && <Insert ribbon={ribbon} />}
          {tab === 'blog' && <>
            <Group name={t('글')}><Big icon="download" label={t('블로그 글 열기')} onClick={() => setAsk(state.blog ? { kind: 'open', first: 'blog' } : { kind: 'connect' })} /><Big icon="web" label={t('웹에서 보기')} disabled={!post.remote} onClick={() => outside('post')} /></Group>
            <Group name={t('바로 가기')}><Big icon="admin" label={t('Ghost 관리자')} disabled={!state.blog} onClick={() => outside('admin')} /><Big icon="refresh" label={t('태그 새로 고침')} disabled={!state.blog} onClick={() => void loadTags().then(() => setNotice({ text: t('태그를 새로 가져왔습니다') }), (e: unknown) => setNotice({ text: errorText(e), bad: true }))} /></Group>
            <Group name={t('블로그')}><Big icon="settings" label={t('블로그 연결')} onClick={() => setAsk({ kind: 'connect' })} /></Group>
          </>}
        </div>
      </div>
      {unknown.length === 0 && <Band key={epoch} content={content} tags={tags} open={state.settings.panel} onChange={change} onOpen={() => set({ panel: !state.settings.panel })} />}

      {notice && <div className={`notice${notice.bad ? ' bad' : ''}`} role={notice.bad ? 'alert' : 'status'}><span>{notice.text}</span><button type="button" className="plain square" aria-label={t('알림 닫기')} onClick={() => setNotice(undefined)}><Icon name="close" size={14} /></button></div>}

      <div className="body">
        <main>
          {unknown.length > 0
            ? <div className="blocked"><h2>{t('이 글은 앱에서 고칠 수 없습니다')}</h2><p>{t('앱이 모르는 카드가 있습니다: {0}', unknown.join(', '))}<br />{t('내용이 빠지지 않도록 열지 않았습니다. Ghost 관리자에서 고치세요.')}</p><button type="button" onClick={() => outside('admin')}>{t('Ghost 관리자 열기')}</button></div>
            : <div className="paper">
              <textarea ref={title} className="title" rows={1} aria-label={t('제목')} placeholder={t('제목을 입력하세요')} maxLength={255} value={content.title} onChange={(e) => change({ title: e.target.value.replace(/\n/g, ' ') })}
                onKeyDown={(e) => { if (!e.nativeEvent.isComposing && (e.key === 'Enter' || (e.key === 'ArrowDown' && e.currentTarget.selectionStart === content.title.length))) { e.preventDefault(); ribbon?.focus('top') } }} />
              <Editor key={epoch} postId={post.id} lexical={now.current.content.lexical} dark={dark} siteUrl={blogUrl ?? ''} placeholder={t('본문을 입력하세요. / 를 누르면 카드를 넣을 수 있습니다')} onRibbon={setRibbon} onChange={typed} onTop={toTitle} />
              <div className="below" onClick={() => ribbon?.focus('bottom')} />
            </div>}
        </main>
        {state.settings.panel && unknown.length === 0 && <Panel key={epoch} content={content} onChange={change} onImage={feature} />}
      </div>

      <footer className="status">
        <span>{t(STATUS[post.remote?.status ?? 'local'])}{post.remote && (post.dirty || saving !== 'saved') ? t(' · 보내지 않은 수정 있음') : ''}</span>
        <span role="status">{{ saved: post.savedAt ? t('저장됨') : t('새 글'), waiting: t('저장 중…'), saving: t('저장 중…'), failed: t('저장하지 못함') }[saving]}</span>
        <Count ribbon={ribbon} />
        <button type="button" className="plain" onClick={() => setAsk({ kind: 'connect' })}>{!state.blog ? t('블로그를 연결하세요') : `${state.blog.title} · ${online === undefined ? t('확인 중') : online ? t('연결됨') : t('오프라인')}`}</button>
      </footer>

      {ask?.kind === 'options' && <OptionsDialog state={state} onSet={set} onConnect={() => setAsk({ kind: 'connect' })} onFolder={() => outside('folder')} onClose={() => setAsk(undefined)} />}
      {ask?.kind === 'about' && <AboutDialog version={state.version} onClose={() => setAsk(undefined)} />}
      {ask?.kind === 'connect' && <ConnectDialog state={state} onState={setState} onClose={() => setAsk(undefined)} />}
      {ask?.kind === 'open' && <OpenDialog connected={!!state.blog} first={ask.first} current={post.id} onOpen={go} onClose={() => setAsk(undefined)} />}
      {ask?.kind === 'publish' && <PublishDialog content={content} blog={state.blog!.title} live={live} onGo={() => void send('publish')} onClose={() => setAsk(undefined)} />}
      {ask?.kind === 'conflict' && <ConflictDialog result={ask.result} mode={ask.mode} onSend={(m, r) => void send(m, r)} onClose={() => setAsk(undefined)} onPull={() => { setAsk(undefined); void go(() => window.gw.pullPost(post.id)).catch((e: unknown) => setNotice({ text: errorText(e), bad: true })) }} />}
    </div>
  )
}

// ---- 리본 ----

type MenuItem = [IconName, string, () => void]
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
      <button type="button" className="file" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>{t('파일')}<Icon name="down" size={13} /></button>
      {open && <div className="menu" role="menu" aria-label={t('파일')}>
        <div>{items.map((i, n) => (i ? <button key={n} type="button" role="menuitem" onClick={() => run(i[2])}><Icon name={i[0]} size={20} />{i[1]}</button> : <hr key={n} />))}</div>
        <div className="recent"><h3>{t('최근 글')}</h3>{recent.map((p) => <button key={p.id} type="button" role="menuitem" disabled={p.id === current} onClick={() => run(() => onOpen(p.id))}><span className="clip">{p.title || t('제목 없음')}</span></button>)}</div>
      </div>}
    </div>
  )
}
function Quick({ icon, label, disabled, onClick }: { icon: IconName; label: string; disabled?: boolean; onClick: () => void }) {
  return <button type="button" className="plain square quick" aria-label={label} title={label} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onClick}><Icon name={icon} size={16} /></button>
}
/** less: 창이 좁을 때 숨기는 순서. 다른 탭이나 단축키로도 할 수 있는 것에만 쓴다 */
function Group({ name, less, children }: { name: string; less?: 1 | 2 | 3; children: ReactNode }) {
  return <div className={`group${less ? ` less${less}` : ''}`} role="group" aria-label={name}><div>{children}</div><small aria-hidden="true">{name}</small></div>
}
function Big({ icon, label, tip, disabled, onClick }: { icon: IconName; label: string; tip?: string; disabled?: boolean; onClick: () => void }) {
  return <button type="button" className="big" disabled={disabled} title={tip ? `${label} (${tip})` : label} onClick={onClick}><Icon name={icon} size={26} /><span>{label}</span></button>
}
function Small({ icon, label, disabled, onClick }: { icon: IconName; label: string; disabled?: boolean; onClick: () => void }) {
  return <button type="button" className="small" disabled={disabled} onClick={onClick}><Icon name={icon} size={16} />{label}</button>
}
function Toggle({ icon, label, on, disabled, onClick }: { icon: IconName; label: string; on?: boolean; disabled: boolean; onClick: () => void }) {
  return <button type="button" className="toggle" aria-label={label} title={label} aria-pressed={on} disabled={disabled} onClick={onClick}><Icon name={icon} size={17} /></button>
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
function Pictures({ ribbon }: { ribbon: Ribbon | undefined }) {
  const input = useRef<HTMLInputElement>(null)
  return <><input ref={input} type="file" hidden multiple accept={IMAGE_ACCEPT} data-testid="picture-file" onChange={(e) => { ribbon?.files([...(e.target.files ?? [])]); e.target.value = '' }} /><Big icon="image" label={t('사진')} disabled={!ribbon} onClick={() => input.current?.click()} /></>
}
const FORMATS: [Format, IconName, string][][] = [[['bold', 'bold', m('굵게')], ['italic', 'italic', m('기울임')], ['underline', 'underline', m('밑줄')], ['strikethrough', 'strikethrough', m('취소선')]], [['subscript', 'subscript', m('아래 첨자')], ['superscript', 'superscript', m('위 첨자')], ['highlight', 'highlight', m('형광펜')], ['code', 'code', m('코드 글자')]]]
const LISTS: [Block, IconName, string][] = [['bullet', 'bullet', m('글머리 목록')], ['number', 'number', m('번호 목록')], ['quote', 'quote', m('인용')]]
const STYLES: [Block, string][] = [['paragraph', m('본문')], ['h2', m('제목 1')], ['h3', m('제목 2')], ['h4', m('제목 3')]]
function Home({ ribbon, publish }: { ribbon: Ribbon | undefined; publish: ReactNode }) {
  const look = useLook(ribbon)
  const off = !ribbon
  const edit = (c: EditCommand) => void window.gw.edit(c)
  return <>
    <Group name={t('클립보드')} less={3}><Big icon="paste" label={t('붙여넣기')} tip={keys('V')} onClick={() => edit('paste')} /><div className="stack"><Small icon="cut" label={t('잘라내기')} onClick={() => edit('cut')} /><Small icon="copy" label={t('복사')} onClick={() => edit('copy')} /></div></Group>
    {publish}
    <Group name={t('글꼴')}><div className="stack">{FORMATS.map((row, i) => <div key={i}>{row.map(([f, icon, l]) => <Toggle key={f} icon={icon} label={t(l)} on={look.formats.includes(f)} disabled={off} onClick={() => ribbon?.format(f)} />)}{i === 0 && <Toggle icon="clear" label={t('서식 지우기')} disabled={off} onClick={() => ribbon?.clear()} />}</div>)}</div></Group>
    <Group name={t('단락')}>{LISTS.map(([b, icon, l]) => <Toggle key={b} icon={icon} label={t(l)} on={look.block === b} disabled={off} onClick={() => ribbon?.block(b)} />)}</Group>
    <Group name={t('HTML 스타일')}><div className="gallery">{STYLES.map(([b, l]) => <button key={b} type="button" className={`style ${b}`} aria-pressed={look.block === b} disabled={off} onClick={() => ribbon?.block(b)}>{t(l)}</button>)}</div></Group>
    <Group name={t('삽입')} less={2}><Big icon="link" label={t('하이퍼링크')} tip={t('글자를 선택하고 {0}', keys('K'))} disabled={off} onClick={() => ribbon?.link()} /><Pictures ribbon={ribbon} /><Big icon="video" label={t('동영상')} disabled={off} onClick={() => ribbon?.card('video')} /></Group>
    <Group name={t('편집')} less={1}><Big icon="selectAll" label={t('모두 선택')} tip={keys('A')} onClick={() => edit('selectAll')} /></Group>
  </>
}
function Insert({ ribbon }: { ribbon: Ribbon | undefined }) {
  const card = (icon: IconName, label: string, c: Card) => <Big icon={icon} label={label} disabled={!ribbon} onClick={() => ribbon?.card(c)} />
  return <>
    <Group name={t('나누기')}>{card('line', t('구분선'), 'horizontalrule')}</Group>
    <Group name={t('미디어')}><Big icon="link" label={t('하이퍼링크')} disabled={!ribbon} onClick={() => ribbon?.link()} /><Pictures ribbon={ribbon} />{card('gallery', t('갤러리'), 'gallery')}{card('video', t('동영상'), 'video')}{card('audio', t('소리'), 'audio')}{card('file', t('파일'), 'file')}</Group>
    <Group name={t('웹')}>{card('bookmark', t('북마크'), 'bookmark')}{card('embed', t('임베드'), 'embed')}</Group>
    <Group name={t('카드')}>{card('codeblock', t('코드'), 'codeblock')}{card('callout', t('콜아웃'), 'callout')}{card('toggle', t('토글'), 'toggle')}{card('markdown', t('마크다운'), 'markdown')}{card('html', 'HTML', 'html')}</Group>
  </>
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
  return <span>{t('{0}자', n.toLocaleString(getLang()))}</span>
}
