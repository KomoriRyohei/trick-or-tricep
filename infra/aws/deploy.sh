#!/usr/bin/env bash
# Deploy One Baton Kit to Amazon ECS Express Mode (one task, HTTPS URL).
# Usage: AWS_PROFILE=<profile> AWS_REGION=<region> infra/aws/deploy.sh
# Optional env: YES=1 (skip the confirmation), CPU, MEMORY, CPU_ARCH
# NOT RUN YET: written from the AWS docs only. See infra/aws/README.md.
set -euo pipefail

REPO_NAME="one-baton-kit"
SERVICE_NAME="one-baton"
CLUSTER="default"
CONTAINER_PORT=8080
HEALTH_PATH="/healthz"
CPU="${CPU:-512}"          # CPU units (512 = 0.5 vCPU)
MEMORY="${MEMORY:-1024}"   # MiB
CPU_ARCH="${CPU_ARCH:-ARM64}"   # ARM64 (native on Apple Silicon) or X86_64
EXEC_ROLE_NAME="ecsTaskExecutionRole"
INFRA_ROLE_NAME="ecsInfrastructureRoleForExpressServices"

die() { echo "ERROR: $*" >&2; exit 1; }
log() { echo "==> $*"; }

: "${AWS_PROFILE:?Set AWS_PROFILE (example: AWS_PROFILE=myprofile AWS_REGION=us-east-1 infra/aws/deploy.sh)}"
: "${AWS_REGION:?Set AWS_REGION (example: us-east-1)}"
export AWS_PROFILE AWS_REGION AWS_DEFAULT_REGION="$AWS_REGION"
export AWS_PAGER=""

case "$CPU_ARCH" in
  ARM64)  PLATFORM="linux/arm64" ;;
  X86_64) PLATFORM="linux/amd64" ;;
  *) die "CPU_ARCH must be ARM64 or X86_64" ;;
esac

for c in aws docker git; do
  command -v "$c" >/dev/null 2>&1 || die "$c is not installed"
done

# Stop before anything is created if this aws CLI is too old for Express Mode.
aws ecs create-express-gateway-service help >/dev/null 2>&1 \
  || die "this aws CLI does not know 'ecs create-express-gateway-service'. Upgrade it (brew upgrade awscli) and run again"

# Repo root = two levels above this script.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
[ -f "$REPO_ROOT/Dockerfile" ] || die "Dockerfile not found in the repo root"

# ---- Guard: show which account we are about to touch ----
IDENTITY="$(aws sts get-caller-identity --query '[Account,Arn]' --output text)" \
  || die "could not get the caller identity (check AWS_PROFILE and login)"
ACCOUNT_ID="$(echo "$IDENTITY" | awk '{print $1}')"
echo "Profile : $AWS_PROFILE"
echo "Region  : $AWS_REGION"
echo "Account : $ACCOUNT_ID"
echo "Caller  : $(echo "$IDENTITY" | awk '{print $2}')"
if [ "${YES:-}" != "1" ]; then
  printf 'Deploy to this account? Type "yes" to continue: '
  read -r ANSWER
  [ "$ANSWER" = "yes" ] || die "aborted"
fi

REGISTRY="${ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com"
SERVICE_ARN="arn:aws:ecs:${AWS_REGION}:${ACCOUNT_ID}:service/${CLUSTER}/${SERVICE_NAME}"

# ---- 1. ECR repository ----
log "Ensuring ECR repository $REPO_NAME"
if ! aws ecr describe-repositories --repository-names "$REPO_NAME" >/dev/null 2>&1; then
  aws ecr create-repository --repository-name "$REPO_NAME" \
    --image-scanning-configuration scanOnPush=true >/dev/null
  log "Created ECR repository"
fi

# ---- 2. Build and push ----
SHA="$(git -C "$REPO_ROOT" rev-parse --short HEAD 2>/dev/null || echo nogit)"
TAG="${SHA}-$(date -u +%Y%m%d%H%M%S)"   # unique per run so every deploy rolls out
IMAGE="${REGISTRY}/${REPO_NAME}:${TAG}"
log "Logging in to ECR"
aws ecr get-login-password | docker login --username AWS --password-stdin "$REGISTRY"
log "Building $IMAGE for $PLATFORM"
DOCKER_BUILDKIT=1 docker build --platform "$PLATFORM" -t "$IMAGE" "$REPO_ROOT"
log "Pushing image"
docker push "$IMAGE"

# ---- 3. IAM roles ----
ensure_role() { # name, trust-policy-json, managed-policy-arn
  local name="$1" trust="$2" policy="$3"
  if aws iam get-role --role-name "$name" >/dev/null 2>&1; then
    log "IAM role $name exists"
  else
    log "Creating IAM role $name"
    aws iam create-role --role-name "$name" --assume-role-policy-document "$trust" >/dev/null
    ROLES_CREATED=1
  fi
  aws iam attach-role-policy --role-name "$name" --policy-arn "$policy"
}
ROLES_CREATED=0
ensure_role "$EXEC_ROLE_NAME" \
  '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"ecs-tasks.amazonaws.com"},"Action":"sts:AssumeRole"}]}' \
  "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
ensure_role "$INFRA_ROLE_NAME" \
  '{"Version":"2012-10-17","Statement":[{"Sid":"AllowAccessInfrastructureForECSExpressServices","Effect":"Allow","Principal":{"Service":"ecs.amazonaws.com"},"Action":"sts:AssumeRole"}]}' \
  "arn:aws:iam::aws:policy/service-role/AmazonECSInfrastructureRoleforExpressGatewayServices"
if [ "$ROLES_CREATED" = "1" ]; then
  log "Waiting 30s for new IAM roles to propagate"
  sleep 30
fi
EXEC_ROLE_ARN="arn:aws:iam::${ACCOUNT_ID}:role/${EXEC_ROLE_NAME}"
INFRA_ROLE_ARN="arn:aws:iam::${ACCOUNT_ID}:role/${INFRA_ROLE_NAME}"

# ---- 4. Create or update the Express Mode service ----
# Prints "present" or "absent"; stops on any other error.
service_state() {
  local out rc=0
  out="$(aws ecs describe-express-gateway-service --service-arn "$SERVICE_ARN" \
        --query 'service.status.statusCode' --output text 2>&1)" || rc=$?
  if [ "$rc" -ne 0 ]; then
    if echo "$out" | grep -Eqi 'not ?found|does not exist|MISSING|could not be found'; then
      echo absent; return 0
    fi
    echo "$out" >&2; return 1
  fi
  case "$out" in
    ACTIVE) echo present ;;
    INACTIVE) echo absent ;;
    DRAINING) echo "service is DRAINING (being deleted); wait and retry" >&2; return 1 ;;
    *) echo "unexpected service status: $out" >&2; return 1 ;;
  esac
}

PRIMARY_JSON="{\"image\":\"${IMAGE}\",\"containerPort\":${CONTAINER_PORT}}"
SCALING_JSON='{"minTaskCount":1,"maxTaskCount":1}'

STATE="$(service_state)" || die "could not check the service"
if [ "$STATE" = "present" ]; then
  log "Updating service $SERVICE_NAME"
  aws ecs update-express-gateway-service \
    --service-arn "$SERVICE_ARN" \
    --primary-container "$PRIMARY_JSON" \
    --health-check-path "$HEALTH_PATH" \
    --scaling-target "$SCALING_JSON" >/dev/null
else
  log "Creating service $SERVICE_NAME"
  aws ecs create-express-gateway-service \
    --service-name "$SERVICE_NAME" \
    --cluster "$CLUSTER" \
    --execution-role-arn "$EXEC_ROLE_ARN" \
    --infrastructure-role-arn "$INFRA_ROLE_ARN" \
    --primary-container "$PRIMARY_JSON" \
    --health-check-path "$HEALTH_PATH" \
    --cpu "$CPU" \
    --memory "$MEMORY" \
    --cpu-architecture "$CPU_ARCH" \
    --scaling-target "$SCALING_JSON" >/dev/null
fi

# ---- 5. Wait until ACTIVE on the new image, then print the URL ----
get_url() {
  local ep
  ep="$(aws ecs describe-express-gateway-service --service-arn "$SERVICE_ARN" \
        --query 'service.activeConfigurations[0].ingressPaths[?accessType==`PUBLIC`].endpoint | [0]' \
        --output text 2>/dev/null || true)"
  case "$ep" in ""|None|null) return 0 ;; esac
  ep="${ep#https://}"; ep="${ep#http://}"; ep="${ep%%/*}"
  echo "https://${ep}"
}
stale_configs() { # number of active configurations not yet on the new image
  aws ecs describe-express-gateway-service --service-arn "$SERVICE_ARN" \
    --query "length(service.activeConfigurations[?primaryContainer.image!='${IMAGE}'])" \
    --output text 2>/dev/null || echo 99
}

log "Waiting for the service to be ACTIVE on the new image (up to 15 min)"
URL=""
OK=0
i=0
while [ "$i" -lt 60 ]; do
  STATUS="$(aws ecs describe-express-gateway-service --service-arn "$SERVICE_ARN" \
            --query 'service.status.statusCode' --output text 2>/dev/null || echo unknown)"
  URL="$(get_url)"
  if [ "$STATUS" = "ACTIVE" ] && [ -n "$URL" ] && [ "$(stale_configs)" = "0" ]; then
    OK=1; break
  fi
  i=$((i + 1))
  echo "    status=$STATUS url=${URL:-pending} (check $i/60)"
  sleep 15
done

if [ "$OK" = "1" ]; then
  # Soft check only: DNS and the certificate can lag a little behind ACTIVE.
  if command -v curl >/dev/null 2>&1; then
    j=0
    while [ "$j" -lt 8 ]; do
      if curl -fsS --max-time 10 "${URL}/healthz" >/dev/null 2>&1; then
        log "Health check OK"; break
      fi
      j=$((j + 1)); sleep 10
    done
    [ "$j" -lt 8 ] || echo "WARNING: ${URL}/healthz did not answer yet; try again in a minute" >&2
  fi
  echo "URL=${URL}"
else
  echo "WARNING: not confirmed ACTIVE on the new image after 15 minutes." >&2
  echo "Check: aws ecs describe-express-gateway-service --service-arn $SERVICE_ARN" >&2
  echo "URL=${URL}"
  exit 1
fi
