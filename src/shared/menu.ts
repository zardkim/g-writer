// 리본과 맥의 메뉴 막대가 함께 쓰는 명령의 목록
import { m } from './i18n.ts'

/** 이름, 화면에 쓰는 말, 설명 */
export type Entry = readonly [id: string, label: string, desc: string]
export type MenuState = { editor: boolean; blog: boolean; remote: boolean; live: boolean; sending: boolean; ai: boolean; aiOpen: boolean; formats: string[]; block: string; font: string; size: number }

export const FORMATS = [['bold', m('굵게'), m('두껍게 씁니다')], ['italic', m('기울임'), m('글자를 기울입니다')], ['underline', m('밑줄'), m('글자 아래에 줄을 긋습니다')], ['strikethrough', m('취소선'), m('글자 가운데에 줄을 긋습니다')], ['subscript', m('아래 첨자'), m('H₂O처럼 아래에 작게 씁니다')], ['superscript', m('위 첨자'), m('m²처럼 위에 작게 씁니다')], ['highlight', m('형광펜'), m('글자에 색을 칠해 강조합니다')], ['code', m('코드 글자'), m('명령이나 코드를 고정폭 글꼴로 씁니다')]] as const
export const LISTS = [['bullet', m('글머리 목록'), m('점으로 시작하는 목록을 만듭니다')], ['number', m('번호 목록'), m('번호가 붙는 목록을 만듭니다')], ['quote', m('인용'), m('다른 글을 옮겨 적을 때 씁니다')]] as const
export const STYLES = [['paragraph', m('본문'), m('보통 글입니다')], ['h2', m('제목 1'), m('글을 나누는 가장 큰 제목입니다')], ['h3', m('제목 2'), m('제목 1 아래의 제목입니다')], ['h4', m('제목 3'), m('가장 작은 제목입니다')]] as const
export const LINK: Entry = ['link', m('하이퍼링크'), m('글자를 먼저 선택하고 누릅니다')]
export const PICTURE: Entry = ['picture', m('사진'), m('여러 장을 한 번에 고를 수 있습니다. 끌어 놓거나 붙여넣어도 됩니다')]
export const INSERTS: readonly (readonly [group: string, items: readonly Entry[]])[] = [
  [m('나누기'), [['horizontalrule', m('구분선'), m('내용이 바뀌는 곳에 가로줄을 넣습니다')]]],
  [m('미디어'), [LINK, PICTURE, ['gallery', m('갤러리'), m('사진을 9장까지 모아 보여 줍니다')], ['video', m('동영상'), m('내 컴퓨터의 동영상을 넣습니다')], ['audio', m('소리'), m('mp3 같은 소리 파일을 넣습니다')], ['file', m('파일'), m('읽는 사람이 내려받을 파일을 넣습니다')]]],
  [m('웹'), [['bookmark', m('북마크'), m('웹 주소를 제목과 그림이 있는 카드로 보여 줍니다')], ['embed', m('임베드'), m('유튜브 같은 다른 사이트의 내용을 넣습니다')]]],
  [m('카드'), [['codeblock', m('코드'), m('여러 줄의 코드를 넣습니다')], ['callout', m('콜아웃'), m('알릴 내용을 색 상자로 강조합니다')], ['toggle', m('토글'), m('누르면 펼쳐지는 내용을 넣습니다')], ['markdown', m('마크다운'), m('마크다운으로 씁니다. 표를 넣을 때도 씁니다')], ['html', 'HTML', m('HTML을 직접 씁니다')]]],
]
export const BLOG: readonly (readonly [group: string, items: readonly Entry[]])[] = [
  [m('글'), [['remote', m('블로그 글 열기'), m('블로그에 있는 초안과 발행한 글을 봅니다')], ['web', m('웹에서 보기'), m('이 글을 브라우저로 엽니다. 블로그에 보낸 글만 됩니다')]]],
  [m('바로 가기'), [['admin', m('Ghost 관리자'), m('관리자 화면을 브라우저로 엽니다')], ['tags', m('태그 새로 고침'), m('블로그의 태그 목록을 다시 가져옵니다')]]],
  [m('블로그'), [['connect', m('블로그 연결'), m('블로그 주소와 API 키를 넣거나 바꿉니다')]]],
]
/** 지금 쓸 수 있는지. what은 묶음:이름 */
export function usable(what: string, s: MenuState): boolean {
  const [group, id] = what.split(':')
  if (group === 'send') return !s.sending && !(id === 'draft' && s.live)
  if (group === 'ai') return s.ai && s.editor
  if (group === 'blog') return id === 'web' ? s.remote : id === 'admin' || id === 'tags' ? s.blog : true
  return s.editor
}
export function checked(what: string, s: MenuState): boolean {
  const [group, id] = what.split(':')
  return group === 'format' ? s.formats.includes(id!) : group === 'block' ? s.block === id : group === 'font' ? s.font === id : group === 'size' ? String(s.size) === id : group === 'ai' && s.aiOpen
}
