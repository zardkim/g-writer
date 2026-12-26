#!/usr/bin/env bash
# docs/wiki의 문서를 Gitea 위키에 올린다. 웹에서 따로 만든 페이지는 지우지 않는다.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
DIR="$(mktemp -d)"
trap 'rm -rf "$DIR"' EXIT
git clone -q https://gitea.nurilab.pe.kr/nuricom/g-writer.wiki.git "$DIR/w"
cp docs/wiki/*.md "$DIR/w/"
git -C "$DIR/w" add -A
if git -C "$DIR/w" diff --cached --quiet; then echo "위키: 바뀐 것이 없습니다"; exit; fi
git -C "$DIR/w" commit -qm "${1:-문서 갱신}"
git -C "$DIR/w" push -q origin HEAD
echo "위키: https://gitea.nurilab.pe.kr/nuricom/g-writer/wiki"
