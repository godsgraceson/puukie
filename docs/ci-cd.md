# From a code change to a puukie release

This guide covers GitHub Actions. For the Multibranch Pipeline, see [Jenkins CI/CD](jenkins.md) and the [Jenkinsfile](../Jenkinsfile). Both paths reuse the same test, image publishing and ECS scripts. Pick one release owner for each environment to avoid overlapping migrations and deployments.

**Continuous integration (CI)** checks whether changes build and work together. **Continuous delivery (CD)** prepares a tested version for release. This project runs checks on pull requests and pushes to `main`. A maintainer starts an AWS release manually from `main`. Production promotion is optional. GitHub environment rules control who can approve that promotion.

The files are [GitHub Actions workflow](../.github/workflows/puukie.yml), [database-backed tests](../scripts/test-payments.sh), [image publishing](../scripts/publish-images.sh) and [ECS rollout](../scripts/deploy-ecs.sh). These files take effect once committed and pushed to a repository with Actions enabled. AWS jobs need the infrastructure and trust settings below.

```mermaid
flowchart TD
  Change["Pull request or main push"] --> Verify["Install, test, build and start Compose"]
  Release["Manual run on main"] --> Verify
  Verify -->|Checks fail| Stop["Read failed step and fix"]
  Verify -->|Manual release passes| Stage["Staging identity builds and pushes two images"]
  Stage --> Migrate["One private ECS migration task"]
  Migrate -->|Exit 0| Deploy["Roll staging app and verify"]
  Migrate -->|Failure| Stop
  Deploy -->|Production requested| Review["Production environment approval"]
  Review --> Prod["Same image digests, production settings"]
  Prod --> Check["Migrate, roll app, verify and monitor"]
```

## 1. Rehearse CI locally

From the project root, start Docker Desktop. Use Node 24 to match the workflow. `npm ci` installs the exact dependency tree from the lockfile and recreates local dependencies.

```bash
npm ci
bash scripts/test-payments.sh
npm run build
bash scripts/smoke-compose.sh
```

The test script starts a fresh PostgreSQL 18 container on a randomly assigned local port, runs migrations and the demo seed, and starts Express on a temporary port. It calls the API as real guest and staff clients. The test replaces HTTP calls to Razorpay with controlled responses. The temporary container stops on exit. Three groups must pass, covering COD, provider confirmation and refund checks, and expiration or late payment. The root build generates the Prisma client and compiles the React site.

A local run with the current Prisma PostgreSQL adapter emitted a `client.query()` deprecation warning about concurrent queries on a single connection. All three groups passed. Before moving to `pg` 9, check adapter compatibility and rerun the transaction tests with `NODE_OPTIONS=--trace-deprecation bash scripts/test-payments.sh`.

The [Compose smoke test](../scripts/smoke-compose.sh) uses a unique temporary project, ports and credentials. It checks the payment table through `/api/ready`, expects a nonempty catalog, looks for the React root at `/food` and sends signed and unsigned requests through a restricted local webhook proxy. No public tunnel opens. The full browser walkthrough and provider sandbox are separate release checks. [Local walkthrough](beginner-guide.md#complete-your-first-food-order) · [Payment rehearsal](payment.md#configure-a-test-checkout)

## 2. Prepare GitHub and AWS

1. Follow the [AWS manual](aws-deployment.md) through the first working service. The workflow expects two environments called `staging` and `production`, existing ECS services using rolling deployment, a private PostgreSQL database per environment and a shared ECR repository accessible to both. The build targets Linux x86-64. Each service must use private `awsvpc` networking with public IP assignment disabled, and a task definition containing an essential `app` container. Each setup family needs an essential `setup` container with owner credentials.
2. In the GitHub repository enable Actions. In **Settings → Environments** create `staging` and `production`. Restrict deployments to `main`. Where supported require production reviewers and prevent self-approval. Protect `main` with review and a passing `verify` check. Require review of workflow, shell script, Dockerfile and migration changes. Limit write access to the repository and both environments.
3. Add the GitHub Actions OpenID Connect (OIDC) provider in AWS IAM with issuer `https://token.actions.githubusercontent.com` and audience `sts.amazonaws.com`. OIDC lets a particular workflow job request short-lived AWS credentials. Create separate release roles for staging and production. Restrict each trust policy to the intended GitHub repository and environment. [GitHub OIDC with AWS](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws)
4. Adapt this example staging trust policy. Replace `ACCOUNT_ID`, `OWNER` and `REPO`. Confirm the actual subject format if your organisation has customised OIDC subjects. Use `environment:production` on the production role and constrain the environment’s allowed branches in GitHub.

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": {
      "Federated": "arn:aws:iam::ACCOUNT_ID:oidc-provider/token.actions.githubusercontent.com"
    },
    "Action": "sts:AssumeRoleWithWebIdentity",
    "Condition": {
      "StringEquals": {
        "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
        "token.actions.githubusercontent.com:sub": "repo:OWNER/REPO:environment:staging"
      }
    }
  }]
}
```

A trust policy controls **who can assume a role**. A permissions policy controls **what it can do**. Scope the latter to the correct resources and region. Use conditions where an API lacks resource-level controls.

| Identity | Permissions needed for this workflow |
| --- | --- |
| Staging release role | ECR authorization, repository/image descriptions, layer checks and uploads, image push. Limit repository actions to puukie |
| Both release roles | ECS describe services, describe and register task definitions, run and describe migration tasks, update their own service. Restrict `iam:PassRole` to the intended task/execution roles with `iam:PassedToService` set to `ecs-tasks.amazonaws.com` |
| Execution roles | Pull the image, write the designated logs and read the exact runtime or migration secrets. Grant KMS decrypt only when required by the key |
| App container | Uses injected credentials to connect to PostgreSQL. Grant an application task role only the AWS API access its code needs |

A release role able to register tasks and pass privileged roles can indirectly run code with those permissions. Restrict approved code, cluster, task families, execution roles and environment reviewers together. The OIDC jobs have `id-token: write`. The verification job uses read-only repository contents. The workflow pins third-party actions to commit hashes. Review new release hashes when upgrading. [Secure use of Actions](https://docs.github.com/en/actions/reference/security/secure-use)

## 3. Set environment variables

Under each GitHub environment, add these **variables**. The values are examples. Replace them with the actual resources. Database credentials, JWT keys and Razorpay secrets are injected by ECS from Secrets Manager. Keep them out of the repository, runner output and Docker build context.

| Variable | Staging example | Production example |
| --- | --- | --- |
| `AWS_REGION` | `ap-south-1` | `ap-south-1` |
| `AWS_RELEASE_ROLE` | ARN of the staging role | ARN of the production role |
| `ECR_REPOSITORY` | `puukie` | Used only by the staging publisher |
| `ECS_CLUSTER` | `puukie-staging` | `puukie-production` |
| `ECS_SERVICE` | `puukie-web` | `puukie-web` |
| `SETUP_FAMILY` | `puukie-staging-setup` | `puukie-production-setup` |
| `SITE_URL` | `https://staging.example.edu` | `https://app.example.edu` |

Use the site origin without a trailing slash. The hosted runner must reach the HTTPS smoke-test paths. If staging is internal, use a controlled runner with network access for deployment. Keep untrusted pull request jobs on isolated runners.

## 4. Follow a release

1. Open a pull request. Review **Actions → puukie → verify**. If it passes and review is complete, merge into `main`. A push runs the checks again.
2. Choose **Actions → puukie → Run workflow**, choose `main` and leave production off for the first rehearsal. Check that the staging identity is assumed. The publisher builds the app and setup images, adds the RDS CA bundle and pushes unique tags that include the commit, run and attempt. It passes immutable ECR digests to the deployment step.
3. The script reads the current app revision and private service network. It registers a new setup revision for the candidate digest and starts one Fargate task to run `prisma:deploy`. It waits for the task to stop and checks the exit code. The database stays inside the VPC. Automatic releases skip demo data and catalog imports.
4. After exit code 0 the script updates the app revision. ECS replaces tasks gradually. The script waits for stability and checks the requested revision is actually serving. A rollback can also end in a stable service, so this second check matters. It probes readiness, catalog data and the React page. [ECS update service](https://docs.aws.amazon.com/cli/latest/reference/ecs/update-service.html)
5. For a production candidate, run the workflow with production selected. That run builds a fresh pair of digests. While production awaits approval, inspect **that run’s** staging release. Check dashboard sign-in, one COD handoff, sandbox checkout and refund, ALB errors, database waits and migration compatibility. Approve only the tested run. Confirm the target commit is still the intended release. Jobs are serialized per environment. Cancel obsolete pending promotions.
6. Production receives the same two digests from staging and uses its own settings. Check running revision, availability, backlog and payment health after deployment. Tag a release record with the commit, digests, migration names and previous revision. The first rollout needs an existing stable deployment to support automatic rollback.

## 5. Recover when a stage fails

| Hypothetical failure | Immediate response | Upgrade |
| --- | --- | --- |
| `npm ci` rejects the lockfile | Reproduce locally, regenerate the lockfile intentionally with the matching npm version and review the diff | Test dependency updates in small pull requests |
| Tests fail only on clean PostgreSQL | Read the first missing table, seed or migration error | Keep the disposable DB run, add an upgrade test using a sanitised previous schema |
| OIDC access denied | Check the environment name, allowed branch, subject, audience and role ARN | Audit trust policies and test staging identity regularly |
| Image push works but setup cannot start | Inspect the task stopped reason, private routes, execution role, logs and secret references | Add an image-pull and secret-access preflight |
| Migration fails | Leave the old web revision running. Read setup logs and migration state. If a migration partly applied, inspect actual schema and restore or repair it before another attempt | Adopt additive schema changes and rehearse migrations on a restored staging database |
| ECS starts rolling back | Compare failed task logs, target health, memory, ALB and dependency alarms. Confirm the previous revision serves traffic | Add release-specific alarm thresholds and canary traffic |
| ECS is stable but a smoke test fails | The workflow fails and blocks promotion. Check the site URL and actual user impact. Roll back the application if the new release is faulty | Add an automated synthetic transaction and alert on the affected business operation |

A failed external smoke test marks the job failed. The deployment script leaves the operator in control of rollback. Configure the ECS circuit breaker and CloudWatch deployment alarms separately for automatic failure detection during rollout. [ECS rollback behaviour](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/deployment-failure-detection.html)

### Application rollback drill

Read the previous task definition ARN printed by the deploy step. Confirm the current schema supports that version. Set `ECS_CLUSTER`, `ECS_SERVICE` and `PREVIOUS_TASK_ARN` to the staging resources in an authorised shell. The following commands change the targeted service.

```bash
aws ecs update-service --cluster "$ECS_CLUSTER" --service "$ECS_SERVICE" \
  --task-definition "$PREVIOUS_TASK_ARN" --query service.taskDefinition
aws ecs wait services-stable --cluster "$ECS_CLUSTER" --services "$ECS_SERVICE"
aws ecs describe-services --cluster "$ECS_CLUSTER" --services "$ECS_SERVICE" \
  --query 'services[0].{revision:taskDefinition,healthy:runningCount}'
```

Repeat readiness, menu, sign-in and booking checks. Reverting a task changes application code. Database changes require a separate recovery plan. For example an older app that ignores online payment status could mishandle prepaid orders. Pause affected writes, reconcile those orders and use a compatible fix before reopening checkout.

Use **expand and contract** for schema changes. First add an optional field or new table. Deploy compatible code, grant required access and backfill in small batches. Verify old and new versions can coexist. Remove obsolete fields in a later release after the rollback window ends. If data is damaged, follow the [restore drill](aws-deployment.md#restore-drill). As volume grows, add load tests, supply-chain scanning gates, release metrics and automatically halted canaries before increasing the rollout percentage.
