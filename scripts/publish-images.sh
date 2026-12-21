#!/usr/bin/env bash
set -euo pipefail
: "${AWS_REGION:?}" "${ECR_REPOSITORY:?}"
# Jenkins supplies these explicitly. Keep the GitHub Actions defaults.
release_tag="${RELEASE_TAG:-${GITHUB_SHA:?}-${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}}"
image_output="${IMAGE_OUTPUT:-${GITHUB_OUTPUT:?}}"
[[ "$release_tag" =~ ^[a-zA-Z0-9_.-]{1,120}$ ]]
repo="$(aws ecr describe-repositories --repository-names "$ECR_REPOSITORY" --query 'repositories[0].repositoryUri' --output text)"
context="$(mktemp -d)"
export DOCKER_CONFIG
DOCKER_CONFIG="$(mktemp -d)"
trap 'rm -rf "$context" "$DOCKER_CONFIG"' EXIT
aws ecr get-login-password --region "$AWS_REGION" | docker login --username AWS --password-stdin "${repo%%/*}"
curl --fail --silent --show-error --max-time 30 \
  https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem -o "$context/rds.pem"
openssl x509 -in "$context/rds.pem" -noout
for name in app setup; do
  target=app
  if [[ "$name" == setup ]]; then target=database-tools; fi
  tag="$name-$release_tag"
  docker build --target "$target" --tag "puukie:$tag" .
  # Add the public RDS trust bundle only to the AWS image variants.
  docker build --file - --tag "$repo:$tag" "$context" <<DOCKERFILE
FROM puukie:$tag
COPY rds.pem /app/rds.pem
ENV NODE_EXTRA_CA_CERTS=/app/rds.pem
DOCKERFILE
  docker push "$repo:$tag"
  digest="$(aws ecr describe-images --repository-name "$ECR_REPOSITORY" --image-ids imageTag="$tag" \
    --query 'imageDetails[0].imageDigest' --output text)"
  [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]
  printf '%s=%s@%s\n' "$name" "$repo" "$digest" >> "$image_output"
done
