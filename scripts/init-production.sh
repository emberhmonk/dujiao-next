#!/usr/bin/env bash
# Generate local production credentials without printing them or overwriting existing settings.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
if [[ -e .env ]]; then
  echo '.env already exists; credentials were not changed.' >&2
  exit 1
fi
command -v openssl >/dev/null || { echo 'openssl is required.' >&2; exit 1; }
umask 077
# noclobber also protects concurrent invocations.
set -o noclobber
{
  printf 'SHOP_DOMAIN=shop.example.com\nADMIN_PATH=/admin\nADMIN_USERNAME=admin\n'
  printf 'ADMIN_PASSWORD=Aa1!%s\n' "$(openssl rand -hex 24)"
  printf 'APP_SECRET_KEY=%s\n' "$(openssl rand -hex 32)"
  printf 'JWT_SECRET=%s\n' "$(openssl rand -hex 32)"
  printf 'USER_JWT_SECRET=%s\n' "$(openssl rand -hex 32)"
} > .env
printf 'Created .env with private permissions. Set SHOP_DOMAIN, then run docker compose up -d --build.\n'
