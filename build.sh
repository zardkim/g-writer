#!/usr/bin/env bash
# 시험 → Windows 설치 파일 → 내려받기 페이지 이미지 → Harbor. 버전은 package.json을 따른다.
#   ./build.sh          모두 하고 푸시한다
#   ./build.sh --local  푸시하지 않는다
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
export DOCKER_CONFIG="$HOME/.docker-harbor/gwriter"
VERSION=$(node -p 'require("./package.json").version')
IMAGE=harbor.nurilab.pe.kr/gwriter/g-writer
LOCAL=localhost:8992/gwriter/g-writer # 같은 Harbor. 큰 이미지가 외부 프록시를 거치지 않게 한다
PUSH=1; [ "${1:-}" = --local ] && PUSH=
# manifest inspect가 실패하면 없는 버전이다
if [ -n "$PUSH" ] && docker manifest inspect --insecure "$LOCAL:$VERSION" >/dev/null 2>&1; then echo "$VERSION 은 이미 Harbor에 있습니다. package.json의 버전을 올리세요"; exit 1; fi

echo "== 시험"
npm run build >/dev/null
pids=(); for c in typecheck test test:ghost; do npm run -s "$c" & pids+=($!); done; scripts/e2e.sh & pids+=($!)
for p in "${pids[@]}"; do wait "$p"; done

echo "== Windows 설치 파일"
scripts/windows.sh

echo "== 이미지 $VERSION"
node scripts/site.ts
docker build -q -t "$IMAGE:$VERSION" -t "$IMAGE:latest" -t "$LOCAL:$VERSION" -t "$LOCAL:latest" deploy
[ -n "$PUSH" ] || exit 0
docker push -q "$LOCAL:$VERSION"
docker push -q "$LOCAL:latest"
node scripts/harbor-clean.ts
# 이 컴퓨터에도 최근 3개 버전만 남긴다
docker images "$IMAGE" --format '{{.Tag}}' | grep -vx latest | sort -rV | tail -n +4 | while read -r t; do docker rmi "$IMAGE:$t" "$LOCAL:$t" || true; done
echo "완료: $IMAGE:$VERSION"
