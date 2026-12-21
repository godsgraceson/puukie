# AWS deployment manual for puukie

Use the [Docker walkthrough](docker-manual.md) first. This manual describes an AWS environment you can build, test and recover. The repository includes a release workflow for existing AWS infrastructure. Provisioning the network, database, roles, domain and first ECS service is a one-time operator task for each environment. The local Docker demonstration runs independently.

Start in **staging**, a private practice environment with separate data and test payment credentials. Repeat the steps for **production** after proving you can restore a backup and roll back a release. Fargate, RDS, NAT gateways, load balancers, logs, data transfer and public addresses can incur charges. Choose a region, estimate costs and set a budget alert before creating resources. Budget alerts are notifications. [AWS calculator](https://calculator.aws/) · [AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html)

## 1. Match local components to AWS

| Local component | AWS component | Responsibility |
| --- | --- | --- |
| Docker images on your laptop | Elastic Container Registry (ECR) | Stores the app and database-tools images. A digest identifies an exact image |
| Compose `app` | Elastic Container Service (ECS) running Fargate tasks | Runs copies of Express and the built React files. A service replaces stopped copies |
| Compose `setup` | One-off Fargate task named `setup` | Runs database migrations. Catalog import is an explicit first-deployment task |
| Docker `db` and volume | Relational Database Service (RDS) for PostgreSQL | Holds data, backups and a standby when Multi-AZ is configured |
| Local published port | Application Load Balancer (ALB) | Receives HTTPS and forwards traffic to healthy tasks on port 5001 |
| Root `.env` | Secrets Manager and ECS task settings | Supplies runtime configuration |
| `docker compose logs` | CloudWatch Logs, metrics and alarms | Shows startup problems, request failures and resource pressure |

```mermaid
flowchart TB
  Browser["Student or partner browser"] --> DNS["DNS lookup via Route 53"]
  Browser -->|HTTPS 443| ALB
  Gateway["Razorpay"] -->|Signed HTTPS webhook| ALB
  subgraph VPC["VPC across two availability zones"]
    subgraph Public["Public subnets A and B"]
      ALB["ALB with ACM certificate"]
      NAT["NAT gateways for outbound HTTPS"]
    end
    subgraph Apps["Private app subnets A and B"]
      A["Fargate app A"]
      B["Fargate app B"]
      Setup["Migration task"]
    end
    subgraph Data["Isolated database subnets"]
      DB[("RDS writer")]
      Standby[("Multi-AZ standby")]
    end
    ALB -->|5001| A
    ALB -->|5001| B
    A -->|5432 TLS| DB
    B -->|5432 TLS| DB
    Setup -->|5432 TLS| DB
    DB --> Standby
    A --> NAT
    B --> NAT
    Setup --> NAT
  end
  NAT -->|HTTPS| Gateway
  NAT --> AWS["ECR, Secrets Manager and CloudWatch"]
```

A **reverse proxy** accepts requests on behalf of application servers. Here the ALB terminates the browser’s HTTPS connection, chooses a healthy task and forwards the request. This handles both `/food` and `/api/orders`. Express already knows how to serve those paths, so the proposed layout needs one target group. The browser keeps one origin. An internal HTTP hop is confined by security groups. If policy requires encryption on every hop, configure task-side TLS termination and HTTPS targets before switching the target group. [ALB on ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/alb.html)

## 2. Establish access and environment names

1. Protect the AWS root account with MFA. Use IAM Identity Center and temporary sessions for operators. Configure the AWS CLI using your organisation’s sign-in process. Run `aws sts get-caller-identity`, check the account and set the intended AWS region. Use distinct release roles, secrets, VPCs and databases for staging and production. The supplied release scripts assume both environments can pull the same ECR images in the chosen region.
2. Choose a domain you control. The examples use `staging.example.edu` and `app.example.edu` as placeholders. Plan two availability zones (AZs), independent locations in a region. Tag resources with owner, project and environment so charges and incident reports can be traced.
3. In ECR, create a private repository called `puukie`. Enable immutable image tags and scanning. Keep the digests referenced by active services and rollback revisions. Create CloudWatch log groups such as `/ecs/puukie-staging/app` and `/ecs/puukie-staging/setup` with explicit retention. [AWS account practices](https://docs.aws.amazon.com/IAM/latest/UserGuide/best-practices.html) · [ECR image scanning](https://docs.aws.amazon.com/AmazonECR/latest/userguide/image-scanning.html)

## 3. Build a network you can explain

A **VPC** is your private network. A **subnet** is a range of addresses within one AZ. A **route table** tells traffic where to go. In the VPC console create a VPC with DNS support and hostnames enabled. Use an address range that avoids overlap with existing networks. The following is one IPv4 example.

| Resources | Zone A | Zone B | Route for traffic outside the VPC |
| --- | --- | --- | --- |
| Public ALB and NAT | `10.20.0.0/24` | `10.20.1.0/24` | `0.0.0.0/0` to an internet gateway attached to the VPC |
| Private ECS | `10.20.10.0/24` | `10.20.11.0/24` | Default route to a NAT gateway in the same AZ |
| Database | `10.20.20.0/24` | `10.20.21.0/24` | Local VPC routing only |

Use `10.20.0.0/16` for the example VPC. Create the six subnets, attach the internet gateway, allocate an Elastic IP per public NAT gateway, and associate each subnet with its intended route table. Verify the associations explicitly. A NAT gateway lets private tasks initiate connections to the payment provider. The provider sends webhooks to the public ALB. Private endpoints can keep AWS service calls on AWS networking. For an endpoint-only image pull design, cover the ECR API, ECR Docker registry and S3 image layers, plus Logs and Secrets Manager. Public Razorpay requests still need controlled outbound access. [VPC network example](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-example-private-subnets-nat.html) · [Fargate networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html)

### Configure security groups

A security group is a stateful firewall attached to a resource. A rule naming another group allows traffic from resources carrying that group. Use different groups for each environment.

| Group | Allow inbound | Allow outbound |
| --- | --- | --- |
| `alb-sg` | TCP 443 from intended visitors and webhook provider. Optional 80 for HTTPS redirect | TCP 5001 to `app-sg` for requests and health checks |
| `app-sg` | TCP 5001 only from `alb-sg` | TCP 5432 to `db-sg` and 443 to required services through NAT or endpoints |
| `db-sg` | TCP 5432 from `app-sg` and any separate authorised maintenance group | Keep only needed database-initiated traffic |
| Endpoint group, if used | TCP 443 from `app-sg` | Return traffic is stateful |

The supplied migration script uses the service’s private network configuration. Its setup container has no listening server. Disable public IP assignment on tasks and public access on RDS. Use an approved private maintenance path such as a managed Session Manager host for administration. The laptop’s `55480` mapping belongs to local Compose. Keep the AWS database private. [ALB security group rules](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-update-security-groups.html)

## 4. Create PostgreSQL and secrets

1. In RDS create a DB subnet group containing the two database subnets. Create an encrypted PostgreSQL instance in that group with `db-sg`, a database named `puukie` and public access disabled. Check compatibility with the project’s PostgreSQL 18 development image and migrations in staging. For production select Multi-AZ, automated backups with a defined retention window, deletion protection and maintenance windows. A standby helps with infrastructure failure. Backups address accidental data loss.
2. From the approved private admin session, connect using the RDS DNS endpoint with TLS verification. Create separate logins for migration ownership and normal app queries. In an empty dedicated database, use the example below as the database administrator. In `psql` the two `\password` commands prompt for passwords. Save them directly in the correct secrets store.

```sql
CREATE ROLE puukie_migrate LOGIN;
CREATE ROLE puukie_app LOGIN;
GRANT CONNECT ON DATABASE puukie TO puukie_migrate, puukie_app;
GRANT USAGE, CREATE ON SCHEMA public TO puukie_migrate;
GRANT USAGE ON SCHEMA public TO puukie_app;
```

```text
\password puukie_migrate
\password puukie_app
```

3. Create Secrets Manager entries for the runtime `DATABASE_URL`, the owner connection used by setup, a fresh `JWT_SECRET` and any gateway secrets. Use the actual RDS hostname and URL-encoded credentials. The AWS image packaging script adds the public RDS trust bundle at `/app/rds.pem`. For the runtime PostgreSQL driver use a URL shaped like `postgresql://puukie_app:ENCODED_PASSWORD@RDS_HOST:5432/puukie?sslmode=verify-full&sslrootcert=/app/rds.pem`. Use the corresponding owner and TLS settings for the migration driver. If using the Prisma schema engine’s native connection settings, use `sslmode=require&sslaccept=strict&sslcert=/app/rds.pem` for `DIRECT_DATABASE_URL`. Validate both clients against the selected RDS certificate in staging. Reject invalid certificates, and rehearse CA rotation. [RDS TLS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/PostgreSQL.Concepts.General.SSL.html) · [Prisma PostgreSQL configuration](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/postgresql)
4. After the first migration, run the grants below as the migration owner in the `puukie` database. Repeat for new tables as part of future migrations. Scope privileges further for your actual data policy. The app role should have no ownership or schema modification privileges. Check effective privileges inherited from `PUBLIC` too.

```sql
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  "User", "RiderProfile", "Restaurant", "MenuItem", "FoodOrder",
  "FoodOrderItem", "Payment", "RideRequest", "RideMessage",
  "RestaurantImage", "MenuImage" TO puukie_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO puukie_app;
```

5. Use `SELECT ssl, version FROM pg_stat_ssl WHERE pid = pg_backend_pid()` to verify the current admin session. To check app connections, join `pg_stat_ssl` to `pg_stat_activity` by PID and inspect `puukie_app` sessions under suitable admin permissions. Encryption and hostname verification are separate checks. In staging, verify that connecting with an untrusted CA fails.

## 5. Publish the first images

Use an authorised shell with AWS CLI, Docker, OpenSSL and curl. These example commands target Linux x86-64 Fargate, including when building on Apple Silicon. Replace the example region if needed. Run from the repository root. The script builds `app` and `database-tools`, adds the RDS CA bundle to the AWS variants, pushes images and writes two digest references. Use a reviewed, clean commit so the label describes the build. [Publishing script](../scripts/publish-images.sh)

```bash
export AWS_REGION=ap-south-1
export ECR_REPOSITORY=puukie
export DOCKER_DEFAULT_PLATFORM=linux/amd64
export GITHUB_SHA GITHUB_RUN_ID GITHUB_RUN_ATTEMPT GITHUB_OUTPUT
GITHUB_SHA="$(git rev-parse HEAD)"
GITHUB_RUN_ID="bootstrap-$(date +%s)"
GITHUB_RUN_ATTEMPT=1
GITHUB_OUTPUT="$(mktemp)"
bash scripts/publish-images.sh
cat "$GITHUB_OUTPUT"
```

Expect `app=...@sha256:...` and `setup=...@sha256:...`. Record these references in the matching task definitions. Inspect scan findings before rollout. If the image architecture differs from the task definition, a container can exit immediately with an executable format error.

## 6. Register tasks and run setup

Create a Fargate cluster, for example `puukie-staging`. A task definition is the versioned recipe for starting a container. A task is one running instance. Each task needs an **execution role** for image pulls, logs and reading its own injected secrets. Grant access to the exact secret ARNs and, when needed, their encryption keys. Use separate execution roles so app tasks cannot read the owner credential. A **task role** controls AWS API calls made by the running program. Give it only permissions the app uses. [ECS roles](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs-iam-role-overview.html) · [Secret injection](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/secrets-envvar-secrets-manager.html)

| Setting | Website task | Setup task |
| --- | --- | --- |
| Example family | `puukie-staging-app` | `puukie-staging-setup` |
| Required essential container name | `app` | `setup` |
| Runtime | Linux x86-64, Fargate, `awsvpc` | Same |
| Image | Published app digest | Published setup digest |
| Process | Dockerfile default, TCP 5001 | Command array `["npm","run","prisma:deploy","--workspace","server"]` |
| Secrets | App `DATABASE_URL`, `JWT_SECRET`, optional Razorpay credentials | Owner `DATABASE_URL` and `DIRECT_DATABASE_URL` |
| Plain settings | `CLIENT_ORIGIN=https://staging.example.edu`, `TRUST_ALB=1`, `RAZORPAY_MODE=off` initially | No demo seed |
| Logs | `awslogs` to app log group | `awslogs` to setup log group |

Size both tasks using measurements. For a first staging trial start with 0.5 vCPU and 1 GiB per task, inspect memory, startup time and response latency, then adjust. Enable `TRUST_ALB=1` only when exactly one trusted proxy sits in front of Express and direct task access is blocked. It affects how the API identifies clients for rate limits. Re-evaluate this setting if adding another proxy.

1. In ECS choose **Run new task**, use the setup family and both private app subnets, attach `app-sg` and disable public IP. Wait for the migration container to stop. Check exit code **0** and its CloudWatch logs. A stopped task can also mean failure.
2. Apply the runtime grants in step 4. Run the setup task again with override `["npm","run","catalog:import","--workspace","server"]`. Inspect how many restaurants and dishes it added. For an initial admin use the project’s `admin:create` command with temporary admin secrets in a tightly scoped, separate bootstrap task. Remove those secrets and retire the bootstrap definition after use. Use a distinct admin login per environment. [Admin and catalog commands](../README.md#1-prepare-the-database)
3. Run a one-off app task with the app credentials. Use an internal test client to test `/api/ready` and `/api/restaurants` or proceed to the staged service and test via the ALB. If credentials rotate, replace running tasks so they receive the new values.

## 7. Create the ALB and start the website

1. Obtain an ACM certificate for the site hostname in the ALB’s region. Validate domain ownership. Create an internet-facing ALB across the public subnets with `alb-sg`. Add a 443 HTTPS listener using the certificate. If enabling port 80, redirect requests to HTTPS. Use a host rule for the intended domain and reject unexpected hosts by default.
2. Create an **IP** target group using HTTP port 5001. Fargate tasks get network interfaces and private IPs. Use `/api/health` with success 200 for the ALB check. Monitor `/api/ready` separately. A shared DB outage should trigger a database incident instead of a container replacement loop. [ECS health checks](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/load-balancer-healthcheck.html)
3. Create an ECS service using the app task definition, desired count two, both private app subnets, `app-sg`, public IP disabled and the target group mapped to `app:5001`. Use rolling ECS deployment with the circuit breaker and rollback enabled. Budget for overlapping tasks and database connections. Confirm two healthy targets across AZs. [Deployment failure detection](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/deployment-failure-detection.html)
4. Point the domain’s Route 53 alias at the ALB. DNS tells the browser where to connect. Confirm the TLS certificate matches the hostname. Set the exact HTTPS site origin in the app environment. In staging, run the following checks with your real hostname.

```bash
SITE_URL=https://staging.example.edu
curl -fsS "$SITE_URL/api/health"
curl -fsS "$SITE_URL/api/ready"
curl -fsS "$SITE_URL/api/restaurants" | jq 'length'
curl -fsS "$SITE_URL/food" | grep 'id="root"'
```

Expect `ok`, `ready`, a positive count and the HTML root. Open a menu directly and refresh. Complete an order with designated staging partners and run a test refund. Confirm webhook delivery and verify the payment row. Enable production traffic only after the production host, credentials, alarms, smoke checks and rollback procedure are in place. [Payment guide](payment.md) · [CI/CD workflow](ci-cd.md)

## 8. See trouble before students report it

Start with a CloudWatch dashboard grouped by environment and release. Route alarms via SNS to a monitored destination and test delivery. Example starting thresholds below need tuning against real traffic. Set minimum request counts for percentage alarms. Track outages even when requests drop to zero.

| Signal | Example alert | First investigation |
| --- | --- | --- |
| ALB healthy hosts, ALB 5xx and target 5xx | Zero healthy hosts, or target errors over 1% for five minutes at normal volume | Target reason codes, ECS events, deployment revision and app logs |
| ALB target response time p95 | Above one second for five minutes | Compare slow endpoints, database waits and outbound gateway latency |
| ECS running versus desired count, CPU, memory | Two missing tasks or memory over 85% for ten minutes | Stopped-task reasons, image pulls, memory pressure and crashes |
| RDS connections, free storage, latency and CPU | Connection use above 80% of the chosen budget or storage approaching exhaustion | Pool wait, long transactions, growth rate and lock holders |
| Business health | Unaccepted paid orders, old refund obligations, ready jobs without riders | Query order/payment ages and compare provider records with dispatch capacity |

The first four groups use infrastructure metrics. Business metrics, request tracing and per-route latency require additional instrumentation or scheduled queries. Use opaque request IDs and record status, duration and release version. Exclude passwords, tokens, payment links, chat, phone numbers and raw webhook bodies. Protect and expire access logs. Scale ECS with a tested target metric such as requests per target and a cap derived from database capacity. [CloudWatch ALB metrics](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-cloudwatch-metrics.html) · [System design examples](system-design.md#estimate-demand-before-buying-capacity)

## 9. Recover from a production incident

Record the time, affected environment, user impact and most recent release. Pause overlapping deployments. Assign an incident lead and someone to communicate updates. Start with read-only evidence. Replace these names with your environment.

```bash
aws ecs describe-services --cluster puukie-staging --services puukie-web \
  --query 'services[0].{running:runningCount,desired:desiredCount,events:events[0:5]}'
aws logs tail /ecs/puukie-staging/app --since 15m
aws elbv2 describe-target-health --target-group-arn "$TARGET_GROUP_ARN"
```

| Failure exercise | Contain and repair | Evidence of recovery and next improvement |
| --- | --- | --- |
| Browser cannot reach HTTPS | Check DNS alias, ACM validity, listener and public routes before restarting tasks | Correct hostname and certificate work externally. Add a synthetic DNS/TLS probe |
| 503 and zero healthy targets | Check app port, group-to-group access, health path, task startup and log errors. Restore the previous revision if deployment-related | Healthy hosts return in both AZs. Rehearse a bad-image rollback |
| Tasks fail before app logs appear | Inspect stopped reasons for ECR permissions, secret ARN, KMS, NAT or endpoint failures | Run one task successfully, then scale. Add a preflight task |
| Health is green but readiness fails | Check RDS events, endpoint, certificate, recent credential rotation, migrations and pool pressure. Protect writes during the incident | Ready and catalog work again, and one controlled order reaches PostgreSQL. Monitor dependency checks independently |
| Database failover breaks connections | Allow connections to re-establish through the writer DNS name. Recheck uncertain orders with their original tokens | Transaction totals agree. Add bounded retry with jitter for safe operations |
| Payment provider is slow | Offer COD for new orders. Preserve reconciliation access for outstanding payments. Communicate pending status | Verify captures and refunds against the provider before resuming. Add a queue and timeout alarms |
| Someone removed data | Stop harmful writes, preserve the original instance and restore to a new RDS instance just before the incident | Compare records and reconcile newer writes before cutover. Rehearse the drill quarterly |

### Restore drill

Choose a recovery point within backup retention. Restore to a **new** encrypted RDS instance with a private subnet group and restricted security group. Confirm schema version, latest valid orders, payment IDs, totals and required logins. Determine which orders, cash collections and online events happened after the restore point. Reconcile them against evidence before allowing retries. Point staging tasks at the recovery instance, run smoke tests, then plan a controlled writer cutover. Rotate the database endpoint secret, replace tasks and keep the old writer isolated. Measure elapsed recovery time and data loss against the goals in [system design](system-design.md#incident-practice). [AWS point-in-time restore](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_PIT.html)

For a retired learning environment, inventory billable resources, retain required records and backups, then remove unused services, load balancers, NAT gateways, addresses and database instances according to the environment’s retention policy. Verify the cost dashboard afterwards.
