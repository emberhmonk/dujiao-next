#!/usr/bin/env bash
# Bootstrap the checked-out fork on a VPS without changing existing credentials.
set -euo pipefail
umask 077
cd "$(dirname "${BASH_SOURCE[0]}")/.."

die() { printf '%s\n' "$*" >&2; exit 1; }
valid_domain() {
  [[ ${#1} -le 253 && "$1" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$ ]]
}
[[ $# -eq 2 ]] || die 'Usage: bash scripts/start-vps.sh SHOP_DOMAIN ADMIN_DOMAIN'
shop_domain="$1"
admin_domain="$2"
if ! valid_domain "$shop_domain" || ! valid_domain "$admin_domain"; then
  die 'Use lowercase DNS hostnames without https:// or paths.'
fi
[[ "$shop_domain" != "$admin_domain" ]] || die 'The storefront and admin must use different hostnames.'
[[ $(id -u) -eq 0 ]] || die 'Run this installer as root.'
for tool in docker systemctl systemd-run openssl swapon flock; do
  command -v "$tool" >/dev/null || die "Required tool is missing: $tool"
done
exec 9>.vps-install.lock
flock -n 9 || die 'Another installer is preparing this checkout.'
docker compose version >/dev/null
docker info >/dev/null
if systemctl is-active --quiet chion-install.service; then
  printf 'Installation is already running. Check /var/log/chion-install.log\n'
  exit 0
fi

if [[ ! -e .env ]]; then
  bash scripts/init-production.sh
  sed -i "s/^SHOP_DOMAIN=.*/SHOP_DOMAIN=$shop_domain/" .env
  printf 'ADMIN_DOMAIN=%s\n' "$admin_domain" >> .env
else
  [[ -f .env && ! -L .env ]] || die '.env must be a regular file.'
  grep -Fxq "SHOP_DOMAIN=$shop_domain" .env || die 'Existing SHOP_DOMAIN differs; no credentials or domains were replaced.'
  grep -Fxq 'ADMIN_PATH=/admin' .env || die 'This deployment requires ADMIN_PATH=/admin.'
  if grep -q '^ADMIN_DOMAIN=' .env; then
    grep -Fxq "ADMIN_DOMAIN=$admin_domain" .env || die 'Existing ADMIN_DOMAIN differs; no settings were replaced.'
  else
    printf 'ADMIN_DOMAIN=%s\n' "$admin_domain" >> .env
  fi
fi
chmod 600 .env
docker compose -f compose.yml -f compose.vps.yml config --quiet

# A 2 GiB VM needs extra headroom while compiling both Vue applications and Go.
# Never format an existing file. Keep an existing swap setup unchanged.
if [[ -z $(swapon --show --noheadings) ]]; then
  swap_path=/var/lib/chion/swapfile
  [[ ! -e "$swap_path" && ! -L "$swap_path" ]] || die "Existing $swap_path is not active; inspect it before continuing."
  install -d -m 700 /var/lib/chion
  (set -o noclobber; : > "$swap_path")
  fallocate -l 2G "$swap_path"
  chmod 600 "$swap_path"
  mkswap "$swap_path" >/dev/null
  swapon "$swap_path"
  if ! awk -v p="$swap_path" '$1==p {found=1} END {exit !found}' /etc/fstab; then
    printf '%s none swap sw 0 0\n' "$swap_path" >> /etc/fstab
  fi
fi

# Validate the actual Caddy image before building or starting the storefront.
docker compose -f compose.yml -f compose.vps.yml run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
# The transient system service survives a browser console disconnect.
systemd-run --unit=chion-install --collect \
  --property="WorkingDirectory=$PWD" \
  --property=StandardOutput=append:/var/log/chion-install.log \
  --property=StandardError=append:/var/log/chion-install.log \
  "$(command -v docker)" compose -f compose.yml -f compose.vps.yml up -d --build --wait --wait-timeout 180
printf 'Build started. Progress: tail -n 40 /var/log/chion-install.log\n'
printf 'Storefront after installation: https://%s/\nAdmin after installation: https://%s/admin/login\n' "$shop_domain" "$admin_domain"
printf 'Admin credentials are stored locally in .env; they have not been printed.\n'
