import { useEffect, useState, type FormEvent } from 'react'
import type { Content, License, PostView, RemoteSummary, Resolve, SendMode, SendResult, Settings, State, Summary } from '../shared/api.ts'
import { t } from '../shared/i18n.ts'
import { Icon } from './icons.tsx'
import { visibilityText } from './Panel.tsx'
import { Dialog, errorText, STATUS, when } from './ui.tsx'

/** 어느 언어에서나 그대로 보이는 이름 */
const KOREAN = '\ud55c\uad6d\uc5b4'

export function ConnectDialog({ state, onState, onClose }: { state: State; onState: (s: State) => void; onClose: () => void }) {
  const [url, setUrl] = useState(state.blog?.url ?? '')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      onState(await window.gw.connect(url, key))
      onClose()
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }
  return (
    <Dialog title={t('블로그 연결')} onClose={onClose}>
      {state.blog && <p className="now"><b>{state.blog.title}</b><span className="sub">{state.blog.url} · Ghost {state.blog.version}</span><button type="button" onClick={() => void window.gw.disconnect().then(onState)}>{t('연결 끊기')}</button></p>}
      <form onSubmit={(e) => void submit(e)}>
        <label>{t('블로그 주소')}<input data-focus required value={url} placeholder="https://blog.example.com" onChange={(e) => setUrl(e.target.value)} /></label>
        <label>{t('Admin API 키')}<input required type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /></label>
        <details><summary>{t('키를 만드는 방법')}</summary><ol><li>{t('Ghost 관리자에서 Settings → Integrations를 엽니다.')}</li><li>{t('Add custom integration을 누르고 이름을 g-writer로 적습니다.')}</li><li>{t('Admin API key를 복사해 위에 붙여 넣습니다.')}</li></ol></details>
        <p className="sub">{t('이 키로는 글뿐 아니라 회원 정보도 볼 수 있습니다. 이 컴퓨터의 보안 저장소로 암호화해 저장합니다.')}</p>
        {/^\s*http:/i.test(url) && <p className="warn">{t('HTTPS가 아니면 같은 네트워크의 다른 사람이 키를 볼 수 있습니다.')}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <footer><button type="button" onClick={onClose}>{t('취소')}</button><button className="primary" disabled={busy}>{busy ? t('확인하는 중…') : t('연결')}</button></footer>
      </form>
    </Dialog>
  )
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
        <div className="seg" role="group" aria-label={t('글이 있는 곳')}><button type="button" aria-pressed={tab === 'local'} onClick={() => setTab('local')}>{t('내 컴퓨터')}</button><button type="button" aria-pressed={tab === 'blog'} onClick={() => setTab('blog')}>{t('블로그')}</button></div>
        <input type="search" aria-label={t('제목으로 찾기')} placeholder={t('제목으로 찾기')} value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="posts" aria-busy={busy}>
        {tab === 'local' ? mine?.map((p) => (
          <li key={p.id}>
            <button type="button" className="go" disabled={busy} onClick={() => open(() => window.gw.openPost(p.id))}><b>{p.title || t('제목 없음')}</b><small>{t(STATUS[p.status])}{p.status !== 'local' && p.dirty ? t(' · 보내지 않은 수정 있음') : ''} · {when(p.savedAt)}</small></button>
            {p.id !== current && (asking === p.id
              ? <button type="button" className="danger" onClick={() => window.gw.trashPost(p.id).then(() => setLocal((l) => l?.filter((x) => x.id !== p.id)), (e: unknown) => setError(errorText(e)))}>{t('휴지통으로 옮기기')}</button>
              : <button type="button" className="plain square" aria-label={t('{0} 지우기', p.title || t('제목 없음'))} onClick={() => setAsking(p.id)}><Icon name="remove" /></button>)}
          </li>
        )) : remote?.map((p) => <li key={p.id}><button type="button" className="go" disabled={busy} onClick={() => open(() => window.gw.openRemote(p.id))}><b>{p.title}</b><small>{t(STATUS[p.status])} · {when(p.updatedAt)}{p.tags.length ? ` · ${p.tags.join(', ')}` : ''}{p.localId ? t(' · 내 컴퓨터에 있음') : ''}</small></button></li>)}
        {tab === 'blog' && next > 0 && <li><button type="button" className="go more" onClick={() => window.gw.remotePosts(search, next).then((r) => { setRemote((l) => [...(l ?? []), ...r.posts]); setNext(r.more ? next + 1 : 0) }, (e: unknown) => setError(errorText(e)))}>{t('더 보기')}</button></li>}
      </ul>
      {tab === 'blog' && !connected ? <p className="none">{t('먼저 블로그를 연결하세요.')}</p> : (tab === 'local' ? mine : remote) === undefined ? <p className="none">{t('불러오는 중…')}</p> : (tab === 'local' ? mine : remote)!.length === 0 && !error && <p className="none">{search ? t('찾는 글이 없습니다.') : t('글이 없습니다.')}</p>}
    </Dialog>
  )
}

export function OptionsDialog({ state, onSet, onConnect, onFolder, onClose }: { state: State; onSet: (s: Partial<Settings>) => void; onConnect: () => void; onFolder: () => void; onClose: () => void }) {
  const s = state.settings
  return (
    <Dialog title={t('옵션')} onClose={onClose}>
      <label>{t('언어')}<select value={s.language} onChange={(e) => onSet({ language: e.target.value as Settings['language'] })}><option value="auto">{t('컴퓨터 언어에 맞춤')}</option><option value="ko" lang="ko">{KOREAN}</option><option value="en" lang="en">English</option></select></label>
      <label>{t('화면')}<select value={s.mode} onChange={(e) => onSet({ mode: e.target.value as Settings['mode'] })}><option value="system">{t('컴퓨터 설정에 맞춤')}</option><option value="light">{t('밝게')}</option><option value="dark">{t('어둡게')}</option></select></label>
      <div className="now"><b>{t('블로그')}</b><span className="sub">{state.blog ? `${state.blog.title} · ${state.blog.url}` : t('연결하지 않음')}</span><button type="button" onClick={onConnect}>{t('블로그 연결')}</button></div>
      <div className="now"><b>{t('글 폴더')}</b><span className="sub">{state.folder}</span><button type="button" onClick={onFolder}>{t('폴더 열기')}</button></div>
      <footer><button type="button" className="primary" onClick={onClose}>{t('닫기')}</button></footer>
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
      <div className="licenses">{list.map((l) => <details key={l.name}><summary>{l.name} {l.version} · {l.license}</summary><pre>{l.text}</pre></details>)}</div>
    </Dialog>
  )
}

export function PublishDialog({ content, blog, live, onGo, onClose }: { content: Content; blog: string; live: boolean; onGo: () => void; onClose: () => void }) {
  return (
    <Dialog title={live ? t('발행된 글을 수정할까요?') : t('글을 발행할까요?')} onClose={onClose}>
      <dl><dt>{t('제목')}</dt><dd>{content.title}</dd><dt>{t('태그')}</dt><dd>{content.tags.map((t) => t.name).join(', ') || t('없음')}</dd><dt>{t('공개 대상')}</dt><dd>{visibilityText(content.visibility)}</dd><dt>{t('블로그')}</dt><dd>{blog}</dd></dl>
      <p className="sub">{live ? t('블로그의 글이 바로 바뀝니다.') : t('블로그에 바로 공개됩니다. 뉴스레터는 보내지 않습니다.')}</p>
      <footer><button type="button" onClick={onClose}>{t('취소')}</button><button type="button" className="primary" data-focus onClick={onGo}>{live ? t('수정 발행') : t('발행')}</button></footer>
    </Dialog>
  )
}

/** 웹에서 먼저 고쳤거나 지운 글 */
export function ConflictDialog({ result, mode, onPull, onSend, onClose }: { result: Exclude<SendResult, { kind: 'sent' }>; mode: SendMode; onPull: () => void; onSend: (mode: SendMode, r: Resolve) => void; onClose: () => void }) {
  if (result.kind === 'gone') return (
    <Dialog title={t('블로그에 이 글이 없습니다')} onClose={onClose}>
      <p>{t('웹에서 지운 글입니다. 내 컴퓨터의 글은 그대로 있습니다.')}</p>
      <footer><button type="button" onClick={onClose}>{t('취소')}</button><button type="button" className="primary" onClick={() => onSend('draft', 'new')}>{t('새 초안으로 보내기')}</button></footer>
    </Dialog>
  )
  const live = result.status === 'published' || result.status === 'sent'
  return (
    <Dialog title={t('웹에서 먼저 고친 글입니다')} onClose={onClose}>
      <p>{t('블로그의 글이 {0}에 바뀌었습니다. 아직 아무것도 보내지 않았습니다.', when(result.updatedAt))}</p>
      <div className="choices">
        <button type="button" onClick={onPull}><b>{t('블로그 글 가져오기')}</b><small>{t('지금 글은 글 폴더에 따로 남깁니다')}</small></button>
        <button type="button" onClick={() => onSend('draft', 'new')}><b>{t('내 글을 새 초안으로 보내기')}</b><small>{t('블로그의 글은 그대로 둡니다')}</small></button>
        {(mode === 'publish' || !live) && <button type="button" className="danger" onClick={() => onSend(mode, 'overwrite')}><b>{t('덮어쓰기')}</b><small>{t('웹에서 고친 내용이 사라집니다')}</small></button>}
      </div>
      <footer><button type="button" onClick={onClose}>{t('취소')}</button></footer>
    </Dialog>
  )
}
