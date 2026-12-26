# g-writer

[English](README.en.md)

Ghost 블로그에 글을 쓰고 발행하는 Windows·Mac 앱. 화면은 [Open Live Writer](https://github.com/OpenLiveWriter/OpenLiveWriter)의 배치를 참고해 새로 만들었으며 Microsoft와 관계없는 프로젝트다.

## 쓰는 방법

1. Ghost 관리자의 Settings → Integrations에서 custom integration을 만들고 Admin API key를 복사한다.
2. **블로그 계정** 탭의 **블로그 연결**에 블로그 주소와 키를 넣는다. 연결하지 않아도 글은 쓸 수 있다.
3. 글을 쓰고 **초안 전송**이나 **발행**을 누른다.

화면 언어는 한국어와 영어이며 **파일 → 옵션**에서 바꾼다. 본문에 넣은 카드 안의 문구는 Ghost 편집기에서 온 것이라 영어로 나온다.

글은 `문서/g-writer`에 글마다 폴더 하나로 자동 저장된다. 사진과 파일은 글을 보낼 때 블로그에 올라간다.

API 키로는 회원 정보에도 접근할 수 있다. 앱은 키를 OS의 보안 저장소로 암호화해 저장한다.

설치 파일에 유료 인증서가 없어 처음 실행할 때 경고가 나온다. Windows는 **추가 정보 → 실행**, Mac은 **시스템 설정 → 개인정보 보호 및 보안 → 그래도 열기**를 누른다.

## 개발

Node.js 24 이상이 필요하다.

```bash
npm ci
npx install-electron
npm start
```

| 명령 | 내용 |
|---|---|
| `npm run typecheck` | 형식 검사 |
| `npm test` | 저장, 토큰, 오류 처리 |
| `npm run test:ghost` | Docker로 띄운 시험용 Ghost에 발행과 수정 |
| `npm run test:app` | 앱을 띄워 작성부터 발행까지 조작 (Docker) |

화면의 말은 한국어로 쓰고 `t('…')`로 감싼 뒤 `src/shared/en.ts`에 영어를 넣는다. 빠지면 `npm test`가 알려 준다.

## 배포

`package.json`의 버전을 올리고 `CHANGELOG.md`를 쓴 뒤 `./build.sh`를 실행한다. 시험을 모두 통과하면 Windows 설치 파일을 만들고, 이를 내려받는 웹 페이지를 `harbor.nurilab.pe.kr/gwriter/g-writer:<버전>`으로 올린다. Harbor에는 최근 이미지 3개만 남긴다.

```bash
docker run -d --name g-writer-download -p 8080:80 harbor.nurilab.pe.kr/gwriter/g-writer:latest
```

Mac 파일은 Mac에서만 만들 수 있다. `.github/workflows/release.yml`이 그 일을 하며, GitHub에 공개한 뒤에 쓴다.

`src/renderer/koenig.ts`는 Ghost 편집기의 내부를 쓴다. `@tryghost/koenig-lexical`의 버전을 올리면 `npm run test:app`으로 다시 확인한다.

계획은 [docs/g-writer-plan.md](docs/g-writer-plan.md)에 있다. 라이선스는 MIT다.
