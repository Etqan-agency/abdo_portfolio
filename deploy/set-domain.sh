#!/usr/bin/env bash
# Replace the site's canonical/OG/JSON-LD URL with the production domain.
#   ./deploy/set-domain.sh yourdomain.com
set -euo pipefail
DOMAIN="${1:?usage: set-domain.sh yourdomain.com}"
cd "$(dirname "$0")/.."
CURRENT=$(grep -oE 'rel="canonical" href="https://[^/"]+' index.html | sed 's/.*https:\/\///')
sed -i "s#https://$CURRENT/#https://$DOMAIN/#g" index.html
sed -i "s#https://$CURRENT/#https://$DOMAIN/#g" robots.txt sitemap.xml 2>/dev/null || true
echo "Replaced $CURRENT -> $DOMAIN ($(grep -c "$DOMAIN" index.html) lines in index.html)"
