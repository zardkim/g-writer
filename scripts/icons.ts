// 앱 아이콘을 그린다. 결과(build/)를 커밋하므로 모양을 바꿀 때만 실행한다.
//   CHROME=<크로뮴 실행 파일> node scripts/icons.ts
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

const app = '<rect x="1" y="1" width="30" height="30" rx="7" fill="#005fb8"/><path d="M8 23.500l1.200-5L20 7.700a1.600 1.600 0 0 1 2.300 0l1.500 1.500a1.600 1.600 0 0 1 0 2.300L13 22.300z" fill="#fff"/><path d="M16.500 24.500H25" stroke="#bfe0fb" stroke-width="2.200" stroke-linecap="round"/>'
const browser = await chromium.launch({ executablePath: process.env.CHROME })
const page = await browser.newPage()
async function draw(svg: string, size: number): Promise<Buffer> {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>body{margin:0}svg{display:block}</style><svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32">${svg}</svg>`)
  return page.screenshot({ omitBackground: true })
}
await mkdir('build/icons', { recursive: true })
await writeFile('build/icon.png', await draw(app, 1024))
await writeFile('build/icons/icon.png', await draw(app, 256))
// ICO: PNG를 그대로 담는다
const sizes = [16, 24, 32, 48, 64, 128, 256]
const pngs: Buffer[] = []
for (const s of sizes) pngs.push(await draw(app, s))
const head = Buffer.alloc(6 + 16 * sizes.length)
head.writeUInt16LE(1, 2)
head.writeUInt16LE(sizes.length, 4)
let at = head.length
sizes.forEach((s, i) => {
  const o = 6 + 16 * i
  head.writeUInt8(s % 256, o)
  head.writeUInt8(s % 256, o + 1)
  head.writeUInt16LE(1, o + 4)
  head.writeUInt16LE(32, o + 6)
  head.writeUInt32LE(pngs[i]!.length, o + 8)
  head.writeUInt32LE(at, o + 12)
  at += pngs[i]!.length
})
await writeFile('build/icon.ico', Buffer.concat([head, ...pngs]))
await browser.close()
