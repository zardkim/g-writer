import { useEffect, useRef, useState } from 'react'

/** 첫 줄은 이름과 단축키, 다음 줄은 설명이다. 앱의 모든 단추와 칸에 data-tip을 단다 */
const WITH_TIP = '[data-tip]'
const words = (e: HTMLElement): string => (e.dataset.tip ?? '').trim()

/** 모든 단추와 칸의 설명 풍선. 마우스를 잠시 멈추거나 Tab 키로 옮겨 가면 나온다 */
export function Tooltips() {
  const ref = useRef<HTMLDivElement>(null)
  const [text, setText] = useState('')
  const target = useRef<HTMLElement | undefined>(undefined)
  useEffect(() => {
    let timer = 0
    let tabbed = false
    let quiet: HTMLElement | undefined // 누른 단추는 마우스가 떠날 때까지 다시 설명하지 않는다
    let [x, y] = [-1, -1]
    const hide = () => {
      clearTimeout(timer)
      target.current = undefined
      setText('')
    }
    const plan = (e: HTMLElement | undefined, wait: number) => {
      if (e === target.current) return
      hide()
      if (!e || e === quiet) return
      target.current = e
      timer = window.setTimeout(() => e.isConnected && setText(words(e)), wait)
    }
    const find = (e: Event) => (e.target as Element | null)?.closest?.<HTMLElement>(WITH_TIP) ?? undefined
    const move = (e: PointerEvent) => {
      // 화면이 바뀌어 마우스 아래에 새 단추가 온 것은 사람이 움직인 것이 아니다
      if (e.clientX === x && e.clientY === y) return
      ;[x, y] = [e.clientX, e.clientY]
      const t = e.buttons ? undefined : find(e)
      if (t !== quiet) quiet = undefined
      plan(t, 500)
    }
    const press = (e: Event) => { quiet = find(e); hide() }
    const key = (e: KeyboardEvent) => { tabbed = e.key === 'Tab'; hide() }
    const focus = (e: FocusEvent) => { if (tabbed) plan(find(e), 300); tabbed = false }
    const on = { capture: true, passive: true }
    document.addEventListener('pointermove', move, on)
    document.addEventListener('pointerdown', press, on)
    document.addEventListener('keydown', key, on)
    document.addEventListener('focusin', focus, on)
    document.addEventListener('scroll', hide, on)
    document.documentElement.addEventListener('pointerleave', hide)
    addEventListener('blur', hide)
    return () => {
      hide()
      document.removeEventListener('pointermove', move, on)
      document.removeEventListener('pointerdown', press, on)
      document.removeEventListener('keydown', key, on)
      document.removeEventListener('focusin', focus, on)
      document.removeEventListener('scroll', hide, on)
      document.documentElement.removeEventListener('pointerleave', hide)
      removeEventListener('blur', hide)
    }
  }, [])
  useEffect(() => {
    const [tip, e] = [ref.current!, target.current]
    if (!text || !e) return tip.hidePopover()
    tip.showPopover() // 열려 있는 대화상자보다 위에 보인다
    const [a, b] = [e.getBoundingClientRect(), tip.getBoundingClientRect()]
    const below = a.bottom + 6
    // 메뉴에서는 아래 항목을 가리지 않게 옆에 보인다
    if (e.closest('[role=menu]')) {
      tip.style.left = `${Math.min(a.right + 6, innerWidth - b.width - 6)}px`
      tip.style.top = `${Math.max(6, Math.min(a.top, innerHeight - b.height - 6))}px`
      return
    }
    tip.style.left = `${Math.max(6, Math.min(a.left + a.width / 2 - b.width / 2, innerWidth - b.width - 6))}px`
    tip.style.top = `${below + b.height + 6 <= innerHeight ? below : Math.max(6, a.top - b.height - 6)}px`
  }, [text])
  const [name, ...more] = text.split('\n')
  return <div ref={ref} {...{ popover: 'manual' }} role="tooltip" className="tooltip"><b>{name}</b>{more.length > 0 && <span>{more.join('\n')}</span>}</div>
}
