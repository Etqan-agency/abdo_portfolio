#!/usr/bin/env bash
# One-time setup for a fresh Hetzner Ubuntu 22.04/24.04 server. Run as root:
#   ssh root@SERVER_IP 'bash -s' < deploy/setup-server.sh yourdomain.com
set -euo pipefail

DOMAIN="${1:?usage: setup-server.sh yourdomain.com}"
WEBROOT=/var/www/portfolio
DEPLOY_USER=deploy

export DEBIAN_FRONTEND=noninteractive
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

# Deploy user that owns the web root (used by rsync / GitHub Actions)
id "$DEPLOY_USER" >/dev/null 2>&1 || adduser --disabled-password --gecos "" "$DEPLOY_USER"
mkdir -p /home/$DEPLOY_USER/.ssh
[ -f /root/.ssh/authorized_keys ] && cp -n /root/.ssh/authorized_keys /home/$DEPLOY_USER/.ssh/authorized_keys || true
chown -R $DEPLOY_USER:$DEPLOY_USER /home/$DEPLOY_USER/.ssh && chmod 700 /home/$DEPLOY_USER/.ssh
mkdir -p "$WEBROOT" && chown -R $DEPLOY_USER:$DEPLOY_USER "$WEBROOT"

# Caddy config
cat > /etc/caddy/Caddyfile <<CADDY
www.$DOMAIN {
	redir https://$DOMAIN{uri} permanent
}

$DOMAIN {
	root * $WEBROOT
	encode zstd gzip
	file_server

	header {
		Strict-Transport-Security "max-age=31536000; includeSubDomains"
		X-Content-Type-Options "nosniff"
		X-Frame-Options "SAMEORIGIN"
		Referrer-Policy "strict-origin-when-cross-origin"
		-Server
	}
	@assets path /assets/*
	header @assets Cache-Control "public, max-age=2592000"
	@html path / /index.html
	header @html Cache-Control "no-cache"

	handle_errors {
		redir * / 302
	}
}
CADDY
systemctl enable caddy && systemctl reload caddy || systemctl restart caddy

# Harden SSH: keys only
sed -i 's/^#\?PasswordAuthentication .*/PasswordAuthentication no/' /etc/ssh/sshd_config
systemctl reload ssh || systemctl reload sshd || true

echo "Done. Point DNS A records for $DOMAIN and www.$DOMAIN to this server, then deploy."
