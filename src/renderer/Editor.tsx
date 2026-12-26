import { memo, useCallback, useMemo, useState } from 'react'
import { KoenigComposer, KoenigEditor } from '@tryghost/koenig-lexical'
import '@tryghost/koenig-lexical/style.css'
import { getLang, t } from '../shared/i18n.ts'
import { nameMenu, Ribbon, type KoenigApi } from './koenig.ts'

const TYPES = {
  image: { mimeTypes: ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml', 'image/avif'], extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'avif'] },
  video: { mimeTypes: ['video/mp4', 'video/webm', 'video/ogg'], extensions: ['mp4', 'webm', 'ogv'] },
  audio: { mimeTypes: ['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/mp4', 'audio/x-m4a'], extensions: ['mp3', 'wav', 'ogg', 'm4a'] },
  file: { mimeTypes: [] as string[], extensions: [] as string[] },
  mediaThumbnail: { mimeTypes: ['image/jpeg', 'image/png', 'image/gif', 'image/webp'], extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp'] },
}
export const IMAGE_ACCEPT = TYPES.image.mimeTypes.join(',')

/** 파일을 블로그가 아니라 글 폴더에 먼저 넣는다. 블로그에는 글을 보낼 때 올린다 */
function uploader(postId: string) {
  return {
    fileTypes: TYPES,
    useFileUpload(type: keyof typeof TYPES) {
      const [isLoading, setLoading] = useState(false)
      const [errors, setErrors] = useState<{ fileName: string; message: string }[]>([])
      const [filesNumber, setNumber] = useState(0)
      const upload = useCallback(async (list: Iterable<File>) => {
        const files = [...list]
        const wrong = files.filter((f) => TYPES[type].extensions.length > 0 && !TYPES[type].extensions.includes(f.name.split('.').pop()!.toLowerCase()) && !TYPES[type].mimeTypes.includes(f.type))
        if (wrong.length) { setErrors(wrong.map((f) => ({ fileName: f.name, message: t('지원하지 않는 파일 형식입니다') }))); return null }
        setErrors([])
        setNumber(files.length)
        setLoading(true)
        try {
          return await Promise.all(files.map(async (f) => ({ url: (await window.gw.addFile(postId, f)).url, fileName: f.name })))
        } catch (e) {
          setErrors([{ fileName: files[0]?.name ?? '', message: (e as Error).message }])
          return null
        } finally {
          setLoading(false)
        }
      }, [type])
      return { progress: isLoading ? 50 : 100, isLoading, errors, filesNumber, upload }
    },
  }
}

export const Editor = memo(function Editor({ postId, lexical, dark, siteUrl, placeholder, onRibbon, onChange, onTop }: { postId: string; lexical: string; dark: boolean; siteUrl: string; placeholder: string; onRibbon: (r: Ribbon | undefined) => void; onChange: (json: object) => void; onTop: () => void }) {
  const files = useMemo(() => uploader(postId), [postId])
  const cards = useMemo(() => ({ fetchEmbed: (url: string, o: { type?: string } = {}) => window.gw.oembed(url, o.type), siteUrl, unsplash: null, klipy: null, stripeEnabled: false }), [siteUrl])
  const lang = getLang()
  useMemo(nameMenu, [lang])
  const register = useCallback((api: unknown) => onRibbon(api ? new Ribbon(api as KoenigApi) : undefined), [onRibbon])
  return (
    <KoenigComposer initialEditorState={lexical} fileUploader={files} cardConfig={cards} darkMode={dark}>
      <KoenigEditor registerAPI={register} onChange={onChange} cursorDidExitAtTop={onTop} placeholderText={placeholder} darkMode={dark} />
    </KoenigComposer>
  )
})
