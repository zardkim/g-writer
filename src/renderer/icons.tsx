const P = {
  save: 'M5 4h11l4 4v12H5zM8 4v5h7V4M8 20v-6h8v6', undo: 'M8 5L4 9l4 4M4 9h10a5.500 5.500 0 0 1 0 11H9', redo: 'M16 5l4 4-4 4M20 9H10a5.500 5.500 0 0 0 0 11h5',
  newPost: 'M6 3h8l5 5v13H6zM14 3v5h5M12.500 11v6M9.500 14h6', open: 'M3 18V6a1 1 0 0 1 1-1h5l2 2.500h8a1 1 0 0 1 1 1V11M3 18l3-7h16l-3 7.500H3z', folder: 'M3 18V6a1 1 0 0 1 1-1h5l2 2.500h9a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
  settings: 'M4 7h9M19 7h1M4 17h1M11 17h9M13 7a3 3 0 1 0 6 0 3 3 0 1 0-6 0M5 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0', panel: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM15 5v14M17.500 9h1M17.500 12h1',
  bold: 'M7 5h6a3.500 3.500 0 0 1 0 7H7zM7 12h7a3.500 3.500 0 0 1 0 7H7z', italic: 'M10 5h7M7 19h7M14 5l-4 14', strikethrough: 'M4 12h16M16.500 7.500C16 6 14.500 5 12 5c-3 0-4.500 1.500-4.500 3.300 0 1.700 1.500 2.700 4 3.200M7 16c.600 2 2.300 3 5 3 3 0 4.700-1.500 4.700-3.500 0-.900-.300-1.600-.900-2.200',
  highlight: 'M4 20h7M6 16l9.500-11 4 3.500L10 19.500 6 20zM12.500 8.500l4 3.500', code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M13.500 5l-3 14', codeblock: 'M4 4h16v16H4zM10 9l-3 3 3 3M14 9l3 3-3 3',
  bullet: 'M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01', number: 'M10 6h10M10 12h10M10 18h10M4 4.500l1.500-.700V9M3.500 14.500c.300-1.700 3-1.600 3 0 0 1.200-3 2.200-3 4h3.200', quote: 'M5 17V11a4 4 0 0 1 4-4M5 12h4.500v5H5zM14 17V11a4 4 0 0 1 4-4M14 12h4.500v5H14z',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 2.500-2.500L20 17M15 9h.01', gallery: 'M3 7h13v12H3zM7 7V4h14v11h-5M3 16l4-4 3.500 3.500 2-2L16 17', link: 'M10 14a4 4 0 0 0 6 .400l3-3a4 4 0 0 0-5.700-5.700L12 7M14 10a4 4 0 0 0-6-.400l-3 3a4 4 0 0 0 5.700 5.700L12 17',
  line: 'M3 12h18M7 7h10M7 17h10', bookmark: 'M7 4h10v16l-5-4-5 4z', video: 'M3 6h12v12H3zM15 10.500l6-3.500v10l-6-3.500z', callout: 'M4 5h16v11h-9l-4 4v-4H4zM8 9h8M8 12h5', toggle: 'M4 6l4 3-4 3zM11 9h9M4 16h16M4 20h10', html: 'M4 4h16v16H4zM8 9v6M8 12h3M11 9v6M14 15V9h3', file: 'M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h7', audio: 'M9 18V6l11-2v12M3.500 18a2.750 2.750 0 1 0 5.500 0 2.750 2.750 0 1 0-5.500 0M14.500 16a2.750 2.750 0 1 0 5.500 0 2.750 2.750 0 1 0-5.500 0', embed: 'M4 5h16v14H4zM10 9l5 3-5 3z', markdown: 'M3 6h18v12H3zM6.500 15V9l2.500 3 2.500-3v6M16.500 9v6M14.500 13l2 2 2-2',
  underline: 'M7 4v7a5 5 0 0 0 10 0V4M5 20h14', subscript: 'M4 6l9 10M13 6L4 16M16.500 16c.500-1.700 3.500-1.500 3.500.300 0 1.200-3.500 2.200-3.500 3.700H20', superscript: 'M4 8l9 10M13 8L4 18M16.500 5c.500-1.700 3.500-1.500 3.500.300 0 1.200-3.500 2.200-3.500 3.700H20', clear: 'M6 5h12M12 5l-3 13M14 14l6 6M20 14l-6 6',
  cut: 'M4.500 6.500a2.500 2.500 0 1 0 5 0 2.500 2.500 0 1 0-5 0M4.500 17.500a2.500 2.500 0 1 0 5 0 2.500 2.500 0 1 0-5 0M9 8.300L20 18M9 15.700L20 6', copy: 'M9 9h11v11H9zM15 9V4H4v11h5', paste: 'M9 4h6v3H9zM9 5H5v15h14V5h-4', selectAll: 'M4 4h4M4 4v4M20 4h-4M20 4v4M4 20h4M4 20v-4M20 20h-4M20 20v-4M8 9h8M8 12h8M8 15h5',
  tag: 'M4 4h8l8 8-8 8-8-8zM8 8h.01', publish: 'M4 5h12v14H4zM7 9h6M7 12h3M21 8v8M21 8l-3 3M12 16h9', draft: 'M6 3h8l5 5v13H6zM14 3v5h5M12.500 18v-6M10 14.500l2.500-2.500 2.500 2.500', down: 'M7 10l5 5 5-5', quit: 'M12 3.500v8M7 6.500a7.500 7.500 0 1 0 10 0',
  online: 'M3 9.500a13 13 0 0 1 18 0M6 13a8.700 8.700 0 0 1 12 0M9 16.500a4.300 4.300 0 0 1 6 0M12 20h.01', offline: 'M3 9.500a13 13 0 0 1 5-3.200M12 5.700a13 13 0 0 1 9 3.800M6 13a8.700 8.700 0 0 1 4-2.300M15.500 11.300A8.700 8.700 0 0 1 18 13M9 16.500a4.300 4.300 0 0 1 6 0M12 20h.01M4 3.500l16 17',
  web: 'M3.500 12a8.500 8.500 0 1 0 17 0 8.500 8.500 0 1 0-17 0M3.500 12h17M12 3.500c-5 5-5 12 0 17M12 3.500c5 5 5 12 0 17', download: 'M12 4v11M7.500 10.500L12 15l4.500-4.500M4 15v4h16v-4', send: 'M12 15V4M7.500 8.500L12 4l4.500 4.500M4 15v4h16v-4', admin: 'M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z',
  refresh: 'M20 12a8 8 0 1 1-2.500-5.800M20 3.500V8h-4.500', close: 'M6 6l12 12M18 6L6 18', remove: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', theme: 'M12 3.500a8.500 8.500 0 1 0 0 17zM12 3.500a8.500 8.500 0 0 1 0 17',
  ai: 'M11 4l1.800 5.200L18 11l-5.200 1.800L11 18l-1.800-5.200L4 11l5.200-1.800zM18.500 15.500v5M16 18h5', stop: 'M7 7h10v10H7z',
}
export type IconName = keyof typeof P
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg className="icon" aria-hidden="true" width={size} height={size} viewBox="0 0 24 24"><path d={P[name]} /></svg>
}
/** 앱 아이콘(scripts/icons.ts)과 같은 모양과 색 */
export function Logo({ size = 18 }: { size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 32 32"><rect x="1" y="1" width="30" height="30" rx="7" fill="var(--logo)" /><path d="M8 23.500l1.200-5L20 7.700a1.600 1.600 0 0 1 2.300 0l1.500 1.500a1.600 1.600 0 0 1 0 2.300L13 22.300z" fill="var(--logoPen)" /><path d="M16.500 24.500H25" stroke="var(--logoLine)" strokeWidth="2.200" strokeLinecap="round" /></svg>
}
