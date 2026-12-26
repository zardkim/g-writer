// 글자가 있는 문단이나 카드 옆의 + 단추. 빈 문단에는 편집기의 + 단추가 나온다
import { useEffect, useRef, useState } from 'react'
import { t } from '../shared/i18n.ts'
import type { Ribbon } from './koenig.ts'

export function Adder({ ribbon }: { ribbon: Ribbon | undefined }) {
  const rail = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ y: number; before: boolean }>()
  useEffect(() => {
    if (!ribbon) return
    let typing = false // 글자를 치는 동안에는 숨긴다
    let frame = 0
    const look = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const spot = typing ? undefined : ribbon.spot()
        const y = spot && Math.round(spot.y - rail.current!.getBoundingClientRect().y)
        setAt((old) => (spot ? (old?.y === y && old?.before === spot.before ? old : { y: y!, before: spot.before }) : undefined))
      })
    }
    const type = () => { typing = true; look() }
    const move = (e: Event) => { if (e.type === 'pointerup' || /^(Arrow|Home|End|Page|Enter)/.test((e as KeyboardEvent).key)) typing = false; look() }
    const paper = rail.current!.parentElement!
    const size = new ResizeObserver(look) // 사진을 다 읽으면 아래 문단의 자리가 바뀐다
    size.observe(paper)
    paper.addEventListener('beforeinput', type, true) // 편집기가 직접 넣은 글자에는 input이 오지 않는다
    for (const e of ['pointerup', 'keyup', 'focusin', 'focusout']) addEventListener(e, move)
    const off = ribbon.onChange(look)
    return () => { off(); size.disconnect(); cancelAnimationFrame(frame); paper.removeEventListener('beforeinput', type, true); for (const e of ['pointerup', 'keyup', 'focusin', 'focusout']) removeEventListener(e, move) }
  }, [ribbon])
  return <div className="rail" ref={rail}>{at && <button type="button" tabIndex={-1} aria-label={t('여기에 넣기')} data-tip={at.before ? t('여기에 넣기\n이 문단 위에 사진이나 카드를 넣습니다') : t('여기에 넣기\n이 문단 아래에 사진이나 카드를 넣습니다. 위에 넣으려면 문단의 맨 앞을 누르세요')} style={{ top: at.y }} onMouseDown={(e) => e.preventDefault()} onClick={() => ribbon?.add()}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"><path d="M12 1v22M1 12h22" /></svg></button>}</div>
}
