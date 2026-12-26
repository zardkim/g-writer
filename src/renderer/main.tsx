import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import './style.css'

const first = await window.gw.state()
document.documentElement.classList.add(window.gw.platform)
// 지난번에 쓰던 글을 연다. 갑자기 꺼졌어도 마지막 자동 저장까지 남아 있다
const start = await (first.settings.lastPost ? window.gw.openPost(first.settings.lastPost) : Promise.reject(new Error())).catch(() => window.gw.newPost())
createRoot(document.getElementById('root')!).render(<App first={first} start={start} />)
