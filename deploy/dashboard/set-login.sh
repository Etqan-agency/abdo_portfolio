#!/usr/bin/env bash
# Sets the dashboard login from a password on stdin. Run as root:
#   printf '%s\n' "$PW" | set-login.sh <username>
# Does nothing when that user already has that password, so it can run on every deploy.
set -euo pipefail
U="${1:?username}"; ENVF=/etc/portfolio-dashboard.env
IFS= read -r P
CUR_U=$(sed -n 's/^ADMIN_USER=//p' "$ENVF")
CUR_H=$(sed -n 's/^ADMIN_PASSWORD_HASH=//p' "$ENVF")
if [ "$CUR_U" = "$U" ] && PW="$P" H="$CUR_H" node -e '
  const c=require("crypto"); const [k,s,h]=(process.env.H||"").split("$");
  try{ const a=c.scryptSync(process.env.PW,Buffer.from(s,"base64"),64), b=Buffer.from(h,"base64");
       process.exit(k==="scrypt"&&a.length===b.length&&c.timingSafeEqual(a,b)?0:1); }catch(e){ process.exit(1); }'; then
  echo "Dashboard login for $U unchanged."
else
  printf '%s\n' "$P" | /usr/local/sbin/portfolio-dashboard-passwd "$U"
fi
