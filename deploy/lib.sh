# shellcheck shell=bash
# Fonctions communes aux scripts de deploy/ (install, update, backup, restore).
# Ce fichier se « source » (. lib.sh) ; il ne s'exécute pas seul.

# Variables globales utilisées par les scripts qui sourcent ce fichier
# shellcheck disable=SC2034
{
  DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  ROOT_DIR="$(dirname "$DEPLOY_DIR")"
  ENV_FILE="$DEPLOY_DIR/.env"
  COMPOSE_FILE="$DEPLOY_DIR/docker-compose.yml"
  IMAGE="grimoire-app"
  MODE="${GRIMOIRE_MODE:-}"
  # état d'une bascule sans coupure en cours (2.13, update.sh ; réglable seulement pour les tests)
  BASCULE_DIR="${GRIMOIRE_BASCULE_DIR:-/var/lib/grimoire-bascule}"
}

# ---------------------------------------------------------------- messages
if [[ -t 1 ]]; then
  C_B=$'\e[1m' C_G=$'\e[32m' C_Y=$'\e[33m' C_R=$'\e[31m' C_0=$'\e[0m'
else
  C_B='' C_G='' C_Y='' C_R='' C_0=''
fi
QUIET="${QUIET:-0}"
info() { [[ $QUIET == 1 ]] || printf '%s\n' "${C_B}==>${C_0} $*"; }
ok() { [[ $QUIET == 1 ]] || printf '%s\n' "${C_G}OK${C_0}   $*"; }
warn() { printf '%s\n' "${C_Y}ATTENTION${C_0} $*" >&2; }
die() {
  printf '%s\n' "${C_R}ERREUR${C_0} $*" >&2
  exit 1
}

# Affiche le bloc de commentaires d'en-tête d'un script (aide --help)
print_header() {
  awk 'NR == 1 { next } /^#/ { sub(/^# ?/, ""); print; next } { exit }' "$1"
}

need_root() {
  [[ $(id -u) -eq 0 ]] || die "Ce script doit être lancé en root : sudo $0"
}

# Question oui/non sur le terminal ; $2 = réponse par défaut (o/n). Renvoie 0 pour oui.
# Sans terminal (cron, --yes) : réponse par défaut.
ask_yes_no() {
  local question=$1 default=${2:-n} answer=''
  if [[ ${ASSUME_YES:-0} == 1 ]]; then
    [[ $default == o ]]
    return
  fi
  if [[ ! -r /dev/tty ]] || ! { true </dev/tty; } 2>/dev/null; then
    [[ $default == o ]]
    return
  fi
  local hint='[o/N]'
  [[ $default == o ]] && hint='[O/n]'
  read -r -p "$question $hint " answer </dev/tty || answer=''
  answer=${answer:-$default}
  [[ $answer =~ ^[oOyY] ]]
}

# Lit une réponse sur le terminal : ask VAR "Question" [défaut]
ask() {
  local __var=$1 question=$2 default=${3-} answer=''
  if ! { true </dev/tty; } 2>/dev/null; then
    die "Pas de terminal pour répondre à « $question » : fournis la valeur en option (voir --help)."
  fi
  if [[ -n $default ]]; then question="$question [$default]"; fi
  read -r -p "$question : " answer </dev/tty || answer=''
  printf -v "$__var" '%s' "${answer:-$default}"
}

# ---------------------------------------------------------------- fichier .env
# env_get CLE [défaut] : valeur de CLE dans deploy/.env (dernière occurrence, guillemets retirés)
env_get() {
  local key=$1 default=${2-} value=''
  if [[ -f $ENV_FILE ]]; then
    value=$(sed -n "s/^${key}=//p" "$ENV_FILE" | tail -n 1)
    value=${value%$'\r'}
    value=${value#\"}
    value=${value%\"}
    value=${value#\'}
    value=${value%\'}
  fi
  printf '%s' "${value:-$default}"
}

# env_set CLE VALEUR : remplace la ligne « CLE=… » (ou « # CLE=… ») de deploy/.env, sinon l'ajoute.
# Le fichier garde son propriétaire et ses droits.
env_set() {
  local key=$1 value=$2 tmp
  tmp=$(mktemp)
  K="$key" V="$value" awk '
    BEGIN { k = ENVIRON["K"]; v = ENVIRON["V"]; done = 0 }
    !done && ($0 ~ ("^" k "=") || $0 ~ ("^# *" k "=")) { print k "=" v; done = 1; next }
    { print }
    END { if (!done) print k "=" v }
  ' "$ENV_FILE" >"$tmp"
  cat "$tmp" >"$ENV_FILE"
  rm -f "$tmp"
}

# Vérifie les réglages indispensables de .env (domaine, URL publique, e-mail).
check_env() {
  [[ -f $ENV_FILE ]] || die "Fichier $ENV_FILE introuvable. Copie deploy/.env.example en deploy/.env et remplis-le (ou lance install.sh)."
  local domain base email
  domain=$(env_get DOMAIN)
  base=$(env_get BASE_URL)
  email=$(env_get ACME_EMAIL)
  [[ -n $domain && $domain != grimoire.exemple.fr ]] || die "DOMAIN n'est pas renseigné dans $ENV_FILE."
  [[ $domain =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] || die "DOMAIN « $domain » n'est pas un nom de domaine valide (pas de https://, pas de /)."
  [[ -n $email && $email == *@* ]] || die "ACME_EMAIL (adresse e-mail) n'est pas renseigné dans $ENV_FILE."
  if [[ $base != "https://$domain" ]]; then
    warn "BASE_URL vaut « $base » au lieu de « https://$domain » : les invitations et le connecteur Claude utiliseront cette adresse."
  fi
}

# ---------------------------------------------------------------- mode d'hébergement
# docker (par défaut) ou native (service systemd grimoire.service, sans Docker). Forçable : GRIMOIRE_MODE=…
detect_mode() {
  if [[ -z $MODE ]]; then
    if systemctl cat grimoire.service >/dev/null 2>&1; then MODE=native; else MODE=docker; fi
  fi
  case $MODE in
    docker)
      command -v docker >/dev/null 2>&1 || die "Docker est introuvable. Installe-le (install.sh) ou utilise GRIMOIRE_MODE=native."
      docker compose version >/dev/null 2>&1 || die "Le greffon « docker compose » est introuvable (paquet docker-compose-plugin)."
      ;;
    native) ;;
    *) die "GRIMOIRE_MODE doit valoir « docker » ou « native » (reçu : $MODE)." ;;
  esac
}

compose() {
  docker compose --project-directory "$DEPLOY_DIR" -f "$COMPOSE_FILE" --env-file "$ENV_FILE" "$@"
}

# Dossier des données sur l'hôte
data_dir() {
  if [[ $MODE == docker ]]; then printf '%s' "$DEPLOY_DIR/data"; else env_get DATA_DIR /var/lib/grimoire; fi
}

# Propriétaire des données (uid:gid ou utilisateur:groupe)
data_owner() {
  if [[ $MODE == docker ]]; then printf '%s:%s' "$(env_get APP_UID 1000)" "$(env_get APP_GID 1000)"; else printf 'grimoire:grimoire'; fi
}

app_running() {
  if [[ $MODE == docker ]]; then
    [[ -n $(compose ps -q --status running app 2>/dev/null) ]]
  else
    systemctl is-active --quiet grimoire.service
  fi
}

# Lance un script Node de l'application (chemin relatif à la racine du dépôt) avec sa configuration.
# Pendant une fenêtre de retour (2.13), dans la version en service (conteneur relais) : même base, même dossier.
run_app_node() {
  if [[ $MODE == docker ]]; then
    if [[ $(service_vivant) == relais ]]; then
      compose_relais exec -T relais node "$@"
    elif app_running; then
      compose exec -T app node "$@"
    else
      compose run --rm --no-deps -T app node "$@"
    fi
  else
    local script=$1
    shift
    as_user grimoire env DATA_DIR="$(data_dir)" BASE_URL="$(env_get BASE_URL)" LOG_LEVEL=warn node "$ROOT_DIR/$script" "$@"
  fi
}

# Exécute une commande sous un autre utilisateur, avec son propre HOME
as_user() {
  local user=$1
  shift
  if [[ $(id -un) == "$user" ]]; then
    "$@"
  else
    runuser -u "$user" -- env HOME="$(getent passwd "$user" | cut -d: -f6)" "$@"
  fi
}

# Exécute une commande en tant que propriétaire du dépôt (git, npm…)
as_owner() {
  local owner
  owner=$(stat -c %U "$ROOT_DIR")
  if [[ $owner == root ]]; then "$@"; else as_user "$owner" "$@"; fi
}

# Attend que l'application réponde sur /api/health (délai en secondes, 120 par défaut ;
# la variable HEALTH_TIMEOUT, si définie, remplace ce délai). $2 : service (app par défaut, ou relais).
wait_healthy() {
  local timeout=${HEALTH_TIMEOUT:-${1:-120}} service=${2:-app} waited=0 status=''
  while ((waited < timeout)); do
    if [[ $MODE == docker ]]; then
      status=$(service_sante "$service")
      [[ $status == healthy ]] && return 0
      # le relais ne redémarre jamais tout seul : arrêté, il ne deviendra pas sain
      [[ $service == relais && $status =~ ^(exited|dead)$ ]] && break
    else
      local port
      port=$(env_get PORT 3000)
      curl -fsS --max-time 5 -o /dev/null "http://127.0.0.1:$port/api/health" 2>/dev/null && return 0
    fi
    sleep 3
    waited=$((waited + 3))
  done
  [[ -n $status ]] && warn "État de santé du conteneur : $status"
  return 1
}

# Version servie (champ version de /api/health), ou vide ; $1 : service (app par défaut, ou relais)
app_version() {
  if [[ $MODE == docker ]]; then
    local service=${1:-app}
    compose_relais exec -T "$service" node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>r.json()).then(j=>console.log(j.version||''),()=>{})" 2>/dev/null || true
  else
    curl -fsS --max-time 5 "http://127.0.0.1:$(env_get PORT 3000)/api/health" 2>/dev/null | sed -n 's/.*"version":"\([^"]*\)".*/\1/p'
  fi
}

# Vérifie l'accès public en HTTPS (avertissement seulement)
check_public() {
  local domain
  domain=$(env_get DOMAIN)
  if curl -fsS --max-time 15 -o /dev/null "https://$domain/api/health" 2>/dev/null; then
    ok "Accessible en HTTPS : https://$domain"
    return 0
  fi
  warn "https://$domain/api/health ne répond pas encore (DNS, pare-feu ou certificat en cours d'obtention). Voir docs/GUIDE_DEPLOIEMENT.md, section Dépannage."
  return 1
}

# Verrou pour éviter deux exécutions simultanées : take_lock nom
# (dossier des verrous réglable seulement pour les tests : GRIMOIRE_LOCK_DIR, sinon /run/lock ; deux suites de tests
# lancées en même temps sur une machine ne se gênent plus)
LOCK_DIR="${GRIMOIRE_LOCK_DIR:-/run/lock}"
take_lock() {
  local name=$1
  mkdir -p "$LOCK_DIR"
  exec 9>"$LOCK_DIR/grimoire-$name.lock"
  flock -n 9 || die "Une autre opération « $name » est déjà en cours."
}

# ---------------------------------------------------------------- bascule sans coupure (2.13, update.sh)
# La nouvelle version démarre dans le conteneur « relais » (profil « bascule » de docker-compose.yml), Caddy bascule
# vers lui (UPSTREAM_HOST du Caddyfile, rechargé sans coupure), l'ancienne version se met en retrait (SIGUSR2) et reste
# prête pour un retour instantané ; à la fin de la fenêtre, la nouvelle reprend le service « app ». L'état est noté dans
# $BASCULE_DIR/etat (clé=valeur) : phase (demarrage, bascule, fenetre, fin), amont (app ou relais), versions, échéance.

compose_relais() { compose --profile bascule "$@"; }

# identifiant du conteneur d'un service (app ou relais), vide s'il n'existe pas
service_cid() {
  if [[ $1 == relais ]]; then compose_relais ps -q relais 2>/dev/null || true; else compose ps -q "$1" 2>/dev/null || true; fi
}

# santé du conteneur d'un service : healthy, starting, unhealthy, exited… (vide sans conteneur)
service_sante() {
  local cid
  cid=$(service_cid "$1")
  [[ -n $cid ]] || return 0
  docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null || true
}

# image (identifiant) du conteneur d'un service, ou d'une étiquette d'image
service_image() {
  local cid
  cid=$(service_cid "$1")
  [[ -n $cid ]] && docker inspect -f '{{.Image}}' "$cid" 2>/dev/null
}
image_id() { docker image inspect -f '{{.Id}}' "$1" 2>/dev/null; }

bascule_get() { sed -n "s/^$1=//p" "$BASCULE_DIR/etat" 2>/dev/null | tail -n 1; }
bascule_set() {
  local f=$BASCULE_DIR/etat
  mkdir -p "$BASCULE_DIR" && chmod 700 "$BASCULE_DIR" || return 1
  { grep -v "^$1=" "$f" 2>/dev/null || true; printf '%s=%s\n' "$1" "$2"; } >"$f.tmp" && mv -f "$f.tmp" "$f"
}
bascule_effacer() { rm -f -- "$BASCULE_DIR/etat" "$BASCULE_DIR/etat.tmp"; }
bascule_ouverte() { [[ -s $BASCULE_DIR/etat ]]; }

# amont de Caddy en ce moment (noté après chaque rechargement réussi) : relais pendant une bascule, sinon app
caddy_amont() {
  local a
  a=$(bascule_get amont)
  [[ $a == relais ]] && printf relais || printf app
}
# service qui reçoit le trafic : relais pendant une fenêtre de retour (s'il tourne), sinon app
service_vivant() {
  if [[ $MODE == docker && $(caddy_amont) == relais && -n $(service_cid relais) ]]; then printf relais; else printf app; fi
}

# recharge Caddy sans coupure vers l'amont donné (app ou relais) : le Caddyfile lit {$UPSTREAM_HOST:app}, développé
# par « caddy reload » avec l'environnement de la commande. Un redémarrage de Caddy revient toujours à « app ».
caddy_vers() {
  compose exec -T caddy env "UPSTREAM_HOST=$1" caddy reload --config /etc/caddy/Caddyfile >/dev/null || return 1
  bascule_ouverte && bascule_set amont "$1"
  return 0
}
# recharge Caddy en gardant l'amont actuel (environnement d'essai, réglages modifiés pendant une bascule)
caddy_recharger() { caddy_vers "$(caddy_amont)"; }
# configuration active de Caddy, lue par son API d'administration depuis son conteneur (JSON sur une ligne ; vide si
# l'API ne répond pas). 3.0.1 : l'API écoute sur « localhost:2019 », que Caddy ouvre en IPv4 seulement (127.0.0.1) ;
# dans un conteneur où « localhost » désigne d'abord ::1 (serveur avec IPv6), le wget de busybox s'arrête à ::1 sans
# essayer 127.0.0.1, alors que « caddy reload » (Go) essaie les deux. D'où 127.0.0.1 d'abord, puis localhost et ::1.
caddy_config() {
  local a c
  for a in 127.0.0.1 localhost '[::1]'; do
    c=$(compose exec -T caddy wget -q -T 5 -O - "http://$a:2019/config/" 2>/dev/null) || c=''
    if [[ $c == '{'* ]]; then printf '%s' "$c"; return 0; fi
  done
  return 1
}
# amont réellement servi par la configuration active de Caddy : app, relais, ou vide (API illisible, autre amont)
caddy_amont_reel() {
  local c
  c=$(caddy_config) || return 0
  if grep -Eq '"dial": ?"relais:' <<<"$c"; then printf relais; elif grep -Eq '"dial": ?"app:' <<<"$c"; then printf app; fi
}
# la configuration active de Caddy envoie-t-elle à cet amont (app ou relais) ?
caddy_sert() {
  local c
  c=$(caddy_config) || return 1
  grep -Eq "\"dial\": ?\"$1:" <<<"$c"
}
# Caddy joint-il ce service par le réseau interne ? (sa propre santé, vue depuis le conteneur de Caddy)
caddy_joint() {
  compose exec -T caddy wget -q -O - -T 5 "http://$1:3000/api/health" 2>/dev/null | grep -q '"ok":true'
}
# Caddy en service est-il prêt pour une bascule ? (conteneur en marche, Caddyfile qui lit UPSTREAM_HOST)
caddy_pret_bascule() {
  [[ -n $(compose ps -q --status running caddy 2>/dev/null) ]] &&
    compose exec -T caddy grep -q 'UPSTREAM_HOST' /etc/caddy/Caddyfile >/dev/null 2>&1
}

# version servie au public, demandée à Caddy sur cette machine (HTTPS, sans dépendre du DNS) ; vide si injoignable
version_publique() {
  local d
  d=$(env_get DOMAIN)
  curl -fsSk --max-time 5 --resolve "$d:443:127.0.0.1" "https://$d/api/health" 2>/dev/null | sed -n 's/.*"version":"\([^"]*\)".*/\1/p'
}

# la version de ce service sait-elle se mettre en retrait ? (2.13 : server/lib/relais.js dans l'image)
sait_se_retirer() { compose_relais exec -T "$1" test -f server/lib/relais.js >/dev/null 2>&1; }
# envoie un signal au processus de l'application d'un service (tini le transmet à Node)
signaler() {
  local cid
  cid=$(service_cid "$1")
  [[ -n $cid ]] && docker kill -s "$2" "$cid" >/dev/null 2>&1
}
# arrête puis retire le conteneur relais (arrêt doux : les requêtes en cours finissent)
relais_retirer() { compose_relais rm -s -f relais >/dev/null 2>&1 || true; }

# mémoire disponible (Mo), pour faire tourner deux versions côte à côte pendant la bascule
memoire_libre_mo() { awk '/^MemAvailable:/ { print int($2 / 1024) }' "${GRIMOIRE_MEMINFO:-/proc/meminfo}" 2>/dev/null; }

# fin de la fenêtre de retour programmée dans $1 minutes : update.sh --terminer, par une minuterie systemd (sinon un
# processus détaché). Le journal va dans $BASCULE_DIR/journal.log.
bascule_programmer() {
  local m=$1 w=$BASCULE_DIR/terminer.sh unite
  unite="grimoire-bascule-$(date +%Y%m%d%H%M%S)"
  {
    echo '#!/bin/bash'
    # systemd-run ne transmet pas l'environnement : le dossier de la bascule et le mode sont écrits ici
    printf 'export GRIMOIRE_BASCULE_DIR=%q GRIMOIRE_MODE=%q\n' "$BASCULE_DIR" "$MODE"
    printf 'exec %q --terminer --yes >>%q 2>&1\n' "$DEPLOY_DIR/update.sh" "$BASCULE_DIR/journal.log"
  } >"$w" && chmod 700 "$w" || return 1
  if command -v systemd-run >/dev/null 2>&1 &&
    systemd-run --quiet --collect --unit="$unite" --on-active="${m}min" --timer-property=AccuracySec=5s /bin/bash "$w" </dev/null >/dev/null 2>&1; then
    bascule_set minuterie "systemd:$unite"
  else
    # 9>&- : le processus détaché ne doit pas garder le verrou d'update.sh (take_lock, descripteur 9) pendant la
    # fenêtre, sinon --retour et --terminer le trouveraient pris
    # shellcheck disable=SC2016 # $0 : développé par le bash détaché
    setsid nohup /bin/bash -c 'sleep "$1"; exec /bin/bash "$0"' "$w" "$((m * 60))" </dev/null >/dev/null 2>&1 9>&- &
    bascule_set minuterie "pid:$!"
  fi
}
bascule_minuterie_annuler() {
  local m
  m=$(bascule_get minuterie)
  case $m in
    systemd:*) systemctl stop "${m#systemd:}.timer" >/dev/null 2>&1 || true ;;
    # le processus détaché est chef de son groupe (setsid) : on arrête le groupe entier (bash et son sleep)
    pid:*) [[ ${m#pid:} == "$$" ]] || kill -- "-${m#pid:}" 2>/dev/null || kill "${m#pid:}" 2>/dev/null || true ;;
  esac
}

# 3.2 (AD2) : où en est la mise à jour, pour Réglages → Administration → Mise à jour. Écrit par l'application elle-même
# (scripts/backup.mjs --mark-maj, dans la version en service) ; jamais bloquant : une version d'avant la 3.2 ne connaît
# pas ce repère, et rien n'est lancé si aucun conteneur ne tourne. maj_noter PHASE (debut, sauvegarde, construction,
# bascule, fenetre, redemarrage, termine, retour, echec). Variables lues : MAJ_AVANT, VERSION_NOUVELLE, backup_file,
# NEW_ARCHIVE, et la fin de la fenêtre de retour (état de la bascule).
maj_noter() {
  local fin=''
  if [[ $MODE == docker ]]; then
    [[ -n $(service_cid "$(service_vivant)") ]] || return 0
    fin=$(bascule_get fin 2>/dev/null || true)
  fi
  [[ $fin =~ ^[0-9]+$ ]] || fin=0
  run_app_node scripts/backup.mjs --mark-maj "$(printf '{"date":"%s","phase":"%s","racine":"%s","versionAvant":"%s","versionNouvelle":"%s","fin":%s,"sauvegarde":"%s","archive":"%s"}' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" "$ROOT_DIR" "${MAJ_AVANT:-}" "${VERSION_NOUVELLE:-}" "$fin" "${backup_file:-}" "$(basename "${NEW_ARCHIVE:-}")")" >/dev/null 2>&1 || true
}

# avant une restauration (restore.sh) : une bascule en cours est abandonnée (Caddy revient à app, relais arrêté)
bascule_interrompre() {
  [[ $MODE == docker ]] || return 0
  bascule_ouverte || [[ -n $(service_cid relais) ]] || return 0
  warn "Bascule en cours interrompue : Caddy revient au service app et le conteneur relais s'arrête."
  bascule_minuterie_annuler
  if [[ $(caddy_amont) == relais ]] || ! bascule_ouverte; then
    caddy_vers app || compose up -d --no-build --force-recreate caddy >/dev/null 2>&1 || true
  fi
  relais_retirer
  bascule_effacer
}
