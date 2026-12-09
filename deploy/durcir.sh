#!/usr/bin/env bash
# Durcissement de l'hôte (3.2, SV4) : mises à jour de sécurité automatiques, pare-feu (SSH, 80 et 443 seulement),
# protection de SSH contre les essais répétés (fail2ban), image du Grimoire à jour (Node.js, Debian), redémarrage en
# attente, reconstruction hebdomadaire facultative de l'image. RIEN NE CHANGE TOUT SEUL : une mise à jour (update.sh)
# n'appelle jamais ce script ; chaque changement est une commande explicite, réversible.
#
# Utilisation (en root) :
#   sudo /opt/grimoire/deploy/durcir.sh --verifier     lecture seule : rapport point par point (aussi dans le bilan de santé)
#   sudo /opt/grimoire/deploy/durcir.sh --appliquer    met en place ce qui manque (paquets, réglages, règles du pare-feu)
#        --appliquer --image-hebdo                     et la reconstruction de l'image chaque dimanche à 5 h 30
#                                                      (update.sh --reconstruire : bascule sans coupure, retour
#                                                      automatique à l'image précédente si la santé échoue)
#   sudo /opt/grimoire/deploy/durcir.sh --retirer      défait exactement ce que --appliquer a fait (règles ajoutées,
#                                                      fichiers créés, pare-feu remis dans son état d'avant)
#
# Garanties : la configuration de SSH (sshd_config) n'est JAMAIS modifiée ; avant d'activer le pare-feu, les ports SSH
# (ceux de « sshd -T » et celui de la connexion en cours) sont autorisés ; sans port SSH connu, le pare-feu n'est pas
# touché. Ce que --appliquer change est noté dans /var/lib/grimoire-durcir/etat, lu par --retirer.
set -euo pipefail
# shellcheck source-path=SCRIPTDIR source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

usage() { print_header "${BASH_SOURCE[0]}"; }

ACTION='' IMAGE_HEBDO=0
while (($#)); do
  case $1 in
    --verifier) ACTION=verifier ;;
    --appliquer) ACTION=appliquer ;;
    --retirer) ACTION=retirer ;;
    --image-hebdo) IMAGE_HEBDO=1 ;;
    -h | --help) usage; exit 0 ;;
    *) die "Option inconnue : $1 (voir --help)" ;;
  esac
  shift
done
[[ -n $ACTION ]] || { usage; exit 2; }
need_root

# racine du système (réglable seulement pour les tests : faux hôte)
SYS=${GRIMOIRE_SYSTEME:-}
APT_CONF=$SYS/etc/apt/apt.conf.d
JAIL=$SYS/etc/fail2ban/jail.d/grimoire.local
CRON_IMAGE=$SYS/etc/cron.d/grimoire-image
ETAT_DIR=$SYS/var/lib/grimoire-durcir
ETAT=$ETAT_DIR/etat
REBOOT=$SYS/var/run/reboot-required
AGE_IMAGE_MAX=35

etat_add() { mkdir -p "$ETAT_DIR" && chmod 700 "$ETAT_DIR" && printf '%s\n' "$*" >>"$ETAT"; }
a_paquet() { dpkg -s "$1" >/dev/null 2>&1; }

# ports SSH : ceux que sshd écoute, et celui de la connexion en cours (si on passe par SSH)
ports_ssh() {
  {
    sshd -T 2>/dev/null | awk '$1 == "port" { print $2 }' || true
    if [[ -n ${SSH_CONNECTION:-} ]]; then awk '{ print $4 }' <<<"$SSH_CONNECTION"; fi
  } | { grep -E '^[0-9]+$' || true; } | sort -un
}

# ports ouverts par ufw en entrée (« 22/tcp », « 80/tcp », « 443 »…), un par ligne
ports_ufw() {
  ufw status 2>/dev/null | awk 'NR > 3 && $2 ~ /^(ALLOW|LIMIT)/ && $NF !~ /\(v6\)/ { print $1 }' | sed 's/ (v6)//' | sort -u
}

# ---------------------------------------------------------------- vérification (lecture seule)
verifier() {
  local ok_maj=0 ok_fw=0 ok_f2b=0 extra='' p ports age cree node debian v rb hebdo pw nb=0
  # 1. mises à jour de sécurité automatiques
  if a_paquet unattended-upgrades && grep -qs 'Unattended-Upgrade "1"' "$APT_CONF"/20auto-upgrades && systemctl is-enabled --quiet unattended-upgrades 2>/dev/null; then ok_maj=1; fi
  # 2. pare-feu : actif, entrée refusée par défaut, seulement SSH, 80, 443
  if command -v ufw >/dev/null 2>&1 && ufw status verbose 2>/dev/null | grep '^Status: active' >/dev/null; then
    if ufw status verbose 2>/dev/null | grep -E 'Default: deny \(incoming\)' >/dev/null; then ok_fw=1; fi
    ports=$(ports_ssh | tr '\n' ' ')
    for p in $(ports_ufw); do
      case ${p%%/*} in 80 | 443) ;; *) [[ " $ports " == *" ${p%%/*} "* ]] || extra+="${p} " ;; esac
    done
    [[ -n $extra ]] && ok_fw=0
  fi
  # 3. protection de SSH contre les essais répétés
  if a_paquet fail2ban && fail2ban-client status sshd >/dev/null 2>&1; then ok_f2b=1; fi
  # 4. connexion SSH par mot de passe (information : ce script ne la change jamais)
  pw=$(sshd -T 2>/dev/null | awk '$1 == "passwordauthentication" { print $2 }' || true)
  # 5. image du Grimoire : âge, Node.js, Debian
  age='' node='' debian=''
  cree=$(docker image inspect -f '{{.Created}}' grimoire-app:latest 2>/dev/null || true)
  if [[ -n $cree ]]; then
    age=$((($(date +%s) - $(date -d "$cree" +%s 2>/dev/null || date +%s)) / 86400))
    v=$(docker run --rm --entrypoint sh grimoire-app:latest -c 'node -v; cat /etc/debian_version' 2>/dev/null || true)
    node=$(sed -n 1p <<<"$v")
    debian=$(sed -n 2p <<<"$v")
  fi
  rb=0
  [[ -f $REBOOT ]] && rb=1
  hebdo=0
  [[ -f $CRON_IMAGE ]] && hebdo=1

  echo "@@DURCIR"
  echo "date=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "maj_auto=$ok_maj"
  echo "pare_feu=$ok_fw"
  echo "pare_feu_en_trop=${extra% }"
  echo "ssh_protection=$ok_f2b"
  echo "ssh_ports=$(ports_ssh | tr '\n' ' ' | sed 's/ $//')"
  echo "ssh_mot_de_passe=${pw:-?}"
  echo "image_age_jours=$age"
  echo "image_node=$node"
  echo "image_debian=$debian"
  echo "redemarrage_requis=$rb"
  echo "image_hebdo=$hebdo"
  ((ok_maj)) && ok "Mises à jour de sécurité automatiques : actives." || { warn "Mises à jour de sécurité automatiques : absentes ou coupées."; nb=$((nb + 1)); }
  if ((ok_fw)); then ok "Pare-feu : actif, seulement SSH, 80 et 443."
  elif [[ -n $extra ]]; then warn "Pare-feu : ports ouverts en trop : ${extra% } (à fermer : sudo ufw delete allow <port>)."; nb=$((nb + 1))
  else warn "Pare-feu : inactif ou entrée non refusée par défaut."; nb=$((nb + 1)); fi
  ((ok_f2b)) && ok "Protection de SSH contre les essais répétés (fail2ban) : active." || { warn "Protection de SSH contre les essais répétés : absente."; nb=$((nb + 1)); }
  [[ $pw == no ]] && ok "SSH : connexion par clé uniquement." || warn "SSH : connexion par mot de passe autorisée (ce script ne la change pas : guide de déploiement, § 12)."
  if [[ -z $cree ]]; then warn "Image grimoire-app:latest introuvable (installation sans Docker ?)."
  elif ((age > AGE_IMAGE_MAX)); then warn "Image construite il y a $age jours (Node.js ${node:-?}, Debian ${debian:-?}) : reconstruis-la (sudo $DEPLOY_DIR/update.sh --reconstruire) pour les correctifs."; nb=$((nb + 1))
  else ok "Image construite il y a $age jours (Node.js ${node:-?}, Debian ${debian:-?})."; fi
  ((rb)) && warn "Le système attend un redémarrage (mises à jour de sécurité) : à faire à un moment calme." || true
  ((hebdo)) && ok "Reconstruction hebdomadaire de l'image : programmée." || true
  echo "a_corriger=$nb"
  # repère pour le bilan de santé (écrit par l'application elle-même, sans gravité s'il échoue)
  if [[ -f $ENV_FILE ]] && [[ -z ${GRIMOIRE_SANS_REPERE:-} ]]; then
    detect_mode >/dev/null 2>&1 || return 0
    run_app_node scripts/backup.mjs --mark-hote "$(printf '{"date":"%s","majAuto":%s,"pareFeu":%s,"pareFeuEnTrop":"%s","sshProtection":%s,"motDePasseSsh":"%s","imageAgeJours":%s,"redemarrageRequis":%s,"imageHebdo":%s,"aCorriger":%s}' \
      "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$ok_maj" "$ok_fw" "${extra% }" "$ok_f2b" "${pw:-?}" "${age:-null}" "$rb" "$hebdo" "$nb")" >/dev/null 2>&1 || true
  fi
}

# ---------------------------------------------------------------- application (réversible)
appliquer() {
  local manque=() p ports avant
  [[ -f $ETAT ]] && grep -q '^applique=' "$ETAT" && info "Un --appliquer précédent est noté : seul ce qui manque encore est fait."
  for p in unattended-upgrades fail2ban ufw; do a_paquet "$p" || manque+=("$p"); done
  if ((${#manque[@]})); then
    info "Installation : ${manque[*]}…"
    DEBIAN_FRONTEND=noninteractive apt-get install -y -q "${manque[@]}" >/dev/null || die "Installation impossible (${manque[*]}) : rien d'autre n'a été fait."
    etat_add "paquets=${manque[*]}"
  fi
  # mises à jour de sécurité automatiques (fichiers créés seulement s'ils manquent)
  mkdir -p "$APT_CONF"
  if [[ ! -f $APT_CONF/20auto-upgrades ]]; then
    printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\nAPT::Periodic::AutocleanInterval "7";\n' >"$APT_CONF/20auto-upgrades"
    etat_add "fichier=$APT_CONF/20auto-upgrades"
  fi
  if [[ ! -f $APT_CONF/52grimoire-unattended ]]; then
    printf '// Grimoire de la Guilde : mises à jour de sécurité automatiques (deploy/durcir.sh)\nUnattended-Upgrade::Automatic-Reboot "false";\nUnattended-Upgrade::Remove-Unused-Kernel-Packages "true";\n' >"$APT_CONF/52grimoire-unattended"
    etat_add "fichier=$APT_CONF/52grimoire-unattended"
  fi
  systemctl enable --now unattended-upgrades >/dev/null 2>&1 || true
  ok "Mises à jour de sécurité automatiques en place."
  # fail2ban (SSH)
  if [[ ! -f $JAIL ]]; then
    mkdir -p "$(dirname "$JAIL")"
    printf '# Grimoire de la Guilde : essais de connexion SSH répétés (deploy/durcir.sh)\n[DEFAULT]\nbantime = 1h\nfindtime = 10m\nmaxretry = 5\nbantime.increment = true\n\n[sshd]\nenabled = true\nbackend = systemd\n' >"$JAIL"
    if fail2ban-client -t >/dev/null 2>&1; then
      etat_add "fichier=$JAIL"
    else
      rm -f -- "$JAIL"
      warn "Configuration fail2ban refusée (fail2ban-client -t) : non installée."
    fi
  fi
  systemctl enable fail2ban >/dev/null 2>&1 || true
  systemctl restart fail2ban >/dev/null 2>&1 || true
  ok "Protection de SSH contre les essais répétés en place."
  # pare-feu : SSH d'abord (jamais sans port connu), puis 80 et 443, puis activation
  ports=$(ports_ssh)
  if [[ -z $ports ]]; then
    warn "Port SSH inconnu (sshd -T muet, pas de connexion SSH en cours) : le pare-feu n'est PAS touché, pour ne pas couper l'accès."
  else
    avant=$(ports_ufw | tr '\n' ' ')
    if ! ufw status 2>/dev/null | grep '^Status: active' >/dev/null; then etat_add "ufw_etait=inactif"; fi
    for p in $ports; do
      [[ " $avant " == *" $p/tcp "* || " $avant " == *" $p "* ]] && continue
      ufw limit "$p/tcp" comment 'SSH (grimoire)' >/dev/null
      etat_add "regle=limit $p/tcp"
    done
    for p in 80/tcp 443/tcp 443/udp; do
      [[ " $avant " == *" $p "* ]] && continue
      ufw allow "$p" comment 'Grimoire (Caddy)' >/dev/null
      etat_add "regle=allow $p"
    done
    ufw default deny incoming >/dev/null
    ufw default allow outgoing >/dev/null
    ufw --force enable >/dev/null
    ok "Pare-feu actif : SSH ($(tr '\n' ' ' <<<"$ports" | sed 's/ $//')), 80 et 443."
  fi
  if ((IMAGE_HEBDO)) && [[ ! -f $CRON_IMAGE ]]; then
    mkdir -p "$(dirname "$CRON_IMAGE")"
    {
      echo "# Grimoire de la Guilde : reconstruction hebdomadaire de l'image (correctifs Node.js et Debian ; deploy/durcir.sh)"
      echo "# Bascule sans coupure, retour automatique à l'image précédente si la santé échoue. Retirer : durcir.sh --retirer"
      echo "SHELL=/bin/bash"
      echo "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
      echo "30 5 * * 0 root $DEPLOY_DIR/update.sh --reconstruire --yes >> /var/log/grimoire-image.log 2>&1"
    } >"$CRON_IMAGE"
    chmod 644 "$CRON_IMAGE"
    etat_add "fichier=$CRON_IMAGE"
    ok "Reconstruction de l'image programmée chaque dimanche à 5 h 30 ($CRON_IMAGE)."
  fi
  etat_add "applique=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  ok "Fait. La configuration de SSH n'a pas été modifiée. Pour tout défaire : sudo $DEPLOY_DIR/durcir.sh --retirer"
}

retirer() {
  [[ -f $ETAT ]] || { ok "Rien à retirer : durcir.sh --appliquer n'a rien noté sur ce serveur."; return 0; }
  local l
  # règles ajoutées (dans l'ordre inverse), puis pare-feu remis dans son état d'avant
  while IFS= read -r l; do
    case $l in
      regle=*) ufw --force delete ${l#regle=} >/dev/null 2>&1 || true ;; # (mots séparés voulus : « limit 22/tcp »)
    esac
  done < <(tac "$ETAT")
  grep -q '^ufw_etait=inactif' "$ETAT" && ufw --force disable >/dev/null 2>&1 || true
  while IFS= read -r l; do
    case $l in fichier=*) rm -f -- "${l#fichier=}" ;; esac
  done <"$ETAT"
  systemctl restart fail2ban >/dev/null 2>&1 || true
  grep '^paquets=' "$ETAT" | sed 's/^paquets=/Paquets installés par --appliquer (gardés ; à retirer à la main si voulu : apt remove) : /' || true
  rm -f -- "$ETAT"
  ok "Durcissement retiré : règles et fichiers ajoutés par --appliquer défaits ; SSH n'a jamais été modifié."
}

case $ACTION in
  verifier) verifier ;;
  appliquer) appliquer ;;
  retirer) retirer ;;
esac
