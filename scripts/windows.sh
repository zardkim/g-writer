#!/usr/bin/env bash
# Linux에서 Windows 설치 파일(exe)과 zip을 만든다. 설치 파일을 만들 때 wine이 필요해 컨테이너를 쓴다.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
rm -rf release
mkdir -p "$HOME/.cache/electron" "$HOME/.cache/electron-builder"
docker run --rm --init -u "$(id -u):$(id -g)" -e HOME=/tmp/home -e WINEPREFIX=/tmp/home/wine -e WINEDEBUG=-all -e ELECTRON_CACHE=/cache/electron -e ELECTRON_BUILDER_CACHE=/cache/electron-builder \
  -v "$PWD":/project -v "$HOME/.cache/electron":/cache/electron -v "$HOME/.cache/electron-builder":/cache/electron-builder -v "$(dirname "$(dirname "$(readlink -f "$(which node)")")")":/node:ro -w /project \
  electronuserland/builder:wine bash -c 'mkdir -p "$HOME" && PATH=/node/bin:$PATH node node_modules/electron-builder/cli.js --win --x64 --publish never'
