#!/bin/bash
set -Eeuo pipefail
umask 077
readonly RPLAB_DATA=/srv/cnu/rplab-data
readonly ENV_FILE=$RPLAB_DATA/studio.env
readonly RELEASES=$RPLAB_DATA/releases
readonly NETWORK=rplab-proxy-network
readonly STATE=$RPLAB_DATA/releases.state
export RPLAB_DATA

fail() { printf '오류: %s\n' "$*" >&2; exit 1; }

lock_project() {
  [[ $(uname -s) == Linux && $(id -un) == deploy ]] || fail 'Linux deploy 계정으로 실행하세요.'
  docker compose version >/dev/null
  [[ ! -L $RPLAB_DATA ]] || fail '데이터 경로가 링크입니다.'
  if [[ ! -d $RPLAB_DATA ]]; then mkdir "$RPLAB_DATA"; fi
  [[ -O $RPLAB_DATA && $(stat -c %a "$RPLAB_DATA") == 700 ]] || fail '데이터 디렉터리 소유자와 권한을 확인하세요 (deploy, 700).'
  exec 9>"$RPLAB_DATA/deploy.lock"
  flock -n 9 || fail '다른 RPLab 작업이 진행 중입니다.'
  RPLAB_UID=$(id -u)
  RPLAB_GID=$(id -g)
  export RPLAB_UID RPLAB_GID
}

check_domain() {
  [[ ${#1} -le 253 && $1 =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]] ||
    fail '관리자 도메인만 소문자로 입력하세요.'
}

private_file() {
  [[ -f $1 && ! -L $1 && -O $1 && -s $1 && $(stat -c %a "$1") == 600 ]] ||
    fail "$1 파일과 권한을 확인하세요 (deploy, 600)."
}

read_config() {
  private_file "$ENV_FILE"
  RPLAB_DOMAIN=$(sed -n 's|^STUDIO_ORIGIN=https://||p' "$ENV_FILE")
  check_domain "$RPLAB_DOMAIN"
  export RPLAB_DOMAIN
  MODE=$(sed -n 's/^STUDIO_PUBLISH=//p' "$ENV_FILE")
  [[ $MODE == local || $MODE == github-main ]] || fail 'STUDIO_PUBLISH 설정을 확인하세요.'
  grep -Eq '^STUDIO_ENTRY=/studio/[a-f0-9]{36}$' "$ENV_FILE" || fail '로그인 경로를 확인하세요.'
  grep -Eq '^STUDIO_HASH=[a-f0-9]{32}:[a-f0-9]{128}$' "$ENV_FILE" || fail '비밀번호 설정을 확인하세요.'
  if [[ $MODE == github-main ]]; then
    if ! grep -Eq '^APP_ID=[0-9]+$' "$ENV_FILE" || ! grep -Eq '^INSTALLATION_ID=[0-9]+$' "$ENV_FILE"; then
      fail 'GitHub App 설정을 확인하세요.'
    fi
    private_file "$RPLAB_DATA/github-app.pem"
  fi
  [[ $(docker network inspect -f '{{.Driver}}' "$NETWORK") == bridge ]] || fail 'RPLab 프록시 네트워크를 확인하세요.'
  CURRENT='' PREVIOUS=''
  if [[ -f $STATE ]]; then
    read -r CURRENT PREVIOUS < "$STATE"
    check_release "$CURRENT"
    [[ $CURRENT != "$PREVIOUS" ]] || fail '배포 기록을 확인하세요.'
  elif [[ -n $(docker ps -aq --filter label=com.docker.compose.project=rplab) ]]; then
    fail '기존 rplab 컨테이너의 배포 기록이 없습니다.'
  fi
}

compose() {
  local release=$1 files
  shift
  files=(-f "$RELEASES/$release/docker-compose.yml")
  if [[ $MODE == github-main ]]; then files+=(-f "$RELEASES/$release/docker-compose.publish.yml"); fi
  RPLAB_IMAGE="rplab-studio:$release" docker compose --project-name rplab --env-file /dev/null "${files[@]}" "$@"
}

check_release() {
  [[ $1 =~ ^(main|develop)-[0-9a-f]{40}-[a-zA-Z0-9]+$ ]] || fail '잘못된 배포 기록입니다.'
  [[ $MODE == local || $1 == main-* ]] || fail '운영 전환 전 local 모드에서 main을 배포하세요.'
  docker image inspect "rplab-studio:$1" >/dev/null || fail "배포 이미지가 없습니다: $1"
  [[ -s $RELEASES/$1/nginx/internal.conf ]] || fail '내부 Nginx 설정이 없습니다.'
  compose "$1" config -q
}

start_release() {
  compose "$1" up -d --wait --wait-timeout 75 --no-build --pull never --force-recreate || return 1
  [[ -f $RPLAB_DATA/edge-ready ]] || return 0
  local attempt
  for ((attempt=0; attempt<10; attempt++)); do
    if curl -qfs --max-time 4 --noproxy '*' --resolve "$RPLAB_DOMAIN:443:127.0.0.1" \
      "https://$RPLAB_DOMAIN/healthz" | grep -x ok >/dev/null; then return 0; fi
    sleep 2
  done
  return 1
}

recover() {
  local rc=$?
  trap - EXIT HUP INT TERM
  if [[ -n $CURRENT ]]; then
    printf '이전 배포 복구 중: %s\n' "$CURRENT" >&2
    start_release "$CURRENT" || printf '복구 실패. RPLab 컨테이너 상태를 확인하세요.\n' >&2
  else
    compose "$NEXT" rm --stop --force nginx studio || true
  fi
  exit "$rc"
}

activate() {
  NEXT=$1
  check_release "$NEXT"
  [[ $NEXT != "$CURRENT" ]] || fail '이미 실행 중인 배포본입니다.'
  printf '%s %s\n' "$NEXT" "$CURRENT" > "$STATE.next"
  trap recover EXIT
  trap 'exit 130' HUP INT TERM
  start_release "$NEXT" || fail 'RPLab 상태 검사 실패'
  mv -f "$STATE.next" "$STATE"
  trap - EXIT HUP INT TERM
  printf '배포 완료: %s (%s)\n' "$NEXT" "$MODE"
}
