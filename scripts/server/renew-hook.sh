#!/bin/bash
set -Eeuo pipefail
[[ ${RENEWED_LINEAGE:-} == /etc/letsencrypt/live/rplab-studio ]] || exit 0
dir=/etc/caddy/rplab-tls
install -d -m 0750 -o root -g caddy "$dir"
for file in fullchain.pem privkey.pem; do
  install -m 0640 -o root -g caddy "$RENEWED_LINEAGE/$file" "$dir/$file.new"
  mv -f "$dir/$file.new" "$dir/$file"
done
if [[ ${1:-} != --initial ]]; then
  caddy validate --config /etc/caddy/Caddyfile
  systemctl restart caddy
fi
