#!/usr/bin/env bash
# Partie « serveur » de scripts/serveur.mjs : envoyée par SSH sur l'entrée standard et lancée en root
# (sudo -n bash -s -- MODE RACINE [ARGUMENTS]). Ne pas lancer à la main ; aucun secret n'est affiché.
#   etat        RACINE                     état du Grimoire, des sauvegardes et du système (clé=valeur)
#   lancer      RACINE ARCHIVE HORODATAGE  deploy/update.sh --archive ARCHIVE --yes en tâche détachée, puis suivre
#   suivre      RACINE                     réaffiche le journal de la dernière mise à jour jusqu'à sa fin
#   sauvegarde  RACINE derniere|nouvelle|CHEMIN   taille, empreinte SHA-256 et chemin d'une archive de sauvegarde
#   lire        RACINE CHEMIN              contenu brut d'une archive de sauvegarde (rien d'autre n'est lisible)
#   copie-faite RACINE JSON                note la copie rapatriée sur l'ordinateur (repère lu par le bilan de santé)
#   essai-tache RACINE SCRIPT SHA256 HORODATAGE   environnement d'essai (2.7) : script écrit par serveur.mjs (essai ou
#                                          effacement), contrôlé par son empreinte, lancé en tâche détachée, puis suivi
#   essai-etat  RACINE                     où en est l'environnement d'essai (clé=valeur, fin de son dernier journal)
#   retour      RACINE HORODATAGE          (2.13) deploy/update.sh --retour pendant la fenêtre de retour d'une bascule sans
#                                          coupure, en tâche détachée, puis suivre
#   continu     RACINE --verifier|--appliquer|--retirer [--effacer]   (3.2) sauvegarde continue (deploy/continu.sh)
#   continu-liste RACINE                   fichiers du journal continu (taille, empreinte, chemin relatif)
#   lire-continu RACINE CHAINE/FICHIER     contenu brut d'un fichier du journal continu (rien d'autre n'est lisible)
#   lire-continu-lot RACINE F1 F2…         (3.2) ces fichiers du journal continu dans un tar.gz (une connexion par lot)
#   deposer     RACINE ARCHIVE             (3.2) range une archive envoyée dans les données (maj/), lisible par l'appli
#   durcir      RACINE --verifier|--appliquer|--retirer [--image-hebdo]   (3.2) durcissement de l'hôte (deploy/durcir.sh)
# Lignes repères pour serveur.mjs : @@ETAT, @@ESSAI_ETAT, @@JOURNAL <chemin>, @@FIN <code>|perdu,
# @@SAUVEGARDE <octets> <sha256> <chemin>, @@LIGNE <texte>, @@CONTINU <octets> <sha256> <chaine/fichier>.
set -uo pipefail

mode=${1:-}
R=${2:-/opt/grimoire}
D=$R/deploy
# dossier des journaux de mise à jour (réglable seulement pour les tests : sudo ne transmet pas l'environnement)
J=${GRIMOIRE_JOURNAUX:-/var/log}
# dossier de l'environnement d'essai (2.7, A5 ; réglable seulement pour les tests)
E=${GRIMOIRE_ESSAI_DIR:-/var/lib/grimoire-essai}
# état d'une bascule sans coupure en cours (2.13, deploy/update.sh ; réglable seulement pour les tests)
B=${GRIMOIRE_BASCULE_DIR:-/var/lib/grimoire-bascule}

# lit une variable non secrète de deploy/.env (DOMAIN, BACKUP_DIR, PORT, RCLONE_REMOTE)
env_get() {
  local v
  v=$(grep -E "^$1=" "$D/.env" 2>/dev/null | tail -n 1 | cut -d= -f2-)
  v=${v%$'\r'}
  v=${v#\"}
  v=${v%\"}
  v=${v#\'}
  v=${v%\'}
  printf '%s' "${v:-${2:-}}"
}
backup_dir() { env_get BACKUP_DIR /var/backups/grimoire; }
# journal continu (3.2, SV2) ; un fichier de ce journal : chaîne (AAAAMMJJ-HHMMSS) / base.db.gz ou seg-…gdgw
continu_dir() { env_get CONTINU_DIR "$(backup_dir)/continu"; }
FICHIER_CONTINU='^[0-9]{8}-[0-9]{6}/(base\.db\.gz|seg-[0-9]{8}-[0-9]{6}(-[0-9]{1,3})?\.gdgw)$'
plus_recente() { find "$@" -maxdepth 1 -name 'grimoire-*.tar.gz' -printf '%T@ %p\n' 2>/dev/null | sort -n | tail -n 1 | cut -d' ' -f2-; }
derniere() {
  local b
  b=$(backup_dir)
  plus_recente "$b/quotidienne" "$b/hebdomadaire" "$b/manuelle"
}
# n'accepte qu'une archive .tar.gz rangée sous le dossier des sauvegardes (chemin réel, sans « .. »)
sauvegarde_valide() {
  local f b
  f=$(realpath -e -- "$1" 2>/dev/null) || return 1
  b=$(realpath -e -- "$(backup_dir)" 2>/dev/null) || return 1
  case $f in "$b"/*.tar.gz) printf '%s' "$f" ;; *) return 1 ;; esac
}
update_en_cours() { pgrep -f '/deploy/update\.sh' >/dev/null 2>&1; }
bascule_var() { grep -E "^$1=" "$B/etat" 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -cd '[:alnum:]._:+-'; }
# préparation ou effacement d'un essai en cours (verrou pris par le script de l'essai, deploy/lib.sh take_lock essai)
essai_en_cours() { [[ -e /run/lock/grimoire-essai.lock ]] && ! flock -n /run/lock/grimoire-essai.lock true 2>/dev/null; }
essai_var() { grep -E "^$1=" "$E/essai.env" 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -cd '[:alnum:]._:+-'; }
essai_sante() { docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' grimoire-essai 2>/dev/null || true; }
# le Caddy en service sert-il les adresses d'essai ? (deploy/Caddyfile les importe et le dossier est monté)
essai_caddy() {
  local c
  grep -q '/etc/caddy/essai.d/' "$D/Caddyfile" 2>/dev/null || return 1
  c=$(docker ps -q --filter label=com.docker.compose.project=grimoire --filter label=com.docker.compose.service=caddy 2>/dev/null | head -n 1)
  [[ -n $c ]] && docker exec "$c" test -d /etc/caddy/essai.d >/dev/null 2>&1
}

# Caddy en service : conteneur, adresses de son API d'administration qui répondent, amont réellement servi (3.0.1)
caddy_cid() { docker ps -q --filter label=com.docker.compose.project=grimoire --filter label=com.docker.compose.service=caddy 2>/dev/null | head -n 1; }
caddy_diagnostic() {
  local k a c ok='' amont=''
  k=$(caddy_cid)
  [[ -n $k ]] || return 0
  for a in 127.0.0.1 localhost; do
    c=$(docker exec "$k" wget -q -T 5 -O - "http://$a:2019/config/" 2>/dev/null) || c=''
    if [[ $c == '{'* ]]; then
      ok+="$a "
      if [[ -z $amont ]]; then
        if grep -Eq '"dial": ?"relais:' <<<"$c"; then amont=relais; elif grep -Eq '"dial": ?"app:' <<<"$c"; then amont=app; else amont=autre; fi
      fi
    fi
  done
  echo "caddy_admin=${ok% }"
  echo "caddy_amont_reel=$amont"
  echo "caddy_localhost_ipv6=$(docker exec "$k" grep -Eq '^[[:space:]]*::1[[:space:]].*localhost' /etc/hosts 2>/dev/null && echo 1 || echo 0)"
  echo "caddy_version=$(docker exec "$k" caddy version 2>/dev/null | cut -d' ' -f1 | tr -cd '[:alnum:]._+-')"
}

# 3.0.1 : update.sh et lib.sh de l'archive remplacent d'abord ceux du serveur quand ceux-ci ne le font pas eux-mêmes
# (update.sh d'avant la 3.0.1) : un correctif des scripts de mise à jour sert dès cette mise à jour. Même méthode
# qu'update.sh : scripts vérifiés (bash -n), remplacés par renommage, propriétaire et droits gardés. Rend 0 si changé.
scripts_de_l_archive() {
  local t top f change=0
  t=$(mktemp -d /var/tmp/grimoire-scripts.XXXXXX) || return 1
  tar --extract --file "$1" --directory "$t" --no-same-owner --wildcards '*deploy/update.sh' '*deploy/lib.sh' 2>/dev/null || { rm -rf -- "$t"; return 1; }
  top=$(find "$t" -path '*/deploy/update.sh' -printf '%h\n' | awk '{ print length, $0 }' | sort -n | head -n 1 | cut -d' ' -f2-)
  if [[ -z $top || ! -f $top/lib.sh ]] || ! bash -n "$top/update.sh" || ! bash -n "$top/lib.sh"; then rm -rf -- "$t"; return 1; fi
  for f in lib.sh update.sh; do
    cmp -s "$top/$f" "$D/$f" && continue
    cp -- "$top/$f" "$D/.$f.nouveau" &&
      chmod --reference="$D/$f" -- "$D/.$f.nouveau" &&
      chown --reference="$D/$f" -- "$D/.$f.nouveau" &&
      mv -f -- "$D/.$f.nouveau" "$D/$f" || { rm -f -- "$D/.$f.nouveau"; rm -rf -- "$t"; return 1; }
    change=1
  done
  rm -rf -- "$t"
  ((change))
}

# lance une commande en tâche détachée (une coupure de la connexion SSH ne l'interrompt pas), avec son journal $1,
# son numéro de processus ($1.pid) et son code de sortie ($1.rc), puis suit le journal : detacher JOURNAL UNITE DESCRIPTION CMD…
detacher() {
  local L=$1 unite=$2 desc=$3 W
  shift 3
  install -m 600 /dev/null "$L" || exit 4
  rm -f -- "$L.rc" "$L.pid"
  # La tâche est écrite dans un petit script plutôt que passée à « bash -c » : systemd développe
  # « $ » dans la ligne de commande d'un service (« $$ » y devient « $ »), ce qui cassait le numéro de processus.
  W=$L.sh
  {
    echo '#!/bin/bash'
    # shellcheck disable=SC2016 # développé par le bash de la tâche, pas ici
    printf 'echo $$ >%q\n' "$L.pid"
    printf '%q ' "$@"
    printf '>>%q 2>&1\n' "$L"
    # shellcheck disable=SC2016
    printf 'echo $? >%q\n' "$L.rc"
  } >"$W" || exit 4
  chmod 700 "$W"
  if command -v systemd-run >/dev/null 2>&1; then
    systemd-run --quiet --collect --unit="$unite" --description="$desc" --setenv=HOME=/root /bin/bash "$W" </dev/null || exit 4
  else
    setsid nohup /bin/bash "$W" </dev/null >/dev/null 2>&1 &
  fi
  echo "@@JOURNAL $L"
  suivre "$L"
}

# affiche le journal au fur et à mesure (à partir du début), jusqu'au code de sortie écrit dans $L.rc
suivre() {
  local L=$1 off=0 n pid fini absent=0
  while :; do
    fini=0
    [[ -s $L.rc ]] && fini=1
    n=$(stat -c %s "$L" 2>/dev/null || echo 0)
    if ((n > off)); then
      tail -c +"$((off + 1))" "$L" | head -c "$((n - off))"
      off=$n
    fi
    if ((fini)); then
      [[ -n $(tail -c 1 "$L" 2>/dev/null) ]] && echo
      echo "@@FIN $(tr -dc '0-9' <"$L.rc")"
      return 0
    fi
    pid=$(cat "$L.pid" 2>/dev/null || true)
    # (un contenu qui n'est pas un numéro ne prouve rien : on attend alors simplement le code de sortie)
    if [[ $pid =~ ^[0-9]+$ ]] && ! kill -0 "$pid" 2>/dev/null; then
      # la tâche n'existe plus et n'a pas écrit son code (serveur redémarré, tâche tuée)
      absent=$((absent + 1))
      if ((absent >= 3)); then
        echo
        echo "@@FIN perdu"
        return 0
      fi
    fi
    sleep 2
  done
}

case $mode in
  etat)
    echo "@@ETAT"
    echo "hote=$(hostname)"
    echo "racine_ok=$([[ -x $D/update.sh ]] && echo 1 || echo 0)"
    echo "version_code=$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' "$R/package.json" 2>/dev/null | head -n 1)"
    cid=$(docker ps -q --filter label=com.docker.compose.project=grimoire --filter label=com.docker.compose.service=app 2>/dev/null | head -n 1)
    # 2.13 : pendant la fenêtre de retour d'une bascule, la version en service est celle du conteneur relais
    if [[ -n $cid && $(bascule_var amont) == relais ]]; then
      rcid=$(docker ps -q --filter label=com.docker.compose.project=grimoire --filter label=com.docker.compose.service=relais 2>/dev/null | head -n 1)
      [[ -n $rcid ]] && cid=$rcid
    fi
    if [[ -n $cid ]]; then
      echo "mode=docker"
      echo "sante=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null)"
      echo "version_service=$(docker exec "$cid" node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>r.json()).then(j=>console.log(j.version||''),()=>console.log(''))" 2>/dev/null)"
    elif systemctl is-active --quiet grimoire.service 2>/dev/null; then
      echo "mode=natif"
      v=$(curl -fsS --max-time 5 "http://127.0.0.1:$(env_get PORT 3000)/api/health" 2>/dev/null | sed -n 's/.*"version":"\([^"]*\)".*/\1/p')
      echo "sante=$([[ -n $v ]] && echo healthy || echo unhealthy)"
      echo "version_service=$v"
    else
      echo "sante=absent"
    fi
    echo "domaine=$(env_get DOMAIN)"
    echo "sauvegardes=$(backup_dir)"
    d=$(derniere)
    echo "derniere_sauvegarde=$d"
    [[ -n $d ]] && echo "derniere_sauvegarde_date=$(date -u -r "$d" +%Y-%m-%dT%H:%M:%SZ)"
    echo "hors_serveur=$([[ -n $(env_get RCLONE_REMOTE) ]] && echo 1 || echo 0)"
    echo "disque_libre=$(df -PB1 "$R" 2>/dev/null | awk 'NR == 2 { print $4 }')"
    echo "maj_en_cours=$(update_en_cours && echo 1 || echo 0)"
    # 2.13 : bascule sans coupure (update.sh qui la connaît, fenêtre de retour ouverte, versions, échéance)
    echo "bascule_ok=$(grep -q -- '--retour' "$D/update.sh" 2>/dev/null && echo 1 || echo 0)"
    echo "bascule=$([[ -s $B/etat ]] && echo 1 || echo 0)"
    echo "bascule_phase=$(bascule_var phase)"
    echo "bascule_fin=$(bascule_var fin)"
    echo "bascule_ancienne=$(bascule_var version_ancienne)"
    echo "bascule_nouvelle=$(bascule_var version_nouvelle)"
    # 3.0.1 : conteneur relais (nouvelle version pendant une bascule) et Caddy vu de l'intérieur
    rcid=$(docker ps -q --filter label=com.docker.compose.project=grimoire --filter label=com.docker.compose.service=relais 2>/dev/null | head -n 1)
    if [[ -n $rcid ]]; then
      echo "relais_sante=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$rcid" 2>/dev/null)"
      echo "relais_version=$(docker exec "$rcid" node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>r.json()).then(j=>console.log(j.version||''),()=>console.log(''))" 2>/dev/null)"
    fi
    caddy_diagnostic
    echo "docker_version=$(docker version -f '{{.Server.Version}}' 2>/dev/null | tr -cd '[:alnum:]._+-')"
    echo "redemarrage_requis=$([[ -f /var/run/reboot-required ]] && echo 1 || echo 0)"
    echo "essai=$([[ -f $E/docker-compose.yml ]] && echo 1 || echo 0)"
    echo "essai_version=$(essai_var GRIMOIRE_ESSAI_VERSION)"
    echo "essai_sante=$(essai_sante)"
    echo "essai_en_cours=$(essai_en_cours && echo 1 || echo 0)"
    echo "essai_caddy=$(essai_caddy && echo 1 || echo 0)"
    ;;

  essai-tache)
    S=${3:-}
    H=${4:-}
    T=${5:-}
    [[ $T =~ ^[0-9]{8}-[0-9]{6}$ ]] || { echo "Horodatage invalide : $T" >&2; exit 2; }
    [[ $H =~ ^[0-9a-f]{64}$ ]] || { echo "Empreinte invalide." >&2; exit 2; }
    [[ -f $S ]] || { echo "Script de l'essai introuvable sur le serveur : $S" >&2; exit 2; }
    [[ -f $D/lib.sh ]] || { echo "$D/lib.sh introuvable." >&2; exit 2; }
    if update_en_cours; then echo "Une mise à jour est en cours sur le serveur : relance l'essai une fois finie." >&2; exit 3; fi
    if essai_en_cours; then echo "Un essai est déjà en préparation (ou en effacement) sur le serveur." >&2; exit 3; fi
    # copie à root, contrôlée par son empreinte (calculée sur l'ordinateur) et par sa première ligne de commentaire
    X=$J/grimoire-essai-$T.script
    install -m 700 -- "$S" "$X" || exit 4
    if [[ $(sha256sum "$X" | cut -d' ' -f1) != "$H" || $(sed -n 2p "$X") != '# grimoire-essai'* ]]; then
      rm -f -- "$X"
      echo "Script de l'essai refusé (empreinte ou en-tête inattendus) : rien n'a été lancé." >&2
      exit 2
    fi
    rm -f -- "$S"
    detacher "$J/grimoire-essai-$T.log" "grimoire-essai-$T" "Environnement d'essai du Grimoire de la Guilde" /bin/bash "$X"
    ;;

  essai-etat)
    echo "@@ESSAI_ETAT"
    echo "present=$([[ -f $E/docker-compose.yml ]] && echo 1 || echo 0)"
    echo "en_cours=$(essai_en_cours && echo 1 || echo 0)"
    echo "version=$(essai_var GRIMOIRE_ESSAI_VERSION)"
    echo "adresse=$(essai_var GRIMOIRE_ESSAI_ADRESSE)"
    echo "copie=$(essai_var GRIMOIRE_ESSAI_COPIE)"
    echo "sauvegarde=$(essai_var GRIMOIRE_ESSAI_SAUVEGARDE)"
    echo "depuis=$(essai_var GRIMOIRE_ESSAI_DEPUIS)"
    echo "sante=$(essai_sante)"
    echo "caddy=$(essai_caddy && echo 1 || echo 0)"
    L=$(find "$J" -maxdepth 1 -name 'grimoire-essai-*.log' -printf '%f\n' 2>/dev/null | sort | tail -n 1)
    if [[ -n $L ]]; then
      echo "journal=$J/$L"
      tail -n 15 "$J/$L" | sed 's/^/@@LIGNE /'
    fi
    ;;

  lancer)
    A=${3:-}
    T=${4:-}
    [[ $T =~ ^[0-9]{8}-[0-9]{6}$ ]] || { echo "Horodatage invalide : $T" >&2; exit 2; }
    [[ -f $A ]] || { echo "Archive introuvable sur le serveur : $A" >&2; exit 2; }
    [[ -x $D/update.sh ]] || { echo "$D/update.sh introuvable." >&2; exit 2; }
    if update_en_cours; then echo "Une mise à jour est déjà en cours sur le serveur." >&2; exit 3; fi
    if ! grep -q 'GRIMOIRE_SCRIPTS_ARCHIVE' "$D/update.sh" 2>/dev/null && scripts_de_l_archive "$A"; then
      echo "Scripts de mise à jour de la nouvelle version installés d'abord (ceux du serveur ne le faisaient pas encore)."
    fi
    detacher "$J/grimoire-maj-$T.log" "grimoire-maj-$T" "Mise a jour du Grimoire de la Guilde" "$D/update.sh" --archive "$A" --yes
    ;;

  retour)
    T=${3:-}
    [[ $T =~ ^[0-9]{8}-[0-9]{6}$ ]] || { echo "Horodatage invalide : $T" >&2; exit 2; }
    [[ -x $D/update.sh ]] || { echo "$D/update.sh introuvable." >&2; exit 2; }
    grep -q -- '--retour' "$D/update.sh" || { echo "Ce serveur n'a pas la bascule sans coupure (update.sh d'avant la 2.13)." >&2; exit 2; }
    if update_en_cours; then echo "Une mise à jour est en cours sur le serveur." >&2; exit 3; fi
    detacher "$J/grimoire-maj-$T.log" "grimoire-retour-$T" "Retour du Grimoire de la Guilde" "$D/update.sh" --retour --yes
    ;;

  suivre)
    L=$(find "$J" -maxdepth 1 -name 'grimoire-maj-*.log' -printf '%f\n' 2>/dev/null | sort | tail -n 1)
    [[ -n $L ]] || { echo "Aucune mise à jour lancée par serveur.mjs sur ce serveur." >&2; exit 2; }
    echo "@@JOURNAL $J/$L"
    suivre "$J/$L"
    ;;

  sauvegarde)
    quoi=${3:-derniere}
    case $quoi in
      derniere) f=$(derniere) ;;
      nouvelle)
        "$D/backup.sh" --manual --no-offsite --quiet </dev/null || { echo "La sauvegarde a échoué (voir les messages ci-dessus)." >&2; exit 5; }
        f=$(plus_recente "$(backup_dir)/manuelle")
        ;;
      *) f=$quoi ;;
    esac
    [[ -n $f ]] || { echo "Aucune sauvegarde dans $(backup_dir)." >&2; exit 2; }
    f=$(sauvegarde_valide "$f") || { echo "Archive refusée (hors de $(backup_dir) ou absente) : $quoi" >&2; exit 2; }
    echo "@@SAUVEGARDE $(stat -c %s "$f") $(sha256sum "$f" | cut -d' ' -f1) $f"
    ;;

  lire)
    f=$(sauvegarde_valide "${3:-}") || { echo "Archive refusée (hors de $(backup_dir) ou absente) : ${3:-}" >&2; exit 2; }
    exec cat -- "$f"
    ;;

  copie-faite)
    M=${3:-}
    [[ $M == '{'* && ${#M} -lt 4000 ]] || { echo "Repère de copie invalide." >&2; exit 2; }
    # écrit par l'application elle-même (son compte, son dossier de données), comme le repère de backup.sh
    # shellcheck source=/dev/null
    . "$D/lib.sh" || exit 4
    detect_mode
    run_app_node scripts/backup.mjs --mark-offsite "$M" >/dev/null || { echo "Repère de copie non écrit." >&2; exit 5; }
    echo "@@COPIE ok"
    ;;

  continu)
    a=${3:-}
    case $a in --verifier | --appliquer | --retirer) ;; *) echo "Action inconnue : $a" >&2; exit 2 ;; esac
    [[ -f $D/continu.sh ]] || { echo "deploy/continu.sh absent : mets d'abord le serveur à jour (3.2 ou plus)." >&2; exit 2; }
    # 3.2.1 : l'archive de la 3.2.0 l'a livré sans le droit d'exécution (lancé directement, et par la tâche cron) : rendu ici
    [[ -x $D/continu.sh ]] || chmod 755 -- "$D/continu.sh" || { echo "deploy/continu.sh n'est pas exécutable et n'a pas pu le devenir." >&2; exit 2; }
    if [[ ${4:-} == --effacer ]]; then exec "$D/continu.sh" "$a" --effacer; fi
    exec "$D/continu.sh" "$a"
    ;;

  continu-liste)
    C=$(continu_dir)
    [[ -d $C ]] || exit 0
    find "$C" -mindepth 2 -maxdepth 2 -type f \( -name 'base.db.gz' -o -name 'seg-*.gdgw' \) -printf '%P\n' 2>/dev/null | sort | while IFS= read -r f; do
      [[ $f =~ $FICHIER_CONTINU ]] || continue
      echo "@@CONTINU $(stat -c %s "$C/$f") $(sha256sum "$C/$f" | cut -d' ' -f1) $f"
    done
    ;;

  lire-continu)
    f=${3:-}
    [[ $f =~ $FICHIER_CONTINU ]] || { echo "Fichier du journal continu refusé : $f" >&2; exit 2; }
    [[ -f $(continu_dir)/$f ]] || { echo "Fichier du journal continu introuvable : $f" >&2; exit 2; }
    exec cat -- "$(continu_dir)/$f"
    ;;

  lire-continu-lot)
    C=$(continu_dir)
    shift 2
    (($#)) || { echo "Aucun fichier demandé." >&2; exit 2; }
    for f in "$@"; do
      [[ $f =~ $FICHIER_CONTINU ]] || { echo "Fichier du journal continu refusé : $f" >&2; exit 2; }
      [[ -f $C/$f ]] || { echo "Fichier du journal continu introuvable : $f" >&2; exit 2; }
    done
    exec tar -czf - -C "$C" -- "$@"
    ;;

  deposer)
    A=${3:-}
    [[ -f $A && $(basename "$A") =~ ^grimoire-v?[0-9]+\.[0-9]+\.[0-9]+[A-Za-z0-9._+-]*\.tar\.gz$ ]] || { echo "Archive refusée : $A" >&2; exit 2; }
    # shellcheck source=/dev/null
    . "$D/lib.sh" || exit 4
    detect_mode
    M=$(data_dir)/maj
    install -d -m 750 -o "$(data_owner | cut -d: -f1)" -g "$(data_owner | cut -d: -f2)" "$M" || exit 4
    install -m 640 -o "$(data_owner | cut -d: -f1)" -g "$(data_owner | cut -d: -f2)" -- "$A" "$M/$(basename "$A")" || exit 4
    # trois archives gardées au plus (les plus récentes)
    find "$M" -maxdepth 1 -name 'grimoire-*.tar.gz' -printf '%T@ %p\n' | sort -rn | tail -n +4 | cut -d' ' -f2- | while IFS= read -r f; do rm -f -- "$f"; done
    echo "@@DEPOSEE $M/$(basename "$A")"
    ;;

  durcir)
    a=${3:-}
    case $a in --verifier | --appliquer | --retirer) ;; *) echo "Action inconnue : $a" >&2; exit 2 ;; esac
    [[ -f $D/durcir.sh ]] || { echo "deploy/durcir.sh absent : mets d'abord le serveur à jour (3.2 ou plus)." >&2; exit 2; }
    # 3.2.1 : l'archive de la 3.2.0 l'a livré sans le droit d'exécution (lancé directement, et par la tâche cron) : rendu ici
    [[ -x $D/durcir.sh ]] || chmod 755 -- "$D/durcir.sh" || { echo "deploy/durcir.sh n'est pas exécutable et n'a pas pu le devenir." >&2; exit 2; }
    if [[ ${4:-} == --image-hebdo ]]; then exec "$D/durcir.sh" "$a" --image-hebdo; fi
    exec "$D/durcir.sh" "$a"
    ;;

  *)
    echo "Mode inconnu : $mode" >&2
    exit 2
    ;;
esac
