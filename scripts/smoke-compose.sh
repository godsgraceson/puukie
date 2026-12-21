#!/usr/bin/env bash
set -euo pipefail

# Give this build its own database, network, images and loopback ports.
project="puukie-ci-$(openssl rand -hex 8)"
echo "Smoke test project $project"
export PUUKIE_DB_PASSWORD PUUKIE_JWT_SECRET RAZORPAY_WEBHOOK_SECRET
PUUKIE_DB_PASSWORD="$(openssl rand -hex 32)"
PUUKIE_JWT_SECRET="$(openssl rand -hex 32)"
RAZORPAY_WEBHOOK_SECRET="$(openssl rand -hex 32)"
export PUUKIE_HTTP_PORT=0 PUUKIE_WEBHOOK_PORT=0
export RAZORPAY_MODE=test RAZORPAY_KEY_ID=rzp_test_ci RAZORPAY_KEY_SECRET=ci-only
compose=(docker compose --env-file /dev/null -p "$project" -f compose.yaml -f compose.webhook.yaml)
cleanup() {
  "${compose[@]}" down --volumes --remove-orphans --rmi local
}
trap cleanup EXIT
"${compose[@]}" up --build -d --wait --wait-timeout 180 webhook
app="http://$("${compose[@]}" port app 5001)"
proxy="http://$("${compose[@]}" port webhook 8080)"
curl -fsS --max-time 10 "$app/api/ready" | jq -e '.status == "ready"'
curl -fsS --max-time 10 "$app/api/restaurants" | jq -e 'type == "array" and length > 0'
curl -fsS --max-time 10 "$app/food" | grep 'id="root"' >/dev/null

# Check the restricted proxy without opening a public tunnel or contacting Razorpay.
expect_status() {
  local expected="$1" actual
  shift
  actual="$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "$@")"
  if [[ "$actual" != "$expected" ]]; then
    echo "Expected HTTP $expected, received $actual" >&2
    exit 1
  fi
}
url="$proxy/api/payments/razorpay/webhook"
expect_status 404 "$proxy/api/ready"
expect_status 405 "$url"
payload='{ "event": "payment_link.paid", "payload": {"payment_link":{"entity":{"reference_id":"unknown-ci-order"}}} }'
post=(-H 'Content-Type: application/json' --data-binary "$payload" "$url")
expect_status 400 "${post[@]}"
signature="$(printf '%s' "$payload" | node -e '
  const hmac = require("node:crypto").createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET);
  process.stdin.on("data", chunk => hmac.update(chunk)).on("end", () => console.log(hmac.digest("hex")));
')"
expect_status 200 -H "X-Razorpay-Signature: $signature" "${post[@]}"
echo "Readiness, catalog, React and signed webhook proxy checks passed"
