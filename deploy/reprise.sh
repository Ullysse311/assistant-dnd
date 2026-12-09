#!/usr/bin/env bash
# Reprise sur un serveur neuf (3.2, SV9) : reconstruit tout le Grimoire à partir d'UNE archive de sauvegarde (celle de la
# nuit, une copie rapatriée sur l'ordinateur, ou une archive faite depuis l'appli), en moins de 30 minutes, et écrit un
# rapport daté de ce qui a été fait, du temps de chaque étape et de ce qui reste à faire.
#
# Utilisation (en root, depuis une copie du code : archive de version décompressée ou git clone) :
#   sudo bash /root/grimoire/deploy/reprise.sh /root/grimoire-AAAAMMJJ-HHMMSS.tar.gz
# Options :
#   --domaine NOM     autre domaine que celui de l'archive (exercice de reprise sur un serveur d'essai) : la configuration
#                     de l'archive n'est PAS reprise telle quelle (rien ne part : ni courriels, ni copie rclone, ni IA)
#   --email ADRESSE   e-mail pour les certificats HTTPS (sinon celui de l'archive)
#   --sans-systeme    le système est déjà prêt (Docker installé) : pas d'install.sh, le code est utilisé là où il est
#   --rapport DOSSIER dossier du rapport (par défaut /var/log)
#   --yes             aucune question
#
# Étapes (chronométrées dans le rapport) :
#   1. archive : lisible, grimoire.db présent, configuration (.env) présente
#   2. système : install.sh --domain … --email … --yes (paquets, Docker, utilisateur, pare-feu, code dans /opt/grimoire,
#      construction, démarrage) ; avec --sans-systeme : .env repris de l'archive, construction, démarrage
#   3. données : restore.sh ARCHIVE --with-env (même domaine) ou --without-env (--domaine), base vérifiée avant
#   4. contrôles : santé de l'application, version, contenu de la base, accès HTTPS
#   5. rapport : RAPPORT/grimoire-reprise-AAAAMMJJ-HHMMSS.txt
# Ce script ne rallume rien de ce qui écrit hors du serveur (sauvegarde continue, copie vers l'ordinateur, durcissement) :
# le rapport donne les commandes, l'administrateur décide.
set -euo pipefail
# shellcheck source-path=SCRIPTDIR source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

usage() { print_header "${BASH_SOURCE[0]}"; }

ARCHIVE='' NOUVEAU_DOMAINE='' EMAIL='' SANS_SYSTEME=0 RAPPORT_DIR=/var/log ASSUME_YES=0
while (($#)); do
  case $1 in
    --domaine) NOUVEAU_DOMAINE=${2:-}; shift ;;
    --email) EMAIL=${2:-}; shift ;;
    --sans-systeme) SANS_SYSTEME=1 ;;
    --rapport) RAPPORT_DIR=${2:-}; shift ;;
    --yes | -y) ASSUME_YES=1 ;;
    -h | --help) usage; exit 0 ;;
    -*) die "Option inconnue : $1 (voir --help)" ;;
    *) [[ -z $ARCHIVE ]] || die "Une seule archive à la fois."; ARCHIVE=$1 ;;
  esac
  shift
done
export ASSUME_YES
[[ -n $ARCHIVE ]] || { usage; exit 2; }
need_root
[[ -f $ARCHIVE ]] || die "Archive introuvable : $ARCHIVE"
ARCHIVE=$(readlink -f -- "$ARCHIVE")
[[ $ARCHIVE != *.chiffre ]] || die "Copie chiffrée (3.2) : déchiffre-la d'abord sur ton ordinateur (node scripts/chiffre.mjs dechiffrer $(basename -- "$ARCHIVE")), puis envoie l'archive .tar.gz ; la clé ne va jamais sur le serveur."
[[ -z $NOUVEAU_DOMAINE || $NOUVEAU_DOMAINE =~ ^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$ ]] || die "Domaine invalide : $NOUVEAU_DOMAINE"
[[ -z $EMAIL || $EMAIL =~ ^[^[:space:]@]+@[^[:space:]@]+$ ]] || die "E-mail invalide : $EMAIL"
mkdir -p "$RAPPORT_DIR"

DEBUT=$(date +%s)
STAMP=$(date +%Y%m%d-%H%M%S)
RAPPORT="$RAPPORT_DIR/grimoire-reprise-$STAMP.txt"
ETAPES=()
t0=$DEBUT
etape() { # nom : durée de l'étape qui se termine
  local n
  n=$(date +%s)
  ETAPES+=("$(printf '%-40s %4d s' "$1" $((n - t0)))")
  t0=$n
}
TMP=$(mktemp -d)
trap 'rm -rf -- "$TMP"' EXIT

# ---------------------------------------------------------------- 1. archive
info "Archive : $ARCHIVE ($(du -h -- "$ARCHIVE" | cut -f1))"
SHA=$(sha256sum -- "$ARCHIVE" | cut -d' ' -f1)
membres=$(tar --list --gzip --file "$ARCHIVE" 2>/dev/null) || die "Archive illisible ou abîmée (tar)."
grep -x 'grimoire.db' <<<"$membres" >/dev/null || die "Cette archive ne contient pas grimoire.db : ce n'est pas une sauvegarde du Grimoire."
A_ENV=0
if grep -x '.env' <<<"$membres" >/dev/null; then
  tar --extract --gzip --file "$ARCHIVE" --directory "$TMP" .env MANIFEST.txt 2>/dev/null || tar --extract --gzip --file "$ARCHIVE" --directory "$TMP" .env
  chmod 600 "$TMP/.env"
  A_ENV=1
else
  tar --extract --gzip --file "$ARCHIVE" --directory "$TMP" MANIFEST.txt 2>/dev/null || true
fi
lire_env_archive() { sed -n "s/^$1=//p" "$TMP/.env" 2>/dev/null | tail -n 1 | sed "s/^[\"']//; s/[\"']\$//"; }
manifeste() { sed -n "s/^$1=//p" "$TMP/MANIFEST.txt" 2>/dev/null | head -n 1; }
ANCIEN_DOMAINE=$( ((A_ENV)) && lire_env_archive DOMAIN || manifeste domaine)
DOMAINE=${NOUVEAU_DOMAINE:-$ANCIEN_DOMAINE}
[[ -n $DOMAINE ]] || die "Domaine inconnu (ni .env ni MANIFEST dans l'archive) : indique-le avec --domaine."
[[ -n $EMAIL ]] || EMAIL=$( ((A_ENV)) && lire_env_archive ACME_EMAIL || true)
[[ -n $EMAIL ]] || EMAIL="admin@$DOMAINE"
ok "Sauvegarde du $(manifeste date || echo '?') (version $(manifeste version || echo '?'), domaine ${ANCIEN_DOMAINE:-?}) ; configuration : $( ((A_ENV)) && echo présente || echo absente)."
if [[ -n $NOUVEAU_DOMAINE && $NOUVEAU_DOMAINE != "$ANCIEN_DOMAINE" ]]; then
  ENV_MODE=--without-env
  info "Exercice sur $DOMAINE : la configuration de l'archive n'est pas reprise (rien ne partira de ce serveur)."
else
  ((A_ENV)) || die "L'archive ne contient pas la configuration (.env, archive faite depuis l'appli) : sur un serveur neuf, indique --domaine (et --email)."
  ENV_MODE=--with-env
fi
if ((ASSUME_YES == 0)); then
  ask_yes_no "Reconstruire le Grimoire de $DOMAINE sur ce serveur à partir de cette archive ?" o || die "Reprise annulée."
fi
etape "1. archive lue"

# ---------------------------------------------------------------- 2. système
if ((SANS_SYSTEME)); then
  detect_mode
  [[ $MODE == docker ]] || die "--sans-systeme attend Docker (le mode sans Docker se reprend avec le guide, § 14)."
  if [[ ! -f $ENV_FILE ]]; then
    if [[ $ENV_MODE == --with-env ]]; then
      install -m 600 -- "$TMP/.env" "$ENV_FILE"
    else
      # exercice : la configuration de l'archive, sans rien de ce qui sort du serveur, sur le nouveau domaine
      if ((A_ENV)); then
        grep -vE '^(DOMAIN|BASE_URL|ACME_EMAIL|SMTP_URL|MAIL_FROM|RCLONE_REMOTE|HEALTHCHECK_PING_URL|ANTHROPIC_API_KEY|OAUTH_EXTRA_REDIRECT_URIS)=' "$TMP/.env" >"$TMP/env.essai" || true
      else
        : >"$TMP/env.essai"
      fi
      printf 'DOMAIN=%s\nBASE_URL=https://%s\nACME_EMAIL=%s\n' "$DOMAINE" "$DOMAINE" "$EMAIL" >>"$TMP/env.essai"
      install -m 600 -- "$TMP/env.essai" "$ENV_FILE"
    fi
    ok "deploy/.env créé ($([[ $ENV_MODE == --with-env ]] && echo "celui de l'archive" || echo "exercice : domaine $DOMAINE, sans envois"))."
  else
    info "deploy/.env existe déjà : gardé tel quel jusqu'à la restauration."
  fi
  # dossier des données à l'utilisateur de l'application (sinon Docker le crée en root et l'appli ne peut pas écrire)
  install -d -m 750 -o "$(data_owner | cut -d: -f1)" -g "$(data_owner | cut -d: -f2)" "$(data_dir)"
  info "Construction de l'image…"
  compose build app >/dev/null || die "Construction impossible."
  info "Démarrage…"
  compose up -d --no-build >/dev/null || die "Démarrage impossible."
  wait_healthy 180 || die "L'application ne démarre pas (avant restauration) : docker compose logs app."
  ok "Application démarrée (données vides), avant restauration."
  CIBLE=$ROOT_DIR
else
  [[ -f $ROOT_DIR/deploy/install.sh ]] || die "install.sh introuvable à côté de ce script."
  info "Installation du système (install.sh : paquets, Docker, pare-feu, code dans /opt/grimoire, démarrage)…"
  bash "$ROOT_DIR/deploy/install.sh" --domain "$DOMAINE" --email "$EMAIL" --yes || die "install.sh a échoué : voir ci-dessus (il peut être relancé sans risque)."
  CIBLE=/opt/grimoire
fi
etape "2. système et application"

# ---------------------------------------------------------------- 3. données
info "Restauration des données ($ENV_MODE)…"
bash "$CIBLE/deploy/restore.sh" "$ARCHIVE" "$ENV_MODE" --yes || die "Restauration en échec : voir ci-dessus (l'état d'avant a été remis)."
etape "3. données restaurées"

# ---------------------------------------------------------------- 4. contrôles
# l'installation a pu mettre le code ailleurs (/opt/grimoire) : les fonctions de lib.sh visent désormais cette copie
ROOT_DIR=$CIBLE
DEPLOY_DIR=$CIBLE/deploy
ENV_FILE=$DEPLOY_DIR/.env
COMPOSE_FILE=$DEPLOY_DIR/docker-compose.yml
MODE=${GRIMOIRE_MODE:-}
detect_mode
SANTE=non VERSION='' CONTENU='' HTTPS=non
if wait_healthy 60; then SANTE=oui; fi
VERSION=$(app_version || true)
stats=$(run_app_node scripts/admin.mjs stats --json 2>/dev/null | tail -n 1 || true)
CONTENU=$(sed -n 's/.*"users":{"total":\([0-9]*\).*/comptes \1/p' <<<"$stats")
if curl -fsS --max-time 15 -o /dev/null "https://$DOMAINE/api/health" 2>/dev/null; then HTTPS=oui; fi
etape "4. contrôles"

# ---------------------------------------------------------------- 5. rapport
FIN=$(date +%s)
TOTAL=$((FIN - DEBUT))
{
  echo "Reprise du Grimoire de la Guilde sur un serveur neuf — $(date '+%Y-%m-%d %H:%M:%S %Z')"
  echo
  echo "Serveur          : $(hostname)"
  echo "Domaine          : $DOMAINE$([[ $ENV_MODE == --without-env ]] && echo " (exercice ; domaine de l'archive : ${ANCIEN_DOMAINE:-?})")"
  echo "Archive          : $ARCHIVE"
  echo "  empreinte      : sha256 $SHA"
  echo "  sauvegarde du  : $(manifeste date || echo '?') (type $(manifeste type || echo '?'), version $(manifeste version || echo '?'))"
  echo "Configuration    : $([[ $ENV_MODE == --with-env ]] && echo "celle de l'archive" || echo "neuve (rien ne part de ce serveur)")"
  echo "Système          : $( ((SANS_SYSTEME)) && echo 'déjà prêt (--sans-systeme)' || echo 'install.sh')"
  echo
  echo "Étapes :"
  printf '  %s\n' "${ETAPES[@]}"
  printf '  %-40s %4d s (%d min %02d s)%s\n' "TOTAL" "$TOTAL" $((TOTAL / 60)) $((TOTAL % 60)) "$( ((TOTAL <= 1800)) && echo ' — objectif de 30 min tenu' || echo ' — AU-DELÀ de 30 min')"
  echo
  echo "Contrôles :"
  echo "  application en bonne santé : $SANTE"
  echo "  version en service         : ${VERSION:-?}"
  echo "  contenu                    : ${CONTENU:-?}"
  echo "  HTTPS (https://$DOMAINE)   : $HTTPS$([[ $HTTPS == non ]] && echo ' (DNS pas encore vers ce serveur, ou certificat en cours)')"
  echo
  echo "Reste à faire (rien de cela n'est fait tout seul) :"
  [[ $HTTPS == oui ]] || echo "  - faire pointer le DNS de $DOMAINE vers ce serveur, puis vérifier https://$DOMAINE"
  echo "  - se connecter, ouvrir quelques notes et une image"
  echo "  - sauvegarde continue (si elle était allumée) : sudo $CIBLE/deploy/continu.sh --appliquer"
  echo "  - durcissement : sudo $CIBLE/deploy/durcir.sh --verifier (puis --appliquer si besoin)"
  echo "  - sur l'ordinateur : mettre « hote » à jour dans la configuration de scripts/serveur.mjs, puis node scripts/serveur.mjs copie"
  echo "  - prévenir les joueurs : ce qui a été écrit après la sauvegarde est perdu"
} >"$RAPPORT"
chmod 600 "$RAPPORT"
cat "$RAPPORT"
echo "@@REPRISE $TOTAL $RAPPORT"
[[ $SANTE == oui ]] || die "L'application ne répond pas après la reprise : voir le rapport $RAPPORT."
ok "Reprise terminée en $((TOTAL / 60)) min $((TOTAL % 60)) s. Rapport : $RAPPORT"
