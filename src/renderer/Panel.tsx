// 글 속성: 리본 아래의 띠와 오른쪽 창
import { useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import type { Content, Tag, Visibility } from '../shared/api.ts'
import { m, t } from '../shared/i18n.ts'
import { IMAGE_ACCEPT } from './Editor.tsx'
import { Icon } from './icons.tsx'

const VISIBILITY: Record<Visibility, string> = { public: m('모두'), members: m('회원만'), paid: m('유료 회원만'), tiers: m('특정 등급 (웹에서 변경)') }
export const visibilityText = (v: Visibility): string => t(VISIBILITY[v])

export function Panel({ content, onChange, onImage }: { content: Content; onChange: (c: Partial<Content>) => void; onImage: (f: File) => void }) {
  const pick = useRef<HTMLInputElement>(null)
  const drop = (e: DragEvent) => {
    e.preventDefault()
    const f = [...e.dataTransfer.files].find((f) => f.type.startsWith('image/'))
    if (f) onImage(f)
  }
  return (
    <aside className="panel" aria-label={t('글 설정')}>
      <section>
        <h3>{t('대표 이미지')}</h3>
        <input ref={pick} type="file" hidden accept={IMAGE_ACCEPT} data-testid="feature-file" onChange={(e) => { const f = e.target.files?.[0]; if (f) onImage(f); e.target.value = '' }} />
        {content.featureImage
          ? <div className="feature"><img src={content.featureImage} alt={t('대표 이미지')} /><div><button type="button" onClick={() => pick.current?.click()}>{t('바꾸기')}</button><button type="button" onClick={() => onChange({ featureImage: '' })}>{t('빼기')}</button></div></div>
          : <button type="button" className="dropzone" onClick={() => pick.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={drop}><Icon name="image" size={22} />{t('사진을 고르거나 끌어 놓으세요')}</button>}
      </section>
      <label>{t('주소(slug)')}<input value={content.slug} maxLength={185} placeholder={t('비워 두면 제목으로 만듭니다')} onChange={(e) => onChange({ slug: e.target.value })} /></label>
      <label>{t('요약문')}<textarea rows={3} value={content.excerpt} maxLength={300} onChange={(e) => onChange({ excerpt: e.target.value })} /></label>
      <label>{t('검색용 제목')}<input value={content.metaTitle} maxLength={300} placeholder={content.title} onChange={(e) => onChange({ metaTitle: e.target.value })} /></label>
      <label>{t('검색용 설명')}<textarea rows={3} value={content.metaDescription} maxLength={500} onChange={(e) => onChange({ metaDescription: e.target.value })} /></label>
    </aside>
  )
}

/** 리본 아래의 띠. 자주 쓰는 속성만 보이고, 모두 보기를 누르면 오른쪽 창이 열린다 */
export function Band({ content, tags, open, onChange, onOpen }: { content: Content; tags: Tag[]; open: boolean; onChange: (c: Partial<Content>) => void; onOpen: () => void }) {
  return (
    <div className="band" role="group" aria-label={t('글 속성')}>
      <Tags value={content.tags} all={tags} onChange={(v) => onChange({ tags: v })} />
      <label>{t('공개 대상')}<select value={content.visibility} disabled={content.visibility === 'tiers'} onChange={(e) => onChange({ visibility: e.target.value as Visibility })}>{(Object.keys(VISIBILITY) as Visibility[]).filter((v) => v !== 'tiers' || content.visibility === 'tiers').map((v) => <option key={v} value={v}>{t(VISIBILITY[v])}</option>)}</select></label>
      <button type="button" className="link" aria-expanded={open} onClick={onOpen}>{open ? t('간단히 보기') : t('모두 보기')}</button>
    </div>
  )
}

function Tags({ value, all, onChange }: { value: Tag[]; all: Tag[]; onChange: (v: Tag[]) => void }) {
  const [text, setText] = useState('')
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
  const add = (raw: string) => {
    const name = raw.trim()
    setText('')
    if (name && !value.some((x) => same(x.name, name))) onChange([...value, all.find((x) => same(x.name, name)) ?? { name }])
  }
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return // 한글을 조합하는 중의 Enter는 글자를 정하는 키다
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(text) } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1))
  }
  return (
    <div className="tags"><Icon name="tag" size={15} />
      {value.map((v) => <span key={v.name}>{v.name}<button type="button" aria-label={t('{0} 태그 빼기', v.name)} onClick={() => onChange(value.filter((x) => x !== v))}><Icon name="close" size={12} /></button></span>)}
      <input aria-label={t('태그')} list="all-tags" value={text} placeholder={value.length ? '' : t('태그를 입력하고 Enter')} onKeyDown={key} onBlur={() => add(text)} onChange={(e) => (e.target.value.endsWith(',') ? add(e.target.value.slice(0, -1)) : setText(e.target.value))} />
      <datalist id="all-tags">{all.filter((x) => !value.some((v) => v.name === x.name)).map((x) => <option key={x.id} value={x.name} />)}</datalist>
    </div>
  )
}
