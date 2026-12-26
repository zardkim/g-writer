import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Blog, Content, License, PostView, RemoteSummary, Resolve, SendMode, SendResult, Settings, State, Summary, UpdateView } from '../shared/api.ts'
import { modelName, modelOf } from '../shared/ai.ts'
import { AIS, aiOn } from './AiPanel.tsx'
import { t } from '../shared/i18n.ts'
import { Icon } from './icons.tsx'
import { visibilityText } from './Panel.tsx'
import { Dialog, errorText, STATUS, when } from './ui.tsx'

/** 어느 언어에서나 그대로 보이는 이름 */
const KOREAN = '\ud55c\uad6d\uc5b4'

type Result = { blog: Blog } | { error: string }
/** 연결 창과 마법사가 함께 쓴다. 성공과 실패 모두 메시지 창으로 알린다 */
function useConnect(state: State, onState: (s: State) => void) {
  const [url, setUrl] = useState(state.blog?.url ?? '')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result>()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      const s = await window.gw.connect(url, key)
      onState(s)
      setResult({ blog: s.blog! })
    } catch (e) {
      setResult({ error: errorText(e) })
    } finally {
      setBusy(false)
    }
  }
  return { url, setUrl, key, setKey, busy, submit, result, clear: () => setResult(undefined) }
}
function ConnectMessage({ result, onRetry, onDone }: { result: Result; onRetry: () => void; onDone: () => void }) {
  if ('error' in result) return (
    <Dialog title={t('블로그에 연결하지 못했습니다')} role="alertdialog" onClose={onRetry}>
      <div className="message bad"><Icon name="close" size={28} /><p>{result.error}</p></div>
      <footer><button type="button" className="primary" data-focus data-tip={t('다시 입력\n입력한 내용은 그대로 있습니다')} onClick={onRetry}>{t('다시 입력')}</button></footer>
    </Dialog>
  )
  return (
    <Dialog title={t('블로그에 연결했습니다')} role="alertdialog" onClose={onDone}>
      <div className="message"><Icon name="web" size={28} /><p><b>{result.blog.title}</b><br />{result.blog.url}<br /><span className="sub">Ghost {result.blog.version}</span></p></div>
      <footer><button type="button" className="primary" data-focus data-tip={t('확인\n창을 닫고 글쓰기로 돌아갑니다')} onClick={onDone}>{t('확인')}</button></footer>
    </Dialog>
  )
}
type Connect = ReturnType<typeof useConnect>
const UrlField = ({ c }: { c: Connect }) => <>
  <label data-tip={t('블로그 주소\n블로그 첫 화면이나 Ghost 관리자의 주소를 넣습니다')}>{t('블로그 주소')}<input data-focus required value={c.url} placeholder="https://blog.example.com" onChange={(e) => c.setUrl(e.target.value)} /></label>
  {/^\s*http:/i.test(c.url) && <p className="warn">{t('HTTPS가 아니면 같은 네트워크의 다른 사람이 키를 볼 수 있습니다.')}</p>}
</>
const KeyField = ({ c, focus }: { c: Connect; focus?: boolean }) => <label data-tip={t('Admin API 키\nGhost 관리자의 Integrations에서 만든 키입니다. 가운데에 쌍점(:)이 있습니다')}>{t('Admin API 키')}<input {...(focus ? { 'data-focus': true } : {})} required type="password" autoComplete="off" value={c.key} onChange={(e) => c.setKey(e.target.value)} /></label>
const KeySafety = () => <p className="sub">{t('이 키로는 글뿐 아니라 회원 정보도 볼 수 있습니다. 이 컴퓨터의 보안 저장소로 암호화해 저장합니다.')}</p>

export function ConnectDialog({ state, onState, onClose }: { state: State; onState: (s: State) => void; onClose: () => void }) {
  const c = useConnect(state, onState)
  return <>
    <Dialog title={t('블로그 연결')} onClose={onClose}>
      {state.blog && <p className="now"><b>{state.blog.title}</b><span className="sub">{state.blog.url} · Ghost {state.blog.version}</span><button type="button" data-tip={t('연결 끊기\n저장한 API 키를 지웁니다. 글은 그대로 있습니다')} onClick={() => void window.gw.disconnect().then(onState)}>{t('연결 끊기')}</button></p>}
      <form onSubmit={(e) => void c.submit(e)}>
        <UrlField c={c} />
        <KeyField c={c} />
        <details><summary data-tip={t('키를 만드는 방법\n누르면 순서가 펼쳐집니다')}>{t('키를 만드는 방법')}</summary><ol><li>{t('Ghost 관리자에서 Settings → Integrations를 엽니다.')}</li><li>{t('Add custom integration을 누르고 이름을 g-writer로 적습니다.')}</li><li>{t('Admin API key를 복사해 위에 붙여 넣습니다.')}</li></ol></details>
        <KeySafety />
        <footer><button type="button" data-tip={t('취소\n바꾸지 않고 닫습니다')} onClick={onClose}>{t('취소')}</button><button className="primary" disabled={c.busy} data-tip={t('연결\n주소와 키가 맞는지 확인하고 결과를 알려 줍니다')}>{c.busy ? t('확인하는 중…') : t('연결')}</button></footer>
      </form>
    </Dialog>
    {c.result && <ConnectMessage result={c.result} onRetry={c.clear} onDone={onClose} />}
  </>
}

/** 처음 켰을 때의 연결 마법사: 소개와 언어, 블로그 주소, API 키 */
export function WelcomeDialog({ state, onState, onSet, onClose }: { state: State; onState: (s: State) => void; onSet: (s: Partial<Settings>) => void; onClose: () => void }) {
  const c = useConnect(state, onState)
  const [step, setStep] = useState(0)
  const [error, setError] = useState('')
  const next = (e: FormEvent) => { if (step === 2) return void c.submit(e); e.preventDefault(); setError(''); setStep(step + 1) }
  // 단계를 넘기면 새로 나온 칸에 초점을 둔다
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => form.current?.querySelector<HTMLElement>('[data-focus]')?.focus(), [step])
  return <>
    <Dialog title={[t('g-writer를 시작합니다'), t('블로그 주소를 입력하세요'), t('API 키를 입력하세요')][step]!} className="welcome" onClose={onClose}>
      <div className="steps" role="img" aria-label={t('3단계 중 {0}단계', step + 1)}>{[0, 1, 2].map((i) => <i key={i} className={i <= step ? 'on' : ''} />)}</div>
      <form ref={form} onSubmit={next}>
        {step === 0 && <>
          <p>{t('Ghost 블로그에 글을 쓰고 발행하는 앱입니다. 블로그를 연결하면 글을 바로 보낼 수 있습니다. 블로그 주소와 Admin API 키가 필요합니다.')}</p>
          <LanguageField value={state.settings.language} onSet={onSet} />
          <p className="sub">{t('연결하지 않아도 글을 쓰고 내 컴퓨터에 저장할 수 있습니다.')}</p>
        </>}
        {step === 1 && <UrlField c={c} />}
        {step === 2 && <>
          <ol>
            <li>{t('Ghost 관리자에서 Settings → Integrations를 엽니다.')} <button type="button" data-tip={t('관리자 화면 열기\n입력한 블로그의 Integrations 화면을 브라우저로 엽니다')} onClick={() => void window.gw.openKeys(c.url).then(() => setError(''), (e: unknown) => setError(errorText(e)))}>{t('관리자 화면 열기')}</button></li>
            <li>{t('Add custom integration을 누르고 이름을 g-writer로 적습니다.')}</li>
            <li>{t('Admin API key를 복사해 아래에 붙여 넣습니다.')}</li>
          </ol>
          <KeyField c={c} focus />
          <KeySafety />
        </>}
        {error && <p className="error" role="alert">{error}</p>}
        <footer>
          {step === 0 ? <button type="button" data-tip={t('나중에 연결\n블로그 계정 탭의 블로그 연결에서 언제든 할 수 있습니다')} onClick={onClose}>{t('나중에 연결')}</button> : <button type="button" data-tip={t('이전\n앞 단계로 돌아갑니다')} onClick={() => { setError(''); setStep(step - 1) }}>{t('이전')}</button>}
          {step < 2 ? <button key="next" className="primary" {...(step === 0 ? { 'data-focus': true } : {})} data-tip={t('다음\n다음 단계로 넘어갑니다')}>{t('다음')}</button> : <button key="go" className="primary" disabled={c.busy} data-tip={t('연결\n주소와 키가 맞는지 확인하고 결과를 알려 줍니다')}>{c.busy ? t('확인하는 중…') : t('연결')}</button>}
        </footer>
      </form>
    </Dialog>
    {c.result && <ConnectMessage result={c.result} onRetry={c.clear} onDone={onClose} />}
  </>
}
const LanguageField = ({ value, onSet }: { value: Settings['language']; onSet: (s: Partial<Settings>) => void }) => <label data-tip={t('언어\n메뉴와 안내에 쓰는 언어입니다. 글의 내용은 바뀌지 않습니다')}>{t('언어')}<select value={value} onChange={(e) => onSet({ language: e.target.value as Settings['language'] })}><option value="auto">{t('컴퓨터 언어에 맞춤')}</option><option value="ko" lang="ko">{KOREAN}</option><option value="en" lang="en">English</option></select></label>

/** 새 버전이 있을 때만 보인다. 누르면 받아서 설치하고 다시 켠다 */
export function UpdateButton({ update: u, disabled, onRun }: { update: UpdateView; disabled?: boolean; onRun: () => void }) {
  if (!['available', 'downloading', 'ready', 'installing'].includes(u.phase)) return null
  const label = u.phase === 'downloading' ? t('업데이트 받는 중 {0}%', u.progress ?? 0) : u.phase === 'installing' ? t('다시 시작하는 중') : u.phase === 'ready' ? t('다시 시작해 업데이트') : t('{0} 버전으로 업데이트', u.next)
  return <button type="button" className="primary update" disabled={disabled || u.phase === 'downloading' || u.phase === 'installing'} data-tip={`${label}\n${u.manual ? t('내려받는 페이지를 엽니다') : t('새 버전을 받아 설치하고 다시 켭니다. 쓰던 글은 저장됩니다')}`} onClick={onRun}>{label}</button>
}

export function OpenDialog({ connected, first, current, onOpen, onClose }: { connected: boolean; first: 'local' | 'blog'; current: string; onOpen: (load: () => Promise<PostView>) => Promise<void>; onClose: () => void }) {
  const [tab, setTab] = useState(first)
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [local, setLocal] = useState<Summary[]>()
  const [remote, setRemote] = useState<RemoteSummary[]>()
  const [next, setNext] = useState(0)
  const [asking, setAsking] = useState('')
  useEffect(() => { window.gw.posts().then(setLocal, (e: unknown) => setError(errorText(e))) }, [])
  useEffect(() => {
    if (tab !== 'blog' || !connected) return
    let live = true
    setRemote(undefined)
    setError('')
    const id = setTimeout(() => window.gw.remotePosts(search, 1).then((r) => { if (live) { setRemote(r.posts); setNext(r.more ? 2 : 0) } }, (e: unknown) => { if (live) { setError(errorText(e)); setRemote([]) } }), search ? 300 : 0)
    return () => { live = false; clearTimeout(id) }
  }, [tab, search, connected])
  const open = (load: () => Promise<PostView>) => {
    setBusy(true)
    onOpen(load).then(onClose, (e: unknown) => { setError(errorText(e)); setBusy(false) })
  }
  const mine = local?.filter((p) => p.title.toLowerCase().includes(search.trim().toLowerCase()))
  return (
    <Dialog title={t('글 열기')} wide onClose={onClose}>
      <div className="bar">
        <div className="seg" role="group" aria-label={t('글이 있는 곳')}><button type="button" data-tip={t('내 컴퓨터\n이 컴퓨터에 저장한 글을 봅니다')} aria-pressed={tab === 'local'} onClick={() => setTab('local')}>{t('내 컴퓨터')}</button><button type="button" data-tip={t('블로그\n블로그에 있는 초안과 발행한 글을 봅니다')} aria-pressed={tab === 'blog'} onClick={() => setTab('blog')}>{t('블로그')}</button></div>
        <input type="search" data-tip={t('제목으로 찾기\n제목의 일부만 넣어도 됩니다')} aria-label={t('제목으로 찾기')} placeholder={t('제목으로 찾기')} value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="posts" aria-busy={busy}>
        {tab === 'local' ? mine?.map((p) => (
          <li key={p.id}>
            <button type="button" className="go" disabled={busy} data-tip={t('{0}\n이 글을 엽니다. 지금 쓰던 글은 저장됩니다', p.title || t('제목 없음'))} onClick={() => open(() => window.gw.openPost(p.id))}><b>{p.title || t('제목 없음')}</b><small>{t(STATUS[p.status])}{p.status !== 'local' && p.dirty ? t(' · 보내지 않은 수정 있음') : ''} · {when(p.savedAt)}</small></button>
            {p.id !== current && (asking === p.id
              ? <button type="button" className="danger" data-tip={t('휴지통으로 옮기기\n이 컴퓨터의 글만 옮깁니다. 블로그의 글은 그대로 있습니다')} onClick={() => window.gw.trashPost(p.id).then(() => setLocal((l) => l?.filter((x) => x.id !== p.id)), (e: unknown) => setError(errorText(e)))}>{t('휴지통으로 옮기기')}</button>
              : <button type="button" className="plain square" data-tip={t('지우기\n한 번 더 눌러야 휴지통으로 옮깁니다')} aria-label={t('{0} 지우기', p.title || t('제목 없음'))} onClick={() => setAsking(p.id)}><Icon name="remove" /></button>)}
          </li>
        )) : remote?.map((p) => <li key={p.id}><button type="button" className="go" disabled={busy} data-tip={t('{0}\n블로그에서 가져와 엽니다. 지금 쓰던 글은 저장됩니다', p.title)} onClick={() => open(() => window.gw.openRemote(p.id))}><b>{p.title}</b><small>{t(STATUS[p.status])} · {when(p.updatedAt)}{p.tags.length ? ` · ${p.tags.join(', ')}` : ''}{p.localId ? t(' · 내 컴퓨터에 있음') : ''}</small></button></li>)}
        {tab === 'blog' && next > 0 && <li><button type="button" className="go more" data-tip={t('더 보기\n더 오래된 글을 가져옵니다')} onClick={() => window.gw.remotePosts(search, next).then((r) => { setRemote((l) => [...(l ?? []), ...r.posts]); setNext(r.more ? next + 1 : 0) }, (e: unknown) => setError(errorText(e)))}>{t('더 보기')}</button></li>}
      </ul>
      {tab === 'blog' && !connected ? <p className="none">{t('먼저 블로그를 연결하세요.')}</p> : (tab === 'local' ? mine : remote) === undefined ? <p className="none">{t('불러오는 중…')}</p> : (tab === 'local' ? mine : remote)!.length === 0 && !error && <p className="none">{search ? t('찾는 글이 없습니다.') : t('글이 없습니다.')}</p>}
    </Dialog>
  )
}

export function OptionsDialog({ state, update: u, sending, onUpdate, onSet, onConnect, onAi, onFolder, onClose }: { state: State; update: UpdateView; sending: boolean; onUpdate: () => void; onSet: (s: Partial<Settings>) => void; onConnect: () => void; onAi: () => void; onFolder: () => void; onClose: () => void }) {
  const s = state.settings
  return (
    <Dialog title={t('옵션')} onClose={onClose}>
      <LanguageField value={s.language} onSet={onSet} />
      <label data-tip={t('화면\n밝은 화면과 어두운 화면 중에서 고릅니다')}>{t('화면')}<select value={s.mode} onChange={(e) => onSet({ mode: e.target.value as Settings['mode'] })}><option value="system">{t('컴퓨터 설정에 맞춤')}</option><option value="light">{t('밝게')}</option><option value="dark">{t('어둡게')}</option></select></label>
      <div className="now"><b>{t('블로그')}</b><span className="sub">{state.blog ? `${state.blog.title} · ${state.blog.url}` : t('연결하지 않음')}</span><button type="button" data-tip={t('블로그 연결\n블로그 주소와 API 키를 넣거나 바꿉니다')} onClick={onConnect}>{t('블로그 연결')}</button></div>
      <div className="now"><b>AI</b><span className="sub">{!s.ai ? t('꺼짐') : aiOn(state) ? `${t(AIS[s.aiProvider].name)} · ${modelName(modelOf(s))}` : t('연결하지 않음')}</span><button type="button" data-tip={t('AI 설정\n쓸 AI와 모델, 말투를 바꿉니다')} onClick={onAi}>{t('AI 설정')}</button></div>
      <div className="now"><b>{t('글 폴더')}</b><span className="sub">{state.folder}</span><button type="button" data-tip={t('폴더 열기\n글이 저장되는 폴더를 엽니다')} onClick={onFolder}>{t('폴더 열기')}</button></div>
      <div className="now"><b>{t('버전 {0}', u.current)}</b><span className="sub" role="status">{u.error ?? (u.phase === 'latest' ? t('최신 버전입니다') : u.phase === 'checking' ? t('확인하는 중…') : u.next ? t('{0} 버전이 나왔습니다', u.next) : '')}</span>{['idle', 'latest', 'checking'].includes(u.phase) ? <button type="button" disabled={u.phase === 'checking'} data-tip={t('업데이트 확인\nGitHub에 새 버전이 있는지 확인합니다')} onClick={() => void window.gw.checkUpdate()}>{t('업데이트 확인')}</button> : <UpdateButton update={u} disabled={sending} onRun={onUpdate} />}</div>
      <label className="check" data-tip={t('새 버전 자동 확인\n앱을 켤 때와 6시간마다 GitHub의 최신 릴리스를 확인합니다')}><input type="checkbox" checked={s.autoUpdate} onChange={(e) => onSet({ autoUpdate: e.target.checked })} />{t('새 버전 자동 확인')}</label>
      <footer><button type="button" className="primary" data-tip={t('닫기\n바꾼 설정은 이미 저장됐습니다')} onClick={onClose}>{t('닫기')}</button></footer>
    </Dialog>
  )
}

export function AboutDialog({ version, onClose }: { version: string; onClose: () => void }) {
  const [list, setList] = useState<License[]>([])
  useEffect(() => { window.gw.licenses().then(setList, () => {}) }, [])
  return (
    <Dialog title={t('앱 정보')} wide onClose={onClose}>
      <p><b>g-writer {version}</b><br />{t('MIT 라이선스. Ghost Foundation, Microsoft와 관계없는 프로젝트입니다.')}</p>
      <h3>{t('사용한 오픈소스')}</h3>
      <div className="licenses">{list.map((l) => <details key={l.name}><summary data-tip={t('{0}\n누르면 라이선스 전문이 펼쳐집니다', l.name)}>{l.name} {l.version} · {l.license}</summary><pre>{l.text}</pre></details>)}</div>
    </Dialog>
  )
}

export function PublishDialog({ content, blog, live, onGo, onClose }: { content: Content; blog: string; live: boolean; onGo: () => void; onClose: () => void }) {
  return (
    <Dialog title={live ? t('발행된 글을 수정할까요?') : t('글을 발행할까요?')} onClose={onClose}>
      <dl><dt>{t('제목')}</dt><dd>{content.title}</dd><dt>{t('태그')}</dt><dd>{content.tags.map((t) => t.name).join(', ') || t('없음')}</dd><dt>{t('공개 대상')}</dt><dd>{visibilityText(content.visibility)}</dd><dt>{t('블로그')}</dt><dd>{blog}</dd></dl>
      <p className="sub">{live ? t('블로그의 글이 바로 바뀝니다.') : t('블로그에 바로 공개됩니다. 뉴스레터는 보내지 않습니다.')}</p>
      <footer><button type="button" data-tip={t('취소\n바꾸지 않고 닫습니다')} onClick={onClose}>{t('취소')}</button><button type="button" className="primary" data-focus data-tip={live ? t('수정 발행\n블로그의 글을 지금 내용으로 바꿉니다') : t('발행\n블로그에 바로 공개합니다')} onClick={onGo}>{live ? t('수정 발행') : t('발행')}</button></footer>
    </Dialog>
  )
}

/** 웹에서 먼저 고쳤거나 지운 글 */
export function ConflictDialog({ title, result, mode, onPull, onSend, onClose }: { title: string; result: Exclude<SendResult, { kind: 'sent' }>; mode: SendMode; onPull: () => Promise<void>; onSend: (mode: SendMode, r: Resolve) => void; onClose: () => void }) {
  // 가져오는 동안에는 창을 닫지 않아, 그사이 친 글자가 사라지는 일이 없다
  const [busy, setBusy] = useState(false)
  if (result.kind === 'gone') return (
    <Dialog title={t('블로그에 이 글이 없습니다')} onClose={onClose}>
      <p><b>{title || t('제목 없음')}</b></p>
      <p>{t('웹에서 지운 글입니다. 내 컴퓨터의 글은 그대로 있습니다.')}</p>
      <footer><button type="button" data-tip={t('취소\n바꾸지 않고 닫습니다')} onClick={onClose}>{t('취소')}</button><button type="button" className="primary" data-tip={t('새 초안으로 보내기\n블로그에 새 초안을 만듭니다')} onClick={() => onSend('draft', 'new')}>{t('새 초안으로 보내기')}</button></footer>
    </Dialog>
  )
  const live = result.status === 'published' || result.status === 'sent'
  return (
    <Dialog title={t('웹에서 먼저 고친 글입니다')} onClose={() => { if (!busy) onClose() }}>
      <p><b>{title || t('제목 없음')}</b></p>
      <p>{t('블로그의 글이 {0}에 바뀌었습니다. 아직 아무것도 보내지 않았습니다.', when(result.updatedAt))}</p>
      <div className="choices">
        <button type="button" data-tip={t('블로그 글 가져오기\n지금 글은 글 폴더에 따로 남깁니다')} disabled={busy} onClick={() => { setBusy(true); void onPull() }}><b>{t('블로그 글 가져오기')}</b><small>{t('지금 글은 글 폴더에 따로 남깁니다')}</small></button>
        <button type="button" data-tip={t('내 글을 새 초안으로 보내기\n블로그의 글은 그대로 둡니다')} disabled={busy} onClick={() => onSend('draft', 'new')}><b>{t('내 글을 새 초안으로 보내기')}</b><small>{t('블로그의 글은 그대로 둡니다')}</small></button>
        {(mode === 'publish' || !live) && <button type="button" className="danger" data-tip={t('덮어쓰기\n웹에서 고친 내용이 사라집니다')} disabled={busy} onClick={() => onSend(mode, 'overwrite')}><b>{t('덮어쓰기')}</b><small>{t('웹에서 고친 내용이 사라집니다')}</small></button>}
      </div>
      <footer><button type="button" data-tip={t('취소\n바꾸지 않고 닫습니다')} disabled={busy} onClick={onClose}>{t('취소')}</button></footer>
    </Dialog>
  )
}
