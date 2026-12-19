#!/bin/bash
set -Eeuo pipefail
[[ $EUID != 0 && ( $1 == main || $1 == develop ) ]] || exit 1
export PATH=/opt/rplab/node/bin:/usr/bin:/bin
export HOME=/tmp
export GIT_TERMINAL_PROMPT=0
git clone --branch "$1" --single-branch --depth=1 --no-tags \
  https://github.com/RPLab-sg/rplab-sg.github.io.git .
git rev-parse --verify HEAD > REVISION
rm -rf -- .git
[[ -f server/start.ts && -f studio/index.html && -f app/content/settings/hero.json ]] ||
  { echo '이 브랜치에 관리자 코드와 콘텐츠 설정이 없습니다.' >&2; exit 1; }
[[ $(node -p 'process.versions.node') == "$(<.nvmrc)" ]] ||
  { echo '.nvmrc와 서버 Node 버전이 다릅니다. 설치 버전을 확인하세요.' >&2; exit 1; }
npm ci --include=dev --no-audit --no-fund
npm run check
npm run studio:test
npm run studio:build
test -s dist/studio/index.html
