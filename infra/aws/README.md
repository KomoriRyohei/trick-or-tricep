# Deploy to AWS (ECS Express Mode)

**Not run yet: written from the docs, never executed.**

Flags and behaviours I was not sure about:

- `--cpu` / `--memory`: the CLI reference says units (256 = 0.25 vCPU, memory in MiB), but one doc example shows `--cpu 2 --memory 4`. The script uses units (`512` / `1024`). Override with `CPU=` and `MEMORY=` if AWS rejects them.
- `--cpu-architecture ARM64` is documented, and the image is built `linux/arm64` (native on Apple Silicon). Fallback: `CPU_ARCH=X86_64` builds `linux/amd64` instead (slow emulated build on a Mac).
- Express Mode uses canary deployments. With max 1 task, an update may briefly run two tasks, or may fail to roll out. Not documented.
- Detecting "service exists" relies on matching the error text of `describe-express-gateway-service`.
- The "on the new image" wait compares `primaryContainer.image` in the describe output with the pushed tag. If AWS reports a digest instead, the wait times out (the URL is still printed).
- The endpoint may come back with or without `https://`; the script normalises it.
- Your installed `aws` CLI must be new enough to have `create-express-gateway-service` (local v2.24.10 does not; upgrade it).

## Use

```
AWS_PROFILE=<profile> AWS_REGION=<region> infra/aws/deploy.sh
AWS_PROFILE=<profile> AWS_REGION=<region> infra/aws/destroy.sh
```

Both print the account first and ask you to type `yes` (set `YES=1` to skip). Re-running `deploy.sh` builds a new image and updates the service. The last line of a good deploy is `URL=https://...`.

Needs: aws CLI (new), docker, git, a default VPC with public subnets in the region.

## What gets created

- ECR repository `one-baton-kit` (private), one image per deploy.
- IAM roles `ecsTaskExecutionRole` and `ecsInfrastructureRoleForExpressServices` (only if missing).
- ECS Express Mode service `one-baton` in the `default` cluster: Fargate, 0.5 vCPU / 1 GB, ARM64, port 8080, health check `/healthz`, min 1 / max 1 task.
- Managed by Express Mode: an ALB with HTTPS and a certificate, security groups, a log group, auto scaling settings. URL: `https://<name>.ecs.<region>.on.aws`.

`destroy.sh` deletes the service and the ECR repo. It leaves the two IAM roles.

## Rough cost

About 1 to 2 USD per day while it runs (Fargate task, the ALB, public IPv4 addresses). This is an estimate, not checked against the price list. Run `destroy.sh` when the contest is over.

## One instance only

State is in memory, so the service is fixed at one task. A restart or a new deploy resets all state (rooms, batons). Do not raise max above 1.

## Put the URL in the root README

Copy the `URL=` line from the deploy output and set the "Try it" line in the root `README.md`, for example:

```
Try it: https://<name>.ecs.<region>.on.aws
```
