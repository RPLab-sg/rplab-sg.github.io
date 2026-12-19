#!/bin/bash
set -Eeuo pipefail
DIR=$(cd -- "$(dirname -- "$0")" && pwd -P)
# shellcheck source=scripts/server/common.sh
source "$DIR/server/common.sh"

if [[ ${1:-} == --help ]]; then
  echo 'sudo ./scripts/deploy.sh [main|develop]  (기본 main, develop은 테스트 모드 전용)'
  exit 0
fi
branch=${1:-main}
[[ $# -le 1 && ( $branch == main || $branch == develop ) ]] || fail '사용법: deploy.sh [main|develop]'
require_host
read_config
[[ $branch == main || $MODE == local ]] || fail '운영 모드는 main만 배포할 수 있습니다.'

stage=$(mktemp -d "$RELEASES/.build-XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
chown rplab-build:rplab-build "$stage"
printf '%s 다운로드 및 빌드\n' "$branch"
systemd-run --quiet --wait --collect --pipe --unit="rplab-build-$$" \
  -p User=rplab-build -p Group=rplab-build -p NoNewPrivileges=yes \
  -p ProtectSystem=strict -p ProtectHome=yes -p PrivateTmp=yes \
  -p "ReadWritePaths=$stage" -p "WorkingDirectory=$stage" -p RuntimeMaxSec=1800 \
  /opt/rplab/bin/server/build.sh "$branch"

chown -hR root:root "$stage"
[[ -f $stage/REVISION && ! -L $stage/REVISION ]] || fail '커밋 정보가 없습니다.'
sha=$(cat "$stage/REVISION")
[[ $sha =~ ^[0-9a-f]{40}$ ]] || fail '잘못된 커밋 정보입니다.'
chmod -R u=rwX,go=rX "$stage"
release="$RELEASES/$branch-$sha-${stage##*-}"
mv -T -- "$stage" "$release"
trap - EXIT
activate "$release"
