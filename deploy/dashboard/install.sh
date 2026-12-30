#!/usr/bin/env bash
# Installs or updates the dashboard API on the server. Run as root (the deploy
# workflow does this on every push):
#   install.sh <branch> [server.mjs]
# Idempotent. First run also creates a deploy SSH key and prints its public half:
# add it to the GitHub repo as a deploy key with write access, then rerun.
# Set the login with:  portfolio-dashboard-passwd <username>
set -euo pipefail

BRANCH="${1:?branch}"
SRC="${2:-$(dirname "$0")/server.mjs}"
REPO_SSH="git@github.com:etqan-agency/abdo_portfolio.git"
APP=/opt/portfolio-dashboard
HOME_DIR=/var/lib/portfolio-dashboard
SVC_USER=portfolio-dash
ENVF=/etc/portfolio-dashboard.env

export DEBIAN_FRONTEND=noninteractive
need_node=1
if command -v node >/dev/null; then [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 18 ] && need_node=0; fi
if [ $need_node = 1 ] || ! command -v git >/dev/null; then apt-get update -q && apt-get install -y -q nodejs git; fi

id "$SVC_USER" >/dev/null 2>&1 || adduser --system --group --home "$HOME_DIR" --shell /usr/sbin/nologin "$SVC_USER"
mkdir -p "$APP" "$HOME_DIR/.ssh"
chmod 700 "$HOME_DIR/.ssh"

# Deploy key the service pushes with
if [ ! -f "$HOME_DIR/.ssh/id_ed25519" ]; then
  ssh-keygen -q -t ed25519 -N "" -C "portfolio-dashboard@$(hostname)" -f "$HOME_DIR/.ssh/id_ed25519"
fi
grep -q "github.com" "$HOME_DIR/.ssh/known_hosts" 2>/dev/null || ssh-keyscan -t ed25519 github.com >> "$HOME_DIR/.ssh/known_hosts" 2>/dev/null
chown -R "$SVC_USER:$SVC_USER" "$HOME_DIR"

# Config (secrets live only here)
if [ ! -f "$ENVF" ]; then
  install -m 600 /dev/null "$ENVF"
  cat > "$ENVF" <<EOF
PORT=8787
REPO_DIR=$HOME_DIR/repo
BRANCH=$BRANCH
SESSION_SECRET=$(head -c 48 /dev/urandom | base64 | tr -d '\n=+/')
ADMIN_USER=
ADMIN_PASSWORD_HASH=
GIT_SSH_COMMAND=ssh -i $HOME_DIR/.ssh/id_ed25519 -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$HOME_DIR/.ssh/known_hosts
EOF
fi
sed -i "s|^BRANCH=.*|BRANCH=$BRANCH|" "$ENVF"
chown root:"$SVC_USER" "$ENVF"; chmod 640 "$ENVF"

# Checkout the service works in
SSHCMD="ssh -i $HOME_DIR/.ssh/id_ed25519 -o IdentitiesOnly=yes -o UserKnownHostsFile=$HOME_DIR/.ssh/known_hosts"
if [ ! -d "$HOME_DIR/repo/.git" ]; then
  if ! sudo -u "$SVC_USER" env GIT_SSH_COMMAND="$SSHCMD" git clone -q --branch "$BRANCH" "$REPO_SSH" "$HOME_DIR/repo"; then
    echo "::warning::Dashboard cannot reach the repo yet. Add this deploy key (allow write access) on GitHub, then redeploy:"
    cat "$HOME_DIR/.ssh/id_ed25519.pub"
  fi
fi
if [ -d "$HOME_DIR/repo/.git" ]; then
  sudo -u "$SVC_USER" git -C "$HOME_DIR/repo" config user.name "Portfolio Dashboard"
  sudo -u "$SVC_USER" git -C "$HOME_DIR/repo" config user.email "dashboard@abdullah-basyoni.com"
fi

# Password helper
cat > /usr/local/sbin/portfolio-dashboard-passwd <<'EOF'
#!/usr/bin/env bash
# Usage: portfolio-dashboard-passwd <username>   (asks for the password, or reads it from stdin)
set -euo pipefail
U="${1:?username}"; ENVF=/etc/portfolio-dashboard.env
if [ -t 0 ]; then read -rsp "Password: " P; echo; read -rsp "Again: " P2; echo; [ "$P" = "$P2" ] || { echo "Passwords differ"; exit 1; }
else read -r P; fi
[ ${#P} -ge 10 ] || { echo "Use at least 10 characters"; exit 1; }
H=$(PW="$P" node -e 'const c=require("crypto");const s=c.randomBytes(16);process.stdout.write("scrypt$"+s.toString("base64")+"$"+c.scryptSync(process.env.PW,s,64).toString("base64"))')
sed -i "s|^ADMIN_USER=.*|ADMIN_USER=$U|; s|^ADMIN_PASSWORD_HASH=.*|ADMIN_PASSWORD_HASH=$H|" "$ENVF"
systemctl restart portfolio-dashboard
echo "Login set for $U."
EOF
chmod 750 /usr/local/sbin/portfolio-dashboard-passwd

# Service
changed=0
cmp -s "$SRC" "$APP/server.mjs" || { install -m 644 "$SRC" "$APP/server.mjs"; changed=1; }
UNIT=/etc/systemd/system/portfolio-dashboard.service
NEW_UNIT="[Unit]
Description=Portfolio dashboard API
After=network-online.target

[Service]
User=$SVC_USER
EnvironmentFile=$ENVF
ExecStart=$(command -v node) $APP/server.mjs
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$HOME_DIR
PrivateTmp=true

[Install]
WantedBy=multi-user.target"
if [ "$(cat "$UNIT" 2>/dev/null)" != "$NEW_UNIT" ]; then echo "$NEW_UNIT" > "$UNIT"; systemctl daemon-reload; changed=1; fi
systemctl enable -q portfolio-dashboard
if [ $changed = 1 ] || ! systemctl is-active -q portfolio-dashboard; then systemctl restart portfolio-dashboard; fi
sleep 1
systemctl is-active -q portfolio-dashboard && echo "Dashboard API running." || { journalctl -u portfolio-dashboard -n 30 --no-pager; exit 1; }
grep -q '^ADMIN_PASSWORD_HASH=.\+' "$ENVF" || echo "::warning::No dashboard login yet. Run on the server: portfolio-dashboard-passwd <username>"

# Search-engine pages (Arabic "/", English "/en/", one page per article, sitemap).
# Built here because this runs on every deploy, right after the site is synced.
# A daily timer rebuilds so scheduled articles appear on their date.
# A failure only warns: the site as synced keeps working.
seo_pages(){
  local web=/var/www/portfolio app=/opt/portfolio-seo
  # keep pristine copies of the freshly synced sources, outside the web root
  if [ -f "$web/scripts/build-seo.mjs" ] && ! grep -q 'data-pagelang=' "$web/index.html"; then
    mkdir -p "$app/src"
    cp "$web/index.html" "$web/blog.html" "$web/content.json" "$app/src/"
    cp "$web/scripts/build-seo.mjs" "$app/"
    rm -rf "$web/scripts"
    chmod -R a+rX "$app"
  fi
  [ -f "$app/build-seo.mjs" ] || return 0
  local run="$(command -v node) $app/build-seo.mjs --src $app/src --out $web"
  cat > /etc/systemd/system/portfolio-seo.service <<UNIT
[Unit]
Description=Build the portfolio's search-engine pages
[Service]
Type=oneshot
User=deploy
ExecStart=$run
UNIT
  cat > /etc/systemd/system/portfolio-seo.timer <<UNIT
[Unit]
Description=Daily rebuild (publishes scheduled articles)
[Timer]
OnCalendar=*-*-* 00:05:00 UTC
Persistent=true
[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload && systemctl enable -q --now portfolio-seo.timer &&
    systemctl start portfolio-seo.service && journalctl -u portfolio-seo -n 8 --no-pager
}
seo_pages || echo "::warning::SEO pages were not built; see: journalctl -u portfolio-seo"
