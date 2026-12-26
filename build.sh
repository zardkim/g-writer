#!/usr/bin/env bash
# 이 컴퓨터에서 모두 시험하고 Windows 파일을 만들어 본다. 아무 데도 올리지 않는다. 릴리스는 scripts/release.sh
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
npm run build >/dev/null
pids=(); for c in typecheck test test:ghost; do npm run -s "$c" & pids+=($!); done; scripts/e2e.sh & pids+=($!)
for p in "${pids[@]}"; do wait "$p"; done
scripts/windows.sh
ls -l release/*.exe release/*.zip
