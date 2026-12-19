#!/bin/bash
set -Eeuo pipefail
DIR=$(cd -- "$(dirname -- "$0")" && pwd -P)
# shellcheck source=scripts/server/common.sh
source "$DIR/server/common.sh"

[[ $# == 1 ]] || fail '사용법: ./scripts/setup-server.sh <공인 IPv4 또는 도메인>'
check_host "$1"
lock_project
cd "$DIR/.."
mkdir -p "$RPLAB_DATA/storage" "$RELEASES"

if [[ -e $ENV_FILE ]]; then
  private_file "$ENV_FILE"
  grep -Fxq "STUDIO_ORIGIN=https://$1" "$ENV_FILE" || fail '기존 관리자 주소와 다릅니다. IP 전환은 scripts/migrate-origin.sh를 사용하세요.'
else
  version=$(<.nvmrc)
  [[ $version =~ ^26\.[0-9]+\.[0-9]+$ ]] || fail '.nvmrc를 확인하세요.'
  read -rp '관리자 이메일: ' email
  [[ $email =~ ^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$ ]] || fail '이메일 형식을 확인하세요.'
  read -rsp '관리자 비밀번호 (16~256자): ' password
  printf '\n'
  read -rsp '비밀번호 확인: ' repeat
  printf '\n'
  [[ $password == "$repeat" ]] || fail '비밀번호가 다릅니다.'
  hash=$(printf '%s' "$password" | docker run --rm -i --network none --read-only --cap-drop ALL \
    --user "$RPLAB_UID:$RPLAB_GID" -v "$PWD/server:/server:ro" "node:$version-bookworm-slim" node /server/password.ts)
  unset password repeat
  entry="/admin-$(openssl rand -hex 18)"
  tmp=$(mktemp "$RPLAB_DATA/credentials.XXXXXXXX")
  trap 'rm -f -- "$tmp"' EXIT
  cat > "$tmp" <<ENV
STUDIO_ORIGIN=https://$1
STUDIO_ENTRY=$entry
STUDIO_EMAIL=$email
STUDIO_HASH=$hash
STUDIO_PUBLISH=local
APP_ID=
INSTALLATION_ID=
ENV
  mv "$tmp" "$ENV_FILE"
  trap - EXIT
fi

if ! docker network inspect "$NETWORK" >/dev/null 2>&1; then
  docker network create --driver bridge --label infra.owner=rplab "$NETWORK" >/dev/null
fi
read_config
printf 'RPLab 설정 완료. 로그인 경로 확인: grep ^STUDIO_ENTRY= %s\n' "$ENV_FILE"
