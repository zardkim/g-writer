# 릴리스

Gitea와 GitHub에 같은 파일 6개를 올리고, 내려받기 페이지 이미지를 Harbor에 올립니다.

1. `package.json`의 버전을 올립니다. `npm version <버전> --no-git-tag-version`을 쓰면 `package-lock.json`도 함께 바뀝니다.
2. `CHANGELOG.md`에 `## <버전>`과 바뀐 점을 적습니다. 이 내용이 릴리스 설명이 됩니다.
3. 커밋하고 실행합니다.

```bash
scripts/release.sh
```

중간에 멈추면 다시 실행합니다. 끝난 단계는 건너뜁니다.

## 하는 일

| 순서 | 내용 |
|---|---|
| 1 | 소스를 Gitea와 GitHub의 `main`에 올립니다 |
| 2 | GitHub Actions가 Windows, Apple Silicon Mac, Intel Mac에서 시험하고 파일을 만든 뒤, 설치와 업데이트 교체까지 확인합니다. 모두 통과하면 GitHub에 릴리스합니다 |
| 3 | GitHub의 파일을 받아 SHA-256을 확인하고 Gitea에 릴리스합니다 |
| 4 | 같은 파일로 내려받기 페이지를 만들어 Harbor에 올리고, 최근 이미지 3개만 남깁니다 |

소스의 정본은 Gitea입니다. GitHub에는 릴리스할 때 올립니다.

공개하지 않고 빌드만 확인하려면 다음을 실행합니다. 결과는 GitHub의 실행 기록에 14일 남습니다.

```bash
gh workflow run release.yml -R zardkim/g-writer --ref main -f publish=false
```

## 파일

| 파일 | 대상 |
|---|---|
| `g-writer-<버전>-x64.exe`, `-x64.zip` | Windows |
| `g-writer-<버전>-mac-arm64.dmg`, `.zip` | Apple Silicon Mac |
| `g-writer-<버전>-mac-x64.dmg`, `.zip` | Intel Mac |

유료 인증서가 없습니다. Mac 앱은 임시(ad-hoc) 서명만 합니다.

파일 이름은 앱의 업데이트가 찾는 이름입니다. 바꾸면 이전 버전이 새 버전을 찾지 못합니다.

## 내려받기 페이지

```bash
docker run -d --name g-writer-download -p 8080:80 harbor.nurilab.pe.kr/gwriter/g-writer:latest
```

## 필요한 권한

| 대상 | 위치 |
|---|---|
| Gitea | `~/.gitea-token` (저장소 쓰기) |
| GitHub | `gh auth login` |
| Harbor | `~/.docker-harbor/gwriter`. `harbor.nurilab.pe.kr`와 `localhost:8992`에 모두 로그인하고, 로봇 계정에 Artifact 삭제 권한이 있어야 합니다 |
