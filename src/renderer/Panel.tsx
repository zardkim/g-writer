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
    <div className="panel" role="group" aria-label={t('글 설정')}>
      <section>
        <h3>{t('대표 이미지')}</h3>
        <input ref={pick} type="file" hidden accept={IMAGE_ACCEPT} data-testid="feature-file" onChange={(e) => { const f = e.target.files?.[0]; if (f) onImage(f); e.target.value = '' }} />
        {content.featureImage
          ? <div className="feature"><img src={content.featureImage} alt={t('대표 이미지')} /><div><button type="button" data-tip={t('바꾸기\n다른 사진을 고릅니다')} onClick={() => pick.current?.click()}>{t('바꾸기')}</button><button type="button" data-tip={t('빼기\n대표 이미지를 쓰지 않습니다. 본문의 사진은 그대로 있습니다')} onClick={() => onChange({ featureImage: '' })}>{t('빼기')}</button></div></div>
          : <button type="button" className="dropzone" data-tip={t('대표 이미지\n글 목록과 공유 화면에 나오는 사진입니다')} onClick={() => pick.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={drop}><Icon name="image" size={22} />{t('사진을 고르거나 끌어 놓으세요')}</button>}
      </section>
      <label data-tip={t('주소(slug)\n글 주소의 마지막 부분입니다. 발행한 뒤에 바꾸면 예전 주소로는 열리지 않습니다')}>{t('주소(slug)')}<input value={content.slug} maxLength={185} placeholder={t('비워 두면 제목으로 만듭니다')} onChange={(e) => onChange({ slug: e.target.value })} /></label>
      <label data-tip={t('요약문\n글 목록에 나오는 짧은 소개입니다')}>{t('요약문')}<textarea rows={3} value={content.excerpt} maxLength={300} onChange={(e) => onChange({ excerpt: e.target.value })} /></label>
      <label data-tip={t('검색용 제목\n검색 결과에 나오는 제목입니다. 비워 두면 글 제목을 씁니다')}>{t('검색용 제목')}<input value={content.metaTitle} maxLength={300} placeholder={content.title} onChange={(e) => onChange({ metaTitle: e.target.value })} /></label>
      <label data-tip={t('검색용 설명\n검색 결과에서 제목 아래에 나오는 글입니다')}>{t('검색용 설명')}<textarea rows={3} value={content.metaDescription} maxLength={500} onChange={(e) => onChange({ metaDescription: e.target.value })} /></label>
    </div>
  )
}

/** 리본 아래의 띠. 자주 쓰는 속성만 보이고, 모두 보기를 누르면 오른쪽 창이 열린다 */
export function Band({ content, tags, open, onChange, onOpen }: { content: Content; tags: Tag[]; open: boolean; onChange: (c: Partial<Content>) => void; onOpen: () => void }) {
  return (
    <div className="band" role="group" aria-label={t('글 속성')}>
      <Tags value={content.tags} all={tags} onChange={(v) => onChange({ tags: v })} />
      <label data-tip={t('공개 대상\n이 글을 읽을 수 있는 사람을 정합니다')}>{t('공개 대상')}<select value={content.visibility} disabled={content.visibility === 'tiers'} onChange={(e) => onChange({ visibility: e.target.value as Visibility })}>{(Object.keys(VISIBILITY) as Visibility[]).filter((v) => v !== 'tiers' || content.visibility === 'tiers').map((v) => <option key={v} value={v}>{t(VISIBILITY[v])}</option>)}</select></label>
      <button type="button" className="link" data-tip={open ? t('간단히 보기\n오른쪽의 글 설정 창을 닫습니다') : t('모두 보기\n대표 이미지, 주소, 요약문, 검색용 정보를 엽니다')} aria-expanded={open} onClick={onOpen}>{open ? t('간단히 보기') : t('모두 보기')}</button>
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
    <div className="tags" data-tip={t('태그\n입력하고 Enter나 쉼표를 누릅니다. 블로그에 있는 태그는 목록에서 고를 수 있습니다')}><Icon name="tag" size={15} />
      {value.map((v) => <span key={v.name}>{v.name}<button type="button" data-tip={t('{0} 태그 빼기', v.name)} aria-label={t('{0} 태그 빼기', v.name)} onClick={() => onChange(value.filter((x) => x !== v))}><Icon name="close" size={12} /></button></span>)}
      <input aria-label={t('태그')} list="all-tags" value={text} placeholder={value.length ? '' : t('태그를 입력하고 Enter')} onKeyDown={key} onBlur={() => add(text)} onChange={(e) => (e.target.value.endsWith(',') ? add(e.target.value.slice(0, -1)) : setText(e.target.value))} />
      <datalist id="all-tags">{all.filter((x) => !value.some((v) => v.name === x.name)).map((x) => <option key={x.id} value={x.name} />)}</datalist>
    </div>
  )
}
