#!/usr/bin/env bash
# Installs / updates Islam Badran's portfolio (github.com/islam302/My-Protfolio)
# on this server: Docker stack (nginx web + API + Postgres + Redis) on
# 127.0.0.1:8080, behind Caddy for HTTPS. Idempotent. Run as root:
#   bash install.sh islambadran.dev
set -euo pipefail

DOMAIN="${1:?usage: install.sh domain}"
REPO=https://github.com/islam302/My-Protfolio.git
BRANCH=main
BASE=/srv/islambadran
APP=$BASE/app
ENVF=$BASE/.env

# Docker
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker

mkdir -p "$BASE"
if [ -d "$APP/.git" ]; then
  git -C "$APP" fetch -q --depth 1 origin "$BRANCH"
  git -C "$APP" reset -q --hard FETCH_HEAD
else
  git clone -q --depth 1 -b "$BRANCH" "$REPO" "$APP"
fi

# Secrets: generated once, kept outside the checkout
if [ ! -f "$ENVF" ]; then
  install -m 600 /dev/null "$ENVF"
  cat > "$ENVF" <<ENV
NODE_ENV=production
POSTGRES_USER=portfolio
POSTGRES_DB=portfolio
POSTGRES_PASSWORD=$(openssl rand -hex 32)
REDIS_PASSWORD=$(openssl rand -hex 32)
IP_HASH_SECRET=$(openssl rand -hex 32)
ENV
fi
# Domain-dependent values are rewritten every run
sed -i '/^\(SITE_URL\|PUBLIC_ORIGIN\|PUBLIC_API_URL\|WEB_BIND\|WEB_PORT\|TRUST_PROXY\|SESSION_COOKIE_SECURE\|API_DOCS\)=/d' "$ENVF"
cat >> "$ENVF" <<ENV
SITE_URL=https://$DOMAIN
PUBLIC_ORIGIN=https://$DOMAIN
PUBLIC_API_URL=/api
WEB_BIND=127.0.0.1
WEB_PORT=8080
TRUST_PROXY=1
SESSION_COOKIE_SECURE=true
API_DOCS=false
ENV
chmod 600 "$ENVF"

# Caddy sits in front of nginx: let nginx take the client IP from Caddy's
# X-Forwarded-For (Caddy overwrites it, so clients cannot spoof it).
cat > "$BASE/real-ip.conf" <<'NGX'
set_real_ip_from 172.16.0.0/12;
set_real_ip_from 127.0.0.1;
real_ip_header   X-Forwarded-For;
NGX
chmod 644 "$BASE/real-ip.conf"   # read by nginx (uid 101) inside the container
cat > "$BASE/compose.override.yml" <<YML
services:
  web:
    volumes:
      - $BASE/real-ip.conf:/etc/nginx/conf.d/00-real-ip.conf:ro
YML

cd "$APP"
DC="docker compose -f docker-compose.yml -f $BASE/compose.override.yml --env-file $ENVF"
# A container stuck "unhealthy" from an earlier failed start keeps that state
# until it is recreated, so retry once with a fresh web container.
if ! $DC up -d --build --wait --remove-orphans && ! $DC up -d --force-recreate --wait web; then
  echo "---- stack failed to become healthy; diagnostics ----"
  $DC ps -a
  $DC logs --tail 40 web
  docker inspect --format '{{json .State.Health}}' portfolio-web-1 | head -c 2000; echo
  exit 1
fi
docker image prune -f >/dev/null

# Caddy site
mkdir -p /etc/caddy/sites
cat > "/etc/caddy/sites/$DOMAIN.caddy" <<CADDY
www.$DOMAIN {
	redir https://$DOMAIN{uri} permanent
}

$DOMAIN {
	encode zstd gzip
	reverse_proxy 127.0.0.1:8080
}
CADDY
caddy fmt --overwrite "/etc/caddy/sites/$DOMAIN.caddy"
caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy

# Auto-update: every 10 minutes, rebuild if the repo's main branch moved
SELF=$(readlink -f "$0")
[ "$SELF" = /usr/local/sbin/islambadran-install ] || install -m 755 "$SELF" /usr/local/sbin/islambadran-install
cat > /usr/local/sbin/islambadran-update <<UPD
#!/usr/bin/env bash
set -euo pipefail
cur=\$(git -C $APP rev-parse HEAD)
new=\$(git ls-remote $REPO refs/heads/$BRANCH | cut -f1)
[ -n "\$new" ] && [ "\$cur" != "\$new" ] && exec /usr/local/sbin/islambadran-install $DOMAIN
exit 0
UPD
chmod 755 /usr/local/sbin/islambadran-update
cat > /etc/systemd/system/islambadran-update.service <<UNIT
[Unit]
Description=Update islambadran.dev from GitHub
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/islambadran-update
UNIT
cat > /etc/systemd/system/islambadran-update.timer <<UNIT
[Unit]
Description=Check islambadran.dev for updates every 10 minutes
[Timer]
OnBootSec=5min
OnUnitActiveSec=10min
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now islambadran-update.timer

echo "islambadran: deployed $(git -C "$APP" rev-parse --short HEAD) for $DOMAIN"
