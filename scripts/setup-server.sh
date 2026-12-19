#!/bin/bash
set -Eeuo pipefail
DIR=$(cd -- "$(dirname -- "$0")" && pwd -P)
# shellcheck source=scripts/server/common.sh
source "$DIR/server/common.sh"

if [[ ${1:-} == --help ]]; then
  echo 'sudo ./scripts/setup-server.sh <서버 공인 IPv4>  (Ubuntu 24.04 전용 서버)'
  exit 0
fi
[[ $# == 1 && $1 =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || fail '사용법: setup-server.sh <서버 공인 IPv4>'
IP=$1
for octet in ${IP//./ }; do
  if [[ $octet == 0?* ]] || ((10#$octet > 255)); then fail 'IPv4 주소를 확인하세요.'; fi
done
require_host
cd "$DIR/.."
version=$(<.nvmrc)
[[ $version =~ ^26\.[0-9]+\.[0-9]+$ ]] || fail '.nvmrc를 확인하세요.'
case $(uname -m) in
  x86_64) arch=x64 ;;
  aarch64) arch=arm64 ;;
  *) fail 'x86_64 또는 arm64 서버가 필요합니다.' ;;
esac

if [[ -f /etc/rplab/ip ]]; then
  [[ $(cat /etc/rplab/ip) == "$IP" ]] || fail '기존 서버 IP와 다릅니다.'
  if [[ -f /etc/caddy/Caddyfile ]]; then
    grep -Fxq '# Managed by RPLab' /etc/caddy/Caddyfile || fail '기존 Caddy 설정을 확인하세요.'
  fi
else
  for path in "$ROOT" /etc/rplab /etc/caddy/Caddyfile "/etc/systemd/system/$SERVICE" \
      /var/lib/rplab /var/www/rplab-acme /etc/caddy/rplab-tls /etc/letsencrypt/live/rplab-studio /etc/letsencrypt/renewal-hooks/deploy/rplab-studio; do
    [[ ! -e $path && ! -L $path ]] || fail "기존 경로를 확인하세요: $path"
  done
  for account in rplab rplab-build; do
    if id "$account" >/dev/null 2>&1; then fail "기존 사용자: $account"; fi
  done
  command -v ss >/dev/null || fail '포트 확인을 위해 iproute2 패키지가 필요합니다.'
  ports=$(ss -H -ltn '( sport = :80 or sport = :443 or sport = :4180 )')
  [[ -z $ports ]] || fail '80, 443 또는 4180 포트가 이미 사용 중입니다.'
  install -d -m 0750 /etc/rplab
  printf '%s\n' "$IP" >/etc/rplab/ip
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y --no-install-recommends ca-certificates curl git xz-utils libatomic1 openssl snapd sqlite3
systemctl enable --now snapd.socket
snap wait system seed.loaded
if ! snap list certbot >/dev/null 2>&1; then snap install certbot --classic; fi
CERTBOT=/snap/bin/certbot
cb_version=$("$CERTBOT" --version | awk '{print $2}')
dpkg --compare-versions "$cb_version" ge 5.4.0 || fail 'Certbot 5.4 이상이 필요합니다.'
systemctl is-active --quiet snap.certbot.renew.timer || fail 'Certbot 자동 갱신 타이머를 확인하세요.'

if ! id rplab >/dev/null 2>&1; then
  useradd --system --user-group --home-dir /var/lib/rplab --no-create-home --shell /usr/sbin/nologin rplab
fi
if ! id rplab-build >/dev/null 2>&1; then
  useradd --system --user-group --no-create-home --shell /usr/sbin/nologin rplab-build
fi
install -d -m 0750 -o root -g rplab /etc/rplab
install -d -m 0700 -o rplab -g rplab /var/lib/rplab
install -d -m 0755 "$ROOT/bin/server" "$RELEASES" /var/www/rplab-acme
install -m 0755 scripts/deploy.sh scripts/rollback.sh "$ROOT/bin/"
install -m 0755 scripts/server/{common,build}.sh "$ROOT/bin/server/"

temp=$(mktemp -d)
trap 'rm -rf -- "$temp"' EXIT
if [[ ! -e $ROOT/node ]]; then
  archive="node-v$version-linux-$arch.tar.xz"
  awk -v f="$archive" '$2 == f {print}' scripts/server/node.sha256 > "$temp/checksum"
  [[ -s $temp/checksum ]] || fail '해당 Node 버전의 체크섬이 없습니다.'
  (
    cd "$temp"
    curl -q -fsS --retry 3 --max-time 300 -O "https://nodejs.org/dist/v$version/$archive"
    sha256sum --check --strict checksum
    mkdir node
    tar -xJf "$archive" --strip-components=1 --no-same-owner -C node
    mv -T node "$ROOT/node"
  )
fi
[[ $("$ROOT/node/bin/node" -p 'process.versions.node') == "$version" ]] ||
  fail '설치된 Node 버전과 .nvmrc가 다릅니다.'

if [[ ! -f $ENV_FILE ]]; then
  read -rp '관리자 이메일: ' email
  [[ $email =~ ^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$ ]] || fail '이메일 형식을 확인하세요.'
  read -rsp '관리자 비밀번호 (16~256자): ' password
  printf '\n'
  read -rsp '비밀번호 다시 입력: ' repeat
  printf '\n'
  [[ $password == "$repeat" ]] || fail '비밀번호가 다릅니다.'
  hash=$(printf '%s' "$password" | "$ROOT/node/bin/node" server/password.ts)
  unset password repeat
  entry="/studio/$(openssl rand -hex 18)"
  cat > "$temp/studio.env" <<ENV
STUDIO_ORIGIN=https://$IP
STUDIO_PORT=4180
STUDIO_ENTRY=$entry
STUDIO_EMAIL=$email
STUDIO_HASH=$hash
STUDIO_PUBLISH=local
APP_ID=
INSTALLATION_ID=
APP_KEY_FILE=/etc/rplab/github-app.pem
ENV
  install -m 0600 -o root -g root "$temp/studio.env" "$ENV_FILE"
fi
read_config
install -m 0644 scripts/server/rplab-studio.service "/etc/systemd/system/$SERVICE"
systemctl daemon-reload
systemctl enable "$SERVICE"

apply_proxy() {
  caddy fmt --overwrite "$temp/Caddyfile"
  caddy validate --config "$temp/Caddyfile"
  install -m 0644 "$temp/Caddyfile" /etc/caddy/Caddyfile
  systemctl enable caddy
  systemctl restart caddy
}

apt-get install -y --no-install-recommends caddy
sed "s/@IP@/$IP/g" scripts/server/Caddyfile > "$temp/full"
lineage=/etc/letsencrypt/live/rplab-studio
if [[ ! -s $lineage/fullchain.pem ]]; then
  sed '/^https:/,$d' "$temp/full" > "$temp/Caddyfile"
  apply_proxy
  "$CERTBOT" certonly --webroot --webroot-path /var/www/rplab-acme \
    --cert-name rplab-studio --preferred-profile shortlived --ip-address "$IP"
fi
openssl x509 -in "$lineage/fullchain.pem" -checkip "$IP" -noout | grep -F 'does match' >/dev/null ||
  fail '인증서 IP를 확인하세요.'
hook=/etc/letsencrypt/renewal-hooks/deploy/rplab-studio
install -D -m 0755 scripts/server/renew-hook.sh "$hook"
RENEWED_LINEAGE="$lineage" "$hook" --initial
cp "$temp/full" "$temp/Caddyfile"
apply_proxy
printf '설정 완료. 배포 명령: sudo /opt/rplab/bin/deploy.sh\n'
printf '로그인 주소 확인: sudo grep ^STUDIO_ENTRY= /etc/rplab/studio.env\n'
