# 개발 환경

## 실행

Node.js 24 이상이 필요합니다.

```bash
git clone https://gitea.nurilab.pe.kr/nuricom/g-writer.git
cd g-writer
npm ci
npx install-electron
npm start
```

`.npmrc`에서 패키지의 설치 스크립트를 막아 두었습니다. 그래서 Electron은 `npx install-electron`으로 따로 받습니다.

## 시험

| 명령 | 내용 | 필요한 것 |
|---|---|---|
| `npm run typecheck` | 형식 검사 | |
| `npm test` | 저장, 토큰, 오류 처리, AI 대화, 번역 누락 | |
| `npm run test:ghost` | 시험용 Ghost에 발행하고 수정 | Docker |
| `npm run test:app` | 앱을 띄워 작성부터 발행까지, 가짜 서버로 AI 창을 조작 | Docker |
| `./build.sh` | 위의 시험을 모두 하고 Windows 파일 만들기 | Docker |

시험용 Ghost는 Docker로 띄웠다가 지웁니다. 실제 블로그에는 연결하지 않습니다. AI 시험도 이 컴퓨터의 가짜 서버만 쓰므로 비용이 들지 않습니다. 실제 Claude API는 자기 키를 넣은 앱에서 직접 확인합니다.

`scripts/e2e.sh <폴더>`로 실행하면 시험 중의 화면을 그 폴더에 저장합니다.

## 화면의 말

한국어 원문이 번역의 열쇠입니다.

1. 문구를 한국어로 쓰고 `t('…')`로 감쌉니다. 앱을 켤 때 한 번만 만드는 상수에는 `m('…')`을 쓰고, 보여 줄 때 `t()`로 바꿉니다.
2. `src/shared/en.ts`에 영어를 넣습니다. 값은 `{0}`, `{1}`로 넣고, 단수와 복수가 다르면 `one|many`로 적습니다.

감싸지 않은 한글, 빠진 번역, 쓰지 않는 번역이 있으면 `npm test`가 실패합니다.

## 툴팁

단추, 메뉴 항목, 입력 칸에는 `data-tip`을 답니다. 첫 줄은 이름과 단축키, `\n` 다음은 설명입니다. 빠진 것이 있으면 `npm run test:app`이 실패합니다. 편집기 안의 단추는 Ghost의 것이라 제외합니다.

## 편집기 버전 올리기

`@tryghost/koenig-lexical`은 2.5.5로 고정했습니다. 리본을 연결하는 `src/renderer/koenig.ts`가 공개되지 않은 내부 필드를 쓰기 때문입니다. 버전을 올리면 `npm run test:app`으로 서식과 카드 넣기를 다시 확인합니다.
