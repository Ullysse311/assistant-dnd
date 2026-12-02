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
run_app_node() {
  if [[ $MODE == docker ]]; then
    if app_running; then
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
# la variable HEALTH_TIMEOUT, si définie, remplace ce délai).
wait_healthy() {
  local timeout=${HEALTH_TIMEOUT:-${1:-120}} waited=0 status=''
  while ((waited < timeout)); do
    if [[ $MODE == docker ]]; then
      local cid
      cid=$(compose ps -q app 2>/dev/null || true)
      if [[ -n $cid ]]; then
        status=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null || true)
        [[ $status == healthy ]] && return 0
      fi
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

# Version servie (champ version de /api/health), ou vide
app_version() {
  if [[ $MODE == docker ]]; then
    compose exec -T app node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>r.json()).then(j=>console.log(j.version||''),()=>{})" 2>/dev/null || true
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
take_lock() {
  local name=$1
  exec 9>"/run/lock/grimoire-$name.lock"
  flock -n 9 || die "Une autre opération « $name » est déjà en cours."
}
