#!/bin/bash
set -Eeuo pipefail
DIR=$(cd -- "$(dirname -- "$0")" && pwd -P)
# shellcheck source=scripts/server/common.sh
source "$DIR/server/common.sh"

[[ $# == 0 ]] || fail '사용법: ./scripts/rollback.sh'
lock_project
read_config
[[ -n $PREVIOUS ]] || fail '복구할 이전 배포본이 없습니다.'
activate "$PREVIOUS"
