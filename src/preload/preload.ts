import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { ChatView } from '../shared/ai.ts'
import type { Api, Bridge, Command, UpdateView } from '../shared/api.ts'

const NAMES = ['state', 'setSettings', 'connect', 'disconnect', 'ping', 'posts', 'newPost', 'openPost', 'savePost', 'trashPost', 'remotePosts', 'openRemote', 'pullPost', 'sendPost', 'tags', 'oembed', 'openOutside', 'openKeys', 'licenses', 'aiConnect', 'aiCancel', 'aiDisconnect', 'aiModels', 'aiChat', 'aiSend', 'aiStop', 'aiClear', 'aiForget', 'aiSuggest', 'openLink', 'copyText', 'checkUpdate', 'runUpdate', 'edit', 'menuState', 'quit', 'flushed'] as const satisfies (keyof Api)[]
// 새 기능을 Api에 넣고 여기에 빠뜨리면 컴파일하지 않는다
const everything: Exclude<keyof Api, (typeof NAMES)[number]> extends never ? true : never = true
void everything
async function call(name: string, ...args: unknown[]): Promise<unknown> {
  const r = (await ipcRenderer.invoke('api', name, ...args)) as { value?: unknown; error?: string }
  if (r.error !== undefined) throw new Error(r.error)
  return r.value
}
const bridge = {
  ...Object.fromEntries(NAMES.map((n) => [n, (...a: unknown[]) => call(n, ...a)])),
  platform: process.platform,
  async addFile(postId: string, file: File) {
    const path = webUtils.getPathForFile(file)
    // 붙여넣은 화면 캡처는 경로가 없다
    return path ? call('addPath', postId, file.name, path) : call('addBytes', postId, file.name, new Uint8Array(await file.arrayBuffer()))
  },
  onCommand(listener: (c: Command) => void) {
    const on = (_e: unknown, c: Command) => listener(c)
    ipcRenderer.on('command', on)
    return () => void ipcRenderer.off('command', on)
  },
  onChat(listener: (id: string, c: ChatView) => void) {
    const on = (_e: unknown, id: string, c: ChatView) => listener(id, c)
    ipcRenderer.on('chat', on)
    return () => void ipcRenderer.off('chat', on)
  },
  onUpdate(listener: (u: UpdateView) => void) {
    const on = (_e: unknown, u: UpdateView) => listener(u)
    ipcRenderer.on('update', on)
    return () => void ipcRenderer.off('update', on)
  },
} as Bridge
contextBridge.exposeInMainWorld('gw', bridge)
