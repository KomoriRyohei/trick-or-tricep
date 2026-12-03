#!/usr/bin/env bash
# Delete the One Baton Kit Express Mode service and its ECR repository.
# The two IAM roles are left in place (they may be shared); see README.md.
# Usage: AWS_PROFILE=<profile> AWS_REGION=<region> infra/aws/destroy.sh
# Optional env: YES=1 (skip the confirmation)
# NOT RUN YET: written from the AWS docs only.
set -euo pipefail

REPO_NAME="one-baton-kit"
SERVICE_NAME="one-baton"
CLUSTER="default"

die() { echo "ERROR: $*" >&2; exit 1; }
log() { echo "==> $*"; }

: "${AWS_PROFILE:?Set AWS_PROFILE (example: AWS_PROFILE=myprofile AWS_REGION=us-east-1 infra/aws/destroy.sh)}"
: "${AWS_REGION:?Set AWS_REGION (example: us-east-1)}"
export AWS_PROFILE AWS_REGION AWS_DEFAULT_REGION="$AWS_REGION"
export AWS_PAGER=""

command -v aws >/dev/null 2>&1 || die "aws is not installed"

IDENTITY="$(aws sts get-caller-identity --query '[Account,Arn]' --output text)" \
  || die "could not get the caller identity (check AWS_PROFILE and login)"
ACCOUNT_ID="$(echo "$IDENTITY" | awk '{print $1}')"
echo "Profile : $AWS_PROFILE"
echo "Region  : $AWS_REGION"
echo "Account : $ACCOUNT_ID"
echo "Caller  : $(echo "$IDENTITY" | awk '{print $2}')"
echo "This will DELETE service '$SERVICE_NAME' and ECR repository '$REPO_NAME'."
if [ "${YES:-}" != "1" ]; then
  printf 'Type "yes" to continue: '
  read -r ANSWER
  [ "$ANSWER" = "yes" ] || die "aborted"
fi

SERVICE_ARN="arn:aws:ecs:${AWS_REGION}:${ACCOUNT_ID}:service/${CLUSTER}/${SERVICE_NAME}"

# ---- Service ----
OUT=""; RC=0
OUT="$(aws ecs describe-express-gateway-service --service-arn "$SERVICE_ARN" \
      --query 'service.status.statusCode' --output text 2>&1)" || RC=$?
if [ "$RC" -ne 0 ]; then
  if echo "$OUT" | grep -Eqi 'not ?found|does not exist|MISSING|could not be found'; then
    log "Service not found; skipping"
    OUT="INACTIVE"
  else
    die "could not check the service: $OUT"
  fi
fi
if [ "$OUT" = "ACTIVE" ] || [ "$OUT" = "DRAINING" ]; then
  if [ "$OUT" = "ACTIVE" ]; then
    log "Deleting service $SERVICE_NAME"
    aws ecs delete-express-gateway-service --service-arn "$SERVICE_ARN" >/dev/null
  fi
  log "Waiting for the service to be removed (up to 15 min)"
  i=0
  while [ "$i" -lt 60 ]; do
    ST="$(aws ecs describe-express-gateway-service --service-arn "$SERVICE_ARN" \
          --query 'service.status.statusCode' --output text 2>&1 || true)"
    case "$ST" in
      INACTIVE) break ;;
      ACTIVE|DRAINING) ;;
      *) if echo "$ST" | grep -Eqi 'not ?found|does not exist|MISSING|could not be found'; then break; fi ;;
    esac
    i=$((i + 1)); echo "    status=$ST (check $i/60)"; sleep 15
  done
  [ "$i" -lt 60 ] || echo "WARNING: service still not INACTIVE; check the ECS console" >&2
fi

# ---- ECR repository (force removes the images too) ----
if aws ecr describe-repositories --repository-names "$REPO_NAME" >/dev/null 2>&1; then
  log "Deleting ECR repository $REPO_NAME"
  aws ecr delete-repository --repository-name "$REPO_NAME" --force >/dev/null
else
  log "ECR repository not found; skipping"
fi

echo "Done. Left in place on purpose: IAM roles ecsTaskExecutionRole and"
echo "ecsInfrastructureRoleForExpressServices (delete by hand if nothing else uses them)."
