#!/usr/bin/env bash
# Raccourci vers la CLI d'administration (scripts/admin.mjs), avec ou sans Docker.
#
# Utilisation (en root) :
#   sudo /opt/grimoire/deploy/admin.sh --help
#   sudo /opt/grimoire/deploy/admin.sh invite --admin
#   sudo /opt/grimoire/deploy/admin.sh list-users
#   sudo /opt/grimoire/deploy/admin.sh reset-password julien
#   sudo /opt/grimoire/deploy/admin.sh reset-link remy      (lien de réinitialisation à envoyer, usage unique)
#   sudo /opt/grimoire/deploy/admin.sh audit                (journal d'administration)
set -euo pipefail
# shellcheck source-path=SCRIPTDIR source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

need_root
detect_mode
[[ -f $ENV_FILE ]] || die "Fichier $ENV_FILE introuvable."

if [[ $MODE == docker ]]; then
  app_running || die "L'application ne tourne pas (cd $DEPLOY_DIR && docker compose up -d)."
  # 2.13 : pendant la fenêtre de retour d'une mise à jour, la version en service est celle du conteneur relais
  svc=$(service_vivant)
  # terminal interactif : saisie du mot de passe sans écho ; sinon (tube, cron) : -T
  if [[ -t 0 && -t 1 ]]; then
    exec docker compose --project-directory "$DEPLOY_DIR" -f "$COMPOSE_FILE" --env-file "$ENV_FILE" --profile bascule exec "$svc" node scripts/admin.mjs "$@"
  fi
  exec docker compose --project-directory "$DEPLOY_DIR" -f "$COMPOSE_FILE" --env-file "$ENV_FILE" --profile bascule exec -T "$svc" node scripts/admin.mjs "$@"
fi
cd "$ROOT_DIR"
exec runuser -u grimoire -- env HOME=/var/lib/grimoire DATA_DIR="$(data_dir)" BASE_URL="$(env_get BASE_URL)" LOG_LEVEL=warn \
  node "$ROOT_DIR/scripts/admin.mjs" "$@"
