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
| `src/main/replace.ts` | 임시 파일에 쓰고 바꿔치기 |
| `src/preload/preload.ts` | 화면에 내어 주는 명령의 목록 |
| `src/renderer/App.tsx` | 전체 화면, 파일 메뉴, 리본 |
| `src/renderer/Panel.tsx` | 글 속성 띠와 오른쪽 창 |
| `src/renderer/koenig.ts` | 리본과 편집기 연결 |
| `src/shared` | 형식, 테마 색, 번역 |

명령을 추가할 때는 `src/shared/api.ts`의 `Api`, `preload.ts`의 목록, `main.ts`의 구현을 함께 고칩니다.

## 글 저장

DB를 쓰지 않습니다. 글 하나가 폴더 하나입니다.

```
문서/g-writer/2026-12-26-<id>/
├─ post.json   제목, 본문(Lexical), 태그, 설정, Ghost 글 ID, updated_at
└─ media/      넣은 사진과 파일의 원본
```

본문은 파일을 `gwmedia://post/<id>/<파일>` 주소로 가리킵니다. 보낼 때 파일을 올리고, **보낼 사본의 주소만** 블로그 주소로 바꿉니다.

## 글 보내기

1. 내 컴퓨터에 저장합니다.
2. 아직 올리지 않은 파일을 올립니다.
3. 블로그의 `updated_at`이 마지막으로 받은 값과 다르면 멈추고 사용자에게 묻습니다.
4. 글을 만들거나 고치고, 받은 글 ID와 `updated_at`을 저장합니다.

응답을 받지 못하면 글이 두 번 만들어질 수 있습니다. 그래서 다음에 보내기 전에 제목과 본문이 같은 글이 이미 생겼는지 확인합니다.

## 알아 둘 점

- 공개된 koenig 패키지에는 Lexical 명령의 이름이 없습니다. 카드는 노드의 `kgMenu`에 있는 명령으로, 서식은 선택 영역의 `formatText`로, 실행 취소와 목록은 단축키 이벤트로 처리합니다.
- 편집기는 `html { font-size: 62.5% }`를 전제로 합니다.
- 편집기는 비어 있는 카드에서 벗어나면 그 카드를 지웁니다.
- 글을 열기만 해도 편집기가 `direction` 값을 바꿉니다. 고친 글인지는 이 값을 빼고 비교합니다.
- 마크다운 카드가 외부 CDN에서 받으려는 파일은 CSP로 막습니다.
