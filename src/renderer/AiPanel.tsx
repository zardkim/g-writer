// 오른쪽 창의 AI 대화. 글은 단추를 눌렀을 때만 바뀐다
import { memo, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { exposed, MODELS, modelName, modelOf, modelsOf, PROVIDERS, type AiErrorKind, type AiProblem, type Answer, type ChatView, type ModelInfo, type Provider, type Scope, type Suggestion } from '../shared/ai.ts'
import type { Content, Settings, State, Tag } from '../shared/api.ts'
import { m, t } from '../shared/i18n.ts'
import { draftOpen, fromMarkdown, postMarkdown, splitDraft, type SNode } from '../shared/markdown.ts'
import { Icon } from './icons.tsx'
import type { Picked, Ribbon } from './koenig.ts'
import { Dialog, errorText } from './ui.tsx'

const SCOPES: Record<Scope, string> = { selection: m('선택한 부분'), post: m('글 전체'), none: m('보내지 않음') }
/** 이름, 설명, 질문, 선택한 글이 있어야 하는지 */
const QUICK: [string, string, string, boolean][] = [
  [m('다듬기'), m('뜻은 그대로 두고 읽기 쉽게 고칩니다. 글을 먼저 선택하세요'), m('뜻과 말투는 그대로 두고 더 자연스럽고 읽기 쉽게 다듬어줘.'), true],
  [m('맞춤법'), m('맞춤법과 띄어쓰기를 확인합니다'), m('맞춤법, 띄어쓰기, 문장 부호의 잘못만 고치고 무엇을 고쳤는지 짧게 알려줘. 글 전체를 보냈으면 고친 글을 다시 쓰지 말고 고칠 곳만 목록으로 알려줘.'), false],
  [m('짧게'), m('중요한 내용만 남겨 줄입니다. 글을 먼저 선택하세요'), m('중요한 내용은 남기고 절반 정도로 줄여줘.'), true],
  [m('길게'), m('설명을 더해 늘립니다. 글을 먼저 선택하세요'), m('없는 사실을 지어내지 말고 설명을 더해 조금 더 길게 써줘.'), true],
  [m('번역'), m('한국어는 영어로, 다른 언어는 한국어로 옮깁니다'), m('한국어면 영어로, 다른 언어면 한국어로 번역해줘. 형식은 그대로 둬.'), false],
]
/** 이름, 만든 곳, 연결하기 전에 알릴 것 */
export const AIS: Record<Provider, { name: string; maker: string; note: string }> = {
  claude: { name: 'Claude', maker: 'Anthropic', note: m('쓴 만큼 Anthropic에 직접 냅니다. 안전 검사에서 거절된 질문은 Anthropic이 다른 Claude 모델로 다시 시도할 수 있습니다. Opus 5.6으로 보낸 내용은 30일 동안 보관됩니다.') },
  chatgpt: { name: m('ChatGPT 구독'), maker: 'OpenAI', note: m('ChatGPT Plus나 Pro 요금제의 사용량으로 답을 받습니다. 사용 한도는 ChatGPT와 함께 씁니다. g-writer는 ChatGPT에서 나눈 대화를 볼 수 없습니다.') },
  openai: { name: 'ChatGPT API', maker: 'OpenAI', note: m('쓴 만큼 OpenAI에 직접 냅니다. ChatGPT 구독과는 따로 냅니다. OpenAI는 API로 받은 내용을 학습에 쓰지 않으며, 악용을 막으려고 최대 30일 동안 보관할 수 있습니다.') },
  gemini: { name: 'Gemini', maker: 'Google', note: m('무료로 쓸 수 있지만, 무료로 쓰면 Google이 보낸 내용을 제품을 개선하는 데 씁니다. 결제를 켜면 쓴 만큼 내고, 보낸 내용은 제품 개선에 쓰이지 않습니다.') },
  local: { name: m('로컬 AI'), maker: m('로컬 AI 서버'), note: m('Ollama나 LM Studio처럼 내 컴퓨터나 집 안의 서버에서 도는 AI를 씁니다. 돈이 들지 않고, 글은 정해 준 서버 주소로만 보냅니다. 그 서버가 클라우드 모델을 쓰면 글이 밖으로 나갈 수 있습니다.') },
}
/** 연결하지 않았으면 undefined */
export const aiOn = (s: State) => (s.ais[s.settings.aiProvider]?.on ? s.settings.aiProvider : undefined)
const billing = (by: Provider) => by === 'chatgpt'
  ? <button type="button" data-tip={t('사용량 관리\nChatGPT의 사용량 설정을 브라우저로 엽니다')} onClick={() => void window.gw.openOutside('aiBilling', by)}>{t('사용량 관리')}</button>
  : <button type="button" data-tip={t('충전 페이지 열기\n{0}의 결제 화면을 브라우저로 엽니다', t(AIS[by].maker))} onClick={() => void window.gw.openOutside('aiBilling', by)}>{t('충전 페이지 열기')}</button>
const money = (usd: number) => `$${usd < 0.01 ? usd.toFixed(4) : usd.toFixed(3)}`

/** 답을 HTML로 해석하지 않고 그린다. 그림은 불러오지 않고 링크는 누를 때만 브라우저로 연다 */
function Nodes({ nodes }: { nodes: SNode[] }): ReactNode {
  return nodes.map((n, i) => {
    const kids = n.children && <Nodes nodes={n.children} />
    if (n.type === 'linebreak') return <br key={i} />
    if (typeof n.text === 'string') {
      const f = Number(n.format)
      const s = f & 16 ? <code>{n.text}</code> : n.text
      return <span key={i} style={{ ...(f & 1 ? { fontWeight: 700 } : {}), ...(f & 2 ? { fontStyle: 'italic' } : {}), ...(f & 4 ? { textDecoration: 'line-through' } : {}) }}>{s}</span>
    }
    switch (n.type) {
      case 'link': return <button key={i} type="button" className="link" data-tip={t('{0}\n누르면 브라우저로 엽니다', String(n.url))} onClick={() => void window.gw.openLink(String(n.url))}>{kids}</button>
      case 'extended-heading': return <h4 key={i}>{kids}</h4>
      case 'extended-quote': return <blockquote key={i}>{kids}</blockquote>
      case 'list': return n.listType === 'number' ? <ol key={i} start={Number(n.start)}>{kids}</ol> : <ul key={i}>{kids}</ul>
      case 'listitem': return <li key={i} className={n.children?.[0]?.type === 'list' ? 'nest' : ''}>{kids}</li>
      case 'codeblock': case 'markdown': return <pre key={i}>{String(n.code ?? n.markdown)}</pre>
      case 'horizontalrule': return <hr key={i} />
      default: return <p key={i}>{kids}</p>
    }
  })
}
const Markdown = memo(function Markdown({ text }: { text: string }) { return <Nodes nodes={fromMarkdown(text)} /> })

function Problem({ problem, onRetry, onSetup }: { problem: AiProblem; onRetry?: (() => void) | undefined; onSetup: () => void }) {
  const fix: Partial<Record<AiErrorKind, ReactNode>> = {
    key: <button type="button" data-tip={t('AI 설정\n쓸 AI와 모델, 말투를 바꿉니다')} onClick={onSetup}>{t('AI 설정')}</button>,
    credit: problem.by && billing(problem.by),
  }
  return <div className="trouble" role="alert"><p>{problem.text}</p><div>{fix[problem.kind]}{onRetry && <button type="button" data-tip={t('다시 시도\n같은 질문을 한 번 더 보냅니다')} onClick={onRetry}>{t('다시 시도')}</button>}</div></div>
}

export type AiPanelProps = { postId: string; hidden: boolean; content: Content; allTags: Tag[]; state: State; ribbon: Ribbon | undefined; onSave: () => Promise<void>; lexical: () => string; onChange: (c: Partial<Content>) => void; onSetup: () => void }
export function AiPanel({ postId, hidden, content, allTags, state, ribbon, onSave, lexical, onChange, onSetup }: AiPanelProps) {
  const [chat, setChat] = useState<ChatView>()
  const [text, setText] = useState('')
  const [chosen, setChosen] = useState<Scope>()
  const [pick, setPick] = useState<Picked>()
  const [problem, setProblem] = useState<AiProblem>()
  const [sending, setSending] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [suggested, setSuggested] = useState<Suggestion>()
  const [suggesting, setSuggesting] = useState(false)
  const [done, setDone] = useState('')
  /** 질문마다 그때 선택한 부분. 앱을 다시 켜거나 다른 글을 열면 없다 */
  const picks = useRef(new Map<number, Picked>())
  const [, redraw] = useState(0)
  const input = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const stick = useRef(true)

  useEffect(() => {
    let told = false
    const off = window.gw.onChat((id, c) => { if (id === postId) { told = true; setChat(c) } })
    window.gw.aiChat(postId).then((c) => { if (!told) setChat(c) }, (e: unknown) => setProblem({ kind: 'other', text: errorText(e) }))
    return off
  }, [postId])
  useEffect(() => {
    if (!ribbon || hidden) return
    let id: ReturnType<typeof setTimeout> | undefined
    const read = () => { id ??= setTimeout(() => { id = undefined; setPick(ribbon.picked()); redraw((n) => n + 1) }, 150) }
    read()
    const off = ribbon.onChange(read)
    return () => { off(); clearTimeout(id) }
  }, [ribbon, hidden])
  useEffect(() => { if (!hidden) input.current?.focus() }, [hidden])
  useEffect(() => { if (stick.current) log.current?.scrollTo(0, log.current.scrollHeight) }, [chat, suggested, suggesting, problem, hidden])
  useEffect(() => { if (!done) return; const id = setTimeout(() => setDone(''), 2500); return () => clearTimeout(id) }, [done])

  const busy = sending || chat?.live !== undefined
  const scope: Scope = chosen === 'selection' && !pick ? 'post' : chosen ?? (pick ? 'selection' : 'post')
  const turns = chat?.turns ?? []
  const send = async (words: string, use: Scope = scope, retry = false, typed = false) => {
    if (busy || (!words.trim() && !retry)) return
    setSending(true)
    setProblem(undefined)
    setClearing(false)
    stick.current = true
    const p = use === 'selection' ? ribbon?.picked() : undefined
    const at = turns.length
    try {
      await onSave() // 새 글도 먼저 저장해야 대화가 글과 함께 남는다
      if (!retry) {
        if (p) picks.current.set(at, p)
        else picks.current.delete(at)
        if (typed) setText('')
      }
      await window.gw.aiSend(postId, { text: words.trim(), scope: use, material: use === 'selection' ? p?.markdown ?? '' : use === 'post' ? postMarkdown(lexical()) : '', title: content.title, ...(retry ? { retry } : {}) })
      setChosen(undefined)
    } catch (e) {
      setProblem({ kind: 'other', text: errorText(e) })
      if (typed) setText((now) => now || words)
    } finally {
      setSending(false)
    }
  }
  const suggest = async () => {
    setSuggesting(true)
    setProblem(undefined)
    stick.current = true
    try {
      await onSave() // 방금 친 글까지 보낸다
      const r = await window.gw.aiSuggest(content.title, postMarkdown(lexical()), allTags.map((x) => x.name))
      if ('error' in r) setProblem(r.error)
      else setSuggested(r)
    } catch (e) {
      setProblem({ kind: 'other', text: errorText(e) })
    } finally {
      setSuggesting(false)
    }
  }
  const submit = (e: FormEvent) => { e.preventDefault(); void send(text, scope, false, true) }
  const copy = (s: string) => void window.gw.copyText(s).then(() => setDone(t('복사했습니다')), (e: unknown) => setProblem({ kind: 'other', text: errorText(e) }))
  const put = (s: string, p: Picked | undefined, over: boolean) => {
    if (!ribbon) return
    if (!over) ribbon.below(fromMarkdown(s), p)
    else if (!ribbon.replace(p!, fromMarkdown(s))) return setProblem({ kind: 'other', text: t('질문한 뒤에 그 부분이 바뀌어 바꿀 수 없습니다. 아래에 넣기를 쓰세요') })
    setDone(over ? t('선택한 글을 바꿨습니다. 실행 취소로 되돌릴 수 있습니다') : t('글에 넣었습니다. 실행 취소로 되돌릴 수 있습니다'))
  }
  const uses = (s: string, p: Picked | undefined, over: boolean) => <div className="uses">
    {over && p && ribbon?.fits(p, fromMarkdown(s)) && <button type="button" data-tip={t('선택한 글 바꾸기\n질문할 때 선택한 부분을 이 글로 바꿉니다. 실행 취소로 되돌릴 수 있습니다')} onClick={() => put(s, p, true)}>{t('선택한 글 바꾸기')}</button>}
    <button type="button" disabled={!ribbon} data-tip={t('아래에 넣기\n선택했던 부분이나 커서가 있는 문단의 아래에 넣습니다')} onClick={() => put(s, p, false)}>{t('아래에 넣기')}</button>
    <button type="button" data-tip={t('복사\n이 글을 복사합니다')} onClick={() => copy(s)}>{t('복사')}</button>
  </div>
  /** 잘린 초안을 잇는 답인지. 잇는 답은 여는 표시 없이 온다 */
  const opened = (i: number): boolean => { const b = turns[i - 2]; return b?.role === 'assistant' && b.end === 'cut' && turns[i - 1]?.role === 'user' && draftOpen(b.text, opened(i - 2)) }
  const show = (a: Pick<Answer, 'text'> & Partial<Answer>, i: number, last: boolean) => {
    const open = opened(i)
    const parts = splitDraft(a.text, open)
    const p = picks.current.get(i - 1)
    // 잘리거나 멈춘 초안으로 원래 글을 덮어쓰지 않게 한다
    const whole = !open && a.end === 'done' && a.text.split('<draft>').length === a.text.split('</draft>').length
    const drafts = parts.filter((x) => x.draft).length
    return <div key={i} className="answer" aria-label={t('AI의 답')}>
      {parts.map((x, k) => x.draft ? <div key={k} className="draft"><Markdown text={x.text} />{a.end && uses(x.text, p, whole && drafts === 1)}</div> : <Markdown key={k} text={x.text} />)}
      {a.end && !drafts && a.text.trim() && uses(a.text.trim(), p, false)}
      {a.end === 'stopped' && <p className="sub">{t('멈췄습니다')}</p>}
      {a.end === 'refused' && <p className="sub">{t('AI가 이 질문에는 답하지 않았습니다. 다르게 물어보세요')}</p>}
      {a.end === 'cut' && <p className="sub">{t('답이 길어 여기서 잘렸습니다')} {last && <button type="button" disabled={busy} data-tip={t('이어서 쓰기\n잘린 곳부터 이어서 답을 받습니다')} onClick={() => void send(t('잘린 곳부터 이어서 써줘.'), 'none')}>{t('이어서 쓰기')}</button>}</p>}
      {a.error && <Problem problem={a.error} onSetup={onSetup} onRetry={last && !busy ? () => void send('', 'none', true) : undefined} />}
      {!!a.tokens && <small className="sub" data-tip={a.usd === undefined ? t('쓴 양\n질문과 답에 쓴 토큰입니다') : t('쓴 양\n쓴 토큰과, 앱에 넣어 둔 가격표로 계산한 예상 금액입니다. 실제 금액은 AI를 만든 곳의 결제 화면에서 확인하세요')}>{a.usd === undefined ? t('{0}토큰', a.tokens.toLocaleString()) : t('{0}토큰 · 예상 {1}', a.tokens.toLocaleString(), money(a.usd))}</small>}
    </div>
  }
  const by = aiOn(state)
  if (!by) return (
    <div className="ai" hidden={hidden}><div className="empty"><Icon name="ai" size={30} /><p>{t('AI와 대화하면서 글을 다듬고, 초안과 제목을 받을 수 있습니다.')}</p><p className="sub">{t('Claude, ChatGPT, Gemini, 로컬 AI 중에서 고릅니다. 연결하기 전에는 아무것도 보내지 않습니다.')}</p><button type="button" data-tip={t('AI 설정\n쓸 AI와 모델, 말투를 바꿉니다')} onClick={onSetup}>{t('AI 설정')}</button></div></div>
  )
  return (
    <div className="ai" hidden={hidden}>
      <div className="bar">
        <span className="sub clip">{modelName(modelOf(state.settings))}</span>
        {clearing
          ? <button type="button" className="danger" data-tip={t('기록을 지우고 새 대화\n이 글의 대화 기록을 지웁니다. 되돌릴 수 없습니다')} onClick={() => { setClearing(false); picks.current.clear(); setSuggested(undefined); setProblem(undefined); void window.gw.aiClear(postId).catch((e: unknown) => setProblem({ kind: 'other', text: errorText(e) })) }}>{t('기록을 지우고 새 대화')}</button>
          : <button type="button" className="plain" disabled={!turns.length} data-tip={t('새 대화\n한 번 더 눌러야 이 글의 대화 기록을 지우고 새로 시작합니다')} onClick={() => setClearing(true)}>{t('새 대화')}</button>}
        <button type="button" className="plain square" data-tip={t('AI 설정\n쓸 AI와 모델, 말투를 바꿉니다')} aria-label={t('AI 설정')} onClick={onSetup}><Icon name="settings" size={16} /></button>
      </div>
      <div className="log" ref={log} onScroll={(e) => { const d = e.currentTarget; stick.current = d.scrollHeight - d.scrollTop - d.clientHeight < 40 }}>
        {!turns.length && chat?.live === undefined && !suggested && <p className="sub">{t('글에 대해 묻거나, 고칠 부분을 선택하고 아래 단추를 누르세요. 답은 단추를 눌러야 글에 들어갑니다.')}</p>}
        {turns.map((u, i) => u.role === 'user' ? <div key={i} className="mine" aria-label={t('내 질문')}>{u.text}{u.scope !== 'none' && <small>{t(SCOPES[u.scope])}</small>}</div> : show(u, i, i === turns.length - 1))}
        {chat?.live !== undefined && (chat.live ? show({ text: chat.live }, turns.length, true) : <p className="sub thinking" role="status">{t('생각하는 중…')}</p>)}
        {suggesting && <p className="sub thinking" role="status">{t('글을 읽고 제목과 글 정보를 만드는 중…')}</p>}
        {suggested && <Suggest s={suggested} content={content} allTags={allTags} onChange={onChange} onClose={() => setSuggested(undefined)} />}
        {problem && <Problem problem={problem} onSetup={onSetup} />}
      </div>
      {done && <p className="done" role="status">{done}</p>}
      <div className="quick">
        <button type="button" disabled={busy} data-tip={t('초안\n주제나 메모를 적으면 본문을 써 줍니다')} onClick={() => { setText(t('다음 내용으로 블로그 글의 초안을 써줘: ')); setChosen('none'); input.current?.focus() }}>{t('초안')}</button>
        {QUICK.map(([l, d, q, need]) => <button key={l} type="button" disabled={busy || (need && !pick)} data-tip={`${t(l)}\n${t(d)}`} onClick={() => void send(t(q), pick ? 'selection' : 'post')}>{t(l)}</button>)}
        <button type="button" disabled={busy || suggesting} data-tip={t('제목·글 정보\n제목, 요약문, 태그, 검색용 제목과 설명을 제안받습니다. 글 전체를 보냅니다')} onClick={() => void suggest()}>{t('제목·글 정보')}</button>
      </div>
      <form onSubmit={submit}>
        <label data-tip={t('보낼 글\n질문과 함께 AI에 보낼 부분입니다. 사진과 파일은 보내지 않습니다')}>{t('보낼 글')}<select value={scope} onChange={(e) => setChosen(e.target.value as Scope)}>{(Object.keys(SCOPES) as Scope[]).filter((s) => s !== 'selection' || pick).map((s) => <option key={s} value={s}>{t(SCOPES[s])}</option>)}</select></label>
        {scope === 'selection' && pick && <p className="sub clip">“{pick.text.replace(/\s+/g, ' ').slice(0, 80)}”</p>}
        <div className="ask">
          <textarea ref={input} rows={3} aria-label={t('AI에 물어보기')} data-tip={t('AI에 물어보기\nEnter로 보내고 Shift+Enter로 줄을 바꿉니다')} placeholder={t('질문을 입력하세요')} value={text} maxLength={50_000} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(text, scope, false, true) } }} />
          {busy
            ? <button type="button" className="square" aria-label={t('멈추기')} data-tip={t('멈추기\n여기까지 받은 답은 남습니다')} onClick={() => void window.gw.aiStop(postId)}><Icon name="stop" size={16} /></button>
            : <button className="square go" disabled={!text.trim() || !chat} aria-label={t('보내기')} data-tip={t('보내기\n질문과 고른 글을 {0}에 보냅니다', t(AIS[by].maker))}><Icon name="send" size={16} /></button>}
        </div>
        {by === 'chatgpt' && <p className="sub">{t('ChatGPT 구독 사용 중')} <button type="button" className="link" data-tip={t('사용량 관리\nChatGPT의 사용량 설정을 브라우저로 엽니다')} onClick={() => void window.gw.openOutside('aiBilling', by)}>{t('사용량 관리')}</button></p>}
      </form>
    </div>
  )
}

function Suggest({ s, content, allTags, onChange, onClose }: { s: Suggestion; content: Content; allTags: Tag[]; onChange: (c: Partial<Content>) => void; onClose: () => void }) {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
  const row = (name: string, value: string, on: boolean, use: () => void) => value && <li key={name + value}><div><small className="sub">{name}</small>{value}</div><button type="button" disabled={on} aria-label={t('{0} 적용', name)} data-tip={t('적용\n지금 내용을 이 제안으로 바꿉니다')} onClick={use}>{on ? t('적용됨') : t('적용')}</button></li>
  const missing = s.tags.filter((n) => !content.tags.some((x) => same(x.name, n)))
  return <div className="answer suggest" role="group" aria-label={t('제목과 글 정보 제안')}>
    <ul>
      {s.titles.map((v) => row(t('제목'), v, content.title === v, () => onChange({ title: v })))}
      {row(t('요약문'), s.excerpt, content.excerpt === s.excerpt, () => onChange({ excerpt: s.excerpt }))}
      {s.tags.length > 0 && <li key="tags"><div><small className="sub">{t('태그')}</small>{s.tags.join(', ')}</div><button type="button" disabled={!missing.length} aria-label={t('{0} 적용', t('태그'))} data-tip={t('적용\n지금 태그에 더합니다')} onClick={() => onChange({ tags: [...content.tags, ...missing.map((n) => allTags.find((x) => same(x.name, n)) ?? { name: n })] })}>{missing.length ? t('적용') : t('적용됨')}</button></li>}
      {row(t('검색용 제목'), s.metaTitle, content.metaTitle === s.metaTitle, () => onChange({ metaTitle: s.metaTitle }))}
      {row(t('검색용 설명'), s.metaDescription, content.metaDescription === s.metaDescription, () => onChange({ metaDescription: s.metaDescription }))}
    </ul>
    <p className="sub">{s.usd !== undefined && t('예상 {0}', money(s.usd))} <button type="button" className="link" data-tip={t('제안 닫기\n적용한 내용은 그대로 있습니다')} onClick={onClose}>{t('제안 닫기')}</button></p>
  </div>
}

const Exposed = () => <p className="warn">{t('HTTPS가 아닌 외부 주소입니다. 보내는 글과 키를 중간에서 다른 사람이 볼 수 있습니다.')}</p>

/** AI마다의 동의와 연결, 모델, 말투, 기록 지우기 */
export function AiDialog({ state, onState, onSet, onClose }: { state: State; onState: (s: State) => void; onSet: (s: Partial<Settings>) => void; onClose: () => void }) {
  const s = state.settings
  const [by, setBy] = useState(s.aiProvider)
  const [key, setKey] = useState('')
  const [url, setUrl] = useState(state.ais.local?.url ?? 'http://localhost:11434')
  const [agree, setAgree] = useState(false)
  const [busy, setBusy] = useState(false)
  const [tone, setTone] = useState(s.aiTone)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<{ error?: string }>()
  const [models, setModels] = useState<ModelInfo[]>([])
  const run = (p: Promise<unknown>, ok?: () => void) => void p.then(() => { setError(''); ok?.() }, (e: unknown) => setError(errorText(e)))
  const link = state.ais[by]
  const { maker: made, name, note } = AIS[by]
  const maker = t(made)
  const model = modelOf(s, by)
  const asks = by === 'chatgpt' || by === 'local' // 모델의 목록을 서버에 묻는다
  useEffect(() => { void window.gw.state().then(onState, () => {}) }, []) // 그사이 ChatGPT 로그인이 끝났을 수 있다
  useEffect(() => {
    if (!link?.on || !asks) return
    let old = false
    window.gw.aiModels(by).then((l) => {
      if (old) return
      setModels(l)
      if (l.length && !l.some((x) => x.id === model)) onSet({ aiModels: { [by]: l[0]!.id } })
    }, (e: unknown) => { if (!old) setError(errorText(e)) })
    return () => { old = true }
  }, [by, link?.on])
  const choose = (p: Provider) => {
    setBy(p)
    setKey('')
    setAgree(false)
    setError('')
    setModels([])
    if (state.ais[p]?.on) onSet({ aiProvider: p })
  }
  const connect = async (fresh = false) => {
    if (busy || !agree) return
    setBusy(true)
    try {
      onState(await window.gw.aiConnect(by, { key, url, fresh }))
      setKey('')
      setAgree(false)
      setResult({})
    } catch (e) {
      setResult({ error: errorText(e) })
      void window.gw.state().then(onState, () => {}) // 로그인은 됐는데 그 뒤에 실패했을 수 있다
    } finally {
      setBusy(false)
    }
  }
  const leave = () => run(window.gw.aiDisconnect(by).then((r) => { onState(r.state); if (!r.told) throw new Error(t('이 컴퓨터에서는 로그아웃했지만 OpenAI에 알리지 못했습니다. ChatGPT의 설정에서 g-writer의 연결을 끊으세요')) }))
  const saveTone = () => { if (tone !== s.aiTone) onSet({ aiTone: tone }) }
  const close = () => { saveTone(); if (busy) void window.gw.aiCancel(); onClose() }
  const list = (() => { const l = asks ? models : modelsOf(by); return l.some((x) => x.id === model) || !model ? l : [{ id: model, name: modelName(model) }, ...l] })()
  const cost = (id: string) => (!asks && MODELS[id] ? ` ($${MODELS[id].input} / $${MODELS[id].output})` : '')
  const page = (label: string, tip: string, what: 'aiKeys' | 'aiPolicy') => <button type="button" className="link" data-tip={tip} onClick={() => run(window.gw.openOutside(what, by))}>{label}</button>
  const keys = () => page(t('키 만드는 페이지 열기'), t('키 만드는 페이지 열기\n{0}의 페이지를 브라우저로 엽니다', maker), 'aiKeys')
  return <>
    <Dialog title={t('AI 설정')} className="ai-setup" onClose={close}>
      <label className="check" data-tip={t('AI 사용\n끄면 AI 단추와 탭이 사라지고 아무것도 보내지 않습니다')}><input type="checkbox" checked={s.ai} onChange={(e) => onSet({ ai: e.target.checked })} />{t('AI 사용')}</label>
      <label data-tip={t('쓸 AI\n여러 AI를 연결해 두고 바꿔 가며 쓸 수 있습니다. 대화는 이어집니다')}>{t('쓸 AI')}<select value={by} disabled={busy} onChange={(e) => choose(e.target.value as Provider)}>{PROVIDERS.map((p) => <option key={p} value={p}>{t(AIS[p].name)}{state.ais[p]?.on ? ` (${t('연결됨')})` : ''}</option>)}</select></label>
      {link?.on ? <>
        <p className="now"><b>{t(name)}</b><span className="sub">{t('연결됨')}{link.account ? ` · ${link.account}` : link.url ? ` · ${link.url}` : ''}</span><button type="button" data-tip={by === 'chatgpt' ? t('로그아웃\n이 컴퓨터에 저장한 로그인을 지웁니다. 대화 기록은 그대로 있습니다') : t('연결 끊기\n저장한 키와 주소를 지웁니다. 대화 기록은 그대로 있습니다')} onClick={leave}>{by === 'chatgpt' ? t('로그아웃') : t('연결 끊기')}</button></p>
        <label data-tip={t('모델\n답을 쓰는 AI입니다. 괄호 안은 100만 토큰을 보낼 때와 받을 때의 가격입니다')}>{t('모델')}<select value={model} onChange={(e) => onSet({ aiModels: { [by]: e.target.value } })}>{list.map((x) => <option key={x.id} value={x.id}>{x.name + cost(x.id)}</option>)}</select></label>
        <p className="sub">{t(note)}</p>
        {link.url && exposed(link.url) && <Exposed />}
        {by === 'local' && <p className="sub">{t('긴 글의 앞부분을 잊으면 Ollama나 LM Studio에서 컨텍스트 길이를 늘리세요. 작은 모델은 글 정보 제안이나 한국어가 서툴 수 있습니다.')}</p>}
        <label data-tip={t('말투\nAI가 늘 지킬 내용을 적습니다. 다음 질문부터 쓰입니다')}>{t('말투')}<textarea rows={3} maxLength={2000} value={tone} placeholder={t('예: 존댓말로, 짧은 문장으로')} onChange={(e) => setTone(e.target.value)} onBlur={saveTone} /></label>
        <div className="now"><b>{t('대화 기록')}</b><span className="sub">{t('글 폴더에만 저장합니다. 블로그로 보내지 않습니다')}</span>{asking
          ? <button type="button" className="danger" data-tip={t('모두 지우기\n모든 글의 대화 기록을 지웁니다. 되돌릴 수 없습니다')} onClick={() => run(window.gw.aiForget(), () => setAsking(false))}>{t('모두 지우기')}</button>
          : <button type="button" data-tip={t('기록 지우기\n한 번 더 눌러야 모든 글의 대화 기록을 지웁니다')} onClick={() => setAsking(true)}>{t('기록 지우기')}</button>}</div>
        {error && <p className="error" role="alert">{error}</p>}
        <footer><button type="button" className="primary" data-tip={t('닫기\n바꾼 설정은 이미 저장됐습니다')} onClick={close}>{t('닫기')}</button></footer>
      </> : <form onSubmit={(e) => { e.preventDefault(); void connect() }}>
        <div className="terms">
          <p>{t(note)}</p>
          <p><b>{t('{0}에 보내는 것', maker)}</b><br />{t('질문, 이 글에서 나눈 대화, 말투 설정, 고른 글의 제목과 글자(링크 주소와 사진 설명 포함). 글 정보를 제안받을 때는 글 전체와 블로그의 태그 이름')}</p>
          <p><b>{t('보내지 않는 것')}</b><br />{t('블로그의 API 키, 회원 정보, 사진과 파일, 다른 글')} {by !== 'local' && page(t('정책 보기'), t('정책 보기\n보낸 내용을 다루는 {0}의 정책을 브라우저로 엽니다', maker), 'aiPolicy')}</p>
        </div>
        {by === 'claude' && <p>{t('Claude Console에서 Create key를 누르고, Scope는 워크스페이스 하나로 고릅니다. 충전이 필요합니다. Max, Ultra, Team 구독에는 매달 API 크레딧이 들어 있어, claude.ai의 Settings → Billing에서 연결하면 먼저 쓸 수 있습니다.')} {keys()}</p>}
        {by === 'openai' && <p>{t('OpenAI Platform에서 Create new secret key를 누릅니다. 충전이 필요합니다.')} {keys()}</p>}
        {by === 'gemini' && <p>{t('Google AI Studio에서 API 키 만들기를 누릅니다.')} {keys()}</p>}
        {by === 'local' && <p>{t('Ollama나 LM Studio를 설치해 모델을 받고 서버를 켭니다. LM Studio의 주소는 보통 http://localhost:1234 입니다.')} {page(t('Ollama 받기'), t('Ollama 받기\n내려받는 페이지를 브라우저로 엽니다'), 'aiKeys')}</p>}
        {by === 'chatgpt' && <p>{t('단추를 누르면 브라우저에서 ChatGPT에 로그인합니다. g-writer가 ChatGPT 요금제를 쓰도록 허용하세요. 비밀번호는 g-writer에 오지 않습니다.')}</p>}
        {by === 'local' && <label data-tip={t('서버 주소\n이 주소로만 글을 보냅니다')}>{t('서버 주소')}<input data-focus required value={url} spellCheck={false} onChange={(e) => setUrl(e.target.value)} /></label>}
        {by === 'local' && exposed(url) && <Exposed />}
        {by !== 'chatgpt' && <label data-tip={by === 'local' ? t('API 키\n서버에 키를 정해 두었을 때만 넣습니다') : t('API 키\n복사한 키를 붙여 넣습니다. 이 컴퓨터의 보안 저장소로 암호화해 저장합니다')}>{by === 'local' ? t('API 키 (없으면 비워 둡니다)') : t('{0} API 키', by === 'openai' ? 'OpenAI' : t(name))}<input data-focus={by === 'local' ? undefined : true} required={by !== 'local'} type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /></label>}
        <label className="check" data-tip={t('동의\n동의해야 연결할 수 있습니다')}><input type="checkbox" checked={agree} disabled={busy} onChange={(e) => setAgree(e.target.checked)} />{t('위 내용을 {0}에 보내는 데 동의합니다', maker)}</label>
        {busy && by === 'chatgpt' && <p role="status">{t('브라우저에서 로그인하기를 기다리는 중입니다…')}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <footer>
          {by === 'chatgpt' && link?.account && <button type="button" disabled={busy || !agree || !s.ai} data-tip={t('새로 로그인\n다른 계정을 쓰거나, 전의 계정으로 로그인되지 않을 때 누릅니다')} onClick={() => void connect(true)}>{t('새로 로그인')}</button>}
          {busy && by === 'chatgpt'
            ? <button type="button" data-tip={t('로그인 그만두기\n기다리기를 멈춥니다')} onClick={() => void window.gw.aiCancel()}>{t('로그인 그만두기')}</button>
            : <button type="button" data-tip={t('취소\n바꾸지 않고 닫습니다')} onClick={close}>{t('취소')}</button>}
          <button className="primary" disabled={busy || !agree || !s.ai} data-tip={by === 'chatgpt' ? t('ChatGPT로 계속하기\n브라우저를 열어 로그인합니다') : t('연결\n연결되는지 확인하고 결과를 알려 줍니다. 비용은 들지 않습니다')}>{by === 'chatgpt' ? t('ChatGPT로 계속하기') : busy ? t('확인하는 중…') : t('연결')}</button>
        </footer>
      </form>}
    </Dialog>
    {result && <Dialog title={result.error ? t('AI에 연결하지 못했습니다') : by === 'chatgpt' ? t('ChatGPT 구독을 사용합니다') : t('AI에 연결했습니다')} role="alertdialog" onClose={() => { setResult(undefined); if (!result.error) onClose() }}>
      <div className={`message${result.error ? ' bad' : ''}`}><Icon name={result.error ? 'close' : 'ai'} size={28} /><p>{result.error ?? t('오른쪽의 AI 탭에서 물어보세요. 모델은 {0}입니다.', modelName(model))}{!result.error && by === 'chatgpt' && ` ${t('g-writer의 질문은 ChatGPT 요금제의 사용량을 씁니다. 사용량은 ChatGPT의 설정에서 관리합니다.')}`}</p></div>
      <footer><button type="button" className="primary" data-focus data-tip={result.error ? t('돌아가기\n입력한 내용은 그대로 있습니다') : t('확인\n창을 닫고 글쓰기로 돌아갑니다')} onClick={() => { setResult(undefined); if (!result.error) onClose() }}>{result.error ? t('돌아가기') : t('확인')}</button></footer>
    </Dialog>}
  </>
}
