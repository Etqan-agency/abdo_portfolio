#!/usr/bin/env bash
# Idempotent setup for a Hetzner Debian/Ubuntu server. Run as root:
#   ssh root@SERVER_IP 'bash -s' < deploy/setup-server.sh [yourdomain.com]
# Without a domain the site is served over plain HTTP on the server IP.
set -euo pipefail

DOMAIN="${1:-}"
WEBROOT=/var/www/portfolio
DEPLOY_USER=deploy

export DEBIAN_FRONTEND=noninteractive
if [ ! -f /etc/portfolio-setup-done ]; then
apt-get update && apt-get -y upgrade
apt-get install -y ufw fail2ban unattended-upgrades rsync curl gnupg debian-keyring debian-archive-keyring apt-transport-https

# Firewall: SSH + web only
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw allow 443/udp
ufw --force enable

# Automatic security updates
dpkg-reconfigure -f noninteractive unattended-upgrades

# Caddy (web server with automatic HTTPS via Let's Encrypt)
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update && apt-get install -y caddy
fi
touch /etc/portfolio-setup-done
fi

# Deploy user that owns the web root (used by rsync / GitHub Actions)
id "$DEPLOY_USER" >/dev/null 2>&1 || adduser --disabled-password --gecos "" "$DEPLOY_USER"
mkdir -p /home/$DEPLOY_USER/.ssh
[ -f /root/.ssh/authorized_keys ] && cp -n /root/.ssh/authorized_keys /home/$DEPLOY_USER/.ssh/authorized_keys || true
chown -R $DEPLOY_USER:$DEPLOY_USER /home/$DEPLOY_USER/.ssh && chmod 700 /home/$DEPLOY_USER/.ssh
mkdir -p "$WEBROOT" && chown -R $DEPLOY_USER:$DEPLOY_USER "$WEBROOT"

# Caddy config: one file per site in /etc/caddy/sites, so several sites can share the server
mkdir -p /etc/caddy/sites
cat > /etc/caddy/Caddyfile <<'CADDY'
import /etc/caddy/sites/*.caddy
CADDY
if [ -n "$DOMAIN" ]; then
  SITE="$DOMAIN"; WWW="www.$DOMAIN {
	redir https://$DOMAIN{uri} permanent
}"; HSTS='Strict-Transport-Security "max-age=31536000; includeSubDomains"'
  SITEFILE="/etc/caddy/sites/$DOMAIN.caddy"
else
  SITE=":80"; WWW=""; HSTS=""; SITEFILE=/etc/caddy/sites/default.caddy
fi
cat > "$SITEFILE" <<CADDY
$WWW

$SITE {
	root * $WEBROOT
	encode zstd gzip
	file_server

	header {
		$HSTS
		X-Content-Type-Options "nosniff"
		X-Frame-Options "SAMEORIGIN"
		Referrer-Policy "strict-origin-when-cross-origin"
		-Server
	}
	# Dashboard: pretty URL, old URL redirects, API goes to the local service
	redir /admin.html /dashboard 301
	rewrite /dashboard /dashboard.html
	handle /api/* {
		reverse_proxy 127.0.0.1:8787
	}

	@assets path /assets/*
	header @assets Cache-Control "public, max-age=2592000"
	@html path / /index.html /dashboard /dashboard.html /content.json
	header @html Cache-Control "no-cache"

	handle_errors {
		redir * / 302
	}
}
CADDY
for f in /etc/caddy/sites/*.caddy; do caddy fmt --overwrite "$f"; done
systemctl enable caddy && (systemctl reload caddy || systemctl restart caddy)

caddy validate --config /etc/caddy/Caddyfile

# If HTTPS is not working yet, restart Caddy so it retries the certificate now
# instead of waiting out its backoff, then show what happened.
if [ -n "$DOMAIN" ]; then
  if ! curl -sf -o /dev/null --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/"; then
    systemctl restart caddy
    for i in $(seq 1 24); do
      curl -sf -o /dev/null --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/" && { echo "HTTPS OK"; break; }
      sleep 5
    done
    journalctl -u caddy --since "-3 min" --no-pager | grep -iE "certificate|acme|error|challenge" | tail -25 || true
  fi
fi
echo "Server ready${DOMAIN:+ for $DOMAIN}."
