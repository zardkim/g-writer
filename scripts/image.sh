#!/usr/bin/env bash
# release/의 설치 파일로 내려받기 페이지 이미지를 만들어 Harbor에 올리고 최근 3개만 남긴다. scripts/release.sh가 부른다.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
export DOCKER_CONFIG="$HOME/.docker-harbor/gwriter"
VERSION=$(node -p 'require("./package.json").version')
IMAGE=harbor.nurilab.pe.kr/gwriter/g-writer
LOCAL=localhost:8992/gwriter/g-writer # 같은 Harbor. 큰 이미지가 외부 프록시를 거치지 않게 한다
if docker manifest inspect --insecure "$LOCAL:$VERSION" >/dev/null 2>&1; then
  echo "Harbor에는 이미 있습니다: $VERSION"
else
  node scripts/site.ts
  docker build --pull -q -t "$IMAGE:$VERSION" -t "$IMAGE:latest" -t "$LOCAL:$VERSION" -t "$LOCAL:latest" deploy
  docker push -q "$LOCAL:latest"
  docker push -q "$LOCAL:$VERSION" # 이 태그가 있으면 끝난 것으로 본다
fi
node scripts/harbor-clean.ts
# 이 컴퓨터에도 최근 3개 버전만 남긴다
docker images "$IMAGE" --format '{{.Tag}}' | { grep -vx latest || true; } | sort -rV | tail -n +4 | while read -r t; do docker rmi "$IMAGE:$t" "$LOCAL:$t" || true; done
