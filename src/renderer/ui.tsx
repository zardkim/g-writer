import { useEffect, useRef, type ReactNode } from 'react'
import { getLang, m, t } from '../shared/i18n.ts'
import { Icon } from './icons.tsx'

/** 모든 대화상자의 바탕. Esc로 닫힌다 */
export function Dialog({ title, wide, className = '', role, onClose, children }: { title: string; wide?: boolean; className?: string; role?: 'alertdialog'; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    d.querySelector<HTMLElement>('[data-focus]')?.focus()
    return () => d.close()
  }, [])
  return (
    <dialog ref={ref} className={wide ? 'wide' : className} role={role} aria-label={title} onKeyDown={(e) => e.stopPropagation()} onCancel={(e) => { e.preventDefault(); onClose() }}>
      <header><h2>{title}</h2><button type="button" className="plain square" aria-label={t('닫기')} data-tip={t('닫기 (Esc)')} onClick={onClose}><Icon name="close" /></button></header>
      {children}
    </dialog>
  )
}
export const when = (iso: string): string => {
  const d = new Date(iso)
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString(getLang(), { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString(getLang())
}
export const STATUS = { local: m('내 컴퓨터'), draft: m('초안'), published: m('발행됨'), scheduled: m('예약됨'), sent: m('메일로 보냄') } as const
export const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e))
