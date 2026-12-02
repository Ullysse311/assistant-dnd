#!/usr/bin/env bash
# Installation de Grimoire de la Guilde sur un VPS Debian 12/13 ou Ubuntu 22.04/24.04 fraîchement créé.
# À lancer en root depuis une copie du dépôt (git clone ou archive décompressée), par exemple :
#   sudo bash /root/grimoire/deploy/install.sh
#
# Options :
#   --domain grimoire.exemple.fr   nom de domaine (sinon demandé)
#   --email toi@exemple.fr         e-mail de contact pour les certificats HTTPS (sinon demandé)
#   --repo URL [--branch NOM]      cloner ce dépôt git au lieu de copier le dossier courant
#   --anthropic-key CLE            clé API Anthropic par défaut du serveur (facultatif)
#   --no-ssh-hardening             ne pas désactiver la connexion SSH par mot de passe
#   --no-auto-reboot               pas de redémarrage automatique nocturne après mise à jour du noyau
#   --yes                          aucune question (avec --domain et --email)
#
# Étapes (le script peut être relancé sans risque) :
#   1. mises à jour du système, paquets de base, fuseau horaire, fichier d'échange si moins de 2 Go de RAM
#   2. Docker Engine officiel (dépôt download.docker.com) avec docker compose
#   3. utilisateur de service « grimoire » et code dans /opt/grimoire
#   4. pare-feu ufw (SSH, 80, 443), fail2ban, mises à jour de sécurité automatiques, SSH par clé
#   5. deploy/.env (domaine, e-mail, clés VAPID), construction, démarrage, HTTPS automatique (Caddy)
#   6. sauvegarde quotidienne (cron) et lien de création du compte administrateur
set -euo pipefail
# shellcheck source-path=SCRIPTDIR source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

usage() { print_header "${BASH_SOURCE[0]}"; }

SRC_ROOT=$ROOT_DIR
TARGET=/opt/grimoire
APP_USER=grimoire
DOMAIN='' EMAIL='' REPO='' BRANCH='' AKEY='' SSH_HARDEN=1 AUTO_REBOOT=1 ASSUME_YES=0
while (($#)); do
  case $1 in
    --domain) DOMAIN=${2:-}; shift ;;
    --email) EMAIL=${2:-}; shift ;;
    --repo) REPO=${2:-}; shift ;;
    --branch) BRANCH=${2:-}; shift ;;
    --anthropic-key) AKEY=${2:-}; shift ;;
    --no-ssh-hardening) SSH_HARDEN=0 ;;
    --no-auto-reboot) AUTO_REBOOT=0 ;;
    --yes | -y) ASSUME_YES=1 ;;
    -h | --help) usage; exit 0 ;;
    *) die "Option inconnue : $1 (voir --help)" ;;
  esac
  shift
done
export ASSUME_YES

need_root
# shellcheck source=/dev/null
. /etc/os-release
case ${ID:-} in
  debian | ubuntu) ;;
  *) die "Système non pris en charge : ${PRETTY_NAME:-inconnu}. Ce script attend Debian ou Ubuntu." ;;
esac
[[ $(uname -m) =~ ^(x86_64|aarch64)$ ]] || warn "Architecture $(uname -m) non testée."
info "Installation de Grimoire de la Guilde sur ${PRETTY_NAME}"

# La cible devient la référence pour les fonctions de lib.sh
ROOT_DIR=$TARGET
DEPLOY_DIR=$TARGET/deploy
ENV_FILE=$DEPLOY_DIR/.env
COMPOSE_FILE=$DEPLOY_DIR/docker-compose.yml
MODE=docker

# ---------------------------------------------------------------- 0. questions (au début : la suite tourne seule)
valid_domain() { [[ $1 =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]]; }
valid_email() { [[ $1 =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]]; }

[[ -n $DOMAIN ]] || DOMAIN=$(env_get DOMAIN)
[[ $DOMAIN == grimoire.exemple.fr ]] && DOMAIN=''
[[ -n $EMAIL ]] || EMAIL=$(env_get ACME_EMAIL)
[[ $EMAIL == toi@exemple.fr ]] && EMAIL=''
while true; do
  DOMAIN=${DOMAIN#https://}
  DOMAIN=${DOMAIN#http://}
  DOMAIN=${DOMAIN%%/*}
  DOMAIN=${DOMAIN,,}
  [[ -n $DOMAIN ]] && valid_domain "$DOMAIN" && break
  [[ -n $DOMAIN ]] && warn "« $DOMAIN » n'est pas un nom de domaine valide."
  ((ASSUME_YES == 0)) || die "--domain est obligatoire avec --yes."
  ask DOMAIN "Nom de domaine du Grimoire (ex. grimoire.mondomaine.fr)"
done
while true; do
  [[ -n $EMAIL ]] && valid_email "$EMAIL" && break
  [[ -n $EMAIL ]] && warn "« $EMAIL » n'est pas une adresse e-mail valide."
  ((ASSUME_YES == 0)) || die "--email est obligatoire avec --yes."
  ask EMAIL "Adresse e-mail de contact (certificats HTTPS, notifications push)"
done
if [[ ! -f $ENV_FILE && -z $AKEY && $ASSUME_YES == 0 ]]; then
  read -r -s -p "Clé API Anthropic pour l'IA dans l'appli (facultatif, Entrée pour passer) : " AKEY </dev/tty || AKEY=''
  printf '\n'
fi
harden_ssh=0
if ((SSH_HARDEN)); then
  if [[ -s /root/.ssh/authorized_keys ]] || compgen -G '/home/*/.ssh/authorized_keys' >/dev/null; then
    ask_yes_no "Désactiver la connexion SSH par mot de passe (connexion par clé uniquement, recommandé) ?" o && harden_ssh=1
  else
    warn "Aucune clé SSH trouvée dans /root/.ssh/authorized_keys : la connexion SSH par mot de passe reste active."
    warn "Ajoute ta clé (voir le guide, « Sécurité ») puis relance install.sh pour la désactiver."
  fi
fi

# ---------------------------------------------------------------- 1. système
export DEBIAN_FRONTEND=noninteractive
APT=(apt-get -y -q -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold)
info "Mise à jour du système (quelques minutes)…"
apt-get update -q
"${APT[@]}" full-upgrade
"${APT[@]}" install ca-certificates curl git rsync tar gzip ufw fail2ban python3-systemd unattended-upgrades cron logrotate
ok "Système à jour."

tz=$(env_get TZ Europe/Paris)
if [[ $(timedatectl show -p Timezone --value 2>/dev/null || true) != "$tz" ]]; then
  if timedatectl set-timezone "$tz" 2>/dev/null; then ok "Fuseau horaire : $tz"; else warn "Fuseau horaire non modifié."; fi
fi
timedatectl set-ntp true 2>/dev/null || true

mem_kb=$(awk '/^MemTotal:/ { print $2 }' /proc/meminfo)
if ((mem_kb < 2 * 1024 * 1024)) && [[ -z $(swapon --show=NAME --noheadings) ]]; then
  info "Moins de 2 Go de RAM : création d'un fichier d'échange de 2 Go…"
  fallocate -l 2G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || printf '/swapfile none swap sw 0 0\n' >>/etc/fstab
  printf 'vm.swappiness=10\n' >/etc/sysctl.d/90-grimoire-swap.conf
  sysctl -q -p /etc/sysctl.d/90-grimoire-swap.conf || true
  ok "Fichier d'échange actif."
fi

# ---------------------------------------------------------------- 2. Docker (procédure officielle docs.docker.com)
if docker compose version >/dev/null 2>&1; then
  ok "Docker déjà installé : $(docker --version)"
else
  info "Installation de Docker Engine depuis le dépôt officiel download.docker.com…"
  for p in docker.io docker-compose docker-compose-v2 docker-doc podman-docker containerd runc; do
    if dpkg -s "$p" >/dev/null 2>&1; then "${APT[@]}" remove "$p"; fi
  done
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  cat >/etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/$ID
Suites: ${UBUNTU_CODENAME:-$VERSION_CODENAME}
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
  apt-get update -q
  "${APT[@]}" install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  systemctl enable --now docker
  ok "Docker installé : $(docker --version)"
fi

# ---------------------------------------------------------------- 3. utilisateur de service et code
if ! id "$APP_USER" >/dev/null 2>&1; then
  useradd --system --user-group --create-home --home-dir "/home/$APP_USER" --shell /usr/sbin/nologin "$APP_USER"
  ok "Utilisateur de service « $APP_USER » créé (sans mot de passe ni connexion)."
fi
APP_UID=$(id -u "$APP_USER")
APP_GID=$(id -g "$APP_USER")

if [[ -f $TARGET/package.json ]]; then
  ok "Code déjà présent dans $TARGET (conservé ; mise à jour : deploy/update.sh)."
elif [[ -n $REPO ]]; then
  info "Clonage de $REPO…"
  git clone ${BRANCH:+--branch "$BRANCH"} -- "$REPO" "$TARGET"
elif [[ -f $SRC_ROOT/package.json && -f $SRC_ROOT/deploy/docker-compose.yml ]]; then
  info "Copie de $SRC_ROOT vers $TARGET…"
  mkdir -p "$TARGET"
  rsync -a --exclude=/node_modules --exclude=/deploy/data --exclude=/deploy/.env "$SRC_ROOT/" "$TARGET/"
else
  die "Code introuvable : lance ce script depuis une copie du dépôt, ou ajoute --repo URL."
fi
chown -R "$APP_USER:$APP_USER" "$TARGET"
chmod 755 "$TARGET"
chmod +x "$DEPLOY_DIR"/*.sh
ok "Code en place dans $TARGET."

# ---------------------------------------------------------------- 4. configuration (.env) et données
if [[ ! -f $ENV_FILE ]]; then
  install -m 600 -o root -g root "$DEPLOY_DIR/.env.example" "$ENV_FILE"
  ok "Fichier de configuration créé : $ENV_FILE"
fi
chown root:root "$ENV_FILE"
chmod 600 "$ENV_FILE"
env_set DOMAIN "$DOMAIN"
env_set BASE_URL "https://$DOMAIN"
env_set ACME_EMAIL "$EMAIL"
[[ $(env_get VAPID_SUBJECT) == mailto:toi@exemple.fr || -z $(env_get VAPID_SUBJECT) ]] && env_set VAPID_SUBJECT "mailto:$EMAIL"
env_set APP_UID "$APP_UID"
env_set APP_GID "$APP_GID"
[[ -n $AKEY ]] && env_set ANTHROPIC_API_KEY "$AKEY"
install -d -m 750 -o "$APP_UID" -g "$APP_GID" "$DEPLOY_DIR/data"
chown -R "$APP_UID:$APP_GID" "$DEPLOY_DIR/data"

# ---------------------------------------------------------------- 5. sécurité
info "Pare-feu ufw : SSH, HTTP et HTTPS uniquement…"
ssh_ports=$(sshd -T 2>/dev/null | awk '$1 == "port" { print $2 }' | sort -u || true)
for p in ${ssh_ports:-22}; do ufw limit "$p/tcp" comment 'SSH' >/dev/null; done
ufw allow 80/tcp comment 'HTTP (Caddy)' >/dev/null
ufw allow 443/tcp comment 'HTTPS (Caddy)' >/dev/null
ufw allow 443/udp comment 'HTTP/3 (Caddy)' >/dev/null
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw --force enable >/dev/null
ok "Pare-feu actif (ports ouverts : ${ssh_ports//$'\n'/ } 80 443)."

cat >/etc/fail2ban/jail.d/grimoire.local <<'EOF'
# Grimoire de la Guilde : bannissement des tentatives de connexion SSH répétées
[DEFAULT]
bantime = 1h
findtime = 10m
maxretry = 5
bantime.increment = true

[sshd]
enabled = true
backend = systemd
EOF
if fail2ban-client -t >/dev/null 2>&1; then
  systemctl enable fail2ban >/dev/null 2>&1 || true
  systemctl restart fail2ban
  ok "fail2ban actif (SSH)."
else
  warn "Configuration fail2ban refusée (fail2ban-client -t) : vérifie /etc/fail2ban/jail.d/grimoire.local."
fi

cat >/etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF
reboot_flag=false
((AUTO_REBOOT)) && reboot_flag=true
cat >/etc/apt/apt.conf.d/52grimoire-unattended <<EOF
// Grimoire de la Guilde : mises à jour de sécurité automatiques
// Redémarrage la nuit seulement si une mise à jour (noyau…) l'exige ; les conteneurs repartent seuls.
Unattended-Upgrade::Automatic-Reboot "$reboot_flag";
Unattended-Upgrade::Automatic-Reboot-Time "04:30";
Unattended-Upgrade::Remove-Unused-Kernel-Packages "true";
Unattended-Upgrade::Remove-Unused-Dependencies "true";
EOF
systemctl enable --now unattended-upgrades >/dev/null 2>&1 || true
ok "Mises à jour de sécurité automatiques activées (redémarrage auto : $reboot_flag)."

if ((harden_ssh)); then
  conf=/etc/ssh/sshd_config.d/01-grimoire.conf
  cat >"$conf" <<'EOF'
# Grimoire de la Guilde : connexion SSH par clé uniquement
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
EOF
  if sshd -t 2>/dev/null; then
    systemctl reload ssh 2>/dev/null || systemctl reload sshd 2>/dev/null || true
    ok "SSH : connexion par clé uniquement (garde ta session ouverte et teste une nouvelle connexion)."
  else
    rm -f "$conf"
    warn "Configuration SSH refusée par sshd -t : rien n'a été changé."
  fi
fi

# ---------------------------------------------------------------- 6. DNS
dns_ok=0
ips=$(getent ahostsv4 "$DOMAIN" 2>/dev/null | awk '{ print $1 }' | sort -u || true)
mine=$(ip -4 -o addr show scope global 2>/dev/null | awk '{ split($4, a, "/"); print a[1] }' || true)
if [[ -z $ips ]]; then
  warn "$DOMAIN ne se résout pas encore : crée l'enregistrement DNS A vers l'adresse IPv4 de ce serveur (${mine//$'\n'/ })."
else
  for ip in $ips; do grep -qx "$ip" <<<"$mine" && dns_ok=1; done
  if ((dns_ok)); then
    ok "DNS : $DOMAIN → $ips (ce serveur)."
  else
    warn "$DOMAIN pointe vers ${ips//$'\n'/ } mais ce serveur a ${mine//$'\n'/ } (normal derrière un NAT, sinon corrige le DNS)."
  fi
fi
if ((dns_ok == 0)) && ! ask_yes_no "Continuer quand même ? Caddy réessaiera d'obtenir le certificat HTTPS tout seul." o; then
  die "Installation interrompue avant le démarrage. Corrige le DNS puis relance install.sh."
fi

# ---------------------------------------------------------------- 7. construction et démarrage
info "Construction de l'image de l'application (quelques minutes la première fois)…"
compose build --pull
if [[ -z $(env_get VAPID_PUBLIC_KEY) || -z $(env_get VAPID_PRIVATE_KEY) ]]; then
  keys=$(compose run --rm --no-deps -T app node -e "const k=require('web-push').generateVAPIDKeys();console.log(k.publicKey+' '+k.privateKey)" | tail -n 1) || keys=''
  vpub='' vpriv=''
  read -r vpub vpriv <<<"$keys" || true
  if [[ -n ${vpub:-} && -n ${vpriv:-} ]]; then
    env_set VAPID_PUBLIC_KEY "$vpub"
    env_set VAPID_PRIVATE_KEY "$vpriv"
    ok "Clés VAPID (notifications push) générées."
  else
    warn "Clés VAPID non générées : notifications push désactivées (voir le guide)."
  fi
fi
info "Démarrage…"
compose up -d --no-build
if wait_healthy 180; then
  ok "L'application répond."
else
  compose logs --tail 60 app >&2 || true
  die "L'application ne démarre pas. Messages ci-dessus ; voir docs/GUIDE_DEPLOIEMENT.md, section Dépannage."
fi
info "Obtention du certificat HTTPS (jusqu'à une minute)…"
public_ok=0
for _ in 1 2 3 4 5 6; do
  if curl -fsS --max-time 10 -o /dev/null "https://$DOMAIN/api/health" 2>/dev/null; then public_ok=1; break; fi
  sleep 10
done
if ((public_ok)); then ok "Accessible : https://$DOMAIN"; else check_public || true; fi

# ---------------------------------------------------------------- 8. sauvegardes planifiées
cat >/etc/cron.d/grimoire <<EOF
# Grimoire de la Guilde : sauvegarde quotidienne à 3 h 30 (heure du serveur), voir $DEPLOY_DIR/backup.sh
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
30 3 * * * root $DEPLOY_DIR/backup.sh --quiet >> /var/log/grimoire-backup.log 2>&1
EOF
chmod 644 /etc/cron.d/grimoire
cat >/etc/logrotate.d/grimoire <<'EOF'
/var/log/grimoire-backup.log {
	monthly
	rotate 6
	compress
	missingok
	notifempty
}
EOF
systemctl enable --now cron >/dev/null 2>&1 || true
ok "Sauvegarde quotidienne planifiée (3 h 30) dans $(env_get BACKUP_DIR /var/backups/grimoire)."

# ---------------------------------------------------------------- 9. compte administrateur
link=$(compose logs --no-color app 2>/dev/null | grep -oE 'https?://[^ ]+/#/invite/[A-Za-z0-9_-]+' | tail -n 1 || true)
users=$(compose exec -T app node scripts/admin.mjs stats --json 2>/dev/null | sed -n 's/.*"users":{"total":\([0-9]*\).*/\1/p' || true)
printf '\n%s\n' "=================================================================================="
printf '%s\n' " ${C_B}Grimoire de la Guilde est installé : https://$DOMAIN${C_0}"
printf '%s\n' "=================================================================================="
if [[ ${users:-0} == 0 && -n $link ]]; then
  printf '%s\n\n' " Étape suivante : ouvre ce lien pour créer TON compte administrateur (valable 7 jours) :"
  printf '%s\n\n' "   $link"
elif [[ ${users:-0} == 0 ]]; then
  printf '%s\n' " Crée le compte administrateur avec :"
  printf '%s\n\n' "   sudo $DEPLOY_DIR/admin.sh invite --admin"
else
  printf '%s\n' " Des comptes existent déjà ($users). Nouveau lien administrateur si besoin :"
  printf '%s\n\n' "   sudo $DEPLOY_DIR/admin.sh invite --admin"
fi
printf '%s\n' " Commandes utiles (depuis $DEPLOY_DIR, en root ou avec sudo) :"
printf '%s\n' "   docker compose ps                  état des services"
printf '%s\n' "   docker compose logs -f app         journal de l'application"
printf '%s\n' "   ./backup.sh --manual               sauvegarde immédiate"
printf '%s\n' "   ./update.sh                        mise à jour (avec sauvegarde et retour arrière)"
printf '%s\n' "   ./restore.sh                       restauration guidée"
printf '%s\n' "   ./admin.sh --help                  comptes, invitations, statistiques"
printf '%s\n' " Guide complet : $TARGET/docs/GUIDE_DEPLOIEMENT.md"
