# Deployment — the backend on AWS

The backend is one SAM stack per environment, `renuix-backend-<env>`, in Europe (Stockholm) `eu-north-1` (`docs/DECISIONS.md`, *Backend region*), beside one mail stack for the account (§7). GitHub Actions deploys the backend (`.github/workflows/deploy-backend.yml`) on every push to `dev` that touches what the bundle holds. No development machine holds long-lived AWS credentials; the mail stack (§7), a policy edit (§3) and a deploy by hand (§5) may run from one, on a short-lived `aws login` session. Everything on this page is done by hand, in the AWS console, CloudShell or the Cloudflare dashboard. All of it but the mail stack is done once, and nothing in the repo recreates it.

The account is Renuix's own, a standalone account outside any AWS Organization: free tiers count per account or per organization, and the budget below watches the whole account (*Backend shape*).

## 1. The account

1. Create a new AWS account. Enable MFA on the root user, then create an IAM user with `AdministratorAccess` and MFA, and use it from here on, never root. Not IAM Identity Center: outside an Organization it offers only an account instance, which AWS documents as not supporting access to AWS accounts.
2. Open CloudShell in `eu-north-1`. It has the AWS CLI, the SAM CLI and Node.js. Clone the repo there: `git clone https://github.com/RomanKushyk/renuix && cd renuix`.

## 2. The SAM artifact bucket

```sh
bash infra/scripts/bootstrap-account.sh
```

This creates `renuix-sam-artifacts-<account-id>`: private, and no object expires, because a rollback redeploys the live function's code key however old it is. It is idempotent. Give it a stack name to clear that stack out of `ROLLBACK_COMPLETE` after a failed first create.

## 3. The roles

Three IAM pieces per environment, all from files in `infra/iam/`. `put-role-policy` replaces a whole inline document, so every later edit applies the change to the file and puts the file again. The boundary is a managed policy, so its edit is a new version: `aws iam create-policy-version --set-as-default --policy-arn "arn:aws:iam::${ACCOUNT_ID}:policy/renuix-backend-boundary-dev" --policy-document file://infra/iam/renuix-backend-boundary-dev.json`. Put the files before the push that needs them.

| Piece | What it is | File |
| --- | --- | --- |
| `renuix-backend-boundary-dev` | Managed policy: the permissions boundary every role the stack creates must carry | `renuix-backend-boundary-dev.json` |
| `renuix-backend-cfn-exec-dev` | Role CloudFormation runs the stack as; it reaches only dev's names | `renuix-backend-cfn-exec-dev.json` |
| `renuix-backend-deploy-dev` | Role the workflow assumes over OIDC; it drives the stack, invokes the migration function and passes the role above, nothing else | `renuix-backend-deploy-dev.json` |

```sh
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)

# GitHub's OIDC provider, once per account.
aws iam create-open-id-connect-provider \
  --url https://token.actions.githubusercontent.com --client-id-list sts.amazonaws.com

aws iam create-policy --policy-name renuix-backend-boundary-dev \
  --policy-document file://infra/iam/renuix-backend-boundary-dev.json

aws iam create-role --role-name renuix-backend-cfn-exec-dev --assume-role-policy-document '{
  "Version": "2012-10-17",
  "Statement": [{ "Effect": "Allow", "Principal": { "Service": "cloudformation.amazonaws.com" },
                  "Action": "sts:AssumeRole" }]
}'
aws iam put-role-policy --role-name renuix-backend-cfn-exec-dev \
  --policy-name renuix-backend-cfn-exec-devPolicy \
  --policy-document file://infra/iam/renuix-backend-cfn-exec-dev.json

aws iam create-role --role-name renuix-backend-deploy-dev --assume-role-policy-document "{
  \"Version\": \"2012-10-17\",
  \"Statement\": [{
    \"Effect\": \"Allow\",
    \"Principal\": { \"Federated\": \"arn:aws:iam::${ACCOUNT_ID}:oidc-provider/token.actions.githubusercontent.com\" },
    \"Action\": \"sts:AssumeRoleWithWebIdentity\",
    \"Condition\": { \"StringEquals\": {
      \"token.actions.githubusercontent.com:aud\": \"sts.amazonaws.com\",
      \"token.actions.githubusercontent.com:sub\": \"repo:RomanKushyk@97728952/renuix@1497997064:environment:dev\",
      \"token.actions.githubusercontent.com:ref\": \"refs/heads/dev\"
    } }
  }]
}"
aws iam put-role-policy --role-name renuix-backend-deploy-dev \
  --policy-name renuix-backend-deploy-devPolicy \
  --policy-document file://infra/iam/renuix-backend-deploy-dev.json
```

**The trust names the environment and the branch.** The repo uses immutable subject claims, so `sub` carries the owner's and the repo's numeric IDs; `gh api repos/RomanKushyk/renuix/actions/oidc/customization/sub` prints the prefix. A job in an environment carries `…:environment:dev`, and `ref` holds it to the `dev` branch, even if the environment's branch policy is edited. **Never `environment:*`**: GitHub creates an environment a workflow merely names, with no protection rules.

**A database cluster and a user pool have no name to scope by**, so the policies reach them through the tag `env=dev`, which the template sets. The account's first cluster also creates the `AWSServiceRoleForAuroraDsql` service-linked role, and its first user pool that sends through SES creates `AWSServiceRoleForAmazonCognitoIdpEmailService`; the execution role may create these two.

**The token goes only to a job that runs no dependency code.** Any step of a job holding `id-token: write` can mint it. So the install, the gates and esbuild run in `build`, which holds no token, and `deploy` gets the bundle as an artifact.

## 4. GitHub

Settings → Environments → **`dev`**, its deployment branches limited to `dev`:

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `AWS_BACKEND_ROLE_ARN` | `arn:aws:iam::<account-id>:role/renuix-backend-deploy-dev` |
| Variable | `AWS_REGION` | `eu-north-1` |

The workflow derives the execution role and the bucket from the account it signs in to, so the account ID appears nowhere in the repo.

## 5. Deploying and verifying

A push to `dev` deploys. `workflow_dispatch` on `dev` deploys again. After the stack update the run invokes `renuix-backend-dev-migrate`, which applies the pending migrations and reports how many statements it sent. The run fails if a migration fails, or unless `GET /health` on the stack's `ApiUrl` answers 200, and its last step lists the stack's resources.

**A new migration**: edit `infra/src/schema.ts`, run `pnpm --filter @renuix/infra generate`, then move each new table's foreign keys from the `ALTER TABLE` lines into its `CREATE TABLE` (*Database schema*). A column's type cannot be altered, so write that as a drop and an add while the column is empty. Never edit, regenerate or remove a migration that has run: the next deploy fails on it and applies nothing. `pnpm test` applies and lints the result. No migration has an index yet: DSQL wants `CREATE INDEX ASYNC`, which the test's PGlite cannot parse, so the first one must also teach `infra/src/schema.test.ts` to send it without `ASYNC`.

**A deploy by hand**, the first one or a repair, on the branch to deploy, from CloudShell or from a development machine after `aws login --profile renuix` (then `export AWS_PROFILE=renuix AWS_REGION=eu-north-1`):

```sh
corepack enable && pnpm install --frozen-lockfile && cd infra
for entry in health migrate auth ops; do
  pnpm exec esbuild "src/$entry.ts" --bundle --platform=node --target=node26 --format=cjs \
    --external:pg-native --outfile="dist/$entry.js"
done
rm -rf dist/migrations && cp -r migrations dist/
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
sam deploy --template-file template.yaml --stack-name renuix-backend-dev \
  --parameter-overrides Environment=dev \
  --role-arn "arn:aws:iam::${ACCOUNT_ID}:role/renuix-backend-cfn-exec-dev" \
  --s3-bucket "renuix-sam-artifacts-${ACCOUNT_ID}" --s3-prefix dev \
  --capabilities CAPABILITY_IAM --no-confirm-changeset --no-fail-on-empty-changeset
AWS_MAX_ATTEMPTS=1 aws lambda invoke --function-name renuix-backend-dev-migrate --cli-read-timeout 0 report.json
cat report.json && rm report.json   # {"applied":<n>}
curl -fsS "$(aws cloudformation describe-stacks --stack-name renuix-backend-dev \
  --query "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue" --output text)/health"
```

It runs as the administrator, but CloudFormation still acts as the execution role, so a missing grant fails here just as it would in the workflow.

**The sign-in check** runs a client with a software passkey against the live stack: a code, a wrong code, the session, a passkey registered and used, a sign-out. It asks for the code it has sent, and the address must be verified while SES is in the sandbox (§7). Cognito caps the passkeys of one user, so delete the test user now and then.

```sh
node infra/scripts/auth-check.ts <ApiUrl> <address>          # from the root of the clone
LATE=1 node infra/scripts/auth-check.ts <ApiUrl> <address>   # a right code past its ten minutes
```

**The ops API check** signs in with a code the same way, then writes a home, reads it back, replays the batch, tries the refusals, sends two conflicting moves at once and a batch too large to store. Each run leaves two test homes on dev:

```sh
node infra/scripts/api-check.ts <ApiUrl> <address>           # from the root of the clone
```

**The recovery check:** `RecoveryPeriodInDays` is `35` and `DeletionProtectionEnabled` is `true`. Cloud Control answers with the service's own schema, where `aws dsql get-cluster` from an older CLI leaves the field out:

```sh
CLUSTER=$(aws cloudformation describe-stack-resource --stack-name renuix-backend-dev \
  --logical-resource-id Database --query StackResourceDetail.PhysicalResourceId --output text)
aws cloudcontrol get-resource --type-name AWS::DSQL::Cluster --identifier "$CLUSTER" \
  --query ResourceDescription.Properties --output text
```

## 6. The cost budget

R-NFR-9 keeps infrastructure under $10 a month. A budget watches the whole account, not one environment, so it lives in no template, and the execution roles hold no `budgets:*` (*Backend shape*). Notification budgets cost nothing ([AWS Budgets pricing](https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/)).

| Field | Value |
| --- | --- |
| `BudgetName` | `renuix-monthly-cost` |
| `BudgetType` | `COST` |
| `BudgetLimit` | `Amount` `10`, `Unit` `USD` |
| `TimeUnit` | `MONTHLY` |
| Notification | `FORECASTED`, `GREATER_THAN`, `100`, `PERCENTAGE` |
| Notification | `ACTUAL`, `GREATER_THAN`, `100`, `PERCENTAGE` |
| Subscriber | `EMAIL`, the owner's address, under each notification |

**Both notifications, because a forecast needs history.** AWS: "AWS requires approximately 5 weeks of usage data to generate budget forecasts. If you set a budget to alert based on a forecasted amount, this budget alert isn't triggered until you have enough historical usage information" ([Best practices for AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-best-practices.html)). In a new account, the actual-spend alert is the only one that can fire at first.

```sh
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
EMAIL='<your address>'
N='{"NotificationType":"%s","ComparisonOperator":"GREATER_THAN","Threshold":100,"ThresholdType":"PERCENTAGE"}'
S="{\"SubscriptionType\":\"EMAIL\",\"Address\":\"${EMAIL}\"}"
aws budgets create-budget --account-id "$ACCOUNT_ID" \
  --budget '{"BudgetName":"renuix-monthly-cost","BudgetType":"COST","TimeUnit":"MONTHLY","BudgetLimit":{"Amount":"10","Unit":"USD"}}' \
  --notifications-with-subscribers "[{\"Notification\":$(printf "$N" FORECASTED),\"Subscribers\":[$S]},{\"Notification\":$(printf "$N" ACTUAL),\"Subscribers\":[$S]}]"
```

**The check:** these three read-backs must equal the table:

```sh
aws budgets describe-budget --account-id "$ACCOUNT_ID" --budget-name renuix-monthly-cost \
  --query 'Budget.[BudgetName,BudgetType,TimeUnit,BudgetLimit.Amount,BudgetLimit.Unit]'
aws budgets describe-notifications-for-budget --account-id "$ACCOUNT_ID" --budget-name renuix-monthly-cost
for t in FORECASTED ACTUAL; do
  aws budgets describe-subscribers-for-notification --account-id "$ACCOUNT_ID" --budget-name renuix-monthly-cost \
    --notification "$(printf "$N" "$t")" --query 'Subscribers[].[SubscriptionType,Address]'
done
```

**The recipient must be verified.** A new address receives a verification email and gets nothing until the link is followed while signed in to this account. The Budgets console shows each recipient's status on the budget's detail page, and **Resend verification** sends a fresh link.

## 7. Mail

SES sends as `renuix.com`, Cloudflare Email Routing receives (*Backend shape*). The identity belongs to the account, not to an environment, so `infra/mail.yaml` is its own stack, `renuix-mail`, and no workflow deploys it: after a change to the file, run the deploy below again.

**Receiving comes first**, because the DMARC record names `dmarc@`. In the Cloudflare dashboard, Email Service → Email Routing: onboard renuix.com, which adds the apex MX, SPF and routing DKIM records; verify the owner's inbox as the destination address; add a rule for each of `admin@`, `support@` and `dmarc@`. The catch-all stays off.

**Sending**, at the root of an up-to-date clone, from CloudShell in `eu-north-1` or from a development machine after `aws login --profile renuix` (then `export AWS_PROFILE=renuix AWS_REGION=eu-north-1`):

```sh
aws cloudformation deploy --template-file infra/mail.yaml --stack-name renuix-mail
aws cloudformation describe-stacks --stack-name renuix-mail \
  --query 'Stacks[0].Outputs[].[OutputKey,OutputValue]' --output text
```

Then these records in Cloudflare DNS, each **DNS only**: a proxied DKIM CNAME never verifies ([Cloudflare](https://developers.cloudflare.com/dns/manage-dns-records/troubleshooting/cname-domain-verification/)).

| Type | Name | Value |
| --- | --- | --- |
| CNAME, three | the `Dkim<n>Name` outputs | the `Dkim<n>Value` outputs |
| MX | `mail` | `feedback-smtp.eu-north-1.amazonses.com`, priority 10 |
| TXT | `mail` | `v=spf1 include:amazonses.com ~all` |
| TXT | `_dmarc` | `v=DMARC1; p=none; rua=mailto:dmarc@renuix.com` |

**The check:** `true`, `SUCCESS`, `SUCCESS`, `renuix-mail`, then an enabled destination:

```sh
aws sesv2 get-email-identity --email-identity renuix.com \
  --query '[VerifiedForSendingStatus,DkimAttributes.Status,MailFromAttributes.MailFromDomainStatus,ConfigurationSetName]'
aws sesv2 get-configuration-set-event-destinations --configuration-set-name renuix-mail
```

**A test recipient** is verified first, while the account is in the sandbox: `aws sesv2 create-email-identity --email-identity <address>`, then the link in the mail. The message it receives must carry `dkim=pass`, `spf=pass` and `dmarc=pass`:

```sh
aws sesv2 send-email --from-email-address no-reply@renuix.com \
  --destination 'ToAddresses=<address>' \
  --content 'Simple={Subject={Data=Renuix mail check},Body={Text={Data=SES sends as renuix.com.}}}'
```

**Never test inbound bounces through SES**: the bounce would count against the sending record R-NFR-12 needs clean. Write from an ordinary mailbox that is not the destination.

## 8. Failure playbook

| Symptom | Cause and fix |
| --- | --- |
| `Not authorized to perform sts:AssumeRoleWithWebIdentity` | The trust does not match the job: the run is not on `dev`, the job names no `environment: dev`, or `sub` lacks the numeric IDs (§3) |
| `… is not authorized to perform: <action>` during the change set | The execution role lacks a grant: add it to `renuix-backend-cfn-exec-dev.json`, put the file again (§3), then redeploy |
| `… is in ROLLBACK_COMPLETE state and can not be updated` | A failed first create: `bash infra/scripts/bootstrap-account.sh renuix-backend-dev`, then redeploy. The database outlives even a failed create, so the failed stack's events name a cluster that is left behind. Delete that one alone, as the administrator, and only once `aws dsql get-cluster` shows the tag `env=dev` and the failed stack's `aws:cloudformation:stack-id`, and it holds no tables. Never go by `list-clusters`: it lists every environment's |
| A migration fails | The reason is in the log group `/aws/lambda/renuix-backend-dev-migrate`. Statements already applied are recorded and skipped, so fix the one that failed, or a later one, and deploy again |
| `was changed after it ran` | Put the migration back as it was and write the change as a new one |
| A migration fails with `already exists` | An earlier run died between a statement and its record in `drizzle.__drizzle_migrations`. Check that the object matches the SQL, then, connected as `admin`, drop it if it is empty or insert its record by hand; deploy again |
| Deploy green, `/health` fails | The route or the bundle: the `build` job's smoke test, and the function's log group `/aws/lambda/renuix-backend-dev-health` |
| `POST /auth/…` answers `auth.unavailable` | The cause is in the log group `/aws/lambda/renuix-backend-dev-auth`; the client is never told it |
| `POST /mutations` or a read answers `api.unavailable` | The cause is in the log group `/aws/lambda/renuix-backend-dev-ops`; the client is never told it |
| A new pool's first sign-in code never arrives | Ask for another: the one sent right after the email service-linked role was created can be lost. Otherwise the address is not verified while SES is in the sandbox (§7) |
| `MailFromDomainStatus` is `FAILED` | SES stops looking for the `mail` MX record after 72 hours: fix the record, then set the MAIL FROM domain again with `aws sesv2 put-email-identity-mail-from-attributes --email-identity renuix.com --mail-from-domain mail.renuix.com` |
