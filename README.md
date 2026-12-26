# g-writer

**한국어** | [English](README.en.md)

Ghost 블로그에 글을 쓰고 발행하는 Windows·Mac 앱입니다. 브라우저로 Ghost 관리자에 들어가지 않고, 워드프로세서처럼 글을 써서 버튼 하나로 올립니다.

![글을 쓰는 화면](docs/images/main-ko.png)

## 할 수 있는 일

- **보이는 그대로 편집:** Ghost와 같은 편집기를 써서 웹에서 쓴 글도 그대로 열립니다. 모르는 카드가 있는 글은 내용이 빠지지 않도록 열지 않고 알려 줍니다.
- **리본 메뉴:** [Open Live Writer](https://github.com/OpenLiveWriter/OpenLiveWriter)의 배치를 참고했습니다. 글자 모양, 제목, 목록, 사진, 갤러리, 북마크, 콜아웃 등을 넣습니다.
- **쓰던 자리에 바로 넣기:** 문단을 누르면 나오는 **+** 단추로 그 자리에 사진과 카드를 넣습니다.
- **글꼴과 글자 크기:** 글마다 웹 글꼴과 크기를 고릅니다. 나눔고딕, 고운바탕 같은 한글 글꼴이 있고, 블로그에도 그대로 나옵니다.
- **사진:** 캡처한 화면을 붙여넣거나 파일을 끌어 놓습니다. 글을 보낼 때 블로그에 올라갑니다.
- **자동 저장:** 인터넷이 끊겨도 쓸 수 있고, 글은 내 컴퓨터의 `문서/g-writer`에 저장됩니다.
- **초안 전송과 발행:** 태그, 대표 이미지, 공개 대상, 주소, 요약문을 정해 보냅니다. 발행한 글도 열어서 고칩니다.
- **충돌 알림:** 웹에서 먼저 고친 글은 덮어쓰지 않고 어떻게 할지 묻습니다.
- **AI (선택):** 오른쪽 창에서 Claude, ChatGPT, Gemini, 로컬 AI와 대화하면서 글을 다듬고, 초안·번역·제목·태그를 받습니다.
- **화면:** 라이트와 다크, 한국어와 영어.

| 파일 메뉴 | 다크 |
|---|---|
| ![파일 메뉴와 최근 글](docs/images/file-ko.png) | ![다크 화면](docs/images/dark-ko.png) |

## 필요한 것

- Windows 10/11 (x64) 또는 macOS (Apple Silicon, Intel)
- Ghost 블로그와 관리자 계정. Ghost 6.85에서 시험했습니다.

## 설치

[Gitea 릴리스](https://gitea.nurilab.pe.kr/nuricom/g-writer/releases/latest)나 [GitHub 릴리스](https://github.com/zardkim/g-writer/releases/latest)에서 받습니다. 두 곳의 파일은 같습니다.

| 컴퓨터 | 파일 |
|---|---|
| Windows | `x64.exe` (설치 없이 쓰려면 `x64.zip`) |
| Mac, Apple Silicon | `mac-arm64.dmg` |
| Mac, Intel | `mac-x64.dmg` |

유료 인증서로 서명하지 않아 처음 실행할 때 경고가 나옵니다.

- **Windows:** **추가 정보**를 누르고 **실행**을 누릅니다.
- **Mac:** 앱을 응용 프로그램 폴더로 옮긴 뒤, 처음 한 번 **터미널**에서 다음 명령을 실행하고 앱을 엽니다.

  ```bash
  xattr -cr "/Applications/g-writer.app"
  ```

  인터넷에서 받은 앱에 macOS가 붙이는 격리 표시를 지우는 명령입니다. 실행하지 않으면 앱이 열리지 않습니다.

### 업데이트

새 버전이 나오면 오른쪽 위에 **업데이트** 단추가 나타납니다. 누르면 새 버전을 받아 설치하고 앱을 다시 켭니다. 쓰던 글은 먼저 저장합니다. **파일 → 옵션**에서 직접 확인하거나 자동 확인을 끌 수 있습니다.

- 0.2.2 이하에는 이 기능이 없으므로 새 버전을 한 번 직접 설치해야 합니다.
- `x64.zip`으로 쓰거나 Mac에서 쓰기 권한이 없는 곳에 두어 앱이 스스로 바꿀 수 없으면 내려받는 페이지를 엽니다.

## 블로그 연결

앱을 처음 켜면 연결 마법사가 나옵니다. 블로그 주소와 Admin API 키를 준비하세요.

1. Ghost 관리자에서 **Settings → Integrations**를 엽니다.
2. **Add custom integration**을 누르고 이름을 `g-writer`로 적습니다.
3. **Admin API key**를 복사합니다.
4. 마법사에 블로그 주소와 키를 넣고 **연결**을 누릅니다. 결과를 메시지 창으로 알려 줍니다.

연결하지 않아도 글은 쓸 수 있습니다. 나중에 **블로그 계정 → 블로그 연결**에서 연결하거나 바꿉니다.

## AI 연결

AI는 쓰지 않아도 됩니다. 다음 중에서 고르고, 여러 개를 연결해 두고 바꿔 쓸 수 있습니다.

| 쓸 AI | 필요한 것 | 비용 |
|---|---|---|
| Claude | [Claude API 키](https://platform.claude.com/keys/api-keys) | 쓴 만큼. Max, Ultra, Team 구독에 들어 있는 API 크레딧도 쓸 수 있음 |
| ChatGPT 구독 | ChatGPT Plus나 Pro 계정. 브라우저로 로그인 | 구독의 사용량 |
| ChatGPT API | [OpenAI API 키](https://platform.openai.com/api-keys) | 쓴 만큼 |
| Gemini | [Gemini API 키](https://aistudio.google.com/apikey) | 무료(보낸 내용을 Google이 제품 개선에 씀) 또는 쓴 만큼 |
| 로컬 AI | [Ollama](https://ollama.com/download), [LM Studio](https://lmstudio.ai/)처럼 OpenAI 형식을 지원하는 서버 | 없음 |

Claude와 Gemini의 구독으로는 로그인할 수 없습니다. 이 앱에서 쓰려면 API 키가 필요합니다.

![AI 창](docs/images/ai-ko.png)

1. **홈** 탭의 **AI**를 누르고 **AI 설정**을 엽니다.
2. 쓸 AI를 고르고, 무엇을 보내는지 읽고 동의한 뒤 **연결**을 누릅니다. 키나 주소를 넣는 방법은 화면에 나옵니다.
3. 고칠 부분을 선택하고 **다듬기**를 누르거나 직접 물어봅니다. 답은 **선택한 글 바꾸기**나 **아래에 넣기**를 눌러야 글에 들어갑니다.

모델은 AI 설정에서 바꿉니다. 화면의 금액은 예상이므로 실제 금액은 AI를 만든 곳의 결제 화면에서 확인하세요. 로컬 AI가 긴 글의 앞부분을 잊으면 서버에서 컨텍스트 길이를 늘리세요.

## 개인정보

- API 키로는 글뿐 아니라 회원 정보에도 접근할 수 있습니다. 앱은 키를 운영체제의 보안 저장소로 암호화해 이 컴퓨터에만 저장합니다.
- 앱은 연결한 블로그와 통신하며, 사용 기록을 모으지 않습니다. 새 버전이 있는지 GitHub에도 확인합니다. 이 확인은 옵션에서 끌 수 있습니다. 글에 넣은 동영상 같은 임베드는 그 사이트에서 내용을 불러올 수 있습니다.
- 글꼴을 고르면 앱과 그 글을 읽는 사람의 브라우저가 [Bunny Fonts](https://fonts.bunny.net)에서 글꼴을 받습니다. Ghost의 글꼴 설정도 같은 곳을 씁니다.
- AI를 연결하면 질문, 대화 내용, 말투 설정, 고른 글의 제목과 글자(링크 주소와 사진 설명 포함)를 고른 AI를 만든 곳(Anthropic, OpenAI, Google)이나 직접 정한 로컬 서버로 보냅니다. AI를 바꾸면 그 글에서 나눈 대화도 새 AI로 보냅니다. 글 정보를 제안받을 때는 글 전체와 블로그의 태그 이름도 보냅니다. 블로그의 API 키, 회원 정보, 사진과 파일, 다른 글은 보내지 않습니다. API 키와 ChatGPT 로그인 정보는 운영체제의 보안 저장소로 암호화해 저장합니다. 대화 기록은 이 컴퓨터의 글 폴더에만 저장합니다.

## 알려진 제한

- Mac에서 앱이 꺼져 있을 때의 아이콘은 macOS 26부터 시스템 설정의 아이콘 스타일을 따릅니다. 그 전의 macOS에서는 라이트 아이콘으로 보입니다.
- 본문에 넣는 카드 안의 문구는 Ghost 편집기에서 온 것이라 영어로 나옵니다.
- 글꼴과 글자 크기는 글 전체에 적용됩니다. Ghost가 글자 일부의 크기와 글꼴을 저장하지 않기 때문입니다. 일부만 크게 하려면 제목 1~3을 쓰세요.
- 고른 글꼴과 크기는 블로그의 글 화면에 나옵니다. Ghost의 표준 이름(`gh-content`)을 쓰지 않는 테마와 뉴스레터에는 적용되지 않습니다.
- 표는 마크다운 카드로 넣습니다.
- 예약 발행과 미리보기는 아직 없습니다.

## 개발

개발 환경, 구조, 릴리스 방법, 계획서는 [위키](https://gitea.nurilab.pe.kr/nuricom/g-writer/wiki)를 참조하세요. 바뀐 점은 [CHANGELOG.md](CHANGELOG.md)에 있습니다.

## 라이선스

[MIT](LICENSE). 편집기 [Koenig](https://github.com/TryGhost/Koenig)와 [Electron](https://github.com/electron/electron)도 MIT 라이선스입니다. 앱에 포함한 오픈소스와 라이선스는 앱의 **파일 → 앱 정보**에서 볼 수 있습니다.

g-writer는 Ghost Foundation, Microsoft, Open Live Writer 프로젝트와 관계없는 개인 프로젝트입니다.
