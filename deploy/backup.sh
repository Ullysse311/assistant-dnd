#!/usr/bin/env bash
# Sauvegarde complète de Grimoire de la Guilde :
#   - copie cohérente de la base SQLite à chaud (scripts/backup.mjs, API backup de SQLite, intégrité vérifiée),
#   - fichiers envoyés (uploads/), secret du serveur (secret) et configuration (.env),
# dans une archive .tar.gz, avec rotation et copie hors serveur facultative (rclone).
#
# Utilisation (en root) :
#   sudo /opt/grimoire/deploy/backup.sh               sauvegarde quotidienne (garde 7 quotidiennes + 4 hebdomadaires)
#   sudo /opt/grimoire/deploy/backup.sh --manual      sauvegarde manuelle (rangée à part, 10 dernières)
#   options : --no-offsite (pas d'envoi rclone)   --quiet (n'affiche que les erreurs)
#
# Archives : $BACKUP_DIR/{quotidienne,hebdomadaire,manuelle}/grimoire-AAAAMMJJ-HHMMSS.tar.gz
# (BACKUP_DIR=/var/backups/grimoire par défaut, réglable dans deploy/.env).
#
# Planification (install.sh l'installe dans /etc/cron.d/grimoire) :
#   30 3 * * * root /opt/grimoire/deploy/backup.sh --quiet >> /var/log/grimoire-backup.log 2>&1
set -euo pipefail
# shellcheck source-path=SCRIPTDIR source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

usage() { print_header "${BASH_SOURCE[0]}"; }

TYPE=quotidienne
OFFSITE=1
while (($#)); do
  case $1 in
    --manual) TYPE=manuelle ;;
    --no-offsite) OFFSITE=0 ;;
    --quiet) QUIET=1 ;;
    -h | --help) usage; exit 0 ;;
    *) die "Option inconnue : $1 (voir --help)" ;;
  esac
  shift
done

need_root
detect_mode
[[ -f $ENV_FILE ]] || die "Fichier $ENV_FILE introuvable."
take_lock backup

BACKUP_DIR=$(env_get BACKUP_DIR /var/backups/grimoire)
KEEP_DAILY=$(env_get KEEP_DAILY 7)
KEEP_WEEKLY=$(env_get KEEP_WEEKLY 4)
KEEP_MANUAL=$(env_get KEEP_MANUAL 10)
REMOTE=$(env_get RCLONE_REMOTE)
PING_URL=$(env_get HEALTHCHECK_PING_URL)
DATA=$(data_dir)
[[ -d $DATA ]] || die "Dossier de données $DATA introuvable : l'application a-t-elle démarré au moins une fois ?"

ping_hc() {
  [[ -n $PING_URL ]] || return 0
  curl -fsS --max-time 10 --retry 3 -o /dev/null "${PING_URL}$1" 2>/dev/null || true
}

STAGE='' PART='' DB_COPY=''
# shellcheck disable=SC2329 # appelée par trap
cleanup() {
  local rc=$?
  if [[ -n $STAGE && -d $STAGE ]]; then rm -rf -- "$STAGE"; fi
  if [[ -n $PART && -f $PART ]]; then rm -f -- "$PART"; fi
  if [[ -n $DB_COPY && -f $DB_COPY ]]; then rm -f -- "$DB_COPY"; fi
  if ((rc == 2)); then
    ping_hc /fail
    printf '%s\n' "$(date '+%F %T') sauvegarde locale OK, mais copie hors serveur ÉCHOUÉE" >&2
  elif ((rc != 0)); then
    ping_hc /fail
    printf '%s\n' "$(date '+%F %T') sauvegarde ÉCHOUÉE (code $rc)" >&2
  fi
  return "$rc"
}
trap cleanup EXIT

ping_hc /start
umask 077
mkdir -p "$BACKUP_DIR"/{quotidienne,hebdomadaire,manuelle}
chmod 700 "$BACKUP_DIR"

# ---------------------------------------------------------------- place disponible (au moins 2 fois les données)
need=$(du -sb --exclude=backups "$DATA" | cut -f1)
avail=$(df -PB1 "$BACKUP_DIR" | awk 'NR == 2 { print $4 }')
((avail > need * 2)) || die "Place insuffisante dans $BACKUP_DIR : $((avail / 1048576)) Mo libres pour $((need / 1048576)) Mo de données. Libère de la place (docker system prune, anciennes archives)."

# ---------------------------------------------------------------- 1. copie cohérente de la base
info "Copie cohérente de la base de données…"
if ! json=$(run_app_node scripts/backup.mjs); then
  die "La copie de la base a échoué : ${json:-voir les messages ci-dessus}"
fi
json=$(printf '%s\n' "$json" | tail -n 1)
file=$(printf '%s' "$json" | sed -n 's/.*"file":"\([^"]*\)".*/\1/p')
[[ -n $file ]] || die "Réponse inattendue de scripts/backup.mjs : $json"
DB_COPY="$DATA/backups/$(basename "$file")"
[[ -f $DB_COPY ]] || die "Copie introuvable sur le serveur : $DB_COPY"
ok "Base copiée et vérifiée (integrity_check = ok)."

# ---------------------------------------------------------------- 2. archive
ts=$(date +%Y%m%d-%H%M%S)
STAGE=$(mktemp -d "$BACKUP_DIR/.preparation-XXXXXX")
mv -- "$DB_COPY" "$STAGE/grimoire.db"
DB_COPY=''
cp -- "$ENV_FILE" "$STAGE/.env"
version=$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' "$ROOT_DIR/package.json" | head -n 1)
commit=$(git -c safe.directory="$ROOT_DIR" -C "$ROOT_DIR" rev-parse --short HEAD 2>/dev/null || printf -- '-')
{
  printf 'Grimoire de la Guilde : sauvegarde\n'
  printf 'date=%s\n' "$(date -Iseconds)"
  printf 'type=%s\n' "$TYPE"
  printf 'serveur=%s\n' "$(hostname)"
  printf 'mode=%s\n' "$MODE"
  printf 'version=%s\n' "$version"
  printf 'commit=%s\n' "$commit"
  printf 'domaine=%s\n' "$(env_get DOMAIN)"
  printf 'copie=%s\n' "$json"
} >"$STAGE/MANIFEST.txt"

members=(-C "$STAGE" MANIFEST.txt grimoire.db .env)
[[ -d $DATA/uploads ]] && members+=(-C "$DATA" uploads)
[[ -f $DATA/secret ]] && members+=(-C "$DATA" secret)
# clés de notification créées par l'appli (sans elles, tous les abonnements push seraient à refaire après restauration)
[[ -f $DATA/vapid.json ]] && members+=(-C "$DATA" vapid.json)
[[ -f $DATA/secret ]] || [[ -n $(env_get SECRET) ]] || warn "Aucun fichier secret ni SECRET dans .env : les clés API enregistrées ne pourront pas être relues après restauration."

archive="$BACKUP_DIR/$TYPE/grimoire-$ts.tar.gz"
PART="$archive.part"
info "Création de l'archive…"
rc=0
tar --create --gzip --file "$PART" --warning=no-file-changed "${members[@]}" || rc=$?
# code 1 : un fichier envoyé a changé pendant la lecture (archive tout de même utilisable)
((rc <= 1)) || die "tar a échoué (code $rc)."
# (grep sans -q : il lit toute la liste, sinon tar recevrait SIGPIPE et pipefail ferait échouer le test)
tar --list --gzip --file "$PART" | grep -x 'grimoire.db' >/dev/null || die "Archive incomplète (grimoire.db absent)."
chmod 600 "$PART"
mv -- "$PART" "$archive"
PART=''
rm -rf -- "$STAGE"
STAGE=''
ok "Archive : $archive ($(du -h "$archive" | cut -f1))"

# ---------------------------------------------------------------- 3. hebdomadaire (une par semaine, lien physique)
weekly=''
if [[ $TYPE == quotidienne ]] && [[ -z $(find "$BACKUP_DIR/hebdomadaire" -maxdepth 1 -name 'grimoire-*.tar.gz' -mtime -6 -print -quit) ]]; then
  weekly="$BACKUP_DIR/hebdomadaire/$(basename "$archive")"
  ln -- "$archive" "$weekly" 2>/dev/null || cp -p -- "$archive" "$weekly"
  ok "Copie hebdomadaire : $weekly"
fi

# ---------------------------------------------------------------- 4. rotation
rotate() {
  local dir=$1 keep=$2
  find "$dir" -maxdepth 1 -type f -name 'grimoire-*.tar.gz' | sort -r | tail -n +"$((keep + 1))" |
    while IFS= read -r old; do rm -f -- "$old"; done
}
rotate "$BACKUP_DIR/quotidienne" "$KEEP_DAILY"
rotate "$BACKUP_DIR/hebdomadaire" "$KEEP_WEEKLY"
rotate "$BACKUP_DIR/manuelle" "$KEEP_MANUAL"

# ---------------------------------------------------------------- 5. copie hors serveur (facultative)
offsite_failed=0
if ((OFFSITE)) && [[ -n $REMOTE ]]; then
  if ! command -v rclone >/dev/null 2>&1; then
    warn "RCLONE_REMOTE est défini mais rclone n'est pas installé (apt install rclone) : pas de copie hors serveur."
    offsite_failed=1
  else
    info "Envoi vers $REMOTE…"
    if rclone copy --quiet "$archive" "$REMOTE/$TYPE/" &&
      { [[ -z $weekly ]] || rclone copy --quiet "$weekly" "$REMOTE/hebdomadaire/"; }; then
      # même durée de conservation qu'ici (en jours)
      rclone delete --quiet --min-age "$((KEEP_DAILY + 1))d" "$REMOTE/quotidienne" 2>/dev/null || true
      rclone delete --quiet --min-age "$((KEEP_WEEKLY * 7 + 1))d" "$REMOTE/hebdomadaire" 2>/dev/null || true
      ok "Copie hors serveur faite."
    else
      warn "L'envoi vers $REMOTE a échoué (l'archive locale est bonne). Teste : rclone lsd ${REMOTE%%:*}:"
      offsite_failed=1
    fi
  fi
fi

# ---------------------------------------------------------------- 6. repère pour « admin.sh doctor » et « stats »
# (lisible depuis l'application, qui ne voit pas $BACKUP_DIR quand elle tourne dans Docker)
offsite_json=null
if ((OFFSITE)) && [[ -n $REMOTE ]]; then
  if ((offsite_failed)); then offsite_json=false; else offsite_json=true; fi
fi
# écrit par l'application elle-même (run_app_node), jamais par root dans un dossier qui lui appartient
mark=$(printf '{"date":"%s","type":"%s","archive":"%s","bytes":%s,"offsite":%s}' \
  "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$TYPE" "$archive" "$(stat -c %s "$archive")" "$offsite_json")
if ! run_app_node scripts/backup.mjs --mark "$mark" >/dev/null; then
  warn "Impossible d'écrire le repère de la dernière sauvegarde (sans gravité)."
fi

if ((offsite_failed)); then
  exit 2
fi
ping_hc ''
if [[ $QUIET == 1 ]]; then
  printf '%s\n' "$(date '+%F %T') sauvegarde OK : $archive"
else
  printf '%s\n' "Sauvegarde terminée : $archive"
fi
exit 0
