# Jenkins CI/CD for puukie

Start with a **verify** build. This runs the application and payment tests without a Razorpay account, ngrok, an AWS subscription or permanent test data. When you have working AWS environments you can choose **staging** or **production**. Running production can incur charges and change your application and database.

The pipeline lives in the root [Jenkinsfile](../Jenkinsfile). Jenkins reads that file from Git. Saving it on your laptop does not create a Jenkins job. The existing [GitHub Actions workflow](../.github/workflows/puukie.yml) can still check pull requests. Choose one system to own releases to a given environment. The two tools do not share a deployment lock.

```mermaid
flowchart TD
    Commit["Protected main branch"] --> Job["Jenkins Multibranch Pipeline"]
    Job --> CI["puukie-ci agent"]
    CI --> Tests["Install lockfile, migrate temporary PostgreSQL, test signed events"]
    Tests --> Build["Compile React and Prisma, build Docker services"]
    Build --> Smoke["Check readiness, catalog, React and webhook proxy"]
    Smoke -->|verify| Finish["Stop here"]
    Smoke -->|staging or production| Stage["puukie-staging agent checks out the verified commit"]
    Stage --> Images["Publish app and setup images to ECR, record digests"]
    Images --> ECS["Run staging migration, roll out ECS, verify HTTPS"]
    ECS -->|staging| Finish
    ECS -->|production| Gate{"Release manager approves within 30 minutes?"}
    Gate -->|No| Hold["Leave production unchanged"]
    Gate -->|Yes| Prod["puukie-production agent deploys the same two digests"]
    Prod --> Observe["Verify the running revision, checks and alarms"]
```

A failed step prevents later stages from running. If failure occurs after a database migration or ECS update, use the [recovery section](#7-recover-from-a-failure) to inspect what already changed.

## 1. Prepare your controller and agent

The **controller** coordinates jobs and approvals. An **agent** is the machine that actually runs shell commands. A **label** connects a pipeline stage to an eligible agent. You can start with one verification agent.

1. Open your existing Jenkins controller. puukie normally uses port 8080 on the Mac. If Jenkins needs that port too, give Jenkins a separate port, for example 8081, or change `PUUKIE_HTTP_PORT` in puukie’s root `.env`. Adjust local app links accordingly. The CI smoke test picks random local ports. [Jenkins installation](https://www.jenkins.io/doc/book/installing/)
2. Under **Manage Jenkins → Plugins**, check for **Pipeline**, **Pipeline: Declarative**, **Pipeline: Multibranch**, **Pipeline: Input Step**, **Git** and **GitHub Branch Source** if using GitHub. Keep Jenkins and plugins on compatible supported releases. The pipeline uses the Docker CLI and AWS CLI directly.
3. Under **Manage Jenkins → Nodes**, create a permanent or disposable agent. Give it a unique name, a dedicated workspace directory and the label `puukie-ci`. Use one executor for your first run. Choose **Only build jobs with label expressions matching this node**. Launch using your usual SSH or inbound connection and wait for **Online**. A Java runtime supported by your Jenkins version must be available for the agent.
4. Use a dedicated agent account. Keep the controller’s built-in executors at zero once agents are available. Docker access is highly privileged. Limit this job to trusted, reviewed code. Avoid mounting a Docker socket into the controller. Use disposable machines without cloud credentials for untrusted changes. [Jenkins controller isolation](https://www.jenkins.io/doc/book/security/controller-isolation/) · [Docker daemon security](https://docs.docker.com/engine/security/)
5. On the verification host, provide Node.js **24**, npm, Git, Bash, Docker Engine with a recent Compose v2 or later supporting `dockerfile_inline` and `--wait`, OpenSSL, curl and jq. The agent process and Docker daemon must share the host’s loopback ports. A container running the agent with a mounted host socket has a separate loopback interface. A dedicated Linux VM with the agent installed directly is the simplest setup.

Run these checks as the account that runs the agent. A login shell and a background service can have different PATH settings.

```bash
node --version
npm --version
git --version
bash --version
docker version
docker compose version
openssl version
curl --version
jq --version
```

Look for `v24.x`, both Docker client and server output and a working Compose plugin. The Jenkinsfile checks the Node major version to match the Dockerfile. A newer local Node can still run some scripts manually.

## 2. Connect the repository

1. Review and commit the project files to your repository, including `Jenkinsfile`, `scripts/`, `compose.yaml`, `compose.webhook.yaml`, Dockerfile, lockfile, workspaces, tests and Prisma migrations. The clone on the agent must contain the application. Leave all real `.env` files, ngrok tokens, deployment credentials and local volumes out of Git.
2. Protect `main` with reviewed merges. Restrict Jenkins job configuration, builds, Replay and access to release agents. Anyone who can modify a trusted Jenkinsfile or deployment script may be able to change what a privileged agent runs. Agent labels alone cannot enforce authorization. Use a dedicated trusted controller or enforce job-to-node restrictions and keep untrusted jobs on separate infrastructure.
3. Add a read-only repository credential in the project folder if needed. Scope it to this repository. For a private GitHub source, use a GitHub App with the discovery and read permissions it needs. Keep the credential in Jenkins. Avoid embedding tokens in clone URLs.
4. Choose **New Item → Multibranch Pipeline**, name it `puukie`, then **Add source → GitHub** or **Git**. Select the repository, credentials and branch discovery. Under Behaviours, include only `main` by name, exclude forks and disable pull-request discovery for this privileged job. Set the build configuration to **by Jenkinsfile** and the script path to `Jenkinsfile` with the capital J.
5. Enable **Periodically if not otherwise run**, for example every five minutes, under scan triggers. Save and choose **Scan Multibranch Pipeline Now**. This works with a private local Jenkins controller. A secured GitHub integration can trigger scans immediately later. The Razorpay tunnel only accepts payment notifications.
6. Open the discovered **main** job. The first indexed build runs verification by default. Subsequent manual runs offer **Build with Parameters → RELEASE**. A standard single Pipeline job may lack `BRANCH_NAME` and skip the deployment stages. [Jenkins Multibranch Pipeline](https://www.jenkins.io/doc/book/pipeline/multibranch/) · [Declarative syntax](https://www.jenkins.io/doc/book/pipeline/syntax/)

## 3. Run verification and read the logs

Select `verify`. Each stage shares the same agent workspace within **Verify**. The pipeline clears that workspace on entry and exit. Never point the agent workspace at your personal checkout.

| Jenkins stage | Command or behavior | Evidence of success |
| --- | --- | --- |
| Checkout and install | Clone the selected revision, record `git rev-parse HEAD`, check Node 24, Compose and Bash syntax, run `npm ci` | npm installs the locked workspace dependencies |
| Payment integration | [test-payments.sh](../scripts/test-payments.sh) starts temporary PostgreSQL 18, generates Prisma, migrates, seeds and calls Express | Three groups pass with zero failures, including a signed refund event and duplicate delivery |
| Build | `npm run build` | Generated Prisma client and Vite production assets |
| Docker smoke test | [smoke-compose.sh](../scripts/smoke-compose.sh) builds the setup, app and webhook images and starts a temporary database | Readiness, catalog, React and signed webhook proxy checks passed |

One test deliberately supplies the wrong signature. Another sends a correctly signed notification with an unknown reference. The proxy must block unrelated URLs, Express must reject unsigned input and a valid unrelated event must be acknowledged without charging anyone. Integration tests separately check real state changes against temporary PostgreSQL with simulated provider responses. The production gateway, ngrok and personal database are never needed for verification.

For a local rehearsal from a clean clone with Node 24, run these in order. `npm ci` replaces the clone’s installed dependencies.

```bash
npm ci
bash scripts/test-payments.sh
npm run build
bash scripts/smoke-compose.sh
```

The smoke script prints a unique project name beginning with `puukie-ci-`, uses disposable credentials and loopback ports, then removes only that project’s test resources on exit. The ngrok profile stays off. The regular project remains `puukie`. [Compose project isolation](https://docs.docker.com/compose/how-tos/project-name/)

To validate pipeline syntax on an authenticated Jenkins controller, set `JENKINS_URL` to its HTTPS base URL without the trailing slash and `JENKINS_USER` to your user ID. Run from the project root and paste a Jenkins API token at curl’s hidden password prompt. Use only a controller you trust with the source.

```bash
curl -fsS --user "$JENKINS_USER" -F 'jenkinsfile=<Jenkinsfile' \
  "$JENKINS_URL/pipeline-model-converter/validate"
```

Look for **Jenkinsfile successfully validated** in the response body. Syntax validation cannot exercise agent tools, credentials or releases. [Jenkins pipeline development tools](https://www.jenkins.io/doc/book/pipeline/development/)

## 4. Prepare optional AWS delivery

Complete the [AWS deployment manual](aws-deployment.md) first. The CD scripts expect an existing ECR repository, private ECS Fargate services in two environments, one essential `app` container per service, a separate task family with an essential `setup` container, reachable HTTPS endpoints, initialized catalogs and separate PostgreSQL databases. They do not provision the VPC or create a new service.

1. Attach two separate, trusted agents labelled `puukie-staging` and `puukie-production`. Configure one exclusive executor per agent. Use separate Linux hosts with AWS CLI v2, Bash, curl, jq, sed and core shell tools. The staging publisher also needs Git, OpenSSL, Docker with a local image store and a Linux **x86-64** builder matching the target tasks. The production agent only receives the deployment script and the image manifest.
2. Use a separate short-lived AWS identity on each host. For EC2, attach the appropriate IAM role through an instance profile. The AWS CLI retrieves temporary credentials automatically. Confirm the principal using `aws sts get-caller-identity` as the agent account. Limit permissions to each environment’s ECS resources and the exact task roles it can pass. Grant ECR publishing only to staging. Both environments’ ECS execution roles must be able to pull the shared images. [AWS CLI instance credentials](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-metadata.html) · [Release permissions](ci-cd.md#2-prepare-github-and-aws)
3. In **Manage Jenkins → Nodes → agent → Configure → Node Properties → Environment variables**, set these values independently per release agent. Use the real resource names. The pipeline compares the environment and AWS account before deployment.

| Variable | Staging example | Production example |
| --- | --- | --- |
| `DEPLOY_ENVIRONMENT` | `staging` | `production` |
| `AWS_ACCOUNT_ID` | 12-digit staging account ID | 12-digit production account ID |
| `AWS_REGION` | `ap-south-1` | `ap-south-1` |
| `ECR_REPOSITORY` | `puukie` | Omit, same staged digests |
| `ECS_CLUSTER` | `puukie-staging` | `puukie-production` |
| `ECS_SERVICE` | `puukie-web` | `puukie-web` |
| `SETUP_FAMILY` | `puukie-staging-setup` | `puukie-production-setup` |
| `SITE_URL` | `https://staging.example.edu` | `https://app.example.edu` |

Use HTTPS origins without a trailing slash. If accounts differ, configure cross-account ECR pulls. Keep database passwords, JWT and Razorpay secrets in the ECS task secret references. Never assign them to the verification agent.

4. Map the `puukie-release-managers` group in the Jenkins security realm to the people allowed to approve production. Alternatively, review and change the Jenkinsfile’s `submitter` list to real Jenkins user IDs or groups. Test approval and cancellation permissions before a rollout. Jenkins administrators retain override privileges. The gate alone does not enforce separation between author and approver. [Jenkins input step](https://www.jenkins.io/doc/pipeline/steps/pipeline-input-step/)

## 5. Rehearse staging

Select **main → Build with Parameters → staging**. The pipeline re-runs verification and checks that the staging checkout has exactly the verified commit. It checks the AWS account, then calls [publish-images.sh](../scripts/publish-images.sh). That script builds the app and database-tools targets, adds the public RDS trust bundle and publishes unique ECR tags. Open **Build → Artifacts → release-images.txt**.

```text
app=ACCOUNT.dkr.ecr.REGION.amazonaws.com/puukie@sha256:...
setup=ACCOUNT.dkr.ecr.REGION.amazonaws.com/puukie@sha256:...
```

A digest identifies particular image contents. [deploy-ecs.sh](../scripts/deploy-ecs.sh) reads the current service, prints its previous task revision, runs a one-off migration task on the private network and requires exit code zero before rolling the service. It checks the actual running revision, readiness endpoint, catalog and React page. No demo seed or automatic catalog import runs in AWS.

Rehearse a COD handoff, a test payment and a refund. Use the [deployed staging webhook](payment.md#staging-webhooks) connected to that database. Watch ECS task health, ALB errors, PostgreSQL connections and payment failures. Save the previous task definition ARN for rollback.

## 6. Promote a tested release

1. Choose `production` on a new **main** build. It first runs verification, publishes a fresh pair of images and deploys them to staging. Recheck **this build’s** staging result and manifest.
2. At **Approve production**, inspect the commit, image digests, previous revision, schema compatibility, monitoring and recovery plan. Approve only if this is still the intended release. A rejection or a 30-minute timeout leaves production unchanged. The approval wait releases the agent. Concurrent builds of this branch job queue until completion.
3. Jenkins transfers the successful staging script and manifest with `stash` and `unstash`. Production checks its own environment and AWS identity, migrates and deploys those exact digests without rebuilding. Validate the active revision, readiness, sign-in, checkout and error rates. Keep the release record with the migration list. [Jenkins file handoff](https://www.jenkins.io/doc/pipeline/steps/workflow-basic-steps/#stash-stash-some-files-to-be-used-later-in-the-build)

## 7. Recover from a failure

| Symptom | First action | Improvement as traffic grows |
| --- | --- | --- |
| Job stays queued or only verification runs | Check branch discovery, label spelling, agent connection, available executors and `RELEASE`. Automatic scans default to verification | Use disposable agents with preinstalled, versioned tools |
| Agent cannot reach PostgreSQL or Docker | Check Docker as the agent account, shared loopback and Compose support. Inspect only the printed CI project. An interrupted or killed agent can leave resources behind | Recycle agents and clean up abandoned projects by build ownership and age |
| Smoke test fails | Check the stage, proxy route and HTTP code. Reproduce from the same commit with `bash scripts/smoke-compose.sh`. A 400 on the unsigned request is expected | Capture sanitized service logs and timing metrics on failure |
| Account check or ECR push fails | Stop and compare the agent’s role, region, target account and repository policy. Correct scope before retrying | Enforce separate account boundaries and immutable ECR tags |
| Migration fails or the agent disconnects during rollout | Read the printed task ARN, ECS task exit code and CloudWatch logs. Verify the actual database and service state before another attempt | Use backward-compatible migrations, time-bounded database locks and tested restores |
| ECS reports stable but HTTPS fails | Check the deployed revision, target health and ALB logs. Follow the [rollback drill](ci-cd.md#application-rollback-drill) if the previous image can use the current schema | Add deployment alarms, canaries and automatic rollback criteria |
| Staging works but customers see pending payments | Check the production merchant mode, signed webhook deliveries and database before requesting another charge. Reconcile existing orders first | Measure payment lag and reconcile missing callbacks with a worker |

The pipeline stops on failed checks. Rollback of application code does not undo a completed database migration. If you suspect data damage, pause affected writes and follow the [restore drill](aws-deployment.md#restore-drill).
