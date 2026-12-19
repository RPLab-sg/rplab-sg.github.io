#!/bin/bash
set -Eeuo pipefail
DIR=$(cd -- "$(dirname -- "$0")" && pwd -P)
# shellcheck source=scripts/server/common.sh
source "$DIR/server/common.sh"

[[ $# == 1 ]] || fail '사용법: ./scripts/migrate-origin.sh <공인 IPv4|--restore>'
lock_project
read_config migrate
backup=$ORIGIN_BACKUP
ready=$EDGE_READY
tmp=$(mktemp -d "$RPLAB_DATA/origin.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
[[ ! -L $ready && ! -L $backup ]] || fail '설정 경로를 확인하세요.'
grep -Ev '^STUDIO_(ENTRY|ORIGIN)=' "$ENV_FILE" > "$tmp/rest"

if [[ $1 == --restore ]]; then
  private_file "$backup/previous"
  host=$(sed -n 's|^STUDIO_ORIGIN=https://||p' "$backup/previous")
  check_host "$host"
  [[ ! $host =~ ^[0-9.]+$ ]] || fail '도메인 백업을 확인하세요.'
  [[ ! -e $ready || ( -f $ready && $(<"$ready") == "$host" ) ]] || fail '공인 IP 라우팅을 먼저 해제하세요.'
  [[ $(wc -l < "$backup/previous") == 2 ]] || fail '주소 백업을 확인하세요.'
  grep -Eq '^STUDIO_ENTRY=/(admin-|studio/)[a-f0-9]{36}$' "$backup/previous" ||
    fail '주소 백업을 확인하세요.'
  cat "$backup/previous" "$tmp/rest" > "$tmp/env"
  printf '%s\n' "$host" > "$tmp/ready"
  touch "$backup/restoring"
  mv -f "$tmp/env" "$ENV_FILE"
  mv -f "$tmp/ready" "$ready"
else
  check_host "$1"
  [[ $1 =~ ^[0-9.]+$ && ! $RPLAB_DOMAIN =~ ^[0-9.]+$ ]] || fail '도메인에서 공인 IPv4로만 전환합니다.'
  [[ ! -e $backup ]] || fail '이전 주소 백업이 있습니다.'
  mkdir "$tmp/backup"
  grep -E '^STUDIO_(ORIGIN|ENTRY)=' "$ENV_FILE" > "$tmp/backup/previous"
  [[ $(wc -l < "$tmp/backup/previous") == 2 ]] || fail '주소 설정이 중복되었습니다.'
  entry=$(openssl rand -hex 18)
  [[ $entry =~ ^[a-f0-9]{36}$ ]] || fail '로그인 경로 생성 실패'
  printf 'STUDIO_ORIGIN=https://%s\nSTUDIO_ENTRY=/admin-%s\n' "$1" "$entry" > "$tmp/env"
  cat "$tmp/rest" >> "$tmp/env"
  check_edge_marker
  mv "$tmp/backup" "$backup"
  rm -f -- "$ready"
  mv -f "$tmp/env" "$ENV_FILE"
fi
printf '주소 설정 완료. 같은 브랜치로 RPLab을 다시 배포하세요.\n'
