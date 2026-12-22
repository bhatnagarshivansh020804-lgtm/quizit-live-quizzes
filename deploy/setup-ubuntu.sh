#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 22.04 / 24.04 server for Quiz!t.
#
# Usage (on the server, as root, from the uploaded project folder):
#   sudo bash deploy/setup-ubuntu.sh yourdomain.com you@example.com
#
# What it does: installs Node.js 22, Nginx, Certbot and a firewall; creates a "quizloop" user;
# copies the app to /opt/quizloop/app; installs the systemd service; sets up Nginx and HTTPS;
# schedules a nightly backup of the data folder. Safe to run again.
set -euo pipefail

DOMAIN="${1:?Give your domain, e.g. quizloop.in}"
EMAIL="${2:?Give an email for HTTPS certificate expiry notices}"
SRC="$(cd "$(dirname "$0")/.." && pwd)"
APP=/opt/quizloop/app
DATA=/opt/quizloop/data

if [[ $EUID -ne 0 ]]; then echo "Run with sudo."; exit 1; fi

echo "==> System packages"
apt-get update -y
# Oracle Cloud's Ubuntu images manage the firewall with iptables rules; other clouds get ufw
ORACLE_FW=0
if [[ -f /etc/iptables/rules.v4 ]] && command -v netfilter-persistent >/dev/null; then ORACLE_FW=1; fi
apt-get install -y ca-certificates curl gnupg nginx certbot python3-certbot-nginx rsync git
if [[ $ORACLE_FW -eq 0 ]]; then apt-get install -y ufw; fi

# Small free servers (1 GB memory) need a swap file so installs don't run out of memory
if [[ $(free -m | awk '/^Mem:/{print $2}') -lt 2000 ]] && ! swapon --show | grep -q .; then
  echo "==> Adding a 2 GB swap file"
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

if ! command -v node >/dev/null || [[ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]]; then
  echo "==> Node.js 22 (official NodeSource repository)"
  install -d -m 0755 /etc/apt/keyrings
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
  apt-get update -y
  apt-get install -y nodejs
fi
node -v

echo "==> App user and folders"
id quizloop >/dev/null 2>&1 || useradd --system --home /opt/quizloop --shell /usr/sbin/nologin quizloop
install -d -o quizloop -g quizloop -m 0750 /opt/quizloop "$DATA"
install -d -o quizloop -g quizloop -m 0750 "$APP"

echo "==> Copy the app"
rsync -a --delete --exclude node_modules --exclude data --exclude .env --exclude '.git' --exclude '.claude' "$SRC/" "$APP/"
if [[ ! -f "$APP/.env" ]]; then
  if [[ -f "$SRC/.env" ]]; then cp "$SRC/.env" "$APP/.env"; else cp "$APP/.env.example" "$APP/.env"; fi
  SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
  sed -i "s|^SESSION_SECRET=.*|SESSION_SECRET=$SECRET|" "$APP/.env"
  sed -i "s|^PUBLIC_URL=.*|PUBLIC_URL=https://$DOMAIN|" "$APP/.env"
fi
chown -R quizloop:quizloop "$APP"
chmod 600 "$APP/.env"
cd "$APP" && sudo -u quizloop npm ci --omit=dev --no-audit --no-fund

echo "==> Service"
install -m 0644 "$APP/deploy/quizloop.service" /etc/systemd/system/quizloop.service
systemctl daemon-reload
systemctl enable --now quizloop
systemctl restart quizloop

echo "==> Nginx"
sed "s/www\.example\.com/www.$DOMAIN/g; s/example\.com/$DOMAIN/g" "$APP/deploy/nginx-quizloop.conf" > /etc/nginx/sites-available/quizloop
ln -sf /etc/nginx/sites-available/quizloop /etc/nginx/sites-enabled/quizloop
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

echo "==> Firewall (SSH, HTTP, HTTPS only)"
if [[ $ORACLE_FW -eq 1 ]]; then
  for port in 80 443; do
    iptables -C INPUT -p tcp --dport $port -m state --state NEW -j ACCEPT 2>/dev/null || \
      iptables -I INPUT 1 -p tcp --dport $port -m state --state NEW -j ACCEPT
  done
  netfilter-persistent save
else
  ufw allow OpenSSH
  ufw allow 'Nginx Full'
  ufw --force enable
fi

echo "==> HTTPS certificate (needs the domain's DNS already pointing at this server)"
DOMAINS=(-d "$DOMAIN")
if getent hosts "www.$DOMAIN" >/dev/null; then DOMAINS+=(-d "www.$DOMAIN"); fi
certbot --nginx "${DOMAINS[@]}" --redirect --agree-tos -m "$EMAIL" --non-interactive || \
  echo "!! Certificate step failed. Check DNS, then run: certbot --nginx -d $DOMAIN --redirect"

echo "==> Nightly backup of quizzes and results (keeps 14 days in /opt/quizloop/backups)"
install -m 0755 "$APP/deploy/backup.sh" /usr/local/bin/quizloop-backup
echo "17 3 * * * root /usr/local/bin/quizloop-backup" > /etc/cron.d/quizloop-backup

echo
echo "Done. Next:"
echo "  1. Edit $APP/.env (GOOGLE_CLIENT_ID, ADSENSE_*), then: systemctl restart quizloop"
echo "  2. Open https://$DOMAIN"
echo "  Logs: journalctl -u quizloop -f"
