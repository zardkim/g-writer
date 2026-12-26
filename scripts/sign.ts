// 업데이트 서명. 개인 키는 이 서버의 ~/.config/g-writer-release/update-key.pem 에만 있다. 저장소와 GitHub에 올리지 않는다.
//   node scripts/sign.ts init    키를 만들고 공개 키를 보인다. 이미 있으면 그대로 둔다
//   node scripts/sign.ts check   키가 앱에 넣은 공개 키와 맞는지 본다
//   node scripts/sign.ts         release/의 파일을 SHA256SUMS.txt에 적고 서명한다
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { readSums, SIGNATURE, SUMS, UPDATE_KEY } from '../src/main/update.ts'

const file = join(homedir(), '.config', 'g-writer-release', 'update-key.pem')
const what = process.argv[2]
if (what === 'init' && !existsSync(file)) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  writeFileSync(file, generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' })
}
if (!existsSync(file)) throw new Error(`서명 키가 없습니다: ${file}. 사본에서 되살리세요. 새로 만들면 이미 설치한 앱이 업데이트를 받지 못합니다`)
if (statSync(file).mode & 0o077) throw new Error(`다른 사용자가 서명 키를 읽을 수 있습니다. chmod 600 ${file}`)
const key = createPrivateKey(readFileSync(file))
const mine = createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64')
if (what === 'init') console.log(`공개 키 (src/main/update.ts의 UPDATE_KEY): ${mine}`)
else {
  if (mine !== UPDATE_KEY) throw new Error('서명 키가 앱에 넣은 공개 키와 다릅니다')
  if (what !== 'check') {
    const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }
    const names = readdirSync('release').filter((n) => n.startsWith(`g-writer-${version}-`)).sort()
    if (!names.length) throw new Error('release/에 파일이 없습니다')
    const body = names.map((n) => `${createHash('sha256').update(readFileSync(join('release', n))).digest('hex')}  ${n}\n`).join('')
    const text = `${body}${SIGNATURE}${sign(null, Buffer.from(body), key).toString('base64')}\n`
    if (readSums(text, UPDATE_KEY).size !== names.length) throw new Error('서명을 확인하지 못했습니다')
    writeFileSync(join('release', SUMS), text)
    console.log(`서명함: 파일 ${names.length}개`)
  }
}
