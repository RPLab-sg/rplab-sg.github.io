#!/bin/bash
set -Eeuo pipefail
DIR=$(cd -- "$(dirname -- "$0")" && pwd -P)
# shellcheck source=scripts/server/common.sh
source "$DIR/server/common.sh"

if [[ ${1:-} == --help ]]; then
  echo 'sudo ./scripts/rollback.sh  (직전 정상 배포본으로 전환)'
  exit 0
fi
[[ $# == 0 ]] || fail '사용법: rollback.sh'
require_host
read_config
[[ -L $ROOT/current && -L $ROOT/previous ]] || fail '복구할 이전 배포본이 없습니다.'
activate "$(readlink "$ROOT/previous")"
