declare module '*.css'
interface Window { gw: import('../shared/api.ts').Bridge }
// 패키지에 형식 정보가 없다. 쓰는 것만 적는다
declare module '@tryghost/koenig-lexical' {
  import type { ComponentType, ReactNode } from 'react'
  export const DEFAULT_NODES: unknown[]
  export const KoenigComposer: ComponentType<{ initialEditorState?: string; fileUploader: unknown; cardConfig: unknown; darkMode?: boolean; onError?: (e: Error) => void; children: ReactNode }>
  export const KoenigEditor: ComponentType<{ registerAPI?: (api: unknown) => void; onChange?: (json: object) => void; placeholderText?: string; cursorDidExitAtTop?: () => void; darkMode?: boolean }>
}
