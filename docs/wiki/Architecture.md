# 구조

Electron 앱입니다. 화면은 React 18로 만들고 Ghost의 편집기 `@tryghost/koenig-lexical`을 씁니다.

```
화면 (src/renderer, sandbox)
  │  window.gw: 정해 둔 명령만 부를 수 있다 (src/preload)
메인 (src/main)
  │  HTTPS
Ghost Admin API
```

API 키는 메인에만 있습니다. 화면에는 넘기지 않습니다.

## 파일

| 위치 | 역할 |
|---|---|
| `src/main/main.ts` | 창, 메뉴, 화면에서 부르는 명령, 외부 주소 차단 |
| `src/main/store.ts` | 글과 설정 저장 |
| `src/main/ghost.ts` | 토큰 발급과 Admin API 요청 |
| `src/main/publisher.ts` | 파일 올리기, 글 보내기, 충돌 확인 |
| `src/main/update.ts` | 새 버전 확인, 내려받기, 교체 |
| `src/main/ai.ts` | 글마다의 AI 대화: 기록, 다시 보낼 내용, 멈추기 |
| `src/main/ai-model.ts` | 모든 AI가 맞추는 형식, 금액 계산, 글 정보의 형식 |
| `src/main/ai-claude.ts` | Claude 요청 |
| `src/main/ai-openai.ts` | OpenAI 요청(API 키와 구독), 같은 형식을 쓰는 Gemini와 로컬 서버 요청 |
| `src/main/ai-chatgpt.ts` | ChatGPT 구독 로그인과 토큰 |
| `src/main/replace.ts` | 임시 파일에 쓰고 바꿔치기 |
| `src/preload/preload.ts` | 화면에 내어 주는 명령의 목록 |
| `src/renderer/App.tsx` | 전체 화면, 파일 메뉴, 리본 |
| `src/renderer/Panel.tsx` | 글 속성 띠와 오른쪽 창 |
| `src/renderer/AiPanel.tsx` | AI 대화 창과 AI 설정 |
| `src/renderer/dialogs.tsx` | 연결 마법사, 옵션, 글 목록 등의 창 |
| `src/renderer/Tooltip.tsx` | 툴팁 |
| `src/renderer/koenig.ts` | 리본과 편집기 연결 |
| `src/shared/markdown.ts` | 마크다운과 편집기 형식의 변환 |
| `src/shared/look.ts` | 글꼴 목록, 글의 head에 넣을 스타일 만들기와 읽기 |
| `src/shared/menu.ts` | 리본과 Mac의 메뉴 막대가 함께 쓰는 명령 목록 |
| `src/shared` | 형식, 테마 색, 번역 |

리본에 단추를 더할 때는 `menu.ts`의 목록과 `App.tsx`의 `run`을 함께 고칩니다. 메뉴 막대에는 저절로 나옵니다. 다른 컴퓨터에서 메뉴 막대를 시험하려면 `G_WRITER_TEST_MENU=1`로 켭니다.

메인에 명령을 추가할 때는 `src/shared/api.ts`의 `Api`, `preload.ts`의 목록, `main.ts`의 구현을 함께 고칩니다.

## 글 저장

DB를 쓰지 않습니다. 글 하나가 폴더 하나입니다.

```
문서/g-writer/2026-12-26-<id>/
├─ post.json   제목, 본문(Lexical), 태그, 설정, Ghost 글 ID, updated_at
├─ chat.json   AI와 나눈 대화. 블로그로 보내지 않음
└─ media/      넣은 사진과 파일의 원본
```

본문은 파일을 `gwmedia://post/<id>/<파일>` 주소로 가리킵니다. 보낼 때 파일을 올리고, **보낼 사본의 주소만** 블로그 주소로 바꿉니다.

## 글 보내기

1. 내 컴퓨터에 저장합니다.
2. 아직 올리지 않은 파일을 올립니다.
3. 블로그의 `updated_at`이 마지막으로 받은 값과 다르면 멈추고 사용자에게 묻습니다.
4. 글을 만들거나 고치고, 받은 글 ID와 `updated_at`을 저장합니다.

응답을 받지 못하면 글이 두 번 만들어질 수 있습니다. 그래서 다음에 보내기 전에 제목과 본문이 같은 글이 이미 생겼는지 확인합니다.

## 글꼴과 글자 크기

Ghost 6.85는 글자 노드의 `style`을 발행할 때 버립니다. 그래서 글 전체에 하나만 정하고, 글의 `codeinjection_head`에 `<!-- g-writer:look -->`로 감싼 스타일을 넣습니다.

- 사용자가 Ghost에서 직접 넣은 코드는 그대로 두고, 감싼 부분만 바꾸거나 뺍니다. 바뀐 것이 없으면 이 항목을 보내지 않습니다.
- 블로그의 글을 가져올 때는 스타일의 `data-font`와 `data-size`를 읽습니다. 목록에 없는 값은 블로그 기본으로 봅니다.
- 스타일은 `.gh-content`와 글 제목에만 적용합니다. Ghost의 기본 테마(Casper, Source)가 쓰는 `--gh-font-body`, `--gh-font-heading`, `--content-font-size`도 함께 정합니다.
- 글꼴은 Ghost가 쓰는 fonts.bunny.net에서 받습니다. 한글 글꼴은 굵기마다 400~530KB입니다.

## AI

- 요청은 메인에서만 합니다. 답은 받는 대로 `chat` 채널로 화면에 보냅니다.
- 새 AI를 붙이려면 `ai-model.ts`의 `Ai`(모델 목록과 대화)를 구현하고, `shared/ai.ts`의 제공자와 가격표, `main.ts`의 `makeAi`, `AiPanel.tsx`의 `AIS`에 더합니다.
- Claude는 공식 SDK를 씁니다. 나머지는 요청이 단순해 SDK 없이 `fetch`로 보냅니다.
- ChatGPT 구독은 OpenAI가 오픈소스 로컬 앱에 허용한 [Sign in with ChatGPT](https://developers.openai.com/siwc/token-sharing-open-source)를 씁니다. 브라우저로 로그인하고 `127.0.0.1`로 결과를 받습니다. 토큰은 암호화해 저장하고 한 시간마다 새로 받습니다. OpenAI의 DevKit은 비상업용 라이선스라 코드를 쓰지 않았습니다.
- 다시 보내는 대화는 질문과 답의 글자뿐이고, 뒤에만 덧붙입니다. 그래야 앞부분에 캐시를 쓸 수 있습니다. 생각(thinking) 블록은 보내지 않습니다.
- 글은 지난번에 보낸 것과 다를 때만 새 질문에 붙입니다. 실패하거나 거절된 질문은 다음 요청에서 뺍니다.
- AI가 글에 넣을 부분은 `<draft>` 안에 쓰게 합니다. 화면은 그 부분에만 넣기 단추를 붙입니다.
- 선택한 글 바꾸기는 질문할 때의 선택을 기억해 두고, 그 글자가 그대로일 때만 합니다. 잘리거나 멈춘 답으로는 바꾸지 못합니다.

## 업데이트

켤 때와 6시간마다 GitHub의 최신 릴리스를 확인합니다. 릴리스에 서명한 해시 목록(`SHA256SUMS.txt`)이 없으면 새 버전이 없는 것으로 봅니다.

1. 해시 목록의 Ed25519 서명을 앱에 넣은 공개 키로 확인합니다. 맞지 않으면 파일을 받지 않습니다.
2. 이 컴퓨터용 파일을 받아 크기와 SHA-256을 확인합니다.
3. 창을 닫을 때와 같은 방식으로 글을 저장합니다. 저장하지 못해 사용자가 계속 편집하기로 하면 설치를 미룹니다.
4. Windows는 설치 파일을 조용히 실행합니다. Mac은 앱이 꺼진 뒤 스크립트가 새 앱으로 바꾸고, 실패하면 원래 앱을 되돌립니다. 기록은 `~/Library/Logs/g-writer-update.log`에 있습니다.

Mac 앱은 유료 서명이 없어 Electron의 기본 자동 업데이트를 쓸 수 없습니다.

## 알아 둘 점

- 공개된 koenig 패키지에는 Lexical 명령의 이름이 없습니다. 카드는 노드의 `kgMenu`에 있는 명령으로, 서식은 선택 영역의 `formatText`로, 실행 취소와 목록은 단축키 이벤트로 처리합니다.
- 편집기는 `html { font-size: 62.5% }`를 전제로 합니다.
- 빈 문단의 **+** 단추와 메뉴는 편집기의 것이고, 글자가 있는 문단과 카드 옆의 **+** 는 앱의 것(`Adder.tsx`)입니다. 앱의 단추는 빈 문단을 만들고 편집기의 메뉴를 엽니다. 넣지 않고 떠나면 그 문단을 없앱니다.
- 편집기 메뉴의 이름은 `kgMenu`의 `label`을 바꿔 한국어로 보여 줍니다(`nameMenu`).
- 코드 카드는 메뉴에 없어, HTML 카드를 넣는 명령이 부르는 내부 명령에서 카드만 바꿔 넣습니다.
- 편집기의 `getTopLevelElement`는 고른 카드에서 오류를 내므로 `topOf`를 씁니다.
- 편집기는 비어 있는 카드에서 벗어나면 그 카드를 지웁니다.
- 글을 열기만 해도 편집기가 `direction` 값을 바꿉니다. 고친 글인지는 이 값을 빼고 비교합니다.
- 마크다운 카드가 외부 CDN에서 받으려는 파일은 CSP로 막습니다.
- 화면은 `file://`이 아니라 `app://g-writer/`로 엽니다. 임베드 카드의 iframe은 화면과 출처가 같아서, `file://`로 열면 컴퓨터에 있는 스크립트가 앱의 기능을 부를 수 있습니다. 설치본은 `grantFileProtocolExtraPrivileges`도 끕니다.
- 마크다운 카드의 HTML은 블로그에서 실행됩니다. AI가 쓴 표는 `markdown.ts`의 `table`이 HTML을 글자로 바꿔 넣습니다.

## 앱 아이콘

`scripts/icons.ts`가 모두 그리고, 결과를 커밋합니다. 색은 `src/shared/themes.ts`의 로고 색과 같습니다.

| 파일 | 쓰는 곳 |
|---|---|
| `build/icon.ico`, `build/icons/icon.png` | Windows |
| `build/icons/mac-light.png`, `mac-dark.png` | Mac 앱이 켜져 있을 때의 Dock. 화면이 바뀌면 `app.dock.setIcon`으로 바꿉니다 |
| `build/icon.icon` | Mac 앱 파일의 아이콘(Icon Composer 형식). macOS 26이 라이트와 다크를 고릅니다. 만들 때 Xcode 26의 `actool`이 필요합니다 |
