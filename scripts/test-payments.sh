#!/usr/bin/env bash
set -euo pipefail

# This database exists for this run only. Use the host port Docker assigns.
export POSTGRES_PASSWORD
POSTGRES_PASSWORD="$(openssl rand -hex 24)"
container="$(docker run --rm --detach --publish 127.0.0.1::5432 \
  --env POSTGRES_PASSWORD --env POSTGRES_DB=puukie_test postgres:18-bookworm)"
trap 'docker stop "$container" >/dev/null' EXIT
for attempt in {1..45}; do
  if docker exec "$container" pg_isready -q -h 127.0.0.1 -U postgres; then break; fi
  sleep 1
done
docker exec "$container" pg_isready -h 127.0.0.1 -U postgres
address="$(docker port "$container" 5432/tcp)"
export DATABASE_URL="postgresql://postgres:${POSTGRES_PASSWORD}@${address}/puukie_test"
export DIRECT_DATABASE_URL="$DATABASE_URL"
export JWT_SECRET
JWT_SECRET="$(openssl rand -hex 32)"
npm run prisma:generate --workspace server
npm run prisma:deploy --workspace server
SEED_DEMO=true npm run prisma:seed --workspace server >/dev/null
node --test server/test/payments.test.js
