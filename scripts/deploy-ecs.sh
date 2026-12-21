#!/usr/bin/env bash
set -euo pipefail
: "${APP_IMAGE:?}" "${SETUP_IMAGE:?}" "${ECS_CLUSTER:?}" "${ECS_SERVICE:?}" "${SETUP_FAMILY:?}" "${SITE_URL:?}"
[[ "$APP_IMAGE" =~ @sha256:[0-9a-f]{64}$ && "$SETUP_IMAGE" =~ @sha256:[0-9a-f]{64}$ ]]
[[ "$SITE_URL" == https://* ]]
service_args=(--cluster "$ECS_CLUSTER" --services "$ECS_SERVICE")
service="$(aws ecs describe-services "${service_args[@]}" --query 'services[0]' --output json)"
previous="$(jq -er '.taskDefinition' <<< "$service")"
network="$(jq -ce '.networkConfiguration | select(.awsvpcConfiguration.assignPublicIp == "DISABLED")' <<< "$service")"
echo "Previous task definition $previous"

register_revision() {
  local family="$1" container="$2" image="$3" definition
  definition="$(aws ecs describe-task-definition --task-definition "$family" --query taskDefinition --output json |
    jq -ce --arg name "$container" --arg image "$image" '
      select([.containerDefinitions[] | select(.name == $name and .essential)] | length == 1)
      | del(.taskDefinitionArn,.revision,.status,.requiresAttributes,.compatibilities,.registeredAt,.registeredBy,.deregisteredAt)
      | (.containerDefinitions[] | select(.name == $name) | .image) = $image')"
  aws ecs register-task-definition --cli-input-json "$definition" --query taskDefinition.taskDefinitionArn --output text
}

setup="$(register_revision "$SETUP_FAMILY" setup "$SETUP_IMAGE")"
task="$(aws ecs run-task --cluster "$ECS_CLUSTER" --launch-type FARGATE \
  --task-definition "$setup" --network-configuration "$network" \
  --overrides '{"containerOverrides":[{"name":"setup","command":["npm","run","prisma:deploy","--workspace","server"]}]}' \
  --output json | jq -er 'select(.failures | length == 0) | .tasks[0].taskArn')"
echo "Migration task $task"
aws ecs wait tasks-stopped --cluster "$ECS_CLUSTER" --tasks "$task"
aws ecs describe-tasks --cluster "$ECS_CLUSTER" --tasks "$task" --output json |
  jq -e '.tasks[0].containers[] | select(.name == "setup") | .exitCode == 0' >/dev/null

revision="$(register_revision "$previous" app "$APP_IMAGE")"
echo "Deploying $revision"
aws ecs update-service --cluster "$ECS_CLUSTER" --service "$ECS_SERVICE" --task-definition "$revision" >/dev/null
aws ecs wait services-stable "${service_args[@]}"
# A circuit breaker rollback can also produce a stable service.
aws ecs describe-services "${service_args[@]}" --output json |
  jq -e --arg revision "$revision" '.services[0] | .taskDefinition == $revision and .runningCount > 0' >/dev/null
curl --fail --silent --show-error --max-time 12 --retry 2 "$SITE_URL/api/ready" | jq -e '.status == "ready"'
curl --fail --silent --show-error --max-time 12 --retry 2 "$SITE_URL/api/restaurants" | jq -e 'type == "array" and length > 0'
curl --fail --silent --show-error --max-time 12 --retry 2 "$SITE_URL/food" | grep -q 'id="root"'
