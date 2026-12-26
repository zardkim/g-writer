#!/usr/bin/env bash
# package.json의 버전을 GitHub, Gitea, Harbor에 릴리스한다. 중간에 멈추면 다시 실행한다. 끝난 단계는 건너뛴다.
# 시험과 빌드는 GitHub Actions(.github/workflows/release.yml)가 한다. 자세한 것은 docs/wiki/Release.md
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
REPO=zardkim/g-writer
API=http://localhost:8419/api/v1/repos/nuricom/g-writer # 큰 파일은 프록시를 거치지 않고 바로 올린다
VERSION="$(node -p 'require("./package.json").version')"
TAG="v$VERSION"
NAMES=()
for n in x64.exe x64.zip mac-arm64.dmg mac-x64.dmg mac-arm64.zip mac-x64.zip; do NAMES+=("g-writer-$VERSION-$n"); done
# 토큰이 프로세스 목록에 보이지 않도록 파일로 넘긴다
api() { curl -sS --fail-with-body -H @<(echo "Authorization: token $(cat ~/.gitea-token)") "$@"; }
die() { echo "$*" >&2; exit 1; }
view() { gh release view "$TAG" -R "$REPO" --json "$1" --jq "$2" 2>/dev/null || true; }
# release/의 파일을 GitHub가 알려 주는 해시와 맞춰 본다. 초안은 태그로 찾을 수 없어 번호로 읽는다
verify() {
  local sums=false; [ $# = 0 ] || sums=true
  gh api "$(view apiUrl .apiUrl)" --jq "$sums as \$sums|"'.assets[]|select(.name != "SHA256SUMS.txt" or $sums)|(.digest|ltrimstr("sha256:"))+"  "+.name' >release/github.sums
  for n in "${NAMES[@]}" "$@"; do grep -q "  $n\$" release/github.sums || die "GitHub 릴리스에 없는 파일: $n"; done
  (cd release && sha256sum -c --quiet github.sums)
  rm release/github.sums
}

# ---- GitHub: 시험, 빌드, 서명, 공개 ----
node scripts/sign.ts check
FRESH=
if [ "$(view isDraft .isDraft)" != false ]; then
  [ -z "$(git status --porcelain)" ] || die "커밋하지 않은 변경이 있습니다"
  [ "$(git branch --show-current)" = main ] || die "main 브랜치에서 실행하세요"
  grep -qx "## $VERSION" CHANGELOG.md || die "CHANGELOG.md에 $VERSION 이 없습니다"
  HEAD="$(git rev-parse HEAD)"
  # 이 커밋으로 만든 초안이 있으면 다시 만들지 않는다
  if [ "$(view targetCommitish,assets '.targetCommitish + " " + ([.assets[].name|select(startswith("g-writer-"))]|length|tostring)')" != "$HEAD ${#NAMES[@]}" ]; then
    git push -q origin main
    git push -q "https://github.com/$REPO.git" main
    last() { gh run list -R "$REPO" --workflow release.yml --event workflow_dispatch --limit 1 --json databaseId --jq '.[0].databaseId // 0'; }
    OLD_RUN="$(last)"
    gh workflow run release.yml -R "$REPO" --ref main -f publish=true
    RUN=
    for ((i = 0; i < 60; i++)); do
      RUN="$(gh run list -R "$REPO" --workflow release.yml --event workflow_dispatch --commit "$HEAD" --json databaseId --jq "[.[]|select(.databaseId > $OLD_RUN)][0].databaseId // empty")"
      [ -z "$RUN" ] || break
      sleep 2
    done
    [ -n "$RUN" ] || die "GitHub에서 빌드가 시작되지 않았습니다"
    echo "GitHub에서 시험하고 만드는 중: https://github.com/$REPO/actions/runs/$RUN"
    gh run watch "$RUN" -R "$REPO" --exit-status --interval 15 >/dev/null || { gh run view "$RUN" -R "$REPO" --log-failed | tail -60 >&2; exit 1; }
  fi
  [ "$(view targetCommitish .targetCommitish)" = "$HEAD" ] || die "초안이 이 커밋으로 만든 것이 아닙니다"
  rm -rf release
  gh release download "$TAG" -R "$REPO" -D release
  rm -f release/SHA256SUMS.txt # 서명하다 만 것
  verify
  node scripts/sign.ts
  gh release upload "$TAG" release/SHA256SUMS.txt -R "$REPO" --clobber
  gh release edit "$TAG" -R "$REPO" --draft=false --latest >/dev/null
  FRESH=1
fi

# ---- 릴리스한 파일을 받아 확인한다. Gitea와 Harbor에 같은 파일을 쓴다 ----
if [ -z "$FRESH" ]; then
  rm -rf release
  gh release download "$TAG" -R "$REPO" -D release
fi
verify SHA256SUMS.txt

# ---- Gitea ----
COMMIT="$(gh api "repos/$REPO/commits/$TAG" --jq .sha)"
git fetch -q origin
git merge-base --is-ancestor "$COMMIT" origin/main || die "Gitea에 없는 커밋입니다: $COMMIT"
OLD="$(api "$API/releases?limit=50" | TAG="$TAG" node -p 'const r = JSON.parse(require("fs").readFileSync(0)).find((r) => r.tag_name === process.env.TAG); r ? r.id + " " + r.draft : ""')"
if [[ "$OLD" == *" false" ]]; then
  echo "Gitea에는 이미 있습니다: $VERSION"
else
  [ -z "$OLD" ] || api -X DELETE "$API/releases/${OLD% *}" # 올리다 만 초안
  BODY="$(awk -v v="$VERSION" '/^## /{p=($2==v);next} p' CHANGELOG.md | TAG="$TAG" COMMIT="$COMMIT" node -p '
    const { TAG, COMMIT } = process.env
    JSON.stringify({ tag_name: TAG, target_commitish: COMMIT, name: "g-writer " + TAG.slice(1), draft: true, body: require("fs").readFileSync(0, "utf8").trim() })')"
  ID="$(api -X POST "$API/releases" -H 'Content-Type: application/json' -d "$BODY" | node -p 'JSON.parse(require("fs").readFileSync(0)).id')"
  for n in "${NAMES[@]}" SHA256SUMS.txt; do api -X POST "$API/releases/$ID/assets?name=$n" -F "attachment=@release/$n" >/dev/null; done
  api -X PATCH "$API/releases/$ID" -H 'Content-Type: application/json' -d '{"draft":false}' >/dev/null
fi

scripts/image.sh
scripts/wiki.sh
echo "https://github.com/$REPO/releases/tag/$TAG"
echo "https://gitea.nurilab.pe.kr/nuricom/g-writer/releases/tag/$TAG"
