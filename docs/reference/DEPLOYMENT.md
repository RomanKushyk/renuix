# Deployment — the backend on AWS

The backend is one SAM stack per environment, `renuix-backend-<env>`, in Europe (Stockholm) `eu-north-1` (`docs/DECISIONS.md`, *Backend region*). GitHub Actions deploys it (`.github/workflows/deploy-backend.yml`) on every push to `dev` that touches what the bundle holds. No development machine holds AWS credentials. Everything on this page is done once, by hand, in the AWS console or CloudShell; nothing in the repo recreates it.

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

Three IAM pieces per environment, all from files in `infra/iam/`. `put-role-policy` replaces a whole inline document, so every later edit applies the change to the file and puts the file again.

| Piece | What it is | File |
| --- | --- | --- |
| `renuix-backend-boundary-dev` | Managed policy: the permissions boundary every role the stack creates must carry | `renuix-backend-boundary-dev.json` |
| `renuix-backend-cfn-exec-dev` | Role CloudFormation runs the stack as; it reaches only dev's names | `renuix-backend-cfn-exec-dev.json` |
| `renuix-backend-deploy-dev` | Role the workflow assumes over OIDC; it drives the stack and passes the role above, nothing else | `renuix-backend-deploy-dev.json` |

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

**The token goes only to a job that runs no dependency code.** Any step of a job holding `id-token: write` can mint it. So the install, the gates and esbuild run in `build`, which holds no token, and `deploy` gets the bundle as an artifact.

## 4. GitHub

Settings → Environments → **`dev`**, its deployment branches limited to `dev`:

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `AWS_BACKEND_ROLE_ARN` | `arn:aws:iam::<account-id>:role/renuix-backend-deploy-dev` |
| Variable | `AWS_REGION` | `eu-north-1` |

The workflow derives the execution role and the bucket from the account it signs in to, so the account ID appears nowhere in the repo.

## 5. Deploying and verifying

A push to `dev` deploys. `workflow_dispatch` on `dev` deploys again. The run fails unless `GET /health` on the stack's `ApiUrl` answers 200, and its last step lists the stack's resources.

**A deploy by hand**, the first one or a repair, from CloudShell on the branch to deploy:

```sh
cd infra
npx --yes esbuild@0.28.2 src/health.ts --bundle --platform=node --target=node26 --format=cjs --outfile=dist/health.js
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
sam deploy --template-file template.yaml --stack-name renuix-backend-dev \
  --parameter-overrides Environment=dev \
  --role-arn "arn:aws:iam::${ACCOUNT_ID}:role/renuix-backend-cfn-exec-dev" \
  --s3-bucket "renuix-sam-artifacts-${ACCOUNT_ID}" --s3-prefix dev \
  --capabilities CAPABILITY_IAM --no-confirm-changeset --no-fail-on-empty-changeset
curl -fsS "$(aws cloudformation describe-stacks --stack-name renuix-backend-dev \
  --query "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue" --output text)/health"
```

It runs as the administrator, but CloudFormation still acts as the execution role, so a missing grant fails here just as it would in the workflow.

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

## 7. Failure playbook

| Symptom | Cause and fix |
| --- | --- |
| `Not authorized to perform sts:AssumeRoleWithWebIdentity` | The trust does not match the job: the run is not on `dev`, the job names no `environment: dev`, or `sub` lacks the numeric IDs (§3) |
| `… is not authorized to perform: <action>` during the change set | The execution role lacks a grant: add it to `renuix-backend-cfn-exec-dev.json`, put the file again (§3), then redeploy |
| `… is in ROLLBACK_COMPLETE state and can not be updated` | A failed first create: `bash infra/scripts/bootstrap-account.sh renuix-backend-dev`, then redeploy |
| Deploy green, `/health` fails | The route or the bundle: the `build` job's smoke test, and the function's log group `/aws/lambda/renuix-backend-dev-health` |
