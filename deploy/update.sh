#!/usr/bin/env bash
# Mise à jour de Grimoire de la Guilde, sans perte de données et, depuis la 2.13, sans coupure :
#   1. sauvegarde complète (backup.sh --manual),
#   2. récupération du nouveau code (git pull, ou archive fournie avec --archive),
#   3. construction de la nouvelle image (l'ancienne version continue de tourner pendant ce temps),
#   4. bascule sans coupure (installation Docker) : la nouvelle version démarre à côté de l'ancienne (conteneur
#      « relais », même base), Caddy bascule vers elle dès qu'elle est en bonne santé, l'ancienne se met en retrait et
#      reste prête pour un retour instantané pendant UPDATE_RETURN_MINUTES minutes (10 par défaut) ; ensuite, toute
#      seule, la nouvelle version reprend le service « app » et l'ancienne s'arrête. Au moindre échec de la bascule :
#      repli automatique sur la méthode habituelle (5.), jamais de serveur sans version qui répond ;
#   5. méthode habituelle : redémarrage (quelques secondes de coupure ; les clients se reconnectent seuls), contrôle de
#      santé, et retour automatique à l'image précédente si la nouvelle ne répond pas.
#
# Utilisation (en root) :
#   sudo /opt/grimoire/deploy/update.sh
#   sudo /opt/grimoire/deploy/update.sh --archive /root/grimoire-0.2.0.tar.gz
#   options : --no-backup (déconseillé)   --yes (sans question)   --classique (redémarrage, sans bascule)
#             --reconstruire (3.2) : même code, image reconstruite avec les derniers correctifs de Node.js et de Debian
#             (ni git pull ni archive ; c'est ce que lance la tâche hebdomadaire de deploy/durcir.sh --image-hebdo)
# Pendant la fenêtre de retour :
#   sudo /opt/grimoire/deploy/update.sh --retour     revient tout de suite à la version d'avant (sans redémarrage)
#   sudo /opt/grimoire/deploy/update.sh --terminer   ferme la fenêtre maintenant (sinon : tout seul, à l'échéance)
#   sudo /opt/grimoire/deploy/update.sh --etat       où en est la bascule
#
# Même sans nouveau code, relancer ce script reconstruit l'image avec les derniers correctifs de sécurité
# de Node.js et de Debian (image de base récupérée à nouveau).
set -euo pipefail
# shellcheck source-path=SCRIPTDIR source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

usage() { print_header "${BASH_SOURCE[0]}"; }

ARGS_INITIAUX=("$@")
NEW_ARCHIVE='' DO_BACKUP=1 ASSUME_YES=0 ACTION=maj CLASSIQUE=0 RECONSTRUIRE=0
while (($#)); do
  case $1 in
    --archive)
      [[ $# -ge 2 ]] || die "--archive attend un fichier .tar.gz"
      NEW_ARCHIVE=$(readlink -f "$2")
      shift
      ;;
    --no-backup) DO_BACKUP=0 ;;
    --yes | -y) ASSUME_YES=1 ;;
    --classique) CLASSIQUE=1 ;;
    --reconstruire) RECONSTRUIRE=1 ;;
    --retour) ACTION=retour ;;
    --terminer) ACTION=terminer ;;
    --etat) ACTION=etat ;;
    -h | --help) usage; exit 0 ;;
    *) die "Option inconnue : $1 (voir --help)" ;;
  esac
  shift
done
export ASSUME_YES
[[ $RECONSTRUIRE == 0 || -z $NEW_ARCHIVE ]] || die "--reconstruire et --archive ne vont pas ensemble."

need_root
detect_mode
check_env

# 3.0.1 : avec --archive, les scripts de mise à jour de la nouvelle version (update.sh et lib.sh) remplacent d'abord
# ceux du serveur, puis la mise à jour repart avec eux. Un correctif de ces scripts sert donc dès son installation (fin
# d'une bascule restée ouverte comprise), et non à la mise à jour suivante. Remplacement par renommage (le bash en
# cours garde l'ancien fichier ouvert), scripts vérifiés (bash -n) avant ; une seule fois (GRIMOIRE_SCRIPTS_ARCHIVE).
scripts_de_l_archive() {
  local t top f change=0
  t=$(mktemp -d /var/tmp/grimoire-scripts.XXXXXX) || return 1
  tar --extract --file "$1" --directory "$t" --no-same-owner --wildcards '*deploy/update.sh' '*deploy/lib.sh' 2>/dev/null || { rm -rf -- "$t"; return 1; }
  top=$(find "$t" -path '*/deploy/update.sh' -printf '%h\n' | awk '{ print length, $0 }' | sort -n | head -n 1 | cut -d' ' -f2-)
  if [[ -z $top || ! -f $top/lib.sh ]] || ! bash -n "$top/update.sh" || ! bash -n "$top/lib.sh"; then rm -rf -- "$t"; return 1; fi
  for f in lib.sh update.sh; do
    cmp -s "$top/$f" "$DEPLOY_DIR/$f" && continue
    cp -- "$top/$f" "$DEPLOY_DIR/.$f.nouveau" &&
      chmod --reference="$DEPLOY_DIR/$f" -- "$DEPLOY_DIR/.$f.nouveau" &&
      chown --reference="$DEPLOY_DIR/$f" -- "$DEPLOY_DIR/.$f.nouveau" &&
      mv -f -- "$DEPLOY_DIR/.$f.nouveau" "$DEPLOY_DIR/$f" || { rm -f -- "$DEPLOY_DIR/.$f.nouveau"; rm -rf -- "$t"; return 1; }
    change=1
  done
  rm -rf -- "$t"
  ((change))
}
if [[ $ACTION == maj && -n $NEW_ARCHIVE && -f $NEW_ARCHIVE && ${GRIMOIRE_SCRIPTS_ARCHIVE:-} != 1 ]] && scripts_de_l_archive "$NEW_ARCHIVE"; then
  info "Scripts de mise à jour de la nouvelle version installés d'abord : la mise à jour repart avec eux."
  exec env GRIMOIRE_SCRIPTS_ARCHIVE=1 bash "$DEPLOY_DIR/update.sh" "${ARGS_INITIAUX[@]}"
fi

# ---------------------------------------------------------------- bascule sans coupure (2.13)
# Chaque fonction ci-dessous rend 1 au premier échec, sans rien laisser de bancal : l'appelant revient à la situation
# d'avant (bascule_abandonner) puis à la méthode habituelle. Elles sont appelées dans un « if » : « set -e » n'y joue
# pas, chaque commande qui compte est donc vérifiée une à une.
RAISON=''
echec() { RAISON=$*; warn "$*"; return 1; }
fenetre_minutes() {
  local m
  m=$(env_get UPDATE_RETURN_MINUTES 10)
  [[ $m =~ ^[0-9]+$ ]] || m=10
  ((m > 1440)) && m=1440
  printf '%s' "$m"
}

# la bascule est-elle possible ici ? (sinon RAISON dit pourquoi, et la méthode habituelle sert)
bascule_possible() {
  [[ $MODE == docker ]] || { RAISON="installation sans Docker"; return 1; }
  ((CLASSIQUE == 0)) || { RAISON="option --classique"; return 1; }
  [[ $(env_get UPDATE_MODE bascule) != classique ]] || { RAISON="UPDATE_MODE=classique dans $ENV_FILE"; return 1; }
  compose_relais config --services 2>/dev/null | grep -qx relais || { RAISON="docker-compose.yml sans service relais"; return 1; }
  [[ $(service_sante app) == healthy ]] || { RAISON="la version actuelle ne tourne pas ou n'est pas en bonne santé"; return 1; }
  caddy_pret_bascule || { RAISON="Caddy ne tourne pas ou son Caddyfile ne lit pas UPSTREAM_HOST"; return 1; }
  # 3.0.1 : la bascule se vérifie par la configuration active de Caddy ; illisible, elle ne pourrait ni se confirmer ni
  # se défaire (passage réel du 8 décembre 2026) : méthode habituelle
  [[ $(caddy_amont_reel) == app ]] || { RAISON="configuration active de Caddy illisible par son API d'administration"; return 1; }
  local mem
  mem=$(memoire_libre_mo)
  if [[ -n $mem ]] && ((mem < 300)); then RAISON="mémoire disponible insuffisante pour deux versions côte à côte ($mem Mo, 300 au moins)"; return 1; fi
  if [[ -n $(service_cid relais) ]]; then RAISON="un conteneur relais existe déjà"; return 1; fi
  return 0
}

# démarre la nouvelle image dans le relais, vérifie sa santé, puis bascule Caddy vers lui (retrait de l'ancienne ensuite)
bascule_vers_relais() {
  local avant vpub
  bascule_set phase demarrage || { echec "État de la bascule non écrit ($BASCULE_DIR)."; return 1; }
  bascule_set amont app
  bascule_set depuis "$(date +%s)"
  bascule_set sauvegarde "${backup_file:-}"
  bascule_set ancienne "$(service_image app)"
  bascule_set version_ancienne "$(app_version app)"
  bascule_set nouvelle "$(image_id "$IMAGE:latest")"
  info "Démarrage de la nouvelle version à côté de l'ancienne (conteneur relais, même base)…"
  compose_relais up -d --no-build --no-deps relais || { echec "Le conteneur relais n'a pas démarré."; return 1; }
  wait_healthy 180 relais || { echec "La nouvelle version ne répond pas (santé du relais : $(service_sante relais))."; return 1; }
  VERSION_NOUVELLE=$(app_version relais)
  bascule_set version_nouvelle "$VERSION_NOUVELLE"
  ok "Nouvelle version $VERSION_NOUVELLE en bonne santé à côté de l'ancienne."
  caddy_joint relais || { echec "Caddy ne joint pas le relais par le réseau interne."; return 1; }
  avant=$(version_publique)
  bascule_set phase bascule
  info "Bascule de Caddy vers la nouvelle version (sans coupure)…"
  caddy_vers relais || { echec "Caddy a refusé la nouvelle configuration (il garde l'ancienne)."; return 1; }
  caddy_sert relais || { echec "La configuration active de Caddy n'envoie pas au relais."; return 1; }
  if [[ -n $avant ]]; then
    # l'accès public répondait avant : il doit répondre après, avec la nouvelle version (quelques essais)
    local i
    for i in 1 2 3 4 5; do
      vpub=$(version_publique)
      [[ -n $vpub && $vpub == "$VERSION_NOUVELLE" ]] && break
      sleep 2
    done
    [[ -n $vpub && $vpub == "$VERSION_NOUVELLE" ]] || { echec "Après la bascule, l'accès HTTPS local ne sert pas la nouvelle version (« ${vpub:-sans réponse} »)."; return 1; }
  fi
  ok "Caddy sert la nouvelle version."
  return 0
}

# revient à la situation d'avant la bascule : Caddy vers app (ancienne version, reprise si elle était en retrait),
# relais arrêté et retiré, état effacé. Rend 1 si Caddy n'a pas pu revenir à app (le relais est alors gardé).
bascule_abandonner() {
  local phase
  phase=$(bascule_get phase)
  if [[ $(caddy_amont) == relais || $phase == bascule ]]; then
    if ! caddy_vers app && ! caddy_sert app; then
      warn "Caddy ne revient pas à l'ancienne version par rechargement : redémarrage de Caddy (une à deux secondes)."
      compose up -d --no-build --force-recreate caddy >/dev/null 2>&1 || true
    fi
    if ! caddy_sert app; then
      warn "Caddy n'a pas pu revenir à l'ancienne version : le relais (nouvelle version) reste en service."
      return 1
    fi
    bascule_set amont app
  fi
  [[ $(bascule_get retrait) == 1 ]] && signaler app HUP
  relais_retirer
  bascule_minuterie_annuler
  bascule_effacer
  return 0
}

# fin de la bascule : la nouvelle image reprend le service « app » (recréé pendant que le relais sert), Caddy revient
# à app, le relais se retire puis s'arrête. Sans coupure. Rend 1 si quelque chose résiste (le relais sert alors toujours).
bascule_terminer() {
  local v phase
  bascule_minuterie_annuler
  phase=$(bascule_get phase)
  if [[ ($phase == demarrage || $phase == bascule) && $(caddy_amont_reel) == app ]]; then
    # 3.0.1 : bascule interrompue avant que Caddy ne serve le relais (ou revenue sur app sans pouvoir le confirmer) :
    # la version en service (app) reste, le relais s'arrête ; « latest » la suit, pour qu'un redémarrage ne change rien
    info "Bascule précédente interrompue avant le passage de Caddy à la nouvelle version : l'ancienne reste en service, le relais s'arrête."
    bascule_abandonner || return 1
    docker image tag "$(service_image app)" "$IMAGE:latest" 2>/dev/null || true
    ok "Bascule précédente refermée : Grimoire de la Guilde $(app_version app) en service (service app)."
    return 0
  fi
  if [[ -z $(service_cid relais) || $(service_sante relais) != healthy ]]; then
    # relais absent (serveur redémarré pendant la fenêtre, conteneur arrêté) : app sert ; s'il n'a pas la nouvelle
    # image, nouvelle bascule complète vers elle
    relais_retirer
    if [[ $(caddy_amont) == relais ]] || ! caddy_sert app; then caddy_vers app || compose up -d --no-build --force-recreate caddy >/dev/null 2>&1 || true; fi
    bascule_set amont app
    if [[ $(service_image app) == "$(image_id "$IMAGE:latest")" ]]; then bascule_effacer; return 0; fi
    info "Le relais ne tourne plus : nouvelle bascule vers $(bascule_get version_nouvelle)…"
    if ! bascule_vers_relais; then
      bascule_abandonner || return 1
      # l'ancienne version reste en service : l'étiquette « latest » la suit, pour qu'un redémarrage ne change rien
      docker image tag "$(service_image app)" "$IMAGE:latest" 2>/dev/null || true
      warn "La nouvelle version ne démarre pas : l'ancienne reste en service. Relance update.sh pour réessayer."
      return 1
    fi
    sait_se_retirer app && signaler app USR2 && bascule_set retrait 1
  fi
  bascule_set phase fin
  info "La nouvelle version reprend le service « app » (le relais sert pendant ce temps)…"
  compose up -d --no-build --no-deps app || { warn "Le service app n'a pas été recréé : le relais reste en service (relance --terminer)."; return 1; }
  wait_healthy 180 app || { warn "Le service app ne répond pas : le relais reste en service (relance --terminer)."; compose logs --tail 30 app >&2 || true; return 1; }
  caddy_vers app && caddy_sert app || { warn "Caddy n'a pas pu revenir au service app : le relais reste en service (relance --terminer)."; return 1; }
  # le relais ferme ses flux temps réel (les navigateurs se reconnectent à app), finit ses requêtes, puis s'arrête
  sait_se_retirer relais && signaler relais USR2
  sleep "${BASCULE_DRAIN:-3}"
  relais_retirer
  bascule_effacer
  v=$(app_version app)
  VERSION_NOUVELLE=$v maj_noter termine
  ok "Fenêtre de retour fermée : Grimoire de la Guilde $v en service (service app)."
  # Caddy lui-même a changé (nouvelle image, Caddyfile modifié) : recréé maintenant (une à deux secondes)
  caddy_a_jour
  docker image prune -f >/dev/null 2>&1 || true
  return 0
}

# Caddy recréé seulement s'il a changé : image plus récente ou réglages du service (compose le décide), Caddyfile
# modifié (fichier monté : vu seulement par un nouveau conteneur ; empreinte notée à l'installation de ce Caddyfile)
caddy_a_jour() {
  local h
  h=$(sha256sum "$DEPLOY_DIR/Caddyfile" 2>/dev/null | cut -d' ' -f1)
  if [[ -n $h ]] && ! compose exec -T caddy sha256sum /etc/caddy/Caddyfile 2>/dev/null | grep -q "^$h"; then
    info "Le Caddyfile a changé : Caddy redémarre (une à deux secondes)."
    compose up -d --no-build --no-deps --force-recreate caddy >/dev/null || warn "Caddy n'a pas redémarré."
  else
    compose up -d --no-build --no-deps caddy >/dev/null 2>&1 || true
  fi
}

# retour instantané à la version d'avant pendant la fenêtre : Caddy revient à app (ancienne version, toujours en
# marche), qui reprend ses minuteries ; le relais (nouvelle version) se retire et s'arrête ; « latest » = l'ancienne
bascule_retour() {
  local ancienne v
  bascule_ouverte || die "Aucune fenêtre de retour ouverte (la bascule est finie ou n'a pas eu lieu). Pour revenir à une version précédente : update.sh --archive avec son archive ; pour les données : restore.sh."
  [[ $(bascule_get phase) == fenetre ]] || die "La bascule n'est pas en fenêtre de retour (phase : $(bascule_get phase)) : voir update.sh --etat."
  [[ $(service_sante app) == healthy ]] || die "L'ancienne version ne répond plus (santé : $(service_sante app)) : retour impossible sans redémarrage. La nouvelle version reste en service."
  info "Retour à la version $(bascule_get version_ancienne) (Caddy rechargé, sans coupure)…"
  caddy_vers app && caddy_sert app || die "Caddy n'a pas pu revenir à l'ancienne version : la nouvelle reste en service."
  bascule_minuterie_annuler
  signaler app HUP
  sait_se_retirer relais && signaler relais USR2
  sleep "${BASCULE_DRAIN:-3}"
  relais_retirer
  ancienne=$(bascule_get ancienne)
  if [[ -n $ancienne ]]; then
    docker image tag "$ancienne" "$IMAGE:latest" 2>/dev/null || warn "Étiquette latest non remise sur l'ancienne image."
  fi
  local sauvegarde
  sauvegarde=$(bascule_get sauvegarde)
  bascule_effacer
  v=$(app_version app)
  MAJ_AVANT=$v maj_noter retour
  ok "Retour fait : Grimoire de la Guilde ${v:-$(bascule_get version_ancienne)} de nouveau en service."
  warn "La nouvelle version a pu modifier la base (migrations, ajouts compatibles), comme lors d'un retour arrière classique."
  [[ -n $sauvegarde ]] && warn "Si des données semblent abîmées : sudo $DEPLOY_DIR/restore.sh $sauvegarde"
  return 0
}

bascule_etat() {
  if ! bascule_ouverte; then
    echo "Aucune bascule en cours. Service app : $(service_sante app) ($(app_version app))."
    return 0
  fi
  local fin reste
  fin=$(bascule_get fin)
  echo "Bascule en cours : phase $(bascule_get phase), Caddy → $(caddy_amont) (configuration active : $(caddy_amont_reel || true))."
  echo "  ancienne version $(bascule_get version_ancienne) (app : $(service_sante app)), nouvelle $(bascule_get version_nouvelle) (relais : $(service_sante relais))."
  if [[ $fin =~ ^[0-9]+$ ]]; then
    reste=$(((fin - $(date +%s) + 59) / 60))
    ((reste < 0)) && reste=0
    echo "  fenêtre de retour : encore $reste min (sudo $DEPLOY_DIR/update.sh --retour), puis fin automatique (--terminer pour la fermer tout de suite)."
  fi
}

case $ACTION in
  etat)
    [[ $MODE == docker ]] || die "La bascule sans coupure demande l'installation Docker."
    bascule_etat
    exit 0
    ;;
  retour | terminer)
    [[ $MODE == docker ]] || die "La bascule sans coupure demande l'installation Docker."
    take_lock update
    # une restauration en cours a la main (elle interrompt elle-même la bascule)
    if [[ -e $LOCK_DIR/grimoire-restore.lock ]] && ! flock -n "$LOCK_DIR/grimoire-restore.lock" true 2>/dev/null; then die "Une restauration est en cours."; fi
    if [[ $ACTION == retour ]]; then bascule_retour; exit 0; fi
    if ! bascule_ouverte; then ok "Aucune bascule en cours."; exit 0; fi
    bascule_terminer || die "La fin de la bascule n'a pas abouti (voir ci-dessus) ; le site reste servi. Relance : sudo $DEPLOY_DIR/update.sh --terminer"
    exit 0
    ;;
esac

take_lock update
if [[ $MODE == docker ]] && { bascule_ouverte || [[ -n $(service_cid relais) ]]; }; then
  info "Une fenêtre de retour est encore ouverte : elle est fermée d'abord."
  bascule_ouverte || bascule_set phase fin
  bascule_terminer || die "La bascule précédente n'a pas pu être terminée (voir ci-dessus) : rien d'autre n'a été fait."
fi
if [[ -n $NEW_ARCHIVE || $MODE == native ]]; then
  command -v rsync >/dev/null 2>&1 || die "rsync est nécessaire : sudo apt install rsync"
fi
BACKUP_DIR=$(env_get BACKUP_DIR /var/backups/grimoire)
MAJ_AVANT=$(app_version "$([[ $MODE == docker ]] && service_vivant || echo app)" 2>/dev/null || true)
maj_noter debut

avail=$(df -PB1 "$ROOT_DIR" | awk 'NR == 2 { print $4 }')
((avail > 2 * 1024 * 1024 * 1024)) || warn "Moins de 2 Go libres sur le disque : la construction peut échouer (docker system prune -f libère de la place)."

# ---------------------------------------------------------------- 1. sauvegarde
backup_file=''
if ((DO_BACKUP)); then
  info "Sauvegarde avant mise à jour…"
  "$DEPLOY_DIR/backup.sh" --manual --no-offsite || die "La sauvegarde a échoué : mise à jour annulée (rien n'a changé)."
  backup_file=$(find "$BACKUP_DIR/manuelle" -maxdepth 1 -name 'grimoire-*.tar.gz' | sort | tail -n 1)
  maj_noter sauvegarde
else
  warn "Mise à jour sans sauvegarde préalable (--no-backup)."
fi

# ---------------------------------------------------------------- 2. état actuel (pour revenir en arrière)
SNAP=''
# shellcheck disable=SC2329 # appelée par trap
cleanup() {
  if [[ -n $SNAP && -d $SNAP ]]; then rm -rf -- "$SNAP"; fi
  return 0
}
trap cleanup EXIT
had_image=0
if [[ $MODE == docker ]]; then
  if docker image inspect "$IMAGE:latest" >/dev/null 2>&1; then
    docker image tag "$IMAGE:latest" "$IMAGE:precedente"
    had_image=1
  fi
else
  SNAP=$(mktemp -d /var/tmp/grimoire-code-precedent.XXXXXX)
  rsync -a --delete --exclude=/node_modules --exclude=/deploy/data --exclude=/deploy/.env "$ROOT_DIR/" "$SNAP/"
fi
caddy_before=$(cat "$DEPLOY_DIR/Caddyfile" "$COMPOSE_FILE" 2>/dev/null | sha256sum)

# ---------------------------------------------------------------- 3. nouveau code
if ((RECONSTRUIRE)); then
  ok "Même code ($(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' "$ROOT_DIR/package.json" | head -n 1)) : reconstruction de l'image pour les correctifs de Node.js et de Debian."
elif [[ -n $NEW_ARCHIVE ]]; then
  [[ -f $NEW_ARCHIVE ]] || die "Archive introuvable : $NEW_ARCHIVE"
  info "Déballage de $NEW_ARCHIVE…"
  src=$(mktemp -d /var/tmp/grimoire-maj.XXXXXX)
  tar --extract --file "$NEW_ARCHIVE" --directory "$src" --no-same-owner || { rm -rf -- "$src"; die "Archive illisible."; }
  top=$(find "$src" -maxdepth 3 -name package.json -not -path '*/node_modules/*' -printf '%h\n' | awk '{ print length, $0 }' | sort -n | head -n 1 | cut -d' ' -f2-)
  [[ -n $top && -f $top/deploy/docker-compose.yml ]] || { rm -rf -- "$src"; die "Cette archive ne contient pas le Grimoire (package.json et deploy/ introuvables)."; }
  # --chown : les fichiers copiés appartiennent au propriétaire du dépôt ; deploy/data et .env ne sont pas touchés
  rsync -a --delete --chown="$(stat -c %U:%G "$ROOT_DIR")" \
    --exclude=/.git --exclude=/node_modules --exclude=/deploy/.env --exclude=/deploy/data "$top/" "$ROOT_DIR/"
  rm -rf -- "$src"
  ok "Code mis à jour depuis l'archive."
elif [[ -d $ROOT_DIR/.git ]]; then
  old=$(as_owner git -C "$ROOT_DIR" rev-parse HEAD)
  info "Récupération du code (git pull)…"
  as_owner git -C "$ROOT_DIR" pull --ff-only ||
    die "git pull a échoué (modifications locales ? accès au dépôt ?). Rien n'a été redémarré. Voir : git -C $ROOT_DIR status"
  new=$(as_owner git -C "$ROOT_DIR" rev-parse HEAD)
  if [[ $old == "$new" ]]; then
    ok "Le code est déjà à jour ($(as_owner git -C "$ROOT_DIR" log -1 --format='%h %s')) : reconstruction pour les correctifs de sécurité."
  else
    ok "Nouveautés :"
    as_owner git -C "$ROOT_DIR" log --oneline --no-decorate "$old..$new" | head -n 20 | sed 's/^/     /'
  fi
else
  die "$ROOT_DIR n'est pas un dépôt git : fournis la nouvelle version avec --archive fichier.tar.gz"
fi

# ---------------------------------------------------------------- 4. construction et redémarrage
rollback() {
  warn "La nouvelle version ne répond pas. Derniers messages :"
  if [[ $MODE == docker ]]; then compose logs --tail 60 app >&2 || true; else journalctl -u grimoire -n 60 --no-pager >&2 || true; fi
  if [[ $MODE == docker ]]; then
    ((had_image)) || die "Pas d'image précédente pour revenir en arrière."
    warn "Retour à l'image précédente…"
    docker image tag "$IMAGE:precedente" "$IMAGE:latest"
    compose up -d --no-build app
  else
    warn "Retour au code précédent…"
    rsync -a --delete --exclude=/node_modules --exclude=/deploy/data --exclude=/deploy/.env "$SNAP/" "$ROOT_DIR/"
    native_build
    systemctl restart grimoire.service
  fi
  if wait_healthy 120; then
    warn "Retour arrière réussi : l'ancienne version tourne de nouveau."
  else
    warn "L'ancienne version ne redémarre pas non plus."
  fi
  [[ -n $backup_file ]] && warn "Si des données semblent abîmées : sudo $DEPLOY_DIR/restore.sh $backup_file"
  maj_noter echec
  die "Mise à jour échouée. Signale les messages ci-dessus au développeur."
}

native_build() {
  as_owner npm --prefix "$ROOT_DIR" ci --no-audit --no-fund
  if [[ -f $ROOT_DIR/scripts/build.mjs ]]; then as_owner node "$ROOT_DIR/scripts/build.mjs"; fi
  as_owner npm --prefix "$ROOT_DIR" prune --omit=dev --no-audit --no-fund
}

if [[ $MODE == docker ]]; then
  info "Construction de la nouvelle image (le site reste en ligne)…"
  maj_noter construction
  compose build --pull app || { maj_noter echec; die "La construction a échoué : l'ancienne version tourne toujours, rien n'a été redémarré."; }
  compose pull --quiet caddy || warn "Impossible de récupérer la dernière image de Caddy (on garde l'actuelle)."
  # ------------------------------------------------------------ 4. bascule sans coupure (2.13)
  if bascule_possible; then
    VERSION_NOUVELLE=''
    maj_noter bascule
    if bascule_vers_relais; then
      # l'ancienne version se met en retrait : flux temps réel fermés (les navigateurs se reconnectent à la nouvelle),
      # minuteries suspendues ; elle répond toujours, pour un retour instantané
      minutes=$(fenetre_minutes)
      if sait_se_retirer app && signaler app USR2; then
        bascule_set retrait 1 || true
      else
        minutes=0 # version d'avant la 2.13 (ou signal refusé) : pas de fenêtre, la nouvelle reprend app tout de suite
      fi
      if ((minutes > 0)); then
        bascule_set fin "$(($(date +%s) + minutes * 60))" || true
        bascule_set phase fenetre || true
        bascule_programmer "$minutes" || warn "Fin automatique non programmée : lance « sudo $DEPLOY_DIR/update.sh --terminer » une fois satisfait."
        maj_noter fenetre
        ok "Grimoire de la Guilde $VERSION_NOUVELLE en service, sans coupure."
        printf '%s\n' "Retour instantané possible pendant $minutes min : sudo $DEPLOY_DIR/update.sh --retour"
        printf '%s\n' "Ensuite, tout seul : la nouvelle version reprend le service « app » et l'ancienne s'arrête (sudo $DEPLOY_DIR/update.sh --terminer pour le faire tout de suite)."
      else
        bascule_terminer || warn "La fin de la bascule n'a pas abouti : le relais sert la nouvelle version (sudo $DEPLOY_DIR/update.sh --terminer pour réessayer)."
      fi
      [[ -n $backup_file ]] && printf '%s\n' "Sauvegarde d'avant mise à jour : $backup_file"
      check_public || true
      "$DEPLOY_DIR/admin.sh" doctor || warn "Le bilan de santé signale un point à corriger (voir ci-dessus)."
      exit 0
    fi
    warn "Bascule sans coupure impossible ($RAISON) : retour à la situation d'avant, puis méthode habituelle."
    bascule_abandonner || die "Caddy sert la nouvelle version par le relais et n'a pas pu revenir en arrière : rien d'autre n'a été fait. Voir : sudo $DEPLOY_DIR/update.sh --etat"
  else
    info "Mise à jour par redémarrage ($RAISON)."
  fi
  # ------------------------------------------------------------ 5. méthode habituelle
  maj_noter redemarrage
  info "Redémarrage…"
  compose up -d --no-build --remove-orphans
  caddy_after=$(cat "$DEPLOY_DIR/Caddyfile" "$COMPOSE_FILE" 2>/dev/null | sha256sum)
  if [[ $caddy_before != "$caddy_after" ]]; then
    # le Caddyfile est monté comme fichier : un nouveau fichier n'est vu qu'après recréation du conteneur
    compose up -d --no-build --force-recreate caddy
  fi
else
  info "Installation des dépendances et construction du client…"
  native_build || rollback
  systemctl restart grimoire.service
fi

info "Contrôle de santé…"
wait_healthy 180 || rollback
VERSION_NOUVELLE=$(app_version)
maj_noter termine
ok "Grimoire de la Guilde $VERSION_NOUVELLE en service."
if [[ $MODE == docker ]]; then
  docker image prune -f >/dev/null 2>&1 || true
  check_public || true
fi
[[ -n $backup_file ]] && printf '%s\n' "Sauvegarde d'avant mise à jour : $backup_file"
# bilan de santé (informatif : la mise à jour est faite quoi qu'il dise)
"$DEPLOY_DIR/admin.sh" doctor || warn "Le bilan de santé signale un point à corriger (voir ci-dessus)."
exit 0
