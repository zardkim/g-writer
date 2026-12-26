# 릴리스

Gitea와 GitHub에 같은 파일 4개와 서명한 해시 목록을 올리고, 내려받기 페이지 이미지를 Harbor에 올립니다.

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
| 2 | GitHub Actions가 Windows와 Intel Mac에서 시험하고 파일을 만든 뒤, 설치와 업데이트 교체까지 확인합니다. 모두 통과하면 GitHub에 공개하지 않은 초안을 만듭니다 |
| 3 | 초안의 파일을 받아 SHA-256을 확인하고, 이 서버의 키로 `SHA256SUMS.txt`에 서명한 뒤 공개합니다 |
| 4 | 같은 파일을 Gitea에 릴리스합니다 |
| 5 | 같은 파일로 내려받기 페이지를 만들어 Harbor에 올리고, 최근 이미지 3개만 남깁니다 |

소스의 정본은 Gitea입니다. GitHub에는 릴리스할 때 올립니다.

공개하지 않고 빌드만 확인하려면 다음을 실행합니다. 결과는 GitHub의 실행 기록에 14일 남습니다.

```bash
gh workflow run release.yml -R zardkim/g-writer --ref main -f publish=false
```

## 파일

| 파일 | 대상 |
|---|---|
| `g-writer-<버전>-x64.exe`, `-x64.zip` | Windows |
| `g-writer-<버전>-mac-x64.dmg`, `.zip` | Intel Mac |

| `SHA256SUMS.txt` | 위 파일의 SHA-256. 마지막 줄이 업데이트 서명입니다. `sha256sum -c SHA256SUMS.txt`로 확인할 수 있습니다 |

Apple Silicon용(`mac-arm64`)은 GitHub의 실행기를 받기 어려워 0.6.2부터 만들지 않습니다. 다시 만들려면 `release.yml`의 matrix와 파일 목록, `release.sh`의 `NAMES`, `site.ts`의 `LABEL`에 넣습니다. 앱의 업데이트 코드는 그대로 두어, 파일을 다시 올리면 0.6.1 이하의 Apple Silicon용 앱도 업데이트를 받습니다.

유료 인증서가 없습니다. Mac 앱은 임시(ad-hoc) 서명만 합니다.

파일 이름은 앱의 업데이트가 찾는 이름입니다. 바꾸면 이전 버전이 새 버전을 찾지 못합니다.

## 서명 키

앱은 `src/main/update.ts`의 공개 키(`UPDATE_KEY`)로 서명을 확인하고, 맞지 않으면 업데이트하지 않습니다. 0.6.2부터 확인합니다.

- 개인 키는 릴리스하는 서버의 `~/.config/g-writer-release/update-key.pem`(권한 600)에만 있습니다. 저장소, GitHub, Harbor에 올리지 않습니다.
- **사본을 다른 곳에 보관하세요.** 키를 잃으면 이미 설치한 앱에 업데이트를 보낼 수 없고, 사용자가 새 버전을 직접 받아 설치해야 합니다.
- `node scripts/sign.ts check`는 키가 앱의 공개 키와 맞는지 봅니다. 릴리스할 때마다 먼저 실행됩니다.
- GitHub 계정만 뚫린 경우를 막습니다. 이 서버가 뚫리면 막지 못합니다.

## 내려받기 페이지

```bash
docker run -d --name g-writer-download -p 8080:80 harbor.nurilab.pe.kr/gwriter/g-writer:latest
```

## 필요한 권한

| 대상 | 위치 |
|---|---|
| Gitea | `~/.gitea-token` (저장소 쓰기) |
| GitHub | `gh auth login` |
| 업데이트 서명 | `~/.config/g-writer-release/update-key.pem` |
| Harbor | `~/.docker-harbor/gwriter`. `harbor.nurilab.pe.kr`와 `localhost:8992`에 모두 로그인하고, 로봇 계정에 Artifact 삭제 권한이 있어야 합니다 |
