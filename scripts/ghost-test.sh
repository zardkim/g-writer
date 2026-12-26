#!/usr/bin/env bash
# 시험용 Ghost를 Docker로 띄워 발행을 시험한다. 끝나면 지운다.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
exec node --test tests/publish.ghost.ts
