#!/usr/bin/env bash
# Essai pseudonymisé rafraîchi chaque nuit (3.2, SV6) : à 4 h 45, les données de l'environnement d'essai sont remplacées
# par une copie PSEUDONYMISÉE de la dernière sauvegarde (même code, même image que l'essai en place). COUPÉ PAR DÉFAUT :
# rien ne tourne tant que l'administrateur ne l'a pas allumé (une mise à jour ne l'allume jamais).
#
# Utilisation (en root) :
#   sudo /opt/grimoire/deploy/essai-nuit.sh --verifier    allumé ou non, dernier passage ; ne modifie rien
#   sudo /opt/grimoire/deploy/essai-nuit.sh --appliquer   l'allume (/etc/cron.d/grimoire-essai-nuit) ; il faut un essai
#                                                         fait avec « node scripts/serveur.mjs essai … --pseudonymiser »
#   sudo /opt/grimoire/deploy/essai-nuit.sh --retirer     l'éteint (l'essai et ses données restent)
#   sudo /opt/grimoire/deploy/essai-nuit.sh --passage     un rafraîchissement tout de suite (ce que lance la tâche)
#   option : --quiet (n'affiche que les erreurs)
#
# Garanties : la base en service n'est jamais ouverte (copie d'une sauvegarde) ; la copie est pseudonymisée à part,
# dans l'image de l'essai, sans réseau, AVANT de remplacer les données de l'essai ; en cas d'échec, l'essai garde ses
# données d'avant ; le secret de la production n'est jamais copié ; refus si l'essai n'a pas été fait pseudonymisé.
set -euo pipefail
# shellcheck source-path=SCRIPTDIR source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

usage() { print_header "${BASH_SOURCE[0]}"; }

ACTION=''
while (($#)); do
  case $1 in
    --verifier) ACTION=verifier ;;
    --appliquer) ACTION=appliquer ;;
    --retirer) ACTION=retirer ;;
    --passage) ACTION=passage ;;
    --quiet) QUIET=1 ;;
    -h | --help) usage; exit 0 ;;
    *) die "Option inconnue : $1 (voir --help)" ;;
  esac
  shift
done
[[ -n $ACTION ]] || { usage; exit 2; }
need_root
[[ -f $ENV_FILE ]] || die "Fichier $ENV_FILE introuvable."

# (dossiers réglables seulement pour les tests : faux hôte)
E=${GRIMOIRE_ESSAI_DIR:-/var/lib/grimoire-essai}
K=${GRIMOIRE_PSEUDO_CLE:-/var/lib/grimoire-pseudonymes/cle}
LOCKS=${GRIMOIRE_LOCK_DIR:-/run/lock}
CRON_FILE="${GRIMOIRE_CRON_DIR:-/etc/cron.d}/grimoire-essai-nuit"
ETAT=$E/nuit.etat
IMAGE=grimoire-app:essai
CONTENEUR=grimoire-essai

essai_compose() { docker compose --project-name grimoire-essai --project-directory "$E" -f "$E/docker-compose.yml" --env-file "$ENV_FILE" "$@"; }
essai_pseudo() { [[ -f $E/essai.env && -f $E/docker-compose.yml ]] && grep -qx 'GRIMOIRE_ESSAI_PSEUDO=1' "$E/essai.env"; }
etat_get() { [[ -f $ETAT ]] || return 0; sed -n "s/^$1=//p" "$ETAT" | tail -n 1; }

verifier() {
  if [[ -f $CRON_FILE ]]; then echo "allume=1"; else echo "allume=0"; fi
  if essai_pseudo; then echo "essai_pseudo=1"; else echo "essai_pseudo=0"; fi
  echo "dernier=$(etat_get dernier)"
  echo "resultat=$(etat_get resultat)"
  echo "sauvegarde=$(etat_get sauvegarde)"
  if [[ -f $CRON_FILE ]]; then
    ok "Essai pseudonymisé rafraîchi chaque nuit à 4 h 45 (dernier passage : $(etat_get dernier) $(etat_get resultat))."
  else
    ok "Rafraîchissement de nuit de l'essai éteint (réglage par défaut). Pour l'allumer : sudo $DEPLOY_DIR/essai-nuit.sh --appliquer"
  fi
}

appliquer() {
  essai_pseudo || die "Il faut d'abord un essai pseudonymisé : node scripts/serveur.mjs essai <archive> --pseudonymiser (rien n'a été allumé)."
  [[ -s $K ]] || die "Clé de pseudonymisation absente ($K) : refais l'essai avec --pseudonymiser (rien n'a été allumé)."
  {
    echo "# Grimoire de la Guilde : essai pseudonymisé rafraîchi chaque nuit (deploy/essai-nuit.sh --appliquer ; --retirer pour l'éteindre)"
    echo "SHELL=/bin/bash"
    echo "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
    echo "45 4 * * * root $DEPLOY_DIR/essai-nuit.sh --passage --quiet >> /var/log/grimoire-essai-nuit.log 2>&1"
  } >"$CRON_FILE.tmp"
  chmod 644 "$CRON_FILE.tmp"
  mv -f -- "$CRON_FILE.tmp" "$CRON_FILE"
  ok "Essai pseudonymisé rafraîchi chaque nuit à 4 h 45 ($CRON_FILE). Pour l'éteindre : sudo $DEPLOY_DIR/essai-nuit.sh --retirer"
}

retirer() {
  rm -f -- "$CRON_FILE"
  ok "Rafraîchissement de nuit de l'essai éteint (l'essai et ses données restent ; node scripts/serveur.mjs essai --effacer les retire)."
}

passage() {
  exec 9>"$LOCKS/grimoire-essai.lock"
  flock -n 9 || die "Un essai est en cours de préparation : rien n'est rafraîchi."
  essai_pseudo || die "L'essai n'a pas été fait pseudonymisé (ou a été effacé) : rien n'est rafraîchi. sudo $DEPLOY_DIR/essai-nuit.sh --retirer éteint la tâche."
  [[ -s $K ]] || die "Clé de pseudonymisation absente ($K) : rien n'est rafraîchi."
  docker image inspect "$IMAGE" >/dev/null 2>&1 || die "Image de l'essai absente ($IMAGE) : rien n'est rafraîchi."
  local B S W res etat
  B=$(env_get BACKUP_DIR /var/backups/grimoire)
  S=$({ find "$B/quotidienne" "$B/hebdomadaire" "$B/manuelle" -maxdepth 1 -name 'grimoire-*.tar.gz' -printf '%T@ %p\n' 2>/dev/null || true; } | sort -n | tail -n 1 | cut -d' ' -f2-)
  [[ -n $S ]] || die "Aucune sauvegarde dans $B : rien n'est rafraîchi."
  W=$(mktemp -d /var/tmp/grimoire-essai-nuit.XXXXXX)
  # shellcheck disable=SC2064 # W est fixé ici
  trap "rm -rf -- '$W'" EXIT
  mkdir -p "$W/x" "$W/data/backups"
  tar --extract --gzip --file "$S" --directory "$W/x" --no-same-owner || die "Sauvegarde illisible : $S (l'essai garde ses données)."
  [[ -f $W/x/grimoire.db ]] || die "La sauvegarde ne contient pas grimoire.db : $S (l'essai garde ses données)."
  mv -- "$W/x/grimoire.db" "$W/data/grimoire.db"
  if [[ -d $W/x/uploads ]]; then mv -- "$W/x/uploads" "$W/data/uploads"; else mkdir -p "$W/data/uploads"; fi
  # le secret de l'essai (créé par l'essai lui-même) est gardé ; celui de la production n'est jamais copié
  if [[ -f $E/data/secret ]]; then cp -p -- "$E/data/secret" "$W/data/secret"; fi
  rm -rf -- "$W/x"
  info "Pseudonymisation de $(basename "$S")…"
  if ! res=$(docker run --rm --network none --user 0 --entrypoint node -v "$W/data:/data" -v "$K:/cle:ro" "$IMAGE" scripts/pseudonymiser.mjs --base /data/grimoire.db --cle /cle --fichiers /data/uploads); then
    printf 'dernier=%s\nresultat=echec\nsauvegarde=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(basename "$S")" >"$ETAT"
    die "La pseudonymisation a échoué : l'essai garde ses données d'avant."
  fi
  chown -R "$(env_get APP_UID 1000):$(env_get APP_GID 1000)" "$W/data"
  chmod 750 "$W/data"
  chmod 600 "$W/data/grimoire.db"
  # échange : l'essai est arrêté le temps de remplacer ses données, puis redémarré avec la date de la nouvelle copie
  essai_compose stop || true
  rm -rf -- "$E/data.ancien"
  if [[ -d $E/data ]]; then mv -- "$E/data" "$E/data.ancien"; fi
  mv -- "$W/data" "$E/data"
  sed -i -e "s/^GRIMOIRE_ESSAI_COPIE=.*/GRIMOIRE_ESSAI_COPIE=$(date -u -r "$S" +%Y-%m-%dT%H:%M:%SZ)/" \
    -e "s/^GRIMOIRE_ESSAI_SAUVEGARDE=.*/GRIMOIRE_ESSAI_SAUVEGARDE=$(basename "$S")/" "$E/essai.env"
  essai_compose up -d --force-recreate || die "L'essai n'a pas redémarré (ses anciennes données sont dans $E/data.ancien)."
  etat=''
  for _ in $(seq 1 "${GRIMOIRE_ESSAI_ATTENTE:-60}"); do
    etat=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$CONTENEUR" 2>/dev/null || true)
    [[ $etat == healthy ]] && break
    sleep 3
  done
  [[ $etat == healthy ]] || die "L'essai ne répond pas après le rafraîchissement (état : ${etat:-absent}) ; anciennes données : $E/data.ancien."
  rm -rf -- "$E/data.ancien"
  printf 'dernier=%s\nresultat=ok\nsauvegarde=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(basename "$S")" >"$ETAT"
  ok "Essai rafraîchi avec une copie pseudonymisée de $(basename "$S") : $res"
}

case $ACTION in
  verifier) verifier ;;
  appliquer) appliquer ;;
  retirer) retirer ;;
  passage) passage ;;
esac
