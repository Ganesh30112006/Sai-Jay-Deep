# AI Customer Feedback Analyzer

A web app that turns customer reviews into sentiment, topics, keywords, suggested actions and dashboards.

- **Main engine:** Amazon Nova 2 Lite on **Amazon Bedrock** (Converse API). The answer is forced into a JSON schema through a tool call and every field is validated. Any Bedrock model that supports tool use can be set in `BEDROCK_MODEL_ID` (for example Claude Haiku), and Google Gemini can be used with `LLM_PROVIDER=gemini`.
- **Fallback engine:** a local RoBERTa sentiment model (`Xenova/twitter-roberta-base-sentiment-latest`, run with transformers.js) plus whole-word topic rules. It is used when no cloud model is configured or when a cloud call fails. After a credentials or model-access error the cloud model is paused for 5 minutes, so a large upload does not make hundreds of failing calls. Every result shows which engine produced it.
- **Accounts:** server-side login with scrypt-hashed passwords and 7-day sessions. Two access roles, **admin** and **user**, checked on the server. Each user only sees their own feedback. Admins manage accounts from a separate console at `/admin`.
- **Storage:** JSON files in `data/` (users, sessions, feedback per user).

## Requirements

- Node.js 20 or newer (tested on Node 24)
- npm
- Internet access on the first start, to download the local model (about 32 MB). It is cached in `.cache/models` after that.

## Setup

```bash
npm install
cp .env.example .env      # sets AWS_REGION=ap-south-1 and the Bedrock model
aws login                 # or AWS SSO / AWS_PROFILE; the AWS SDK picks the credentials up
npm run dev               # http://localhost:3000
```

Without AWS credentials the app still works: every review goes to the local model, and Settings shows Bedrock as paused.

## Amazon Bedrock

| Variable | Default | Meaning |
|---|---|---|
| `AWS_REGION` | `ap-south-1` | Region the app calls Bedrock in. Setting it turns Bedrock on. |
| `BEDROCK_MODEL_ID` | `global.amazon.nova-2-lite-v1:0` | Inference profile or model id. Check what your account can use with `aws bedrock list-inference-profiles --region ap-south-1`. |
| `LLM_PROVIDER` | auto | `bedrock`, `gemini` or `none`. |
| `LLM_CONCURRENCY` | `4` | Parallel Bedrock calls during a CSV upload. |
| `LLM_TIMEOUT_MS` | `30000` | Timeout per call. |
| `BEDROCK_GUARDRAIL_ID` / `_VERSION` | not set | Optional Bedrock Guardrail (pin a version). |

Notes:

- A `global.` inference profile can send requests to any commercial AWS region. To keep data in Asia-Pacific use `apac.amazon.nova-lite-v1:0`; Claude Haiku 4.5 also has an India-only profile (`in.anthropic.claude-haiku-4-5-20251001-v1:0`).
- Claude (Anthropic) models are sold through AWS Marketplace. They need a valid payment method on the AWS account (otherwise Bedrock returns `INVALID_PAYMENT_INSTRUMENT`) and a one-time use-case form. Amazon Nova models need neither.
- `maxTokens` is always set (800 per review, 2000 for insights) so calls do not reserve the model's full output quota.
- Each review costs one Bedrock call. A 500-row upload makes 500 calls.
- The minimum IAM permission is in [deploy/iam-bedrock-policy.json](deploy/iam-bedrock-policy.json) (replace `ACCOUNT_ID`).

On first start the server downloads the local model in the background. The Settings page shows its status.

In development a demo account is created and shown on the login page. It is an admin in development (so you can try `/admin`) and a normal user in production. Turn it off with `DEMO_ACCOUNT=false`.

## Production

```bash
npm run build
NODE_ENV=production npm start
```

Or with Docker (the local model is baked into the image, so the container starts without internet):

```bash
docker build -t feedback-analyzer .
docker run -p 3000:3000 -v feedback-data:/app/data \
  -e AWS_REGION=ap-south-1 -e BEDROCK_MODEL_ID=global.amazon.nova-2-lite-v1:0 \
  feedback-analyzer
```

What the server does in production:

- Security headers (Content Security Policy, HSTS, no `X-Powered-By`), gzip compression, `no-store` on API responses, one-year caching for hashed assets.
- JSON logs, one line per request with a request id. Feedback text, passwords and tokens are never logged.
- `GET /api/health` (liveness) and `GET /api/ready` (storage writable and an engine available).
- Graceful shutdown on `SIGTERM`: running requests get up to 25 seconds to finish.
- Demo login is off unless `DEMO_ACCOUNT=true`.

### Deploying on AWS

**Current deployment (EC2 + CloudFront, ap-south-1).** One `t4g.small` Amazon Linux 2023 instance named `feedback-analyzer` builds and runs the Docker image on port 80, with data at `/opt/feedback-analyzer/data` on its EBS disk. CloudFront gives HTTPS on its default `*.cloudfront.net` domain. The security group allows HTTP only from CloudFront's origin-facing IP ranges; there is no SSH (use SSM Session Manager). The instance role `feedback-analyzer-ec2` has the Bedrock policy below, read access to the deploy bucket, and SSM.

- Redeploy the current working tree: `bash deploy/ec2/redeploy.sh` (uploads a source bundle to S3 and runs [deploy/ec2/bootstrap.sh](deploy/ec2/bootstrap.sh) on the instance through SSM).
- Server settings are in `/opt/feedback-analyzer/app.env` on the instance.
- The browser sends CSV rows in chunks of 20, so each request finishes inside CloudFront's 60-second origin timeout.
- If the instance is stopped and started, its public DNS name changes: update the CloudFront origin to the new name.

**Other options (ECS Fargate or App Runner):**

1. Push the image to Amazon ECR.
2. Run it on ECS Fargate or App Runner, port 3000, health check path `/api/health`.
3. Give the task/instance role the policy in `deploy/iam-bedrock-policy.json`. Do not put AWS keys in environment variables.
4. Mount persistent storage at `/app/data` (EFS on ECS). Without it, users and feedback are lost when the container is replaced.
5. Put HTTPS in front (ALB with an ACM certificate, or App Runner's default domain).

**Run one instance only.** Users, sessions and feedback are JSON files, and the rate limits are kept in memory, so two instances would not share state. To scale out, move storage to a database (for example DynamoDB or RDS) and the rate limits to a shared store first.

CI (`.github/workflows/ci.yml`) runs the type check, tests, build, `npm audit` and a Docker build on every push and pull request.

On pushes to `main` it also runs a live Bedrock test (`npm run test:bedrock`). GitHub signs in to AWS with OpenID Connect, so no AWS keys are stored anywhere. The IAM role it assumes trusts only `main` of this repository and may only invoke the configured Nova model. Repository secrets (Settings → Secrets and variables → Actions):

| Secret | Value |
|---|---|
| `AWS_ROLE_ARN` | ARN of the IAM role (trust: the repository's OIDC subject for `main`; check it with `gh api repos/<owner>/<repo>/actions/oidc/customization/sub`, newer repositories use `repo:<owner>@<id>/<repo>@<id>:ref:refs/heads/main`; permissions: `deploy/iam-bedrock-policy.json`) |
| `AWS_REGION` | `ap-south-1` |
| `BEDROCK_MODEL_ID` | `global.amazon.nova-2-lite-v1:0` |

Locally, `npm run test:bedrock` runs the same check with your own AWS login.

## Admin role

| | User | Admin |
|---|---|---|
| Analyse, view, export and delete their own feedback | yes | yes |
| Change own profile, preferences and password | yes | yes |
| Open the admin console at `/admin` | no | yes |
| See all accounts (no access to other users' reviews) | no | yes |
| Make another account admin or user | no | yes |
| Disable or enable an account (signs it out everywhere) | no | yes |
| Reset a password (one-time password, user must choose a new one) | no | yes |
| Delete an account and its feedback | no | yes |
| Read the audit log | no | yes |

- The console is **not linked** anywhere in the app. Open `https://<your-site>/admin`. Its sign-in page only accepts admin accounts. The hidden URL is a convenience, not the protection: every `/api/admin/*` request is checked on the server.
- New registrations are always normal users. A user cannot change their own role.
- An admin cannot change, disable or delete their own account in the console, and the last active admin can never be removed.
- Logins, failed logins, password changes and every admin action are written to the audit log (`DATA_DIR/audit.json`, newest 5,000 entries) with time, who, which account and IP. Passwords are never logged.

**Creating the first admin.** Pick one:

- Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` and start the server. If the account does not exist it is created, and a new password must be chosen at first login. An existing account is promoted only if `ADMIN_PASSWORD` matches its password, so nobody can claim admin by registering with that email first. Remove `ADMIN_PASSWORD` from the environment afterwards.
- Or, on the server: `npm run admin -- promote you@example.com`. The same tool has `list`, `demote`, `enable` and `disable`.

## Using the app

1. Register or use the demo account.
2. On the Dashboard, analyse a review, upload a CSV file, or click **Load sample data** to try 22 sample reviews.
3. CSV files need a feedback column (`Feedback`, `Review`, `Comment`, `Text`...). Optional columns: `Customer`/`Name`, `Date`, `Rating` (1-5). Quoted fields with commas and line breaks are supported. Up to 500 rows per upload.
4. Settings: confidence threshold (results below it are marked **Needs Review**) and whether complaints are marked **Flagged**.

All dashboard numbers (Overview, Analytics, Reports, Insights, notifications) are calculated from your stored feedback.

## Tests

```bash
npm test        # unit tests: CSV, topics, statistics, password hashing, LLM output checks, Bedrock client (with a fake AWS client)
npm run lint    # TypeScript type check
```

## Accuracy of the local model

Measured on 2,092 tweets from the Twitter US Airline Sentiment dataset (3 classes): 80.0% accuracy, 0.751 macro-F1, about 25 ms per text on a laptop CPU. The keyword engine it replaced scored 37.8% accuracy and 0.390 macro-F1 on the same task. The Bedrock path has not been measured on this dataset yet; test it on a labelled sample of your own feedback before relying on it.

## Project layout

```
server.ts              Express app and API routes
server/auth.ts         register, login, sessions, roles, password change, profile, preferences
server/admin.ts        admin API (accounts, roles, disable, password reset, delete, audit log)
server/audit.ts        audit log
scripts/admin.ts       command-line account administration
server/store.ts        JSON file storage with atomic writes
server/nlp/            Bedrock and Gemini clients, shared prompt/schema, local model, keyword and summary helpers
server/logger.ts       JSON logging
deploy/                IAM policy for Bedrock
Dockerfile             production image
server/insights.ts     insights from stored statistics (Gemini or rule-based)
src/lib/               shared code: topics, statistics, CSV
src/components/        React views
tests/                 node:test unit tests
```
