# Deployment — the backend on AWS

The backend is one SAM stack per environment, `renuix-backend-<env>`, in Europe (Stockholm) `eu-north-1` (`docs/DECISIONS.md`, *Backend region*), beside one mail stack for the account (§7) and one hand-made secret per environment (§8). The same stack holds the web app's address (§9). GitHub Actions deploys the backend (`.github/workflows/deploy-backend.yml`) and the web app (`.github/workflows/deploy-web.yml`), each on every push to `dev` that touches what it is built from. No development machine holds long-lived AWS credentials; the mail stack (§7), a policy edit (§3) and a deploy by hand (§5) may run from one, on a short-lived `aws login` session. Everything on this page is done by hand, in the AWS console, CloudShell or the Cloudflare dashboard. All of it but the mail stack is done once, and nothing in the repo recreates it.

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

Four IAM pieces per environment, all from files in `infra/iam/`. `put-role-policy` replaces a whole inline document, so every later edit applies the change to the file and puts the file again. The boundary is a managed policy, so its edit is a new version: `aws iam create-policy-version --set-as-default --policy-arn "arn:aws:iam::${ACCOUNT_ID}:policy/renuix-backend-boundary-dev" --policy-document file://infra/iam/renuix-backend-boundary-dev.json`. Put the files before the push that needs them.

| Piece | What it is | File |
| --- | --- | --- |
| `renuix-backend-boundary-dev` | Managed policy: the permissions boundary every role the stack creates must carry | `renuix-backend-boundary-dev.json` |
| `renuix-backend-cfn-exec-dev` | Role CloudFormation runs the stack as; it reaches only dev's names | `renuix-backend-cfn-exec-dev.json` |
| `renuix-backend-deploy-dev` | Role the workflow assumes over OIDC; it drives the stack, invokes the migration function and passes the role above, nothing else | `renuix-backend-deploy-dev.json` |
| `renuix-web-deploy-dev` | Role the web's workflow assumes over OIDC; it writes files to the web app's bucket, nothing else | `renuix-web-deploy-dev.json` |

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

TRUST="{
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
for role in renuix-backend-deploy-dev renuix-web-deploy-dev; do
  aws iam create-role --role-name $role --assume-role-policy-document "$TRUST"
  aws iam put-role-policy --role-name $role --policy-name ${role}Policy \
    --policy-document file://infra/iam/$role.json
done
```

**The trust names the environment and the branch.** The repo uses immutable subject claims, so `sub` carries the owner's and the repo's numeric IDs; `gh api repos/RomanKushyk/renuix/actions/oidc/customization/sub` prints the prefix. A job in an environment carries `…:environment:dev`, and `ref` holds it to the `dev` branch, even if the environment's branch policy is edited. **Never `environment:*`**: GitHub creates an environment a workflow merely names, with no protection rules.

**A database cluster and a user pool have no name to scope by**, so the policies reach them through the tag `env=dev`, which the template sets. The account's first cluster also creates the `AWSServiceRoleForAuroraDsql` service-linked role, and its first user pool that sends through SES creates `AWSServiceRoleForAmazonCognitoIdpEmailService`; the execution role may create these two.

**The token goes only to a job that runs no dependency code.** Any step of a job holding `id-token: write` can mint it. So the install and the bundler run in `build` and the gates in `gates`, which hold no token, and `deploy` gets what `build` made as an artifact. `scripts/deploy-workflows.test.ts` and `scripts/gates-workflow.test.ts` hold both workflows to it.

## 4. GitHub

Settings → Environments → **`dev`**, its deployment branches limited to `dev`:

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `AWS_BACKEND_ROLE_ARN` | `arn:aws:iam::<account-id>:role/renuix-backend-deploy-dev` |
| Secret | `AWS_WEB_ROLE_ARN` | `arn:aws:iam::<account-id>:role/renuix-web-deploy-dev` |
| Secret | `AUTH_CERTIFICATE_ARN` | the auth domain's certificate, its ARN (§8) |
| Secret | `WEB_CERTIFICATE_ARN` | the web app's certificate, its ARN (§9) |
| Secret | `ALLOWED_EMAILS` | who may sign in on dev (§9) |
| Variable | `AWS_REGION` | `eu-north-1` |

The workflows derive the execution role and the buckets from the account they sign in to, so the account ID appears nowhere in the repo.

## 5. Deploying and verifying

A push to `dev` deploys. `workflow_dispatch` on `dev` deploys again. The run first looks for a green `Gates` run of the same tree from the same UTC day: with one it skips the gates and links that run in its summary, without one it runs them, and `deploy` waits for them (`docs/DECISIONS.md`, *Review, gates, tests*). When the lookup job itself fails, nothing is deployed: re-run the failed jobs. After the stack update the run invokes `renuix-backend-dev-migrate`, which applies the pending migrations and reports how many statements it sent. The run fails if a migration fails, or unless `GET /health` on the stack's `ApiUrl` answers 200, and its last step lists the stack's resources.

**A new migration**: edit `infra/src/schema.ts`, run `pnpm --filter @renuix/infra generate`, then move each new table's foreign keys from the `ALTER TABLE` lines into its `CREATE TABLE` (*Database schema*). A column's type cannot be altered, so write that as a drop and an add while the column is empty. Never edit, regenerate or remove a migration that has run: the next deploy fails on it and applies nothing. `pnpm test` applies and lints the result. No migration has an index yet: DSQL wants `CREATE INDEX ASYNC`, which the test's PGlite cannot parse, so the first one must also teach `infra/src/schema.test.ts` to send it without `ASYNC`.

**A deploy by hand**, the first one or a repair, on the branch to deploy, from CloudShell or from a development machine after `aws login --profile renuix` (then `export AWS_PROFILE=renuix AWS_REGION=eu-north-1`):

```sh
corepack enable && pnpm install --frozen-lockfile && cd infra
for entry in health migrate auth pre-signup ops; do
  pnpm exec esbuild "src/$entry.ts" --bundle --platform=node --target=node26 --format=cjs \
    --external:pg-native --outfile="dist/$entry.js"
done
rm -rf dist/migrations && cp -r migrations dist/
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
certificate() { aws acm list-certificates --region us-east-1 --output text \
  --query "CertificateSummaryList[?DomainName=='$1'].CertificateArn"; }
sam deploy --template-file template.yaml --stack-name renuix-backend-dev \
  --parameter-overrides Environment=dev "AuthCertificateArn=$(certificate auth.dev.renuix.com)" \
    "WebCertificateArn=$(certificate dev.renuix.com)" "AllowedEmails=$ALLOWED_EMAILS" \
  --role-arn "arn:aws:iam::${ACCOUNT_ID}:role/renuix-backend-cfn-exec-dev" \
  --s3-bucket "renuix-sam-artifacts-${ACCOUNT_ID}" --s3-prefix dev \
  --capabilities CAPABILITY_IAM --no-confirm-changeset --no-fail-on-empty-changeset
AWS_MAX_ATTEMPTS=1 aws lambda invoke --function-name renuix-backend-dev-migrate --cli-read-timeout 0 report.json
cat report.json && rm report.json   # {"applied":<n>}
curl -fsS "$(aws cloudformation describe-stacks --stack-name renuix-backend-dev \
  --query "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue" --output text)/health"
```

`ALLOWED_EMAILS` is the list of §9, set in the shell first: GitHub does not give a secret back. SAM refuses the deploy while it is empty. It runs as the administrator, but CloudFormation still acts as the execution role, so a missing grant fails here just as it would in the workflow.

**The sign-in check** runs a client with a software passkey against the live stack: a code, a wrong code, the session, a passkey registered, listed, used and deleted, a sign-out, a passkey asked for with addresses that have no account. It runs against the web app's address, so it also shows that CloudFront passes the session's cookie both ways. It asks for the code it has sent. The address must be on dev's list (§9), and verified while SES is in the sandbox (§7). With `UNLISTED` it also checks that an address off the list is refused; name one that could get mail, such as `support@renuix.com`, and see that none came: the answer alone does not show it. Each run asks for one code, and an address gets five, then none until an hour after the last (*Auth*). It deletes the passkey it registers; the Google check below leaves its own, and Cognito caps the passkeys of one user, so delete that test user now and then.

```sh
node infra/scripts/auth-check.ts https://dev.renuix.com <address>          # from the root of the clone
UNLISTED=support@renuix.com node infra/scripts/auth-check.ts https://dev.renuix.com <address>
LATE=1 node infra/scripts/auth-check.ts https://dev.renuix.com <address>   # a right code past its ten minutes
```

**The Google check** signs in with Google, registers a passkey on that session, then signs in to the same address with a code and compares the two accounts. The browser's part is by hand: open the URL it prints, pick the account, and paste the address the browser ends on. Run it for an address with an account and for one without, both on dev's list (§9), and once with `ORIGIN`, which brings the browser back to the web app's dev server, where nothing has to answer:

```sh
node infra/scripts/google-check.ts https://dev.renuix.com <address>        # from the root of the clone
ORIGIN=http://localhost:3482 node infra/scripts/google-check.ts https://dev.renuix.com <address>
```

Google cannot be made to report an address as unverified, so the trigger is asked directly. It must answer `auth.emailUnverified`:

```sh
aws lambda invoke --function-name renuix-backend-dev-pre-signup --cli-binary-format raw-in-base64-out \
  --payload '{"triggerSource":"PreSignUp_ExternalProvider","userPoolId":"none","userName":"google_0","request":{"userAttributes":{"email":"nobody@example.com","email_verified":"false"}},"response":{}}' \
  report.json && cat report.json && rm report.json
```

**The ops API check** signs in with a code the same way, then writes a home, reads it back, replays the batch, tries the refusals, sends two conflicting moves at once and a batch too large to store. Each run leaves two test homes on dev:

```sh
node infra/scripts/api-check.ts https://dev.renuix.com <address>           # from the root of the clone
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

## 8. Google sign-in

Once per environment, before the first deploy that has it (*Auth*). In this order, for dev:

1. **DNS.** In Cloudflare, an `A` record `dev` → `192.0.2.1`, **DNS only**, unless `dev.renuix.com` already resolves. Cognito refuses a domain whose parent does not; the address itself does not matter to it, and §9 replaces the record.
2. **The certificate**, in `us-east-1`, the one region CloudFront takes them from: `aws acm request-certificate --region us-east-1 --domain-name auth.dev.renuix.com --validation-method DNS`, then its validation CNAME in Cloudflare, **DNS only**. Its ARN goes into the GitHub environment (§4).
3. **The Google client.** In the Google Cloud console, a project for this environment alone, as Google asks. Google Auth Platform: audience External, left in Testing with the testers' accounts listed; authorized domain `renuix.com`. A client of type Web application with the one redirect URI `https://auth.dev.renuix.com/oauth2/idpresponse`.
4. **The secret**, in CloudShell in `eu-north-1`. It asks for the two values, so neither reaches the shell's history:

```sh
read -rp 'Client ID: ' ID && read -rsp 'Client secret: ' SECRET && echo
jq -n --arg id "$ID" --arg secret "$SECRET" '{client_id: $id, client_secret: $secret}' > google.json
aws secretsmanager create-secret --name renuix/dev/google \
  --description 'Google OAuth client for the dev user pool' --secret-string file://google.json
rm google.json && unset ID SECRET
```

5. **Deploy**, the first time by hand (§5): Cognito builds a CloudFront distribution for the domain, which can outlast the workflow's limit.
6. **DNS again.** A CNAME `auth.dev` → the stack's `AuthDomainTarget` output, **DNS only**: proxied, Cloudflare would answer under its own certificate.

**Changing the secret.** CloudFormation reads it only when the provider itself changes, so a new value alone never reaches Cognito. Add a second secret to the Google client, store it with `aws secretsmanager put-secret-value --secret-id renuix/dev/google --secret-string file://google.json`, name its version in the two references in `template.yaml` (`…:SecretString:client_secret::<version-id>`) and deploy. Disable the old one at Google once the check passes.

## 9. The web app's address

`dev.renuix.com` answers with the page and the API (*Backend shape*). Once per environment, for dev:

1. **The certificate**, in `us-east-1`: `aws acm request-certificate --region us-east-1 --domain-name dev.renuix.com --validation-method DNS`, then its validation CNAME in Cloudflare, **DNS only**. Its ARN goes into the GitHub environment (§4).
2. **The execution role's file** (§3) and **the list** (below), then **deploy** (§5).
3. **DNS.** Replace the placeholder record of §8 with a CNAME `dev` → the stack's `WebTarget` output, **DNS only**.

**Who may sign in** on dev is a list of addresses (*Auth*), kept in the owner's password manager, because GitHub does not give a secret back. Each is written in full, separated by commas, with no spaces: `+tag` addresses are addresses of their own, and there are no patterns. To set or change it, in Git Bash, give the whole list, then deploy: `workflow_dispatch` on `dev` will do.

```sh
read -rp 'Addresses: ' ALLOWED_EMAILS && [ -n "$ALLOWED_EMAILS" ] &&
  printf %s "$ALLOWED_EMAILS" | GH_CONFIG_DIR="$HOME/.quirenote/gh-config" gh secret set ALLOWED_EMAILS --env dev
```

The list is asked at a sign-in alone, so a session already open goes on, whether its address was taken off the list or never on it.

**The page** is whatever lies in the bucket the stack names as `WebBucketName`, `index.html` first. The files in `assets/` carry a hash in their names, so they may be kept for a year; the rest is asked for anew. The workflow uploads `assets/` first and deletes nothing, because a page already open still asks for the files of its own build. Never set the bucket to expire files by age: a file of the live page is as old as its last deploy. By hand, a repair, from the root of the clone:

```sh
BUCKET=$(aws cloudformation describe-stacks --stack-name renuix-backend-dev \
  --query "Stacks[0].Outputs[?OutputKey=='WebBucketName'].OutputValue" --output text)
pnpm --filter @renuix/web build
aws s3 cp apps/web/dist/assets "s3://$BUCKET/assets" --recursive \
  --cache-control 'public, max-age=31536000, immutable'
aws s3 cp apps/web/dist "s3://$BUCKET" --recursive --exclude 'assets/*' --cache-control no-cache
```

**The check:** the page, the same page at an address inside the app, both with `x-robots-tag: noindex` on dev, and the API's own `auth.sessionExpired`:

```sh
curl -sI https://dev.renuix.com/ | grep -iE '^(HTTP|content-type|content-security-policy|x-robots-tag)'
curl -sI https://dev.renuix.com/rooms/any | grep -iE '^(HTTP|content-type|x-robots-tag)'
curl -s https://dev.renuix.com/homes/none/nodes
```

## 10. Failure playbook

| Symptom | Cause and fix |
| --- | --- |
| `Not authorized to perform sts:AssumeRoleWithWebIdentity` | The trust does not match the job: the run is not on `dev`, the job names no `environment: dev`, or `sub` lacks the numeric IDs (§3) |
| `… is not authorized to perform: <action>` during the change set | The execution role lacks a grant: add it to `renuix-backend-cfn-exec-dev.json`, put the file again (§3), then redeploy |
| `… is in ROLLBACK_COMPLETE state and can not be updated` | A failed first create: `bash infra/scripts/bootstrap-account.sh renuix-backend-dev`, then redeploy. The database outlives even a failed create, so the failed stack's events name a cluster that is left behind. Delete that one alone, as the administrator, and only once `aws dsql get-cluster` shows the tag `env=dev` and the failed stack's `aws:cloudformation:stack-id`, and it holds no tables. Never go by `list-clusters`: it lists every environment's |
| A migration fails | The reason is in the log group `/aws/lambda/renuix-backend-dev-migrate`. Statements already applied are recorded and skipped, so fix the one that failed, or a later one, and deploy again |
| `was changed after it ran` | Put the migration back as it was and write the change as a new one |
| A migration fails with `already exists` | An earlier run died between a statement and its record in `drizzle.__drizzle_migrations`. Check that the object matches the SQL, then, connected as `admin`, drop it if it is empty or insert its record by hand; deploy again |
| Deploy green, `/health` fails | The route or the bundle: the `build` job's smoke test, and the function's log group `/aws/lambda/renuix-backend-dev-health` |
| `POST /auth/…` answers `auth.unavailable` | The cause is in the log group `/aws/lambda/renuix-backend-dev-auth`; the client is never told it. `the linking trigger failed` there means it is in `/aws/lambda/renuix-backend-dev-pre-signup` |
| `Custom domain is not a valid subdomain` during a deploy | `dev.renuix.com` does not resolve (§8, §9). AWS asks for an A record and does not say whether a CNAME that leads to one will do: if the name resolves and the error stays, put the A record of §8 back for that deploy |
| A page's address answers `AccessDenied` in XML | The bucket has no such file: `index.html` was not uploaded (§9), or the address ends in something that looks like a file extension |
| `AllowedEmails= is not a valid format` | The secret `ALLOWED_EMAILS` is missing: set it (§9) and deploy |
| `Parameter AllowedEmails failed to satisfy constraint` | The list has a space, an empty entry or something that is no address: set it again (§9) and deploy |
| CI is green, but dev's page is an old one | Deploy web failed a gate, and the fix touched none of its paths; or an old run was run again. Start it on `dev`: `GH_CONFIG_DIR="$HOME/.quirenote/gh-config" gh workflow run deploy-web.yml --ref dev` |
| On dev the right code is `auth.codeWrong`, or no code comes | The address is not on dev's list, to the letter: set the list again (§9) and deploy |
| Google answers `redirect_uri_mismatch` | The Google client lacks the URI of §8, to the letter |
| Every Google sign-in answers `auth.googleRefused` | The relay logs the error Cognito came back with. `auth.googleRefused` in it is the list of §9, and so may be no line at all: an account already linked is refused by the relay itself. After a change of the secret, check that the provider was deployed with it (§8) |
| `POST /mutations` or a read answers `api.unavailable` | The cause is in the log group `/aws/lambda/renuix-backend-dev-ops`; the client is never told it |
| Asking for a code answers `auth.tooManyAttempts` or `auth.codesUsedUp` | A limit of *Auth*: an hour after the address's last code, or the next UTC day. API Gateway's own throttle is a 429 with no key |
| A new pool's first sign-in code never arrives | Ask for another: the one sent right after the email service-linked role was created can be lost. Otherwise the address is not verified while SES is in the sandbox (§7) |
| `MailFromDomainStatus` is `FAILED` | SES stops looking for the `mail` MX record after 72 hours: fix the record, then set the MAIL FROM domain again with `aws sesv2 put-email-identity-mail-from-attributes --email-identity renuix.com --mail-from-domain mail.renuix.com` |
