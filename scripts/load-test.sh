#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
project="puukie-load-$(openssl rand -hex 8)"
echo "Isolated project $project" >&2
export PUUKIE_DB_PASSWORD PUUKIE_JWT_SECRET
PUUKIE_DB_PASSWORD="$(openssl rand -hex 32)"
PUUKIE_JWT_SECRET="$(openssl rand -hex 32)"
export RAZORPAY_MODE=off RAZORPAY_KEY_ID= RAZORPAY_KEY_SECRET= RAZORPAY_WEBHOOK_SECRET=
compose=(docker compose --env-file /dev/null -p "$project" -f compose.yaml -f compose.load.yaml)
cleanup() {
  "${compose[@]}" down --volumes --rmi local >&2
}
trap cleanup EXIT
"${compose[@]}" up --build --scale load=10 -d --wait --wait-timeout 180 >&2
"${compose[@]}" run --rm --no-deps -T -e SEED_DEMO=true setup npm run prisma:seed --workspace server >/dev/null
if ! node scripts/load-test.mjs "$project"; then
  "${compose[@]}" logs --no-log-prefix --tail=80 app >&2
  "${compose[@]}" logs --no-log-prefix --tail=500 db | grep -E 'ERROR:|could not serialize' | sort | head -6 >&2 || true
  exit 1
fi
