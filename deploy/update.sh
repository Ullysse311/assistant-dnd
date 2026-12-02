#!/usr/bin/env bash
# Mise à jour de Grimoire de la Guilde, sans perte de données :
#   1. sauvegarde complète (backup.sh --manual),
#   2. récupération du nouveau code (git pull, ou archive fournie avec --archive),
#   3. construction de la nouvelle image (l'ancienne version continue de tourner pendant ce temps),
#   4. redémarrage (quelques secondes de coupure ; les clients se reconnectent seuls),
#   5. contrôle de santé, et retour automatique à l'image précédente si la nouvelle ne répond pas.
#
# Utilisation (en root) :
#   sudo /opt/grimoire/deploy/update.sh
#   sudo /opt/grimoire/deploy/update.sh --archive /root/grimoire-0.2.0.tar.gz
#   options : --no-backup (déconseillé)   --yes (sans question)
#
# Même sans nouveau code, relancer ce script reconstruit l'image avec les derniers correctifs de sécurité
# de Node.js et de Debian (image de base récupérée à nouveau).
set -euo pipefail
# shellcheck source-path=SCRIPTDIR source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

usage() { print_header "${BASH_SOURCE[0]}"; }

NEW_ARCHIVE='' DO_BACKUP=1 ASSUME_YES=0
while (($#)); do
  case $1 in
    --archive)
      [[ $# -ge 2 ]] || die "--archive attend un fichier .tar.gz"
      NEW_ARCHIVE=$(readlink -f "$2")
      shift
      ;;
    --no-backup) DO_BACKUP=0 ;;
    --yes | -y) ASSUME_YES=1 ;;
    -h | --help) usage; exit 0 ;;
    *) die "Option inconnue : $1 (voir --help)" ;;
  esac
  shift
done
export ASSUME_YES

need_root
detect_mode
check_env
take_lock update
if [[ -n $NEW_ARCHIVE || $MODE == native ]]; then
  command -v rsync >/dev/null 2>&1 || die "rsync est nécessaire : sudo apt install rsync"
fi
BACKUP_DIR=$(env_get BACKUP_DIR /var/backups/grimoire)

avail=$(df -PB1 "$ROOT_DIR" | awk 'NR == 2 { print $4 }')
((avail > 2 * 1024 * 1024 * 1024)) || warn "Moins de 2 Go libres sur le disque : la construction peut échouer (docker system prune -f libère de la place)."

# ---------------------------------------------------------------- 1. sauvegarde
backup_file=''
if ((DO_BACKUP)); then
  info "Sauvegarde avant mise à jour…"
  "$DEPLOY_DIR/backup.sh" --manual --no-offsite || die "La sauvegarde a échoué : mise à jour annulée (rien n'a changé)."
  backup_file=$(find "$BACKUP_DIR/manuelle" -maxdepth 1 -name 'grimoire-*.tar.gz' | sort | tail -n 1)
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
if [[ -n $NEW_ARCHIVE ]]; then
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
  die "Mise à jour échouée. Signale les messages ci-dessus au développeur."
}

native_build() {
  as_owner npm --prefix "$ROOT_DIR" ci --no-audit --no-fund
  if [[ -f $ROOT_DIR/scripts/build.mjs ]]; then as_owner node "$ROOT_DIR/scripts/build.mjs"; fi
  as_owner npm --prefix "$ROOT_DIR" prune --omit=dev --no-audit --no-fund
}

if [[ $MODE == docker ]]; then
  info "Construction de la nouvelle image (le site reste en ligne)…"
  compose build --pull app || die "La construction a échoué : l'ancienne version tourne toujours, rien n'a été redémarré."
  compose pull --quiet caddy || warn "Impossible de récupérer la dernière image de Caddy (on garde l'actuelle)."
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
ok "Grimoire de la Guilde $(app_version) en service."
if [[ $MODE == docker ]]; then
  docker image prune -f >/dev/null 2>&1 || true
  check_public || true
fi
[[ -n $backup_file ]] && printf '%s\n' "Sauvegarde d'avant mise à jour : $backup_file"
# bilan de santé (informatif : la mise à jour est faite quoi qu'il dise)
"$DEPLOY_DIR/admin.sh" doctor || warn "Le bilan de santé signale un point à corriger (voir ci-dessus)."
exit 0
