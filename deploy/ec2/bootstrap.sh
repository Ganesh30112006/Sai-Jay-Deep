#!/bin/bash
# Runs on the EC2 host (Amazon Linux 2023, as root): installs Docker, fetches the source bundle from S3,
# builds the image and (re)starts the container. Safe to run again for every redeploy.
#   bash bootstrap.sh <deploy-bucket>
set -euxo pipefail

BUCKET="$1"
APP=/opt/feedback-analyzer

if ! command -v docker >/dev/null; then
  dnf install -y docker
  systemctl enable --now docker
fi

# 2 GB RAM is tight for npm ci + the TypeScript/Vite build; swap avoids out-of-memory kills.
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile swap swap defaults 0 0' >> /etc/fstab
fi

mkdir -p "$APP/data"
chown 1000:1000 "$APP/data"   # the image runs as the "node" user (uid 1000)

aws s3 cp "s3://$BUCKET/app.tar.gz" "$APP/app.tar.gz"
rm -rf "$APP/src" && mkdir -p "$APP/src"
tar -xzf "$APP/app.tar.gz" -C "$APP/src"

docker build -t feedback-analyzer:latest "$APP/src"

docker rm -f feedback-analyzer 2>/dev/null || true
docker run -d --name feedback-analyzer --restart unless-stopped \
  -p 80:3000 \
  --env-file "$APP/app.env" \
  -v "$APP/data:/app/data" \
  --log-opt max-size=10m --log-opt max-file=3 \
  feedback-analyzer:latest

for i in $(seq 1 60); do
  if curl -fsS http://127.0.0.1/api/health >/dev/null; then break; fi
  sleep 3
done
curl -fsS http://127.0.0.1/api/health

# The first admin account now exists (a new password is required at first login), so the bootstrap
# password is no longer needed on disk.
sed -i '/^ADMIN_PASSWORD=/d' "$APP/app.env"

docker image prune -f
