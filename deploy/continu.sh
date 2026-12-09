#!/usr/bin/env bash
# Sauvegarde continue de la base (3.2, SV2) : chaque minute, les transactions validées du journal de SQLite (WAL) sont
# rangées hors des données, dans CONTINU_DIR (par défaut $BACKUP_DIR/continu), pour restaurer à la minute près :
#   sudo /opt/grimoire/deploy/restore.sh --a "2026-12-09 14:32"
# COUPÉE PAR DÉFAUT : rien ne tourne tant que l'administrateur ne l'a pas allumée (une mise à jour ne l'allume jamais).
#
# Utilisation (en root) :
#   sudo /opt/grimoire/deploy/continu.sh --verifier    état (allumée ou non, dernier relevé, période couverte) ; ne modifie rien
#   sudo /opt/grimoire/deploy/continu.sh --appliquer   l'allume : première copie de la base, puis un relevé par minute
#                                                      (/etc/cron.d/grimoire-continu)
#   sudo /opt/grimoire/deploy/continu.sh --retirer     l'éteint (tâche retirée) ; le journal déjà fait est gardé
#        --retirer --effacer                           l'éteint et efface aussi le journal
#   sudo /opt/grimoire/deploy/continu.sh --passage     un relevé (ce que lance la tâche chaque minute)
#   option : --quiet (n'affiche que les erreurs)
#
# Rangement : CONTINU_DIR/AAAAMMJJ-HHMMSS/ (heure UTC du départ de la chaîne) contient base.db.gz (copie cohérente de la
# base) et seg-AAAAMMJJ-HHMMSS.gdgw (un par minute avec des écritures). Une nouvelle chaîne commence chaque jour, et
# chaque fois que SQLite recommence son journal. Les chaînes de plus de CONTINU_JOURS jours (3 par défaut) sont retirées.
# La copie quotidienne vers l'ordinateur de l'administrateur (node scripts/serveur.mjs copie) emporte aussi ce journal.
set -euo pipefail
# shellcheck source-path=SCRIPTDIR source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

usage() { print_header "${BASH_SOURCE[0]}"; }

ACTION='' EFFACER=0
while (($#)); do
  case $1 in
    --verifier) ACTION=verifier ;;
    --appliquer) ACTION=appliquer ;;
    --retirer) ACTION=retirer ;;
    --effacer) EFFACER=1 ;;
    --passage) ACTION=passage ;;
    --quiet) QUIET=1 ;;
    -h | --help) usage; exit 0 ;;
    *) die "Option inconnue : $1 (voir --help)" ;;
  esac
  shift
done
[[ -n $ACTION ]] || { usage; exit 2; }

need_root
detect_mode
[[ -f $ENV_FILE ]] || die "Fichier $ENV_FILE introuvable."

CRON_FILE="${GRIMOIRE_CRON_DIR:-/etc/cron.d}/grimoire-continu"
BACKUP_DIR=$(env_get BACKUP_DIR /var/backups/grimoire)
CONT=$(env_get CONTINU_DIR "$BACKUP_DIR/continu")
JOURS=$(env_get CONTINU_JOURS 3)
[[ $JOURS =~ ^[0-9]+$ ]] && ((JOURS >= 1)) || JOURS=3
DATA=$(data_dir)
ETAT=$CONT/etat
# verrous (réglable seulement pour les tests) : celui du relevé, et celui de restore.sh (relevé suspendu pendant ce temps)
LOCKS=${GRIMOIRE_LOCK_DIR:-/run/lock}

etat_get() { [[ -f $ETAT ]] || return 0; sed -n "s/^$1=//p" "$ETAT" | tail -n 1; }
etat_ecrire() { # chaine sel fin mtime
  printf 'chaine=%s\nsel=%s\nfin=%s\nmtime=%s\ndernier=%s\n' "$1" "$2" "$3" "$4" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >"$ETAT.tmp" && mv -f "$ETAT.tmp" "$ETAT"
}
json_champ() { sed -n "s/.*\"$1\":\([^,}]*\).*/\1/p" <<<"$2" | head -n 1 | tr -d '"'; }
json_sel() { sed -n 's/.*"sel":\[\([0-9]*\),\([0-9]*\)\].*/\1:\2/p' <<<"$1" | head -n 1; }

# l'application tourne-t-elle ? (sinon le relevé attend : run_app_node démarrerait un conteneur à part)
appli_en_marche() {
  if [[ $MODE == docker ]]; then [[ $(service_vivant) == relais ]] || app_running; else systemctl is-active --quiet grimoire.service; fi
}

nouvelle_base() {
  local json fichier hote ch sel
  json=$(run_app_node scripts/continu.mjs base | tail -n 1) || die "Copie de départ du journal continu impossible : ${json:-voir ci-dessus}"
  fichier=$(json_champ file "$json")
  [[ -n $fichier ]] || die "Réponse inattendue de scripts/continu.mjs base : $json"
  hote="$DATA/backups/$(basename "$fichier")"
  [[ -f $hote ]] || die "Copie introuvable sur le serveur : $hote"
  ch=$(date -u +%Y%m%d-%H%M%S)
  # deux chaînes dans la même seconde (rupture juste après un départ) : jamais dans le même dossier
  while [[ -e $CONT/$ch ]]; do sleep 1; ch=$(date -u +%Y%m%d-%H%M%S); done
  mkdir -p "$CONT/$ch"
  gzip -c -- "$hote" >"$CONT/$ch/base.db.gz.part" && mv -f -- "$CONT/$ch/base.db.gz.part" "$CONT/$ch/base.db.gz"
  rm -f -- "$hote"
  sel=$(json_sel "$json")
  etat_ecrire "$ch" "$sel" "$(json_champ fin "$json")" "$(json_champ mtime "$json")"
  info "Nouvelle chaîne du journal continu : $CONT/$ch (copie de départ $(du -h "$CONT/$ch/base.db.gz" | cut -f1))"
}

passage() {
  exec 8>"$LOCKS/grimoire-continu.lock"
  flock -n 8 || return 0 # relevé précédent encore en cours
  # pendant une restauration ou une mise à jour par redémarrage, on attend la minute suivante
  if [[ -e $LOCKS/grimoire-restore.lock ]] && ! flock -n "$LOCKS/grimoire-restore.lock" true 2>/dev/null; then return 0; fi
  appli_en_marche || return 0
  mkdir -p "$CONT"
  chmod 700 "$CONT"
  local ch sel fin mtime debut tmp rc meta n json seg i
  ch=$(etat_get chaine)
  sel=$(etat_get sel)
  fin=$(etat_get fin)
  mtime=$(etat_get mtime)
  # une chaîne par jour au plus : la restauration ne rejoue jamais plus d'une journée
  debut=$(date -u -d "$(sed -E 's/^(....)(..)(..)-(..)(..)(..)$/\1-\2-\3 \4:\5:\6/' <<<"${ch:-x}")" +%s 2>/dev/null || echo 0)
  if [[ -z $ch || ! -d $CONT/$ch ]] || (($(date -u +%s) - debut > 86400)); then
    nouvelle_base
  else
    if [[ $sel =~ ^[0-9]+:[0-9]+$ ]]; then json="{\"chaine\":\"$ch\",\"sel\":[${sel%%:*},${sel##*:}],\"fin\":${fin:-0},\"mtime\":${mtime:-0}}"; else json="{\"chaine\":\"$ch\",\"sel\":null,\"fin\":0,\"mtime\":${mtime:-0}}"; fi
    tmp=$(mktemp "$CONT/.releve-XXXXXX")
    rc=0
    run_app_node scripts/continu.mjs trames --etat "$json" >"$tmp" || rc=$?
    if ((rc == 3)); then
      rm -f -- "$tmp"
      nouvelle_base
    elif ((rc != 0)); then
      rm -f -- "$tmp"
      die "Relevé du journal impossible (code $rc)."
    else
      meta=$(sed -n 2p "$tmp")
      n=$(json_champ n "$meta")
      [[ $n =~ ^[0-9]+$ ]] || { rm -f -- "$tmp"; die "Relevé illisible : $(head -c 200 "$tmp")"; }
      if ((n > 0)); then
        chmod 600 "$tmp"
        seg="$CONT/$ch/seg-$(date -u +%Y%m%d-%H%M%S)"
        i=0
        while [[ -e $seg$([[ $i == 0 ]] || echo "-$i").gdgw ]]; do i=$((i + 1)); done # deux relevés dans la même seconde
        mv -f -- "$tmp" "$seg$([[ $i == 0 ]] || echo "-$i").gdgw"
      else
        rm -f -- "$tmp"
      fi
      etat_ecrire "$ch" "$(json_sel "$meta")" "$(json_champ fin "$meta")" "$(json_champ mtime "$meta")"
    fi
  fi
  # rangement : chaînes terminées depuis plus de CONTINU_JOURS jours
  find "$CONT" -mindepth 1 -maxdepth 1 -type d -regextype posix-extended -regex '.*/[0-9]{8}-[0-9]{6}' ! -name "$(etat_get chaine)" -mtime +"$((JOURS - 1))" -exec rm -rf -- {} + 2>/dev/null || true
}

verifier() {
  local ch der nb
  echo "@@CONTINU"
  echo "actif=$([[ -f $CRON_FILE ]] && echo 1 || echo 0)"
  echo "dossier=$CONT"
  echo "jours=$JOURS"
  ch=$(etat_get chaine)
  der=$(etat_get dernier)
  echo "chaine=$ch"
  echo "dernier=$der"
  local seg=0 taille=0 debut=''
  nb=0
  if [[ -d $CONT ]]; then
    nb=$(find "$CONT" -mindepth 1 -maxdepth 1 -type d -regextype posix-extended -regex '.*/[0-9]{8}-[0-9]{6}' | wc -l)
    seg=$(find "$CONT" -mindepth 2 -maxdepth 2 -name 'seg-*.gdgw' | wc -l)
    taille=$(du -sb "$CONT" | cut -f1)
    debut=$(find "$CONT" -mindepth 1 -maxdepth 1 -type d -regextype posix-extended -regex '.*/[0-9]{8}-[0-9]{6}' -printf '%f\n' | sort | head -n 1)
  fi
  echo "chaines=$nb"
  echo "segments=$seg"
  echo "taille=$taille"
  echo "debut=$debut"
  if [[ -f $CRON_FILE ]]; then
    ok "Sauvegarde continue ALLUMÉE : un relevé par minute dans $CONT ($nb chaîne(s), dernier relevé : ${der:-aucun})."
    printf '%s\n' "Restaurer à une minute précise : sudo $DEPLOY_DIR/restore.sh --a \"AAAA-MM-JJ HH:MM\" (--check pour essayer sans rien changer)."
  else
    ok "Sauvegarde continue éteinte (réglage par défaut). Pour l'allumer : sudo $DEPLOY_DIR/continu.sh --appliquer"
  fi
}

appliquer() {
  appli_en_marche || die "L'application ne tourne pas : démarre-la d'abord."
  mkdir -p "$CONT"
  chmod 700 "$CONT"
  info "Première copie de la base pour le journal continu…"
  exec 8>"$LOCKS/grimoire-continu.lock"
  flock 8
  nouvelle_base
  exec 8>&-
  {
    echo "# Grimoire de la Guilde : sauvegarde continue (deploy/continu.sh --appliquer ; --retirer pour l'éteindre)"
    echo "SHELL=/bin/bash"
    echo "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
    echo "* * * * * root $DEPLOY_DIR/continu.sh --passage --quiet >> /var/log/grimoire-continu.log 2>&1"
  } >"$CRON_FILE.tmp"
  chmod 644 "$CRON_FILE.tmp"
  mv -f -- "$CRON_FILE.tmp" "$CRON_FILE"
  if [[ -d /etc/logrotate.d && -z ${GRIMOIRE_CRON_DIR:-} ]]; then
    printf '/var/log/grimoire-continu.log {\n\tweekly\n\trotate 4\n\tcompress\n\tmissingok\n\tnotifempty\n}\n' >/etc/logrotate.d/grimoire-continu
  fi
  ok "Sauvegarde continue allumée : un relevé par minute ($CRON_FILE), journal dans $CONT (gardé $JOURS jours)."
  printf '%s\n' "Restaurer à une minute précise : sudo $DEPLOY_DIR/restore.sh --a \"AAAA-MM-JJ HH:MM\". Pour l'éteindre : sudo $DEPLOY_DIR/continu.sh --retirer"
}

retirer() {
  rm -f -- "$CRON_FILE" /etc/logrotate.d/grimoire-continu 2>/dev/null || true
  if ((EFFACER)); then
    exec 8>"$LOCKS/grimoire-continu.lock"
    flock 8
    rm -rf -- "$CONT"
    ok "Sauvegarde continue éteinte et journal effacé ($CONT)."
  else
    ok "Sauvegarde continue éteinte. Le journal déjà fait reste dans $CONT (--retirer --effacer pour l'effacer)."
  fi
}

case $ACTION in
  verifier) verifier ;;
  appliquer) appliquer ;;
  retirer) retirer ;;
  passage) passage ;;
esac
