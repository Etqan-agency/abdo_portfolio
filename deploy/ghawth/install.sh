#!/usr/bin/env bash
# Installs / updates Ghawth Al-Lahfan (github.com/islam302/ghawth-ellahfan, a
# private repo) on this server: Docker stack (Astro app + Postgres + nightly
# backups) on 127.0.0.1:4321, behind the host's Caddy for HTTPS. Idempotent.
# Run as root:   install.sh [DOMAIN] [ADMIN_EMAIL] [ADMIN_HASH]   (or the admin password on stdin)
# Without a domain it only prepares the deploy key and the checkout.
set -euo pipefail

DOMAIN="${1:-}"
ADMIN_EMAIL="${2:-}"
ADMIN_HASH="${3:-}"   # app-format scrypt hash; the plain password never reaches the server
ADMIN_PW=""
[ -t 0 ] || IFS= read -r ADMIN_PW || true
REPO=git@github.com:islam302/ghawth-ellahfan.git
BRANCH=main
BASE=/srv/ghawth
APP=$BASE/app
ENVF=$BASE/.env
KEY=$BASE/.ssh/id_ed25519
export GIT_SSH_COMMAND="ssh -i $KEY -o IdentitiesOnly=yes -o UserKnownHostsFile=$BASE/.ssh/known_hosts -o StrictHostKeyChecking=yes"

if ! command -v docker >/dev/null; then curl -fsSL https://get.docker.com | sh; fi
systemctl enable --now docker

# Read-only deploy key for the private repo
mkdir -p "$BASE/.ssh"; chmod 700 "$BASE/.ssh"
[ -f "$KEY" ] || ssh-keygen -q -t ed25519 -N "" -C "ghawth-deploy@$(hostname)" -f "$KEY"
grep -q github.com "$BASE/.ssh/known_hosts" 2>/dev/null || ssh-keyscan -t ed25519 github.com >> "$BASE/.ssh/known_hosts" 2>/dev/null

if [ -d "$APP/.git" ]; then
  git -C "$APP" fetch -q --depth 1 origin "$BRANCH"
  git -C "$APP" reset -q --hard FETCH_HEAD
elif ! git clone -q --depth 1 -b "$BRANCH" "$REPO" "$APP"; then
  echo "::warning::ghawth: cannot read the repo yet. Add this deploy key (read-only is enough) to islam302/ghawth-ellahfan, then redeploy:"
  cat "$KEY.pub"
  exit 0
fi
if [ -z "$DOMAIN" ]; then echo "::warning::ghawth: checkout ready ($(git -C "$APP" rev-parse --short HEAD)); no domain set yet, not starting the site."; exit 0; fi

# Secrets: generated once, kept outside the checkout
if [ ! -f "$ENVF" ]; then
  install -m 600 /dev/null "$ENVF"
  cat > "$ENVF" <<ENV
POSTGRES_PASSWORD=$(openssl rand -hex 32)
AUTH_SECRET=$(openssl rand -hex 32)
NOTES_ENCRYPTION_KEY=$(openssl rand -base64 32)
MICROCACHE=1
ENV
fi
sed -i '/^\(SITE_URL\|DOMAIN\)=/d' "$ENVF"
printf 'SITE_URL=https://%s\nDOMAIN=%s\n' "$DOMAIN" "$DOMAIN" >> "$ENVF"
chmod 600 "$ENVF"

# The host's Caddy does HTTPS, so the repo's own Caddy service is not started;
# Postgres stays off the host network, the app listens on loopback only.
cat > "$BASE/compose.override.yml" <<'YML'
services:
  postgres:
    ports: !reset []
  app:
    ports: ["127.0.0.1:4321:4321"]
YML

install -m 600 "$ENVF" "$APP/.env"   # the compose file reads env_file: .env from the checkout (git-ignored)
cd "$APP"
DC="docker compose -p ghawth -f docker-compose.yml -f $BASE/compose.override.yml --env-file $ENVF --profile prod"
# Build, then migrate (and seed once) before the app starts serving
$DC build app
$DC up -d --wait postgres
$DC run --rm -T app node scripts/migrate.mjs
if [ ! -f "$BASE/.seeded" ]; then $DC run --rm -T app npx tsx scripts/seed.ts && touch "$BASE/.seeded"; fi
if ! $DC up -d --wait app backup; then
  echo "---- ghawth stack failed to become healthy ----"; $DC ps -a; $DC logs --tail 60 app; exit 1
fi
docker image prune -f >/dev/null

# First super admin: (re)set only when the email or password changed
if [ -n "$ADMIN_EMAIL" ] && [ -n "$ADMIN_PW" ]; then
  SUM=$(printf '%s\n%s' "$ADMIN_EMAIL" "$ADMIN_PW" | sha256sum | cut -d' ' -f1)
  if [ "$(cat "$BASE/.admin-sum" 2>/dev/null)" != "$SUM" ]; then
    $DC run --rm -T app npx tsx scripts/create-admin.ts --email "$ADMIN_EMAIL" --password "$ADMIN_PW" --role super_admin
    install -m 600 /dev/null "$BASE/.admin-sum"; echo "$SUM" > "$BASE/.admin-sum"
  else echo "ghawth: admin $ADMIN_EMAIL unchanged."; fi
fi

if [ -n "$ADMIN_EMAIL" ] && [ -n "$ADMIN_HASH" ]; then
  SUM=$(printf '%s\n%s' "$ADMIN_EMAIL" "$ADMIN_HASH" | sha256sum | cut -d' ' -f1)
  if [ "$(cat "$BASE/.admin-hash-sum" 2>/dev/null)" != "$SUM" ]; then
    # Create the account (and its super_admin role) with a throwaway password, then store the given hash
    $DC run --rm -T app npx tsx scripts/create-admin.ts --email "$ADMIN_EMAIL" --password "tmp$(openssl rand -hex 16)" --role super_admin
    $DC exec -T postgres psql -q -U ghawth -d ghawth -v ON_ERROR_STOP=1 -v h="$ADMIN_HASH" -v e="$ADMIN_EMAIL" <<'SQL'
UPDATE accounts SET password = :'h'
 WHERE provider_id = 'credential' AND user_id = (SELECT id FROM users WHERE email = lower(:'e'));
SQL
    install -m 600 /dev/null "$BASE/.admin-hash-sum"; echo "$SUM" > "$BASE/.admin-hash-sum"
    echo "ghawth: admin $ADMIN_EMAIL set."
  else echo "ghawth: admin $ADMIN_EMAIL unchanged."; fi
fi

# Caddy site (same headers and caching as the repo's own Caddyfile)
mkdir -p /etc/caddy/sites
cat > "/etc/caddy/sites/$DOMAIN.caddy" <<CADDY
www.$DOMAIN {
	redir https://$DOMAIN{uri} permanent
}

$DOMAIN {
	encode zstd gzip
	@immutable path /_astro/*
	header @immutable Cache-Control "public, max-age=31536000, immutable"
	@static path /brand/* /products/* /favicon.svg /favicon-32.png /favicon-48.png /apple-touch-icon.png /manifest.webmanifest
	header @static Cache-Control "public, max-age=604800, stale-while-revalidate=86400"
	header {
		Strict-Transport-Security "max-age=63072000; includeSubDomains"
		X-Content-Type-Options "nosniff"
		Referrer-Policy "strict-origin-when-cross-origin"
		Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=()"
		-Server
	}
	reverse_proxy 127.0.0.1:4321 {
		header_up X-Forwarded-Host {host}
	}
}
CADDY
caddy fmt --overwrite "/etc/caddy/sites/$DOMAIN.caddy"
caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy

# Auto-update: every 10 minutes, rebuild if the fork's main branch moved
SELF=$(readlink -f "$0")
[ "$SELF" = /usr/local/sbin/ghawth-install ] || install -m 755 "$SELF" /usr/local/sbin/ghawth-install
cat > /usr/local/sbin/ghawth-update <<UPD
#!/usr/bin/env bash
set -euo pipefail
export GIT_SSH_COMMAND="$GIT_SSH_COMMAND"
cur=\$(git -C $APP rev-parse HEAD)
new=\$(git ls-remote $REPO refs/heads/$BRANCH | cut -f1)
[ -n "\$new" ] && [ "\$cur" != "\$new" ] && exec /usr/local/sbin/ghawth-install $DOMAIN </dev/null
exit 0
UPD
chmod 755 /usr/local/sbin/ghawth-update
cat > /etc/systemd/system/ghawth-update.service <<UNIT
[Unit]
Description=Update $DOMAIN from GitHub
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/ghawth-update
UNIT
cat > /etc/systemd/system/ghawth-update.timer <<UNIT
[Unit]
Description=Check $DOMAIN for updates every 10 minutes
[Timer]
OnBootSec=5min
OnUnitActiveSec=10min
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now ghawth-update.timer

echo "ghawth: deployed $(git -C "$APP" rev-parse --short HEAD) for $DOMAIN"
