#!/usr/bin/env bash
# Restauration guidée d'une sauvegarde de Grimoire de la Guilde (archive produite par backup.sh).
#
# Utilisation (en root) :
#   sudo /opt/grimoire/deploy/restore.sh                       liste les archives et demande laquelle restaurer
#   sudo /opt/grimoire/deploy/restore.sh /chemin/archive.tar.gz
#   options :
#     --latest       prend l'archive la plus récente (toutes catégories confondues)
#     --check        vérifie seulement l'archive (intégrité de la base, contenu) sans rien modifier :
#                    c'est le « test de restauration » à faire régulièrement (ex. : restore.sh --check --latest)
#     --with-env     remplace aussi deploy/.env par celui de l'archive (nouveau serveur)
#     --without-env  garde le deploy/.env actuel (sans poser la question)
#     --yes          ne demande pas de confirmation (à utiliser avec précaution)
#
# Déroulement : vérification de l'archive, arrêt de l'application, mise de côté des données actuelles
# dans $BACKUP_DIR/avant-restauration-AAAAMMJJ-HHMMSS/, remise en place, redémarrage et contrôle de santé.
# En cas d'échec du redémarrage, l'ancien état est remis automatiquement.
set -euo pipefail
# shellcheck source-path=SCRIPTDIR source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

usage() { print_header "${BASH_SOURCE[0]}"; }

ARCHIVE='' CHECK_ONLY=0 WITH_ENV='' ASSUME_YES=0 LATEST=0
while (($#)); do
  case $1 in
    --check) CHECK_ONLY=1 ;;
    --latest) LATEST=1 ;;
    --with-env) WITH_ENV=1 ;;
    --without-env) WITH_ENV=0 ;;
    --yes | -y) ASSUME_YES=1 ;;
    -h | --help) usage; exit 0 ;;
    -*) die "Option inconnue : $1 (voir --help)" ;;
    *) ARCHIVE=$1 ;;
  esac
  shift
done
export ASSUME_YES

need_root
detect_mode
take_lock restore
BACKUP_DIR=$(env_get BACKUP_DIR /var/backups/grimoire)
DATA=$(data_dir)
OWNER=$(data_owner)

# ---------------------------------------------------------------- choix de l'archive
if [[ -z $ARCHIVE ]]; then
  mapfile -t list < <(find "$BACKUP_DIR" -mindepth 2 -maxdepth 2 -type f -name 'grimoire-*.tar.gz' -printf '%T@ %p\n' 2>/dev/null | sort -rn | cut -d' ' -f2-)
  ((${#list[@]})) || die "Aucune archive dans $BACKUP_DIR. Indique le chemin d'une archive : restore.sh /chemin/grimoire-….tar.gz"
fi
if [[ -z $ARCHIVE ]] && ((LATEST)); then
  ARCHIVE=${list[0]}
fi
if [[ -z $ARCHIVE ]]; then
  printf '%s\n' "Archives disponibles (la plus récente en premier) :"
  for i in "${!list[@]}"; do
    f=${list[$i]}
    printf '  %2d) %-13s %s  (%s)\n' "$((i + 1))" "$(basename "$(dirname "$f")")" "$(basename "$f")" "$(du -h "$f" | cut -f1)"
    ((i < 19)) || break
  done
  [[ $ASSUME_YES == 0 ]] || die "Avec --yes, indique l'archive à restaurer."
  choice=''
  ask choice "Numéro de l'archive à restaurer" 1
  if ! [[ $choice =~ ^[0-9]+$ ]] || ((choice < 1 || choice > ${#list[@]})); then die "Choix invalide."; fi
  ARCHIVE=${list[$((choice - 1))]}
fi
[[ -f $ARCHIVE ]] || die "Archive introuvable : $ARCHIVE"
ARCHIVE=$(readlink -f "$ARCHIVE")

# ---------------------------------------------------------------- extraction et vérification
WORK=$(mktemp -d /var/tmp/grimoire-restauration.XXXXXX)
# shellcheck disable=SC2329 # appelée par trap
cleanup() {
  if [[ -n ${WORK:-} && -d $WORK ]]; then rm -rf -- "$WORK"; fi
  return 0
}
trap cleanup EXIT

info "Lecture de $ARCHIVE…"
tar --extract --gzip --file "$ARCHIVE" --directory "$WORK" --no-same-owner || die "Archive illisible ou abîmée."
[[ -f $WORK/grimoire.db ]] || die "Cette archive ne contient pas grimoire.db : ce n'est pas une sauvegarde du Grimoire."
chown -R "$OWNER" "$WORK"
chmod 700 "$WORK"
[[ -f $WORK/MANIFEST.txt ]] && sed -n 's/^\(date\|type\|serveur\|version\|commit\|domaine\)=/  \1 : /p' "$WORK/MANIFEST.txt"

info "Vérification de la base contenue dans l'archive…"
if [[ $MODE == docker ]]; then
  check=$(compose run --rm --no-deps -T -v "$WORK:/restauration" app node scripts/backup.mjs --verify /restauration/grimoire.db) ||
    die "La base de l'archive est abîmée : $check"
else
  check=$(as_user grimoire node "$ROOT_DIR/scripts/backup.mjs" --verify "$WORK/grimoire.db") ||
    die "La base de l'archive est abîmée : $check"
fi
check=$(printf '%s\n' "$check" | tail -n 1)
counts=$(printf '%s' "$check" | sed -n 's/.*"counts":{\([^}]*\)}.*/\1/p' | tr -d '"' | sed 's/,/, /g; s/:/ : /g')
ok "Base intègre (integrity_check = ok). Contenu : ${counts:-?}"
nb_uploads=0
[[ -d $WORK/uploads ]] && nb_uploads=$(find "$WORK/uploads" -type f | wc -l)
ok "Fichiers envoyés dans l'archive : $nb_uploads ; secret : $([[ -f $WORK/secret ]] && echo présent || echo absent) ; clés push : $([[ -f $WORK/vapid.json ]] && echo présentes || echo 'dans .env ou absentes') ; .env : $([[ -f $WORK/.env ]] && echo présent || echo absent)"

if ((CHECK_ONLY)); then
  ok "Test de restauration réussi : cette archive est utilisable. Rien n'a été modifié."
  exit 0
fi

# ---------------------------------------------------------------- confirmation
warn "La restauration REMPLACE les données actuelles par celles de l'archive (tout ce qui a été écrit depuis sera perdu ;"
warn "les données actuelles sont mises de côté, pas effacées)."
if [[ $ASSUME_YES == 0 ]]; then
  confirm=''
  ask confirm "Tape RESTAURER pour continuer"
  [[ $confirm == RESTAURER ]] || die "Restauration annulée."
fi

restore_env=0
if [[ -f $WORK/.env ]]; then
  if [[ -z $WITH_ENV ]]; then
    if [[ ! -f $ENV_FILE ]]; then
      restore_env=1
    elif ! cmp -s "$WORK/.env" "$ENV_FILE"; then
      ask_yes_no "Remplacer aussi deploy/.env par celui de l'archive (utile sur un nouveau serveur) ?" n && restore_env=1
    fi
  else
    restore_env=$WITH_ENV
  fi
fi
[[ -f $WORK/secret ]] || [[ -n $(env_get SECRET) ]] || warn "Ni secret dans l'archive ni SECRET dans .env : les clés API enregistrées seront à ressaisir."

# ---------------------------------------------------------------- arrêt, mise de côté, remise en place
ts=$(date +%Y%m%d-%H%M%S)
ASIDE="$BACKUP_DIR/avant-restauration-$ts"
mkdir -p "$ASIDE"
chmod 700 "$BACKUP_DIR" "$ASIDE"

stop_app() {
  if [[ $MODE == docker ]]; then compose stop app >/dev/null; else systemctl stop grimoire.service; fi
}
start_app() {
  if [[ $MODE == docker ]]; then compose up -d --no-build --force-recreate app >/dev/null && compose up -d --no-build >/dev/null; else systemctl start grimoire.service; fi
}

# 2.13 : une bascule sans coupure en cours (update.sh) est d'abord abandonnée, sinon la nouvelle version (conteneur
# relais) continuerait d'écrire dans la base pendant la restauration
bascule_interrompre
info "Arrêt de l'application…"
stop_app
[[ -d $DATA ]] && mv -- "$DATA" "$ASIDE/data"
mkdir -p "$DATA/uploads" "$DATA/backups"
mv -- "$WORK/grimoire.db" "$DATA/grimoire.db"
if [[ -d $WORK/uploads ]]; then
  rmdir -- "$DATA/uploads"
  mv -- "$WORK/uploads" "$DATA/uploads"
fi
[[ -f $WORK/secret ]] && mv -- "$WORK/secret" "$DATA/secret"
[[ -f $WORK/vapid.json ]] && mv -- "$WORK/vapid.json" "$DATA/vapid.json"
chown -R "$OWNER" "$DATA"
chmod 750 "$DATA"
chmod 600 "$DATA/grimoire.db"
[[ -f $DATA/secret ]] && chmod 600 "$DATA/secret"
[[ -f $DATA/vapid.json ]] && chmod 600 "$DATA/vapid.json"
if ((restore_env)); then
  [[ -f $ENV_FILE ]] && cp -p -- "$ENV_FILE" "$ASIDE/.env"
  if [[ -f $ENV_FILE ]]; then cat -- "$WORK/.env" >"$ENV_FILE"; else install -m 600 -- "$WORK/.env" "$ENV_FILE"; fi
  ok "deploy/.env remplacé (l'ancien est dans $ASIDE/.env)."
  if [[ $MODE == docker ]]; then
    want="$(env_get APP_UID 1000):$(env_get APP_GID 1000)"
    if [[ $want != "$OWNER" ]]; then
      chown -R "$want" "$DATA"
      OWNER=$want
    fi
  fi
fi

info "Redémarrage…"
start_app
if wait_healthy 120; then
  ok "Restauration terminée : l'application répond."
  [[ $MODE == docker ]] && check_public || true
  printf '%s\n' "Les anciennes données sont conservées dans $ASIDE"
  printf '%s\n' "Quand tout est vérifié, tu peux les supprimer : sudo rm -rf $ASIDE"
  exit 0
fi

# ---------------------------------------------------------------- échec : retour à l'état précédent
warn "L'application ne démarre pas avec les données restaurées. Retour à l'état précédent…"
if [[ $MODE == docker ]]; then compose logs --tail 40 app >&2 || true; else journalctl -u grimoire -n 40 --no-pager >&2 || true; fi
stop_app
mv -- "$DATA" "$ASIDE/data-restauration-en-echec"
[[ -d $ASIDE/data ]] && mv -- "$ASIDE/data" "$DATA"
[[ -f $ASIDE/.env ]] && cat -- "$ASIDE/.env" >"$ENV_FILE"
start_app
if wait_healthy 120; then
  die "Restauration annulée : l'ancien état est de retour. Données de l'archive laissées dans $ASIDE/data-restauration-en-echec."
fi
die "Ni l'archive ni l'ancien état ne démarrent. Consulte les journaux (docs/GUIDE_DEPLOIEMENT.md, Dépannage). Fichiers : $ASIDE"
