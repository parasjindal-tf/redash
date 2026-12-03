#!/usr/bin/env bash
# Deploys a freshly pushed image to the Redash EC2 host via SSM Run Command.
# Called from the buildspec post_build phase.
#
# Usage: buildspec/deploy-ec2.sh <image-repo-uri> "<compose services>"
#
# Required env (CodeBuild): AWS_REGION, EC2_INSTANCE_ID
# Optional env:             COMPOSE_DIR (default /opt/redash)
set -euo pipefail

IMAGE_REPO_URI="$1"
SERVICES="$2"
COMPOSE_DIR="${COMPOSE_DIR:-/opt/redash}"
REGISTRY="${IMAGE_REPO_URI%%/*}"

: "${AWS_REGION:?AWS_REGION is not set}"
: "${EC2_INSTANCE_ID:?EC2_INSTANCE_ID must be set as an environment variable on the CodeBuild project}"

# Script executed as root on the EC2 host
REMOTE_SCRIPT=$(cat <<EOF
set -e
cd "$COMPOSE_DIR"

# Before the one-time switch to the split compose file (or after a rollback
# to the old single image), the host does not run this image. Skip instead of
# deploying it into the wrong layout.
if ! grep -q "$IMAGE_REPO_URI" docker-compose.yml; then
  echo "WARNING: $COMPOSE_DIR/docker-compose.yml does not use $IMAGE_REPO_URI. Skipping deploy."
  exit 0
fi

aws ecr get-login-password --region "$AWS_REGION" | docker login --username AWS --password-stdin "$REGISTRY"
docker-compose pull $SERVICES

# --no-deps: restart only the services this pipeline owns. Without it,
# "up -d nginx" would also recreate "server" if a newer backend image was
# already pulled by a concurrent backend deploy.
docker-compose up -d --no-deps $SERVICES
docker image prune -f
docker-compose ps
EOF
)

PARAMETERS=$(printf '%s' "$REMOTE_SCRIPT" | python3 -c 'import json, sys; print(json.dumps({"commands": [sys.stdin.read()], "executionTimeout": ["1800"]}))')

echo "Sending deploy command to $EC2_INSTANCE_ID (services: $SERVICES)..."
COMMAND_ID=$(aws ssm send-command \
  --region "$AWS_REGION" \
  --instance-ids "$EC2_INSTANCE_ID" \
  --document-name "AWS-RunShellScript" \
  --comment "Redash deploy: $SERVICES" \
  --parameters "$PARAMETERS" \
  --query "Command.CommandId" \
  --output text)
echo "SSM command id: $COMMAND_ID"

# Wait up to 30 minutes for the command to finish
STATUS="Pending"
for _ in $(seq 1 180); do
  sleep 10
  STATUS=$(aws ssm get-command-invocation \
    --region "$AWS_REGION" \
    --command-id "$COMMAND_ID" \
    --instance-id "$EC2_INSTANCE_ID" \
    --query "Status" \
    --output text 2>/dev/null || echo "Pending")
  echo "Deploy status: $STATUS"
  case "$STATUS" in
    Success|Failed|Cancelled|TimedOut) break ;;
  esac
done

echo "----- Output from EC2 host -----"
aws ssm get-command-invocation \
  --region "$AWS_REGION" \
  --command-id "$COMMAND_ID" \
  --instance-id "$EC2_INSTANCE_ID" \
  --query "[StandardOutputContent, StandardErrorContent]" \
  --output text || true
echo "--------------------------------"

if [ "$STATUS" != "Success" ]; then
  echo "Deploy failed with status: $STATUS"
  exit 1
fi
echo "Deploy succeeded."
