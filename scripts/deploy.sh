#!/bin/bash
set -Eeuo pipefail
DIR=$(cd -- "$(dirname -- "$0")" && pwd -P)
# shellcheck source=scripts/server/common.sh
source "$DIR/server/common.sh"

branch=${1:-main}
[[ $# -le 1 && ( $branch == main || $branch == develop ) ]] || fail '사용법: ./scripts/deploy.sh [main|develop]'
lock_project
read_config
[[ $branch == main || $MODE == local ]] || fail '운영 모드는 main만 배포할 수 있습니다.'

stage=$(mktemp -d "$RPLAB_DATA/build.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
(umask 022; GIT_TERMINAL_PROMPT=0 git clone --quiet --depth=1 --single-branch --no-tags --branch "$branch" \
  https://github.com/RPLab-sg/rplab-sg.github.io.git "$stage")
sha=$(git -C "$stage" rev-parse --verify HEAD)
release="$branch-$sha-${stage##*.}"
[[ -f $stage/Dockerfile && -s $stage/docker-compose.yml && -s $stage/nginx/internal.conf ]] ||
  fail '이 브랜치에 Docker 배포 구성이 없습니다.'
docker build --label "org.opencontainers.image.revision=$sha" -t "rplab-studio:$release" "$stage"
mkdir -p "$RELEASES/$release/nginx"
install -m 0600 "$stage"/docker-compose{,.publish}.yml "$RELEASES/$release/"
install -m 0644 "$stage/nginx/internal.conf" "$RELEASES/$release/nginx/internal.conf"
compose "$release" pull --policy missing nginx
rm -rf -- "$stage"
trap - EXIT
activate "$release"
