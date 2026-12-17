#!/usr/bin/env bash
# Manual deploy from your machine:  ./deploy/deploy.sh SERVER_IP
set -euo pipefail
HOST="${1:?usage: deploy.sh SERVER_IP}"
cd "$(dirname "$0")/.."
rsync -avz --delete --exclude '.git' --exclude '.github' --exclude 'deploy' --exclude 'README.md' \
  ./ "deploy@$HOST:/var/www/portfolio/"
echo "Deployed to $HOST"
