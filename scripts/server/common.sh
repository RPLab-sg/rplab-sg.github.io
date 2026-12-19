#!/bin/bash
set -Eeuo pipefail
umask 022
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
readonly ROOT=/opt/rplab
readonly RELEASES=$ROOT/releases
readonly ENV_FILE=/etc/rplab/studio.env
readonly SERVICE=rplab-studio.service

fail() { printf '오류: %s\n' "$*" >&2; exit 1; }

require_host() {
  [[ $(uname -s) == Linux && $EUID == 0 && -d /run/systemd/system ]] ||
    fail 'Ubuntu 24.04 서버에서 sudo로 실행하세요.'
  if ! grep -qx 'ID=ubuntu' /etc/os-release || ! grep -Fxq 'VERSION_ID="24.04"' /etc/os-release; then
    fail '지원하는 서버 OS는 Ubuntu 24.04입니다.'
  fi
  exec 9>/run/rplab-studio.lock
  flock -n 9 || fail '다른 설정 또는 배포 작업이 진행 중입니다.'
}

read_config() {
  [[ -r $ENV_FILE && -d $RELEASES ]] || fail 'setup-server.sh를 먼저 실행하세요.'
  IP=$(cat /etc/rplab/ip)
  ENTRY=$(sed -n 's/^STUDIO_ENTRY=//p' "$ENV_FILE")
  MODE=$(sed -n 's/^STUDIO_PUBLISH=//p' "$ENV_FILE")
  [[ $IP =~ ^[0-9.]+$ && $ENTRY =~ ^/studio/[a-z0-9-]{6,80}$ ]] ||
    fail '관리자 IP 또는 로그인 경로를 확인하세요.'
  grep -Fxq "STUDIO_ORIGIN=https://$IP" "$ENV_FILE" || fail 'STUDIO_ORIGIN이 서버 IP와 다릅니다.'
  [[ $MODE == local || $MODE == github-main ]] || fail 'STUDIO_PUBLISH 설정을 확인하세요.'
  grep -Fxq 'STUDIO_PORT=4180' "$ENV_FILE" || fail '관리자 내부 포트는 4180이어야 합니다.'
  if [[ $MODE == github-main ]]; then
    if ! grep -Eq '^APP_ID=[0-9]+$' "$ENV_FILE" || ! grep -Eq '^INSTALLATION_ID=[0-9]+$' "$ENV_FILE" ||
      ! grep -Fxq 'APP_KEY_FILE=/etc/rplab/github-app.pem' "$ENV_FILE" ||
      [[ $(stat -c '%U:%G:%a' /etc/rplab/github-app.pem) != root:rplab:640 ]]; then
      fail 'GitHub App 설정과 키 권한을 확인하세요.'
    fi
  fi
}

check_release() {
  local dir=$1
  [[ $dir == "$RELEASES/"* && ${dir##*/} =~ ^(main|develop)-[a-f0-9]{40}-[a-zA-Z0-9]+$ &&
      $dir == "$RELEASES/${dir##*/}" && -d $dir && ! -L $dir &&
      -s $dir/server/start.ts && -s $dir/dist/studio/index.html ]] || fail "유효하지 않은 배포본: $dir"
  [[ $MODE == local || $dir == "$RELEASES/main-"* ]] || fail '운영 모드에서는 main 배포본만 사용할 수 있습니다.'
}

link_release() {
  local dir=$1 name=$2 tmp="$ROOT/.link-$$"
  ln -s -- "$dir" "$tmp" && mv -Tf -- "$tmp" "$ROOT/$name"
}

healthy() {
  local attempt
  for ((attempt=0; attempt<15; attempt++)); do
    if systemctl is-active --quiet "$SERVICE" &&
      printf 'url = "https://%s%s"\n' "$IP" "$ENTRY" |
      curl -q -fs --noproxy '*' --connect-to "$IP:443:127.0.0.1:443" --max-time 3 -K - |
      grep -F 'name="password"' >/dev/null; then
      return 0
    fi
    sleep 1
  done
  return 1
}

restart_and_check() {
  systemctl reset-failed "$SERVICE" >/dev/null 2>&1 || :
  systemctl restart "$SERVICE" && healthy
}

recover_release() {
  local rc=$?
  trap - EXIT INT TERM HUP
  if [[ -n $OLD ]]; then
    printf '이전 배포본으로 복구 중: %s\n' "${OLD##*/}" >&2
    if link_release "$OLD" current && restart_and_check; then
      printf '이전 배포본 복구 완료\n' >&2
    else
      printf '자동 복구 실패. journalctl -u %s 로 확인하세요.\n' "$SERVICE" >&2
    fi
  else
    systemctl stop "$SERVICE" || :
    if [[ -L $ROOT/current ]]; then unlink "$ROOT/current"; fi
    printf '첫 배포에 실패하여 서비스를 중지했습니다.\n' >&2
  fi
  exit "$rc"
}

activate() {
  local next=$1
  check_release "$next"
  OLD=''
  if [[ -L $ROOT/current ]]; then
    OLD=$(readlink "$ROOT/current")
    check_release "$OLD"
    [[ $OLD != "$next" ]] || fail '이미 실행 중인 배포본입니다.'
  elif [[ -e $ROOT/current ]]; then
    fail 'current가 심볼릭 링크가 아닙니다.'
  fi
  trap recover_release EXIT
  trap 'exit 130' INT TERM HUP
  link_release "$next" current
  restart_and_check || fail '서비스 시작 또는 HTTPS 로그인 화면 검사 실패'
  if [[ -n $OLD ]]; then link_release "$OLD" previous; fi
  trap - EXIT INT TERM HUP
  printf '배포본 전환 완료: %s (%s)\n' "${next##*/}" "$MODE"
}
