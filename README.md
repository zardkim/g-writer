# g-writer

**한국어** | [English](README.en.md)

Ghost 블로그에 글을 쓰고 발행하는 Windows·Mac 앱입니다. 브라우저로 Ghost 관리자에 들어가지 않고, 워드프로세서처럼 글을 써서 버튼 하나로 올립니다.

![글을 쓰는 화면](docs/images/main-ko.png)

## 할 수 있는 일

- **보이는 그대로 편집:** Ghost와 같은 편집기를 써서 웹에서 쓴 글도 그대로 열립니다. 모르는 카드가 있는 글은 내용이 빠지지 않도록 열지 않고 알려 줍니다.
- **리본 메뉴:** [Open Live Writer](https://github.com/OpenLiveWriter/OpenLiveWriter)의 배치를 참고했습니다. 글자 모양, 제목, 목록, 사진, 갤러리, 북마크, 콜아웃 등을 넣습니다.
- **사진:** 캡처한 화면을 붙여넣거나 파일을 끌어 놓습니다. 글을 보낼 때 블로그에 올라갑니다.
- **자동 저장:** 인터넷이 끊겨도 쓸 수 있고, 글은 내 컴퓨터의 `문서/g-writer`에 저장됩니다.
- **초안 전송과 발행:** 태그, 대표 이미지, 공개 대상, 주소, 요약문을 정해 보냅니다. 발행한 글도 열어서 고칩니다.
- **충돌 알림:** 웹에서 먼저 고친 글은 덮어쓰지 않고 어떻게 할지 묻습니다.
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
- **Mac:** 앱을 응용 프로그램 폴더로 옮겨 한 번 실행한 뒤, **시스템 설정 → 개인정보 보호 및 보안**에서 **그래도 열기**를 누릅니다.

## 블로그 연결

1. Ghost 관리자에서 **Settings → Integrations**를 엽니다.
2. **Add custom integration**을 누르고 이름을 `g-writer`로 적습니다.
3. **Admin API key**를 복사합니다.
4. 앱의 **블로그 계정 → 블로그 연결**에 블로그 주소와 키를 넣습니다.

연결하지 않아도 글은 쓸 수 있습니다.

## 개인정보

- API 키로는 글뿐 아니라 회원 정보에도 접근할 수 있습니다. 앱은 키를 운영체제의 보안 저장소로 암호화해 이 컴퓨터에만 저장합니다.
- 앱은 연결한 블로그와 통신하며, 사용 기록을 모으지 않습니다. 글에 넣은 동영상 같은 임베드는 그 사이트에서 내용을 불러올 수 있습니다.

## 알려진 제한

- 본문에 넣는 카드 안의 문구는 Ghost 편집기에서 온 것이라 영어로 나옵니다.
- 표는 마크다운 카드로 넣습니다.
- 예약 발행과 미리보기는 아직 없습니다.

## 개발

개발 환경, 구조, 릴리스 방법, 계획서는 [위키](https://gitea.nurilab.pe.kr/nuricom/g-writer/wiki)를 참조하세요. 바뀐 점은 [CHANGELOG.md](CHANGELOG.md)에 있습니다.

## 라이선스

[MIT](LICENSE). 편집기 [Koenig](https://github.com/TryGhost/Koenig)와 [Electron](https://github.com/electron/electron)도 MIT 라이선스입니다. 앱에 포함한 오픈소스와 라이선스는 앱의 **파일 → 앱 정보**에서 볼 수 있습니다.

g-writer는 Ghost Foundation, Microsoft, Open Live Writer 프로젝트와 관계없는 개인 프로젝트입니다.
