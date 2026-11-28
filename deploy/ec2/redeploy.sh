#!/bin/bash
# Redeploys the current working tree to the EC2 host: bundles the source, uploads it to S3 and runs
# bootstrap.sh on the instance through SSM (no SSH). Run from the CustomerFeedBack folder:
#   bash deploy/ec2/redeploy.sh
set -euo pipefail
export AWS_PAGER="" MSYS_NO_PATHCONV=1

REGION=${AWS_REGION:-ap-south-1}
BUCKET=${DEPLOY_BUCKET:-feedback-analyzer-deploy-$(aws sts get-caller-identity --query Account --output text)}
INSTANCE=$(aws ec2 describe-instances --region "$REGION" \
  --filters Name=tag:Name,Values=feedback-analyzer Name=instance-state-name,Values=running \
  --query 'Reservations[0].Instances[0].InstanceId' --output text)

TMP=$(mktemp -d)
tar --exclude=./node_modules --exclude=./dist --exclude=./.cache --exclude=./data --exclude=./.git \
    --exclude='./.env' --exclude='./.env.local' --exclude='*.log' -czf "$TMP/app.tar.gz" .
aws s3 cp "$TMP/app.tar.gz" "s3://$BUCKET/app.tar.gz" --region "$REGION"
aws s3 cp deploy/ec2/bootstrap.sh "s3://$BUCKET/bootstrap.sh" --region "$REGION"
rm -rf "$TMP"

CMD=$(aws ssm send-command --region "$REGION" --instance-ids "$INSTANCE" \
  --document-name AWS-RunShellScript --timeout-seconds 1800 \
  --parameters "commands=[\"aws s3 cp s3://$BUCKET/bootstrap.sh /opt/feedback-analyzer/bootstrap.sh\",\"bash /opt/feedback-analyzer/bootstrap.sh $BUCKET\"]" \
  --query Command.CommandId --output text)
echo "Deploying to $INSTANCE (SSM command $CMD); this takes about 5-10 minutes..."
while true; do
  STATUS=$(aws ssm get-command-invocation --region "$REGION" --command-id "$CMD" --instance-id "$INSTANCE" --query Status --output text 2>/dev/null || echo Pending)
  case "$STATUS" in Pending|InProgress|Delayed) sleep 15 ;; *) break ;; esac
done
echo "Result: $STATUS"
aws ssm get-command-invocation --region "$REGION" --command-id "$CMD" --instance-id "$INSTANCE" \
  --query '[Status,StandardErrorContent]' --output text | tail -20
