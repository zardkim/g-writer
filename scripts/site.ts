// 내려받기 페이지를 만든다: release/의 설치 파일을 deploy/site로 옮기고 크기와 SHA-256을 적는다.
import { createHash } from 'node:crypto'
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'

const { version } = JSON.parse(await readFile('package.json', 'utf8')) as { version: string }
const LABEL: [RegExp, string][] = [[/-x64\.exe$/, 'Windows 10/11 · 설치 파일 (Installer)'], [/^g-writer-[\d.]+-x64\.zip$/, 'Windows 10/11 · 무설치 (Portable zip)'], [/-mac-arm64\.dmg$/, 'macOS · Apple Silicon'], [/-mac-x64\.dmg$/, 'macOS · Intel']]
const files = (await readdir('release')).filter((f) => f.startsWith(`g-writer-${version}-`) && LABEL.some(([r]) => r.test(f)))
if (!files.some((f) => f.endsWith('.exe'))) throw new Error('release/에 Windows 설치 파일이 없습니다')
await rm('deploy/site', { recursive: true, force: true })
await mkdir('deploy/site', { recursive: true })
await cp('build/icons/icon.png', 'deploy/site/icon.png')
const rows: string[] = []
for (const [r, label] of LABEL) for (const f of files.filter((f) => r.test(f))) {
  const data = await readFile(`release/${f}`)
  await cp(`release/${f}`, `deploy/site/${f}`)
  rows.push(`<li><a href="${f}">${label}</a><small>${Math.round(data.length / 1e6)} MB</small><code>SHA-256 ${createHash('sha256').update(data).digest('hex')}</code></li>`)
}
await writeFile('deploy/site/index.html', `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>g-writer ${version}</title><link rel="icon" href="icon.png">
<style>:root{color-scheme:light dark}body{max-width:640px;margin:12vh auto;padding:0 24px;font:16px/1.6 "Segoe UI","Malgun Gothic",sans-serif}img{width:64px}h1{margin:12px 0 0}ul{padding:0;list-style:none}li{margin:20px 0}a{font-weight:600}small{margin-left:10px;opacity:.7}code{display:block;font-size:11px;opacity:.6;overflow-wrap:anywhere}</style>
<img src="icon.png" alt=""><h1>g-writer ${version}</h1><p>Ghost 블로그에 글을 쓰고 발행하는 앱<br><span lang="en">Write and publish to your Ghost blog</span></p><ul>${rows.join('')}</ul><p>Mac에서는 앱을 응용 프로그램 폴더로 옮긴 뒤 터미널에서 한 번 실행하세요.<br><span lang="en">On a Mac, move the app to Applications, then run this once in Terminal:</span><code style="font-size:14px;opacity:1">xattr -cr "/Applications/g-writer.app"</code></p></html>
`)
console.log(files.join('\n'))
