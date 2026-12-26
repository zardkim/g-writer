#!/usr/bin/env bash
# 빌드한 앱을 가상 화면에서 실행해 시험용 Ghost로 글을 보낸다. 앱은 시험용 Ghost 말고는 아무 데도 연결하지 못한다.
#   npm run build && scripts/e2e.sh [화면을 저장할 폴더]
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
exec node tests/e2e/run.ts "$@"
