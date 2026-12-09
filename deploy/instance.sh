#!/usr/bin/env bash
# Plusieurs instances isolées sur un même serveur (3.2, SV7) : une instance par groupe, avec son domaine, ses données,
# ses sauvegardes et son conteneur à elle ; le Caddy de l'installation principale les sert toutes (HTTPS automatique).
# L'INSTANCE UNIQUE RESTE LE MODE NORMAL : tant qu'on ne lance pas ce script, rien ne change ; une mise à jour
# (update.sh) ne crée, ne démarre ni ne met à jour aucune instance.
#
# Utilisation (en root, installation Docker) :
#   sudo /opt/grimoire/deploy/instance.sh --verifier [NOM]                    instances, état, version ; ne modifie rien
#   sudo /opt/grimoire/deploy/instance.sh --appliquer NOM --domaine DOMAINE   crée (données vides) et démarre l'instance
#                                                       NOM (ou la redémarre) ; sauvegarde quotidienne de chaque instance
#   sudo /opt/grimoire/deploy/instance.sh --mettre-a-jour [NOM…]              met les instances sur la version de
#                                                       l'installation principale, une par une : sauvegarde, redémarrage,
#                                                       santé ; au premier échec, retour à l'image précédente et arrêt
#   sudo /opt/grimoire/deploy/instance.sh --sauvegarder [NOM…]                sauvegarde tout de suite (ce que lance la tâche)
#   sudo /opt/grimoire/deploy/instance.sh --retirer NOM                       arrête l'instance et retire son adresse ;
#                                                       ses données sont gardées (dossier renommé « .retiree-… »)
#   options : --quiet (n'affiche que les erreurs), -h | --help
#
# Isolation : chaque instance a son dossier /var/lib/grimoire-instances/NOM (instance.env, docker-compose.yml, data/ avec
# sa base, ses fichiers, son secret et ses sauvegardes data/backups), son projet Compose « grimoire-i-NOM », son
# conteneur « grimoire-i-NOM » et son image « grimoire-app:i-NOM ». Elle ne lit pas deploy/.env de l'installation
# principale (ni clé Claude du serveur, ni clés push, ni réglages de courriel : à ajouter dans son instance.env).
# Son site est déposé dans /var/lib/grimoire-essai/caddy/instance-NOM.caddy, dossier déjà importé par deploy/Caddyfile.
set -euo pipefail
# shellcheck source-path=SCRIPTDIR source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

usage() { print_header "${BASH_SOURCE[0]}"; }

ACTION='' DOMAINE_NOUVEAU=''
NOMS=()
while (($#)); do
  case $1 in
    --verifier) ACTION=verifier ;;
    --appliquer) ACTION=appliquer ;;
    --mettre-a-jour) ACTION=maj ;;
    --sauvegarder) ACTION=sauvegarder ;;
    --retirer) ACTION=retirer ;;
    --domaine)
      [[ $# -ge 2 ]] || die "--domaine demande un nom de domaine."
      DOMAINE_NOUVEAU=$2
      shift
      ;;
    --quiet) QUIET=1 ;;
    -h | --help) usage; exit 0 ;;
    -*) die "Option inconnue : $1 (voir --help)" ;;
    *) NOMS+=("$1") ;;
  esac
  shift
done
[[ -n $ACTION ]] || { usage; exit 2; }
need_root
[[ -f $ENV_FILE ]] || die "Fichier $ENV_FILE introuvable : installe d'abord le Grimoire (deploy/install.sh)."
detect_mode
[[ $MODE == docker ]] || die "Les instances demandent l'installation Docker (deploy/docker-compose.yml)."

# (dossiers et attentes réglables seulement pour les tests : faux hôte)
RACINE_I=${GRIMOIRE_INSTANCES_DIR:-/var/lib/grimoire-instances}
SITES=${GRIMOIRE_CADDY_SITES:-/var/lib/grimoire-essai/caddy}
LOCKS=${GRIMOIRE_LOCK_DIR:-/run/lock}
CRON_FILE="${GRIMOIRE_CRON_DIR:-/etc/cron.d}/grimoire-instances"
ATTENTE=${GRIMOIRE_INSTANCE_ATTENTE:-90}
PAUSE=${GRIMOIRE_INSTANCE_PAUSE:-2}
GARDER=${GRIMOIRE_INSTANCE_GARDER:-14}
RESEAU=grimoire_default
NOM_RE='^[a-z][a-z0-9-]{1,23}$'
DOMAINE_RE='^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$'

dossier_de() { printf '%s/%s' "$RACINE_I" "$1"; }
conteneur_de() { printf 'grimoire-i-%s' "$1"; }
image_de() { printf '%s:i-%s' "$IMAGE" "$1"; }
site_de() { printf '%s/instance-%s.caddy' "$SITES" "$1"; }
inst_compose() {
  local nom=$1 d
  d=$(dossier_de "$nom")
  shift
  docker compose --project-name "grimoire-i-$nom" --project-directory "$d" -f "$d/docker-compose.yml" "$@"
}
domaine_de() { sed -n 's/^DOMAIN=//p' "$(dossier_de "$1")/instance.env" 2>/dev/null | tail -n 1; }
existe() { [[ -f $(dossier_de "$1")/docker-compose.yml && -f $(dossier_de "$1")/instance.env ]]; }
liste() {
  local d
  [[ -d $RACINE_I ]] || return 0
  for d in "$RACINE_I"/*/; do
    d=${d%/}
    d=${d##*/}
    [[ $d =~ $NOM_RE ]] && existe "$d" && printf '%s\n' "$d"
  done
  return 0
}
etat_de() { docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$(conteneur_de "$1")" 2>/dev/null || echo absent; }
attendre_sante() {
  local e=''
  for _ in $(seq 1 "$ATTENTE"); do
    e=$(etat_de "$1")
    [[ $e == healthy ]] && return 0
    sleep "$PAUSE"
  done
  warn "L'instance $1 n'est pas en bonne santé (état : ${e:-inconnu})."
  return 1
}
caddy_pret() { grep -q '/etc/caddy/essai.d/' "$DEPLOY_DIR/Caddyfile" 2>/dev/null && compose exec -T caddy test -d /etc/caddy/essai.d >/dev/null 2>&1; }
caddy_maj() { caddy_recharger || warn "Caddy n'a pas pu être rechargé : relance « sudo docker compose -f $COMPOSE_FILE exec caddy caddy reload --config /etc/caddy/Caddyfile »."; }
verrou() {
  mkdir -p "$LOCKS"
  exec 9>"$LOCKS/grimoire-instances.lock"
  flock -n 9 || die "Une autre opération sur les instances est déjà en cours."
}
# (les noms donnés sont vérifiés avant, dans le shell principal : un « die » dans <(…) n'arrêterait pas le script)
noms_connus() {
  local n
  for n in "${NOMS[@]}"; do existe "$n" || die "Instance inconnue : $n (sudo $0 --verifier)."; done
}
noms_ou_toutes() {
  if ((${#NOMS[@]})); then printf '%s\n' "${NOMS[@]}"; else liste; fi
}

ecrire_compose() {
  local nom=$1 d uid gid
  d=$(dossier_de "$nom")
  uid=$(env_get APP_UID 1000)
  gid=$(env_get APP_GID 1000)
  cat >"$d/docker-compose.yml" <<EOF
# Instance « $nom » du Grimoire (3.2 ; écrit par deploy/instance.sh, « --retirer $nom » l'arrête).
# Projet séparé de l'installation principale (« grimoire ») : son conteneur, son image, ses données. Le service s'appelle
# « instance » et pas « app » : sur le réseau partagé avec Caddy, « app » désigne l'installation principale.
# Réglages : $d/instance.env seulement (deploy/.env de l'installation principale n'est pas lu).
name: grimoire-i-$nom

services:
  instance:
    image: $(image_de "$nom")
    container_name: $(conteneur_de "$nom")
    restart: unless-stopped
    env_file:
      - $d/instance.env
    environment:
      NODE_ENV: production
      DATA_DIR: /data
      PORT: "3000"
      TRUST_PROXY: "1"
    user: "$uid:$gid"
    volumes:
      - $d/data:/data
    # aucun port publié : Caddy joint l'instance par le réseau partagé
    expose:
      - "3000"
    stop_grace_period: 20s
    cap_drop:
      - ALL
    security_opt:
      - no-new-privileges:true
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "5"

networks:
  default:
    name: $RESEAU
    external: true
EOF
}

ecrire_site() {
  local nom=$1 domaine=$2
  mkdir -p "$SITES"
  cat >"$(site_de "$nom").tmp" <<EOF
# Instance « $nom » du Grimoire (3.2 ; écrit par deploy/instance.sh, importé par deploy/Caddyfile).
$domaine {
	request_body {
		max_size {\$MAX_REQUEST_BODY:25MB}
	}
	header {
		-Server
		?Strict-Transport-Security "max-age=31536000"
		?X-Content-Type-Options "nosniff"
		?Referrer-Policy "no-referrer"
	}
	reverse_proxy $(conteneur_de "$nom"):3000 {
		flush_interval -1
		transport http {
			keepalive 55s
		}
	}
}
EOF
  mv -f -- "$(site_de "$nom").tmp" "$(site_de "$nom")"
}

ecrire_cron() {
  mkdir -p "$(dirname "$CRON_FILE")"
  cat >"$CRON_FILE.tmp" <<EOF
# Grimoire (3.2, SV7) : sauvegarde quotidienne des instances (deploy/instance.sh ; retirée avec la dernière instance).
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
50 3 * * * root $DEPLOY_DIR/instance.sh --sauvegarder --quiet
EOF
  mv -f -- "$CRON_FILE.tmp" "$CRON_FILE"
}

sauvegarder_une() {
  local nom=$1 d res
  d=$(dossier_de "$nom")
  [[ $(etat_de "$nom") == healthy || $(etat_de "$nom") == running ]] || { warn "Instance $nom arrêtée : pas de sauvegarde."; return 1; }
  res=$(docker exec "$(conteneur_de "$nom")" node scripts/backup.mjs) || { warn "Sauvegarde de l'instance $nom échouée : $res"; return 1; }
  # les plus récentes seulement (les copies de l'instance restent dans son dossier, jamais avec celles des autres)
  local vieilles
  vieilles=$(find "$d/data/backups" -maxdepth 1 -name 'grimoire-*.db' -printf '%f\n' 2>/dev/null | sort -r | tail -n +"$((GARDER + 1))")
  if [[ -n $vieilles ]]; then while IFS= read -r f; do rm -f -- "$d/data/backups/$f"; done <<<"$vieilles"; fi
  ok "Instance $nom sauvegardée : $res"
}

verifier() {
  local n=0 nom etat latest img
  latest=$(image_id "$IMAGE:latest" || true)
  echo "instances_dossier=$RACINE_I"
  if [[ -f $CRON_FILE ]]; then echo "sauvegarde_quotidienne=1"; else echo "sauvegarde_quotidienne=0"; fi
  while IFS= read -r nom; do
    [[ -n $nom ]] || continue
    if ((${#NOMS[@]})) && [[ " ${NOMS[*]} " != *" $nom "* ]]; then continue; fi
    n=$((n + 1))
    etat=$(etat_de "$nom")
    img=$(image_id "$(image_de "$nom")" || true)
    local a_jour=0
    [[ -n $img && $img == "$latest" ]] && a_jour=1
    local derniere
    derniere=$(find "$(dossier_de "$nom")/data/backups" -maxdepth 1 -name 'grimoire-*.db' -printf '%f\n' 2>/dev/null | sort -r | head -n 1)
    echo "instance=$nom domaine=$(domaine_de "$nom") etat=$etat a_jour=$a_jour site=$([[ -f $(site_de "$nom") ]] && echo 1 || echo 0) derniere_sauvegarde=${derniere:-aucune}"
  done < <(liste)
  echo "instances=$n"
  if ((n == 0)); then ok "Aucune instance : le Grimoire tourne en instance unique (mode normal)."; fi
}

appliquer() {
  ((${#NOMS[@]} == 1)) || die "--appliquer demande un seul nom d'instance (ex. : --appliquer table-du-jeudi --domaine jeudi.exemple.fr)."
  local nom=${NOMS[0]} d domaine prod
  [[ $nom =~ $NOM_RE ]] || die "Nom d'instance « $nom » refusé : 2 à 24 caractères, minuscules, chiffres et tirets, commençant par une lettre."
  case $nom in app | relais | caddy | essai | instance) die "Nom d'instance « $nom » réservé." ;; esac
  d=$(dossier_de "$nom")
  domaine=$DOMAINE_NOUVEAU
  if existe "$nom"; then
    [[ -z $domaine || $domaine == "$(domaine_de "$nom")" ]] || die "L'instance $nom existe déjà avec le domaine $(domaine_de "$nom") (pour changer de domaine : modifie DOMAIN et BASE_URL dans $d/instance.env, puis relance --appliquer $nom)."
    domaine=$(domaine_de "$nom")
  else
    [[ -n $domaine ]] || die "--domaine est obligatoire pour créer une instance."
  fi
  [[ $domaine =~ $DOMAINE_RE ]] || die "Domaine « $domaine » invalide (pas de https://, pas de /)."
  prod=$(env_get DOMAIN)
  [[ ${domaine,,} != "${prod,,}" && ${domaine,,} != "essai.${prod,,}" ]] || die "Le domaine $domaine est celui de l'installation principale ou de son essai."
  local autre
  while IFS= read -r autre; do
    [[ -n $autre && $autre != "$nom" ]] || continue
    [[ $(domaine_de "$autre") != "$domaine" ]] || die "Le domaine $domaine est déjà celui de l'instance $autre."
  done < <(liste)
  image_id "$IMAGE:latest" >/dev/null || die "Image $IMAGE:latest introuvable : l'installation principale doit être en service (deploy/install.sh ou update.sh)."
  docker network inspect "$RESEAU" >/dev/null 2>&1 || die "Réseau $RESEAU introuvable : l'installation principale (Caddy) doit être en service."
  caddy_pret || die "Le Caddy en service n'importe pas encore /etc/caddy/essai.d (deploy/Caddyfile et docker-compose.yml 2.7 ou plus) : mets d'abord l'installation principale à jour."

  if ! existe "$nom"; then
    info "Création de l'instance $nom ($domaine)…"
    install -d -m 750 "$d"
    install -d -m 750 -o "$(env_get APP_UID 1000)" -g "$(env_get APP_GID 1000)" "$d/data" "$d/data/backups"
    (umask 077 && cat >"$d/instance.env" <<EOF
# Réglages de l'instance « $nom » (3.2 ; deploy/instance.sh). Mêmes variables que deploy/.env (voir deploy/.env.example),
# mais pour cette instance seulement : rien n'est repris de l'installation principale. Après une modification :
#   sudo $DEPLOY_DIR/instance.sh --appliquer $nom
DOMAIN=$domaine
BASE_URL=https://$domaine
EOF
    )
  else
    info "Instance $nom ($domaine) : réglages relus, redémarrage…"
  fi
  ecrire_compose "$nom"
  image_id "$(image_de "$nom")" >/dev/null || docker image tag "$IMAGE:latest" "$(image_de "$nom")"
  inst_compose "$nom" up -d --force-recreate || die "L'instance $nom n'a pas démarré (voir : sudo docker logs $(conteneur_de "$nom"))."
  attendre_sante "$nom" || die "L'instance $nom ne répond pas : son adresse n'a pas été publiée (voir : sudo docker logs $(conteneur_de "$nom"))."
  ecrire_site "$nom" "$domaine"
  caddy_maj
  ecrire_cron
  ok "Instance $nom en service : https://$domaine (enregistrement DNS A/AAAA de $domaine vers ce serveur)."
  echo "Premier compte administrateur de l'instance :"
  echo "  sudo docker exec -it $(conteneur_de "$nom") node scripts/admin.mjs create-admin <identifiant>"
  echo "@@INSTANCE $nom $domaine"
}

mettre_a_jour() {
  local latest nom restantes=() i=0
  latest=$(image_id "$IMAGE:latest") || die "Image $IMAGE:latest introuvable."
  mapfile -t restantes < <(noms_ou_toutes)
  ((${#restantes[@]})) || { ok "Aucune instance à mettre à jour."; return 0; }
  for nom in "${restantes[@]}"; do
    i=$((i + 1))
    if [[ $(image_id "$(image_de "$nom")" || true) == "$latest" ]]; then
      ok "Instance $nom déjà à jour."
      continue
    fi
    info "Instance $nom ($i/${#restantes[@]}) : sauvegarde, puis nouvelle version…"
    sauvegarder_une "$nom" || die "Mise à jour arrêtée avant l'instance $nom (sauvegarde impossible) : rien n'a changé pour elle ni pour les suivantes."
    docker image tag "$(image_de "$nom")" "$(image_de "$nom")-precedente"
    docker image tag "$IMAGE:latest" "$(image_de "$nom")"
    if inst_compose "$nom" up -d --force-recreate && attendre_sante "$nom"; then
      ok "Instance $nom mise à jour."
      continue
    fi
    warn "Instance $nom : retour à la version précédente…"
    docker image tag "$(image_de "$nom")-precedente" "$(image_de "$nom")"
    inst_compose "$nom" up -d --force-recreate || true
    attendre_sante "$nom" || warn "L'instance $nom ne répond pas non plus avec la version précédente : sa sauvegarde du jour est dans $(dossier_de "$nom")/data/backups."
    die "Mise à jour arrêtée à l'instance $nom (revenue à sa version précédente) ; non mises à jour : ${restantes[*]:$i}."
  done
  ok "Instances à jour."
}

retirer() {
  ((${#NOMS[@]} == 1)) || die "--retirer demande un nom d'instance."
  local nom=${NOMS[0]} d garde
  existe "$nom" || die "Instance inconnue : $nom."
  d=$(dossier_de "$nom")
  info "Arrêt de l'instance $nom…"
  rm -f -- "$(site_de "$nom")"
  if caddy_pret; then caddy_maj; fi
  inst_compose "$nom" down --remove-orphans || true
  docker image rm "$(image_de "$nom")" "$(image_de "$nom")-precedente" >/dev/null 2>&1 || true
  garde="$d.retiree-$(date -u +%Y%m%d-%H%M%S)"
  mv -- "$d" "$garde"
  [[ -n $(liste) ]] || rm -f -- "$CRON_FILE"
  ok "Instance $nom retirée ; ses données (base, fichiers, sauvegardes) sont gardées dans $garde."
}

case $ACTION in
  verifier) verifier ;;
  appliquer) verrou; appliquer ;;
  maj) noms_connus; verrou; mettre_a_jour ;;
  sauvegarder)
    noms_connus
    verrou
    echec=0
    while IFS= read -r nom; do [[ -z $nom ]] || sauvegarder_une "$nom" || echec=1; done < <(noms_ou_toutes)
    exit "$echec"
    ;;
  retirer) verrou; retirer ;;
esac
