#!/usr/bin/env bash
# One-time bootstrap: the S3 bucket `sam deploy` uploads Lambda bundles to.
# Run in AWS CloudShell, which holds credentials; no development machine keeps any
# (docs/reference/DEPLOYMENT.md).
#
# Usage:  bash infra/scripts/bootstrap-account.sh [stack-name]
#
# Idempotent: re-running re-applies the settings. The optional argument names a stack
# to clear from ROLLBACK_COMPLETE, the state a failed first create leaves behind.
set -euo pipefail

REGION="${REGION:-eu-north-1}"
# Derived, never written down: the repo is public.
ACCOUNT_ID="$(aws sts get-caller-identity --query Account --output text)"
BUCKET="renuix-sam-artifacts-${ACCOUNT_ID}"

echo "bucket: ${BUCKET}"
echo "region: ${REGION}"

if aws s3api head-bucket --bucket "$BUCKET" 2>/dev/null; then
  echo "-> already exists, re-applying settings"
else
  # Every region but us-east-1 needs the LocationConstraint, and the bucket must match the stack's.
  aws s3api create-bucket \
    --bucket "$BUCKET" \
    --region "$REGION" \
    --create-bucket-configuration "LocationConstraint=${REGION}"
  echo "-> created"
fi

aws s3api put-public-access-block \
  --bucket "$BUCKET" \
  --public-access-block-configuration \
    BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true

# No expiry on objects: the live function's code key is what a rollback redeploys, however old.
# Interrupted uploads bill invisibly, so those alone are cleaned up.
aws s3api put-bucket-lifecycle-configuration \
  --bucket "$BUCKET" \
  --lifecycle-configuration '{
    "Rules": [{
      "ID": "abort-incomplete-uploads",
      "Status": "Enabled",
      "Filter": {},
      "AbortIncompleteMultipartUpload": { "DaysAfterInitiation": 7 }
    }]
  }'

echo
echo "verifying bucket:"
aws s3api get-bucket-location --bucket "$BUCKET" --output text
aws s3api get-bucket-lifecycle-configuration --bucket "$BUCKET" \
  --query 'Rules[0].[ID,Status,AbortIncompleteMultipartUpload.DaysAfterInitiation]' --output text

# A stack whose first create failed cannot be updated, only deleted.
if [[ $# -gt 0 ]]; then
  STACK="$1"
  STATE="$(aws cloudformation describe-stacks --stack-name "$STACK" --region "$REGION" \
    --query 'Stacks[0].StackStatus' --output text 2>/dev/null || echo NONE)"
  echo
  echo "stack ${STACK}: ${STATE}"
  if [[ "$STATE" == "ROLLBACK_COMPLETE" ]]; then
    aws cloudformation delete-stack --stack-name "$STACK" --region "$REGION"
    aws cloudformation wait stack-delete-complete --stack-name "$STACK" --region "$REGION"
    echo "-> deleted; ready for a clean deploy"
  fi
fi

echo
echo "done"
