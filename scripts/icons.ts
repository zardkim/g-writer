// 앱 아이콘을 그린다. 결과(build/)를 커밋하므로 모양을 바꿀 때만 실행한다.
//   CHROME=<크로뮴 실행 파일> node scripts/icons.ts
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { THEMES } from '../src/shared/themes.ts'

type Colors = { logo: string; logoPen: string; logoLine: string }
const PEN = 'M8 23.500l1.200-5L20 7.700a1.600 1.600 0 0 1 2.300 0l1.500 1.500a1.600 1.600 0 0 1 0 2.300L13 22.300z'
const glyph = (c: Colors) => `<path d="${PEN}" fill="${c.logoPen}"/><path d="M16.500 24.500H25" stroke="${c.logoLine}" stroke-width="2.200" stroke-linecap="round"/>`
const [light, dark] = [THEMES['mac-light'], THEMES['mac-dark']]
const app = `<rect x="1" y="1" width="30" height="30" rx="7" fill="${light.logo}"/>${glyph(light)}`
/** 맥의 아이콘은 1024 안에서 824 크기이고 둘레가 비어 있다 */
const mac = (c: Colors) => `<g transform="translate(3.125 3.125) scale(.8047)"><rect width="32" height="32" rx="7.200" fill="${c.logo}"/>${glyph(c)}</g>`
const browser = await chromium.launch({ executablePath: process.env.CHROME })
const page = await browser.newPage()
async function draw(svg: string, size: number): Promise<Buffer> {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>body{margin:0}svg{display:block}</style><svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32">${svg}</svg>`)
  return page.screenshot({ omitBackground: true })
}
await mkdir('build/icons', { recursive: true })
await writeFile('build/icons/icon.png', await draw(app, 256))
await writeFile('build/icons/mac-light.png', await draw(mac(light), 512))
await writeFile('build/icons/mac-dark.png', await draw(mac(dark), 512))
// macOS 26이 밝기에 따라 고르는 아이콘(Icon Composer 형식). 빌드할 때 Xcode의 actool이 예전 macOS용 icns도 만든다
const solid = (hex: string) => ({ solid: `srgb:${[1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(5)).join(',')},1.00000` })
const both = (a: string, b: string) => [{ value: solid(a) }, { appearance: 'dark', value: solid(b) }]
const layer = (name: string, a: string, b: string) => ({ name, 'image-name': `${name}.svg`, glass: false, 'fill-specializations': both(a, b) })
await mkdir('build/icon.icon/Assets', { recursive: true })
const svg = (s: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 32 32">${s}</svg>\n`
await writeFile('build/icon.icon/Assets/pen.svg', svg(`<path d="${PEN}" fill="#fff"/>`))
await writeFile('build/icon.icon/Assets/line.svg', svg('<rect x="15.400" y="23.400" width="10.700" height="2.200" rx="1.100" fill="#fff"/>'))
await writeFile('build/icon.icon/icon.json', `${JSON.stringify({ 'fill-specializations': both(light.logo, dark.logo), groups: [{ layers: [layer('pen', light.logoPen, dark.logoPen), layer('line', light.logoLine, dark.logoLine)], shadow: { kind: 'neutral', opacity: 0.5 }, translucency: { enabled: false, value: 0.5 } }], 'supported-platforms': { squares: ['macOS'] } }, null, 2)}\n`)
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
