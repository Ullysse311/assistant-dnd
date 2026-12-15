# Guide de déploiement : Grimoire de la Guilde sur ton propre serveur

Ce guide t'accompagne de zéro jusqu'à un Grimoire en ligne, en HTTPS, sauvegardé chaque nuit et facile à mettre à jour. Il vise une personne à l'aise avec un terminal, sans être administrateur système de métier. Compte une heure pour la première installation, dont une bonne partie d'attente.

> **Ton Grimoire est déjà installé ?** Pour passer à une nouvelle version, une commande suffit : [§ 10.2 « Mettre à jour le Grimoire »](#102-mettre-à-jour-le-grimoire-cas-général), sauvegarde comprise. Un serveur encore en 1.3 passe d'abord par le [§ 10.1 « Mettre à jour de 1.3.x vers 2.0 »](#101-mettre-à-jour-de-13x-vers-20-pas-à-pas) (une demi-heure, tes données sont gardées).
>
> *English version: [DEPLOYMENT_GUIDE.en.md](DEPLOYMENT_GUIDE.en.md).*

Toutes les commandes se copient telles quelles. Remplace seulement les valeurs en `MAJUSCULES` ou les exemples (`grimoire.mondomaine.fr`, `toi@exemple.fr`, `203.0.113.10`).

**Sommaire**

1. [Ce que tu vas obtenir](#1-ce-que-tu-vas-obtenir)
2. [Prérequis et coût](#2-prérequis-et-coût)
3. [Installation pas à pas](#3-installation-pas-à-pas)
4. [Premier démarrage : ton compte administrateur](#4-premier-démarrage--ton-compte-administrateur)
5. [Campagne, MJ et joueurs](#5-campagne-mj-et-joueurs)
6. [Connecteur Claude](#6-connecteur-claude)
7. [IA dans l'application (clé Anthropic, facultative)](#7-ia-dans-lapplication-clé-anthropic-facultative)
8. [Notifications push et courriels](#8-notifications-push-et-courriels)
9. [Sauvegardes et restauration](#9-sauvegardes-et-restauration)
10. [Mises à jour (dont 1.3.x → 2.0)](#10-mises-à-jour)
11. [Surveillance](#11-surveillance)
12. [Sécurité](#12-sécurité)
13. [Dépannage](#13-dépannage)
14. [Alternative sans Docker (systemd + Caddy natif)](#14-alternative-sans-docker-systemd--caddy-natif)
15. [Import d'une sauvegarde HQ (Tobin HQ, Mass Baf' HQ)](#15-import-dune-sauvegarde-hq-tobin-hq-mass-baf-hq)
16. [Aide-mémoire : commandes et réglages](#16-aide-mémoire--commandes-et-réglages)
17. [Checklist finale](#17-checklist-finale)
18. [Sources](#18-sources)

---

## 1. Ce que tu vas obtenir

```
Internet ──HTTPS (443)──▶ Caddy ──(réseau Docker interne)──▶ application Node.js ──▶ deploy/data/
            certificat          compression, en-têtes          port 3000, jamais           grimoire.db (SQLite)
            automatique         flux temps réel                exposé directement          uploads/, secret
```

- **Caddy** obtient et renouvelle seul le certificat HTTPS (Let's Encrypt) et transmet les requêtes à l'application. Il est réglé pour ne rien mettre en tampon : le temps réel (SSE) et le connecteur Claude fonctionnent.
- **L'application** tourne dans un conteneur Docker, sous un utilisateur non root, avec un contrôle de santé (`/api/health`) toutes les 30 secondes et un redémarrage automatique.
- **Les données** sont dans un seul dossier, `/opt/grimoire/deploy/data` : la base SQLite, les fichiers envoyés et le secret du serveur.
- **Les sauvegardes** partent chaque nuit dans `/var/backups/grimoire` (7 quotidiennes + 4 hebdomadaires), et si tu le souhaites vers un stockage extérieur.
- **Le serveur** est protégé : pare-feu (SSH, 80, 443 seulement), fail2ban, mises à jour de sécurité automatiques, connexion SSH par clé.

Les fichiers de déploiement sont dans `deploy/` :

| Fichier | Rôle |
| --- | --- |
| `install.sh` | installation complète sur un VPS neuf |
| `update.sh` | mise à jour avec sauvegarde préalable, sans coupure depuis la 2.13 (§ 10.8), et retour arrière automatique |
| `backup.sh` | sauvegarde (planifiée chaque nuit) |
| `restore.sh` | restauration guidée, et test de restauration (`--check`) |
| `admin.sh` | administration en ligne de commande (comptes, invitations, statistiques) |
| `docker-compose.yml`, `Dockerfile`, `Caddyfile` | description des conteneurs et du proxy HTTPS |
| `.env.example` | modèle de configuration (copié en `deploy/.env`) |
| `grimoire.service` | service systemd pour l'installation sans Docker |

---

## 2. Prérequis et coût

### 2.1 Un serveur (VPS)

Il te faut un petit serveur Linux loué au mois, avec :

- **2 vCPU, 4 Go de RAM, 40 Go de disque** (largement assez pour un groupe de 5 à 10 personnes) ;
- **Debian 13** (conseillé) ou **Ubuntu 24.04 LTS** ;
- une adresse IPv4 publique (et IPv6 si possible) ;
- un hébergement en Europe (proche de tes joueurs, données dans l'UE).

Deux offres qui conviennent, vérifiées le **2 décembre 2026** sur les sites officiels (prix mensuels ; TVA française de 20 % calculée par ce guide) :

| Offre | Caractéristiques | Prix | Remarques |
| --- | --- | --- | --- |
| **OVHcloud VPS-1** | 2 vCores, 4 Go, 40 Go NVMe, trafic illimité | 3,81 € HT, soit **4,57 € TTC**, « à partir de » | hébergeur français, sauvegarde automatique quotidienne incluse ; vérifie la durée d'engagement associée au prix au moment de commander |
| **Hetzner Cloud CX23** (gamme *Cost-Optimized*) | 2 vCPU, 4 Go, 40 Go NVMe, 20 To de trafic | 5,99 € HT IPv4 incluse, soit **≈ 7,19 € TTC** | sauvegardes Hetzner en option (≈ 20 % du prix du serveur, à partir de 1,10 € HT) ; **le 2 décembre 2026, la page officielle indiquait ces offres « currently unavailable »** (stock limité) |

Hetzner a augmenté ses prix deux fois en 2026 (le CX23 est passé de 3,99 € à 5,49 € HT hors IPv4 le 15 juin 2026), et la gamme *Regular Performance* équivalente (CPX22, 2 vCPU / 4 Go) coûte 19,99 € HT par mois en Allemagne : si le CX23 (ou son équivalent ARM CAX11, qui fonctionne aussi) n'est pas disponible, prends plutôt le VPS-1 d'OVHcloud. **Vérifie toujours le prix et la disponibilité au moment de commander.**

Le Grimoire fonctionne sur processeur Intel/AMD (x86_64) comme ARM (aarch64).

### 2.2 Un nom de domaine

Il faut un nom de domaine (ou un sous-domaine d'un domaine que tu as déjà), par exemple `grimoire.mondomaine.fr`. Le connecteur Claude exige **HTTPS sur le port 443** avec un vrai certificat : une simple adresse IP ne suffit pas.

Exemple de prix : un `.fr` chez OVHcloud coûte 5,99 € TTC la première année puis 9,35 € TTC par an au renouvellement.

Tu créeras chez le fournisseur du domaine (zone DNS) :

| Type | Nom | Valeur |
| --- | --- | --- |
| `A` | `grimoire` | l'adresse IPv4 du serveur, ex. `203.0.113.10` |
| `AAAA` | `grimoire` | l'adresse IPv6 du serveur, ex. `2001:db8:1234::1` (seulement si le serveur a une IPv6 qui fonctionne) |

N'utilise pas de proxy CDN devant le Grimoire (chez Cloudflare : nuage **gris**, « DNS only »).

### 2.3 Coût mensuel estimé

| Poste | Coût TTC par mois |
| --- | --- |
| Serveur (OVHcloud VPS-1 ou Hetzner CX23) | 4,57 € à 7,19 € |
| Sauvegarde automatique de l'hébergeur | incluse (OVHcloud) ou ≈ 1,32 € (Hetzner, facultatif) |
| Nom de domaine `.fr` (9,35 € par an) | ≈ 0,78 € |
| Copie des sauvegardes hors serveur (facultatif, ex. Hetzner Storage Box BX11, 1 To, 3,20 € HT) | ≈ 3,84 € |
| IA dans l'application (facultatif) | à l'usage, sur ton compte Anthropic |
| **Total** | **≈ 5,40 € à 13 € par mois** |

### 2.4 Ce qu'il te faut sur ton ordinateur

- Un terminal : **Terminal** (macOS, Linux) ou **PowerShell** / **Windows Terminal** (Windows 10 et 11 ont `ssh` intégré).
- Une **clé SSH** (créée à l'étape 3.1).

---

## 3. Installation pas à pas

### 3.1 Créer ta clé SSH (sur ton ordinateur)

Une clé SSH remplace le mot de passe pour te connecter au serveur : c'est bien plus sûr.

```bash
ssh-keygen -t ed25519 -C "julien@grimoire"
```

Appuie sur Entrée pour l'emplacement par défaut, puis choisis une phrase de passe (recommandé). Affiche ensuite la **clé publique** (celle que tu peux donner) :

```bash
# macOS, Linux
cat ~/.ssh/id_ed25519.pub
# Windows (PowerShell)
type $env:USERPROFILE\.ssh\id_ed25519.pub
```

Le fichier **sans** `.pub` est ta clé privée : ne le donne jamais à personne.

### 3.2 Créer le serveur

Dans la console de l'hébergeur :

1. Crée un serveur avec l'image **Debian 13** (ou Ubuntu 24.04), dans un centre de données européen.
2. Ajoute ta **clé SSH publique** (colle le contenu du fichier `.pub`).
3. Laisse l'IPv4 (et l'IPv6) activées.
4. Note l'**adresse IPv4** du serveur (et l'IPv6).

Selon l'hébergeur, tu te connectes en `root` (Hetzner) ou avec un utilisateur créé pour toi, souvent `debian` ou `ubuntu` (OVHcloud, indiqué dans l'e-mail de livraison). Dans ce second cas, ajoute `sudo` devant les commandes de ce guide (elles sont déjà écrites avec `sudo`).

### 3.3 Faire pointer le domaine

Chez le fournisseur du domaine, crée l'enregistrement `A` (et `AAAA`) décrit au § 2.2. La propagation prend de quelques minutes à une heure. Vérifie depuis ton ordinateur :

```bash
nslookup grimoire.mondomaine.fr
```

La réponse doit être l'adresse de ton serveur.

### 3.4 Se connecter et déposer le code

```bash
ssh root@203.0.113.10          # ou : ssh debian@203.0.113.10
```

À la première connexion, réponds `yes` pour accepter l'empreinte du serveur.

Mets ensuite le code du Grimoire sur le serveur, au choix :

**A. Depuis un dépôt git accessible** (dépôt public, ou privé si tu as un accès configuré) :

```bash
sudo apt-get update && sudo apt-get install -y git
git clone https://github.com/COMPTE/DEPOT.git ~/grimoire
```

**B. Depuis une archive** (fonctionne toujours, dépôt privé compris). Sur **ton ordinateur**, dans le dossier du projet :

```bash
git archive --format=tar.gz --prefix=grimoire/ -o grimoire.tar.gz HEAD
scp grimoire.tar.gz root@203.0.113.10:~/        # ou debian@…
```

Puis **sur le serveur** :

```bash
tar -xzf ~/grimoire.tar.gz -C ~
```

### 3.5 Lancer l'installation

```bash
sudo bash ~/grimoire/deploy/install.sh
```

Le script pose d'abord ses questions (pour que la suite tourne seule) :

1. **Nom de domaine** : `grimoire.mondomaine.fr` (sans `https://`).
2. **Adresse e-mail** : pour l'autorité de certification HTTPS et les notifications push.
3. **Clé API Anthropic** : facultative, Entrée pour passer (voir § 7).
4. **Désactiver la connexion SSH par mot de passe** : réponds `o` (oui) si ta clé fonctionne (tu viens de te connecter avec).

Puis il enchaîne, en affichant chaque étape :

- mise à jour du système, fuseau horaire `Europe/Paris` (pour un autre, mets `TZ=` dans `deploy/.env`, par exemple `TZ=America/Montreal`, puis relance `install.sh`), fichier d'échange si moins de 2 Go de RAM ;
- installation de **Docker Engine** depuis le dépôt officiel `download.docker.com` (procédure de docs.docker.com) ;
- création de l'utilisateur de service `grimoire` (sans mot de passe ni connexion) et copie du code dans **`/opt/grimoire`** ;
- création de `/opt/grimoire/deploy/.env` (droits 600) avec ton domaine, ton e-mail et des clés VAPID générées ;
- pare-feu **ufw** (SSH limité, 80, 443 TCP et UDP), **fail2ban** sur SSH, **mises à jour de sécurité automatiques** (avec redémarrage nocturne à 4 h 30 seulement si une mise à jour du noyau l'exige ; option `--no-auto-reboot` pour l'éviter) ;
- vérification du DNS, construction de l'image (3 à 5 minutes la première fois), démarrage, obtention du certificat HTTPS ;
- planification de la sauvegarde quotidienne à 3 h 30 ;
- affichage du **lien de création du compte administrateur**.

Le script se relance sans risque (par exemple après avoir corrigé le DNS). Options utiles : `--domain`, `--email`, `--yes` (aucune question), `--help`.

> **Après avoir désactivé le mot de passe SSH**, garde ta session ouverte et vérifie dans un **second terminal** que `ssh root@203.0.113.10` fonctionne toujours avant de fermer la première.

### 3.6 Vérifier

```bash
cd /opt/grimoire/deploy
sudo docker compose ps
```

Les deux services `app` et `caddy` doivent être `Up`, et `app` marqué `(healthy)`. Depuis ton ordinateur, ouvre `https://grimoire.mondomaine.fr/api/health` : la page affiche `{"ok":true,"version":"…"}` avec un cadenas dans la barre d'adresse.

Puis le **bilan de santé**, qui vérifie en une fois la base, la configuration, le client web, les notifications, la place disque et la dernière sauvegarde, et dit quoi faire pour chaque point :

```bash
sudo /opt/grimoire/deploy/admin.sh doctor
```

`✓` : bon ; `!` : à regarder (par exemple « Aucune sauvegarde connue » juste après l'installation, ou « Aucun administrateur encore » tant que tu n'as pas ouvert le lien du § 4) ; `✗` : à corriger. La commande sort avec le code 1 s'il reste un `✗` (pratique dans un script de surveillance).

---

## 4. Premier démarrage : ton compte administrateur
<!-- aide: premier-demarrage -->

Au tout premier démarrage, quand aucun compte n'existe, le serveur écrit dans son journal un **lien d'invitation administrateur valable 7 jours**. `install.sh` l'affiche à la fin :

```
 Étape suivante : ouvre ce lien pour créer TON compte administrateur (valable 7 jours) :
   https://grimoire.mondomaine.fr/#/invite/Xy7…
```

Ouvre-le, choisis ton identifiant (3 à 32 caractères : lettres, chiffres, point, tiret, souligné), ton nom affiché et un **mot de passe solide** (8 caractères minimum ; une phrase de passe de 4 ou 5 mots est idéale). Ce compte est administrateur du serveur.

Lien perdu ou expiré ? Trois solutions, depuis le serveur :

```bash
# retrouver le lien dans le journal
cd /opt/grimoire/deploy && sudo docker compose logs app | grep invite
# créer un nouveau lien administrateur (valable 7 jours)
sudo /opt/grimoire/deploy/admin.sh invite --admin --days 7
# ou créer directement le compte (le mot de passe est demandé sans s'afficher)
sudo /opt/grimoire/deploy/admin.sh create-admin julien --name "Julien"
```

---

## 5. Campagne, MJ et joueurs
<!-- aide: deploiement-campagne -->

1. **Crée la campagne** dans l'application avec ton compte administrateur : **Réglages → Administration → « Nouvelle campagne »** (l'écran des campagnes, vide au début, y mène par le bouton « Créer une campagne »). Un administrateur crée les campagnes ; depuis la 2.6, il peut aussi donner à un compte le droit de créer lui-même les siennes (« MJ autonomes », plus bas). Le créateur d'une campagne en devient automatiquement **MJ**.
2. **Invite les membres**, chacun avec un lien à usage unique (valable 14 jours par défaut) et un rôle :
   - `gm` : MJ (voit les entrées « MJ », modère la base commune, gère les membres) ;
   - `player` : joueur ;
   - `guest` : invité, en lecture seule.

   Tu peux créer les invitations dans l'application (**Réglages → Campagne**, parties « Membres et rôles » et « Invitations », visibles du seul MJ de la campagne) ou, en tant qu'administrateur du serveur, en ligne de commande :

   ```bash
   sudo /opt/grimoire/deploy/admin.sh list-campaigns            # repère l'identifiant de la campagne
   sudo /opt/grimoire/deploy/admin.sh invite --campaign IDENTIFIANT --role gm        # pour le MJ
   sudo /opt/grimoire/deploy/admin.sh invite --campaign IDENTIFIANT --role player    # un lien par joueur
   ```

3. **Envoie chaque lien en privé** (message direct, pas un salon public) : la première personne qui l'ouvre crée son compte avec.
4. **Si tu es joueur et pas MJ** : une fois le vrai MJ arrivé (rôle `gm`), passe-toi en `player` dans Réglages → Campagne → « Membres et rôles ». Une campagne garde toujours au moins un MJ.

**Gérer les comptes depuis l'application (2.0).** En administrateur, **Réglages → Administration** réunit : **Comptes** (recherche ; pour chaque compte, ses campagnes et rôles, sa dernière activité, ses connexions Claude, et les actions **Lien de réinitialisation**, **Déconnecter partout**, **Bloquer** / **Débloquer**, **Donner l'administration** / **Retirer l'administration**), **Invitations en attente** (toutes campagnes, avec **Révoquer**), **Inviter sans campagne**, **Nouvelle campagne** (avec le choix du MJ), **Journal d'administration** (mis à jour en direct), **Sauvegardes** (§ 9.1) et **Santé du serveur**. Chaque action demande une confirmation et s'inscrit au journal ; pour le dernier administrateur actif, « Retirer l'administration » et « Bloquer » sont grisés (le serveur refuse de toute façon), et se retirer soi-même l'administration demande de retaper son identifiant. Une personne bloquée qui donne son bon mot de passe lit « Ce compte est bloqué : contacte l'administrateur. » Le détail est dans le [guide du MJ](GUIDE_MJ.md#9-administrer-les-comptes-administrateur).

**Campagnes du serveur (2.6).** Toujours dans **Réglages → Administration** :

- **MJ autonomes** : donne à un compte le droit de créer ses propres campagnes, avec un nombre maximal de campagnes actives et des quotas pour chacune : place des fichiers (Mo) et requêtes IA par jour ou par mois payées par la clé de la campagne ou du serveur. Utile si tu héberges plusieurs tables : chaque MJ s'organise sans toi, sans consommer sans limite ton disque ni ta clé Anthropic (§ 7). Les campagnes d'avant la 2.6 restent sans limite tant que tu n'en fixes pas.
- **Campagnes du serveur** : toutes les campagnes avec leur consommation, et pour chacune **Quotas…**, **Archiver…** (lecture seule pour tous, plus de notifications ni de rappels), **Transmettre…** (changer de MJ) et **Exporter…**.
- **Importer une campagne** : reprend l'archive `.tar.gz` qu'un autre Grimoire a exportée (Réglages → Campagne → **Exporter vers un autre serveur**). L'archive est envoyée par morceaux de 4 Mo : `MAX_REQUEST_BODY` (Caddy) n'a pas à changer. Sa taille est limitée par `MAX_CAMPAIGN_IMPORT_MB` (2048 par défaut) : pour la changer, ajoute `MAX_CAMPAIGN_IMPORT_MB=4096` (par exemple) dans `deploy/.env` puis `sudo docker compose up -d`. Prévois sur le disque environ trois fois la taille de l'archive pendant l'import (archive reçue, fichiers lus, fichiers copiés) ; tout passe par `data/tmp/` (`/opt/grimoire/deploy/data/tmp/` avec Docker) et y est effacé ensuite, comme l'archive d'un export une fois téléchargée. Chaque personne de l'archive est rattachée à un compte existant ou à un nouveau compte sans mot de passe utilisable : envoie-lui un lien de réinitialisation.

Une archive de campagne n'est pas une sauvegarde : elle ne contient qu'une campagne, les données privées des seuls membres qui ont donné leur accord, et ni comptes ni secret du serveur. Pour déménager **tout** le serveur, utilise la sauvegarde et la restauration (§ 9.6). Le détail est dans le [guide du MJ](GUIDE_MJ.md#9-administrer-les-comptes-administrateur) (§ 9, « MJ autonomes, quotas et campagnes du serveur »).

Rappel des règles de confidentialité : une note **privée** n'est lisible que par son auteur, ni par le MJ ni par l'administrateur, même en accédant au serveur par l'application. (L'administrateur système qui a accès au fichier de base de données peut techniquement tout lire : c'est toi, garde cet accès pour toi.)

### 5.1 Partager l'administration : rôles délégués (3.2)
<!-- aide: roles-delegues -->

Tu n'as pas à tout faire seul, ni à donner l'administration complète. **Réglages → Administration → Rôles délégués** donne à un compte une ou plusieurs **portées** :

| Portée | Ce que la personne peut faire |
| --- | --- |
| **Comptes** | voir les comptes, bloquer, débloquer, déconnecter, créer des liens de réinitialisation et des invitations |
| **Campagnes** | campagnes du serveur, MJ autonomes et quotas, demandes d'accès des MJ, message à tous, suivi de l'IA |
| **Sauvegardes** | sauvegarder maintenant, télécharger une sauvegarde (mot de passe redemandé), restauration ciblée |
| **Surveillance** | santé du serveur, journal des erreurs, alertes |

ou la **modération d'une campagne** : la personne gère les membres (rôle, retrait) et les invitations de cette campagne seulement.

Le serveur vérifie la portée à **chaque** requête (pas seulement l'affichage) : un co-administrateur ne voit que les panneaux de ses portées et reçoit un refus partout ailleurs. Restent à toi seul, administrateur complet : les rôles délégués eux-mêmes, nommer un administrateur, l'identité de l'instance, les données personnelles et les politiques de double authentification et de jetons d'API. Chaque rôle donné ou retiré s'inscrit au journal d'administration.

### 5.2 Demandes d'accès des MJ (3.2)
<!-- aide: demandes-acces -->

Un membre qui veut héberger sa propre campagne clique **« Demander à héberger ma campagne »** sur l'écran des campagnes (nom de la campagne, nombre de joueurs, un mot). Tu es prévenu ; **Réglages → Administration → Demandes d’accès des MJ** montre chaque demande avec deux gestes :

- **Accepter** : le compte devient MJ autonome avec les quotas proposés (nombre de campagnes, place des fichiers, requêtes IA), que tu peux ajuster, en un seul geste ;
- **Refuser** : avec un mot, que la personne lit.

La réponse part par courriel si le courriel est configuré (§ 8.2) et l'adresse vérifiée, sinon par un avis dans l'appli. Une personne a une demande en attente à la fois, trois par mois au plus.

### 5.3 Identité de l'instance et page d'accueil publique (3.2)
<!-- aide: identite-instance -->

**Réglages → Administration → Identité de l'instance** (administrateur complet) : un **nom** (affiché sur la page de connexion et dans le titre de l'onglet), un **emblème** (un des motifs dessinés de l'appli, ou une image importée, PNG, WebP ou JPEG, réduite dans le navigateur ; jamais de SVG) et deux **couleurs**. Rien ne change sur le serveur lui-même : seul l'affichage suit.

La **page d'accueil publique** est **coupée par défaut**. Allumée, elle montre sur la page de connexion un texte que tu écris (en français et en anglais) et, si tu veux, les campagnes **dont le MJ a lui-même demandé** à y figurer (Réglages → Campagne → Page d'accueil publique) : seulement leur nom et la courte présentation écrite par ce MJ, jamais rien d'autre de la campagne. Une campagne archivée n'y figure plus.

### 5.4 Données personnelles (3.2)
<!-- aide: donnees-personnelles -->

Si tu héberges d'autres personnes que toi, tu es responsable de leurs données. **Réglages → Administration → Données personnelles** (administrateur complet) :

- **Registre des traitements** et **politique de confidentialité** types, en français et en anglais, générés depuis la configuration de ton serveur (courriel, notifications, IA, durées de conservation) : télécharge-les, complète les passages entre crochets, relis-les. **Ce n'est pas un avis juridique.**
- **Contact** affiché dans la politique, et **délai de purge** des comptes supprimés (30 jours par défaut, de 7 à 365) : chaque nuit, passé ce délai, les noms d'un compte supprimé encore gardés au journal d'administration deviennent « Ancien membre ».

Chaque membre exporte lui-même **tout son compte** en un fichier (Réglages → Confidentialité et partage → Tes données → **Télécharger toutes mes données**) : ce qu'il a écrit ou possède, jamais le contenu privé d'un autre membre ni aucun secret.

---

## 6. Connecteur Claude

Chaque joueur peut brancher **son** Claude sur le Grimoire, avec ses propres droits. L'adresse à saisir dans Claude est :

```
https://grimoire.mondomaine.fr/mcp
```

La procédure complète (claude.ai, Claude Desktop, mobile, Claude Code, forfaits Team/Enterprise) et le dépannage côté joueur sont dans **[docs/CONNECTEUR_CLAUDE.md](CONNECTEUR_CLAUDE.md)**.

Côté serveur, il n'y a rien à activer : le connecteur fonctionne dès que le site répond en HTTPS sur le port 443 et que `BASE_URL` vaut exactement `https://` suivi de ton domaine. Test rapide depuis n'importe quel ordinateur :

```bash
curl -i -X POST https://grimoire.mondomaine.fr/mcp
# attendu : HTTP/2 401 et un en-tête www-authenticate: Bearer resource_metadata="https://grimoire.mondomaine.fr/.well-known/oauth-protected-resource"
curl https://grimoire.mondomaine.fr/.well-known/oauth-protected-resource
# attendu : "resource":"https://grimoire.mondomaine.fr/mcp"
```

Pour couper l'accès de Claude à un compte (appareil perdu, doute) : `sudo /opt/grimoire/deploy/admin.sh revoke-sessions IDENTIFIANT`.

---

## 7. IA dans l'application (clé Anthropic, facultative)

Les fonctions d'IA intégrées au Grimoire utilisent une clé de l'API Anthropic, dans cet ordre de priorité :

1. la **clé personnelle** d'un joueur, saisie dans ses **Réglages** (elle est chiffrée sur le serveur) ;
2. la **clé de la campagne**, saisie par le MJ dans les réglages de la campagne ;
3. la **clé du serveur**, `ANTHROPIC_API_KEY` dans `deploy/.env`.

Sans aucune clé, ces fonctions sont simplement masquées. Le connecteur Claude (§ 6) n'a besoin d'aucune clé : il utilise l'abonnement Claude de chaque joueur.

Pour définir ou changer la clé du serveur (crée-la sur console.anthropic.com, facturée à l'usage ; fixe une limite de dépense dans la console) :

```bash
sudo nano /opt/grimoire/deploy/.env        # ligne ANTHROPIC_API_KEY=sk-ant-…
cd /opt/grimoire/deploy && sudo docker compose up -d
```

---

## 8. Notifications push et courriels

### 8.1 Notifications push

`install.sh` génère les clés VAPID et les écrit dans `deploy/.env` (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:ton-adresse`). Chaque joueur active ensuite les notifications dans ses réglages, sur chacun de ses appareils. Sur iPhone et iPad, il faut d'abord ajouter le Grimoire à l'écran d'accueil (Partager → Sur l'écran d'accueil).

Générer les clés à la main (si elles sont vides) :

```bash
cd /opt/grimoire/deploy
sudo docker compose run --rm --no-deps app node node_modules/web-push/src/cli.js generate-vapid-keys
# ou, sur n'importe quel ordinateur avec Node.js : npx web-push generate-vapid-keys
sudo nano .env                              # recopie les deux clés
sudo docker compose up -d
```

**Ne change plus ces clés ensuite** : tous les abonnements existants deviendraient invalides (chacun devrait réactiver les notifications). Elles sont incluses dans les sauvegardes (fichier `.env`, ou `data/vapid.json` si l'appli les a créées elle-même).

### 8.2 Courriels (facultatif)

Sans réglage, le Grimoire n'envoie **aucun** courriel et aucune fonction de courriel n'apparaît : tout marche comme avant (liens d'invitation et de réinitialisation à transmettre toi-même). Avec un serveur d'envoi (SMTP), tu ajoutes :

- **Mot de passe oublié ?** sur l'écran de connexion : un lien valable une heure, envoyé à l'adresse **vérifiée** du compte (réponse identique que le compte existe ou non, fréquence limitée par adresse IP et par compte) ;
- l'**adresse de courriel** de chaque membre (Réglages → Profil), vérifiée par un lien valable 48 h ; jamais montrée aux autres membres ;
- l'**invitation par courriel** (le MJ envoie le lien qu'il vient de créer) ;
- le **résumé de la semaine** (lundi vers 8 h, à l’heure du fuseau de la campagne) et les **rappels de séance et d'expédition** par courriel pour qui n'a pas de notification push active, au choix de chacun (Réglages → Notifications). Chaque courriel porte un lien de désinscription (et l'en-tête `List-Unsubscribe`).

Il te faut un compte chez un service d'envoi de courriels (celui de ton hébergeur, de ton nom de domaine ou un service d'envoi transactionnel) : son adresse SMTP, un identifiant et un mot de passe. Beaucoup d'hébergeurs bloquent le port 25 sortant : utilise le port **587** (STARTTLS) ou **465** (TLS). Pour que tes courriels n'arrivent pas dans les indésirables, déclare l'expéditeur chez ce service (enregistrements SPF et DKIM de ton domaine, selon ses instructions).

```bash
sudo nano /opt/grimoire/deploy/.env
# SMTP_URL=smtp://UTILISATEUR:MOT_DE_PASSE@smtp.exemple.fr:587
# MAIL_FROM=Grimoire de la Guilde <grimoire@mondomaine.fr>
cd /opt/grimoire/deploy && sudo docker compose up -d
```

- `smtp://…:587` passe en **STARTTLS** (chiffré) ; `smtps://…:465` chiffre dès la connexion. Le certificat du serveur d'envoi est toujours vérifié. Sans STARTTLS proposé, le Grimoire refuse d'envoyer en clair, sauf vers la machine elle-même (`127.0.0.1`) ou avec `?tls=off` au bout de l'adresse (un relais sur le même réseau privé, à ne pas utiliser à travers Internet).
- Un caractère spécial dans l'identifiant ou le mot de passe s'écrit comme dans une adresse web : `@` → `%40`, `:` → `%3A`, `/` → `%2F`, `#` → `%23` (exemple : `smtp://grimoire%40mondomaine.fr:MOT_DE_PASSE@smtp.exemple.fr:587`).
- `MAIL_FROM` : l'expéditeur affiché, `Nom <adresse>` ou l'adresse seule. Vide : l'identifiant SMTP s'il a la forme d'une adresse, sinon `grimoire@` suivi du domaine de `BASE_URL`. Les liens des courriels partent de `BASE_URL` : vérifie qu'elle est juste.
- Vérifie : **Réglages → Administration → Santé du serveur** → ligne **Courriels** (réglés, nombre envoyés, dernier échec), puis **Envoyer un courriel d'essai** (vers ta propre adresse, à vérifier d'abord dans Réglages → Profil). `admin.sh doctor` montre la même ligne.
- Les courriels partent d'une file gardée dans la base (chiffrée avec le secret du serveur, effacée une fois l'envoi fait : un redémarrage n'en perd aucun), sans jamais faire attendre la page ; un échec est réessayé quelques fois, puis noté dans le bilan de santé et le journal des erreurs. Le mot de passe SMTP reste dans `deploy/.env` (droits 600) : il n'est jamais écrit dans la base ni dans les journaux.

Pour couper les courriels : vide `SMTP_URL` et relance (`docker compose up -d`). Les adresses restent enregistrées, rien ne part.

---

### 8.3 Musique : Spotify (facultatif, 4.0)
<!-- aide: spotify -->

Sans réglage, rien ne change : la musique de la table reste l'ambiance sonore (fichiers du MJ) et les vidéos YouTube sur l'écran de table, qui ne demandent rien à l'hébergeur. Avec une **application Spotify** à toi, chaque membre peut lier **son propre** compte Spotify (Réglages → Musique) ; un MJ pilote alors depuis la régie la lecture sur sa télé ou son enceinte (appareils Spotify Connect), crée la playlist de sa campagne et y ajoute des morceaux. Le Grimoire ne joue jamais la musique lui-même : il commande l'application Spotify de chacun.

Ce qu'il faut savoir avant (règles de Spotify, vérifiées en février 2026) :

- l'application est en **mode développement** : elle appartient à un compte **Premium** (le tien), et seuls les comptes que tu ajoutes à la main dans son tableau de bord peuvent s'y lier (**5 au plus**). Un compte non ajouté reçoit « Spotify refuse ce compte » ;
- les commandes de lecture (lecture, pause, suivant, volume, choix de l'appareil) demandent un compte **Premium** ; créer et remplir une playlist marche avec un compte gratuit ;
- **chaque hébergeur** du Grimoire crée sa propre application (jamais celle d'un autre serveur) ;
- quand Spotify joue, l'ambiance sonore du Grimoire se coupe (Spotify interdit de mélanger sa musique avec un autre son).

Pas à pas :

1. Va sur le tableau de bord des développeurs Spotify (`developer.spotify.com/dashboard`) avec ton compte Premium et accepte les conditions.
2. **Create app** : un nom (« Grimoire de ma table »), une description ; **Redirect URI** : l'adresse de retour du Grimoire, exactement `https://<ton domaine>/api/spotify/retour` (la même que `BASE_URL`, suivie de `/api/spotify/retour` ; l'administrateur la lit aussi dans **Réglages → Musique**, avec un bouton pour la copier). Spotify n'accepte `http://` que pour la boucle locale (`http://127.0.0.1:<port>/api/spotify/retour`, jamais `localhost`). Coche **Web API**, enregistre.
3. Dans **Settings** de l'application, recopie le **Client ID** (le « Client secret » ne sert pas : le Grimoire utilise PKCE).
4. Dans **User Management**, ajoute le nom et l'adresse du compte Spotify de chaque membre qui veut se lier (5 au plus, le tien compris s'il veut se lier aussi).
5. Sur le serveur :

```bash
sudo nano /opt/grimoire/deploy/.env
# SPOTIFY_CLIENT_ID=le_client_id_recopié
cd /opt/grimoire/deploy && sudo docker compose up -d
```

6. Vérifie : **Réglages → Musique** → **Lier mon compte Spotify** : Spotify demande l'accord, puis te ramène dans le Grimoire avec « Lié au compte Spotify… ». Ouvre Spotify sur la télé ou l'enceinte, puis dans l'écran du MJ, panneau **Régie**, bloc **Musique** : l'appareil apparaît dans la liste.

Ce que garde le Grimoire : pour chaque compte lié, l'identifiant et le nom du compte Spotify, et ses jetons d'accès **chiffrés** avec le secret du serveur (comme les clés d'API), jamais montrés ni écrits au journal ; pour chaque MJ et chaque campagne, l'identifiant et le nom de la playlist choisie. **Délier** efface tout cela ; supprimer un compte aussi. Les droits demandés à Spotify : lire et commander la lecture, lire et modifier les playlists (rien d'autre : ni adresse, ni abonnement). Dans un environnement d'essai, rien ne part vers Spotify.

Pour couper Spotify : vide `SPOTIFY_CLIENT_ID` et relance ; les comptes liés restent en base sans servir (chacun peut les délier) et la fonction disparaît. Pour qu'un membre retire aussi l'accès chez Spotify : page « Applications » de son compte Spotify.

YouTube sur l'écran de table ne demande aucun réglage : le lecteur vient de `youtube-nocookie.com` (seul cadre extérieur que la politique de sécurité des pages laisse passer), toujours visible, piloté sans aucun script de Google dans les pages du Grimoire.

## 9. Sauvegardes et restauration
<!-- aide: restauration -->

### 9.1 Ce qui est sauvegardé, et quand

Chaque nuit à **3 h 30**, `backup.sh` (planifié dans `/etc/cron.d/grimoire`) :

1. fait une **copie cohérente de la base SQLite pendant que le site tourne** (`scripts/backup.mjs`, API de sauvegarde en ligne de SQLite : aucune coupure, les écritures en cours sont incluses), puis vérifie la copie (`PRAGMA integrity_check`) ;
2. range dans une archive `grimoire-AAAAMMJJ-HHMMSS.tar.gz` : la base (`grimoire.db`), les fichiers envoyés (`uploads/`), le secret du serveur (`secret`, qui chiffre les clés API enregistrées), les clés de notification si l'appli les a créées elle-même (`vapid.json`), la configuration (`.env`) et un `MANIFEST.txt` ;
3. garde **7 archives quotidiennes** et **4 hebdomadaires** dans `/var/backups/grimoire/` (accessibles à root seulement) ;
4. envoie l'archive hors du serveur si tu l'as configuré (§ 9.3).
5. laisse un repère (`data/backups/last-backup.json`) que lisent `admin.sh doctor`, `admin.sh stats` et l'écran Réglages → Administration → « Santé du serveur ».

Le journal est dans `/var/log/grimoire-backup.log`. Sauvegarde immédiate (rangée à part, 10 dernières conservées) :

```bash
sudo /opt/grimoire/deploy/backup.sh --manual
sudo ls -lh /var/backups/grimoire/quotidienne /var/backups/grimoire/hebdomadaire /var/backups/grimoire/manuelle
```

Les réglages (dossier, nombre d'archives, copie extérieure) sont dans `deploy/.env` : `BACKUP_DIR`, `KEEP_DAILY`, `KEEP_WEEKLY`, `KEEP_MANUAL`, `RCLONE_REMOTE`, `HEALTHCHECK_PING_URL` ; ceux de la sauvegarde continue (§ 9.7) : `CONTINU_DIR`, `CONTINU_JOURS`.

**Depuis l'appli** (administrateur) : Réglages → Administration → **Sauvegardes** → « Sauvegarder maintenant ». L'appli fait la même copie cohérente de la base et une archive au même format (sans `.env`, qu'elle ne lit pas) dans `data/backups/` (`/opt/grimoire/deploy/data/backups/` avec Docker) ; elle garde les `KEEP_APP_BACKUPS` plus récentes (5 par défaut). L'écran les liste avec leur date et leur taille, et propose de les **télécharger** (ton mot de passe est redemandé : l'archive contient toutes les données, notes privées comprises, et le secret du serveur ; chaque téléchargement est inscrit au journal d'administration). Ces archives ne remplacent pas la sauvegarde de la nuit : elles restent sur le serveur, sans copie extérieure, et `backup.sh` ne les recopie pas dans ses propres archives. Le bilan de santé les reconnaît, et signale toujours une sauvegarde de la nuit qui ne passe plus.

La ligne cron, si tu dois la recréer à la main (`sudo nano /etc/cron.d/grimoire`) :

```
30 3 * * * root /opt/grimoire/deploy/backup.sh --quiet >> /var/log/grimoire-backup.log 2>&1
```

> Les archives contiennent des secrets (`.env`, `secret`) et les hachages des mots de passe : traite-les comme des données sensibles et **chiffre toute copie qui quitte le serveur**.

### 9.2 La règle 3-2-1

Garde **3 copies** de tes données, sur **2 supports** différents, dont **1 hors du serveur** :

| Copie | Où | Mise en place |
| --- | --- | --- |
| 1 | les données vivantes, `/opt/grimoire/deploy/data` | automatique |
| 2 | les archives locales, `/var/backups/grimoire` | automatique (cron) |
| 3 | hors du serveur : ton ordinateur (copie quotidienne, ci-dessous) ou un stockage objet / Storage Box (§ 9.3), complété par la sauvegarde de l'hébergeur | à configurer une fois |

La sauvegarde de l'hébergeur (incluse chez OVHcloud, option chez Hetzner) protège contre la perte du serveur, mais pas contre une erreur que tu ne remarques qu'après plusieurs jours : garde aussi les archives. De temps en temps, télécharge une archive sur ton ordinateur :

```bash
# sur ton ordinateur (connexion en root)
scp 'root@203.0.113.10:/var/backups/grimoire/hebdomadaire/grimoire-*.tar.gz' .
```

Si tu te connectes avec un autre utilisateur (`debian`…), copie d'abord l'archive voulue dans ton dossier sur le serveur : `sudo cp /var/backups/grimoire/hebdomadaire/grimoire-AAAAMMJJ-HHMMSS.tar.gz ~/ && sudo chown "$USER" ~/grimoire-*.tar.gz`.

Depuis ton ordinateur, `node scripts/serveur.mjs sauvegarde` fait cette copie en une commande, empreinte vérifiée, quel que soit l'utilisateur (§ 10.6).

**Copie quotidienne vers ton ordinateur** (2.2.1, gratuit, conseillé si tu n'as pas de stockage extérieur). Une fois `scripts/serveur.mjs` configuré (§ 10.6, avec le champ `sauvegardes` : le dossier de ton ordinateur où les copies arrivent), installe la tâche planifiée, une seule fois, dans le dossier du dépôt :

```bash
node scripts/serveur.mjs copie --installer        # Windows : tâche « Grimoire - copie des sauvegardes », chaque jour à 12 h 30
node scripts/serveur.mjs copie --installer --heure 19:00   # à une autre heure
node scripts/serveur.mjs copie                    # un passage tout de suite (c'est ce que lance la tâche)
node scripts/serveur.mjs copie --tester           # passage avec test de restauration
node scripts/serveur.mjs copie --desinstaller     # retire la tâche
```

Chaque passage :

1. copie ici la dernière sauvegarde de la nuit (empreinte SHA-256 vérifiée ; rien n'est retéléchargé si elle est déjà là) ;
2. range les anciennes copies : il garde les 14 dernières et la plus récente de chacun des 12 derniers mois (réglable : `"garder": { "jours": 14, "mois": 12 }`, ou `"garder": false` pour tout garder) ; seuls les fichiers `grimoire-AAAAMMJJ-HHMMSS.tar.gz` du dossier sont concernés ;
3. **teste la restauration** au premier passage, puis tous les 30 jours (et après un échec) : l'archive est extraite dans un dossier temporaire de ton ordinateur, la base est vérifiée (intégrité, nombre de comptes, campagnes, personnages, entrées), puis le Grimoire de ton dépôt est démarré sur ces données, en local, le temps de répondre à `/api/health`. Rien ne peut partir vers les joueurs pendant ce test (ni notifications, ni IA) et le dossier temporaire est effacé ensuite. Il faut que `npm ci` ait été fait dans le dossier du dépôt ;
4. **le note sur le serveur** : le bilan de santé affiche la date de la dernière copie et du dernier test, et les administrateurs reçoivent une alerte si la copie n'arrive plus depuis 3 jours, si le test échoue, ou s'il n'a pas réussi depuis 45 jours.

La tâche tourne sous ton compte Windows, sans fenêtre, seulement avec le réseau, et elle est **rattrapée dès que l'ordinateur s'allume** s'il était éteint à l'heure prévue. Chaque passage ajoute une ligne à `copie.log` dans le dossier des copies. Hors de Windows, `--installer` affiche la ligne à mettre dans ta table cron. Ces copies contiennent `.env` et les comptes des joueurs : choisis un dossier qui reste à toi (pas un dossier partagé).

Une ligne de `copie.log` qui finit par « repère non noté sur le serveur (…) » : la copie est bien chez toi, mais le serveur ne l'a pas notée, et le bilan de santé finit par dire que la copie hors serveur est en retard ; la raison est entre parenthèses (depuis la 4.3). Le pare-feu du serveur refuse la sixième connexion SSH d'une même adresse en 30 secondes, et une copie en ouvre une par étape (dont une par lot du journal continu, § 9.7) : depuis la 4.3, `copie` espace ses connexions (quatre au plus par 30 secondes) et réessaie une fois, 30 secondes plus tard, une connexion refusée. Il suffit de mettre à jour le dossier du Grimoire sur ton ordinateur (la tâche planifiée n'est pas à réinstaller) : la copie suivante est notée et l'alerte s'efface.

### 9.3 Copie hors serveur avec rclone (facultatif, conseillé)

[rclone](https://rclone.org) copie les archives vers presque tout stockage : Hetzner Storage Box (SFTP), stockage objet S3 (OVHcloud, Scaleway, Backblaze…), Google Drive, etc. Exemple avec une **Hetzner Storage Box** et un **chiffrement** côté serveur :

1. Dans la console Hetzner, active le **support SSH** de la Storage Box (et l'**accès externe**), puis ajoute la clé publique de root du serveur :

   ```bash
   sudo ssh-keygen -t ed25519 -N '' -f /root/.ssh/id_ed25519 -C "grimoire-sauvegardes"
   sudo cat /root/.ssh/id_ed25519.pub
   ```

2. Installe rclone et crée la configuration de root :

   ```bash
   sudo apt-get install -y rclone
   sudo mkdir -p /root/.config/rclone
   sudo rclone obscure 'UNE-LONGUE-PHRASE-SECRÈTE'     # copie le résultat
   sudo nano /root/.config/rclone/rclone.conf
   ```

   ```ini
   [storagebox]
   type = sftp
   host = uXXXXX.your-storagebox.de
   user = uXXXXX
   port = 23
   key_file = /root/.ssh/id_ed25519

   [grimoire-chiffre]
   type = crypt
   remote = storagebox:grimoire
   password = RÉSULTAT-DE-RCLONE-OBSCURE
   ```

   **Note la phrase secrète ailleurs** (gestionnaire de mots de passe) : sans elle, les copies chiffrées sont illisibles.

3. Teste, puis branche-le sur les sauvegardes :

   ```bash
   sudo rclone lsd storagebox:
   sudo nano /opt/grimoire/deploy/.env        # RCLONE_REMOTE=grimoire-chiffre:
   sudo /opt/grimoire/deploy/backup.sh --manual
   sudo rclone ls grimoire-chiffre:
   ```

Les archives distantes suivent la même durée de conservation que les locales. Si l'envoi échoue, `backup.sh` le signale (code de sortie 2) sans toucher à l'archive locale.

### 9.4 Restaurer

```bash
sudo /opt/grimoire/deploy/restore.sh
```

Le script liste les archives (la plus récente en premier), te demande laquelle utiliser, **vérifie la base qu'elle contient**, puis te demande de taper `RESTAURER`. Il arrête l'application, **met les données actuelles de côté** (dans `/var/backups/grimoire/avant-restauration-…`, rien n'est effacé), remet en place celles de l'archive, redémarre et contrôle la santé. Si l'application ne redémarre pas, il **remet l'ancien état tout seul**.

Restaurer une archive précise (par exemple récupérée depuis le stockage extérieur) :

```bash
sudo rclone copy grimoire-chiffre:quotidienne/grimoire-20261201-033000.tar.gz /root/
sudo /opt/grimoire/deploy/restore.sh /root/grimoire-20261201-033000.tar.gz
```

Une archive faite depuis l'appli se restaure de la même façon (la restauration se fait toujours en ligne de commande, l'application arrêtée) ; l'écran des sauvegardes affiche la commande exacte :

```bash
sudo /opt/grimoire/deploy/restore.sh /opt/grimoire/deploy/data/backups/grimoire-20261204-101500.tar.gz
```

(le `.env` actuel est gardé : l'archive n'en contient pas). Une archive téléchargée se restaure après l'avoir copiée sur le serveur.

Tout ce qui a été écrit après l'heure de l'archive est perdu : préviens tes joueurs.

### 9.5 Tester la restauration (vraiment)

Une sauvegarde jamais testée n'est qu'un espoir. Deux niveaux :

- **Automatiquement** : avec la copie quotidienne vers ton ordinateur (§ 9.2), le test de restauration se fait tout seul tous les 30 jours, sur ton ordinateur, et son résultat s'affiche dans le bilan de santé (alerte s'il échoue).

- **Chaque mois (2 minutes)**, sur le serveur : vérifie la dernière archive sans rien modifier :

  ```bash
  sudo /opt/grimoire/deploy/restore.sh --check --latest
  ```

  Le script extrait l'archive, contrôle l'intégrité de la base et affiche son contenu (nombre de comptes, personnages, entrées…).

- **Une ou deux fois par an (30 minutes)** : restauration complète sur un serveur neuf, comme après une panne (§ 9.6), mais avec un sous-domaine de test (`test-grimoire.mondomaine.fr`) donné à `install.sh`, et en restaurant **sans** l'ancienne configuration (`restore.sh … --without-env`) : sinon le serveur de test reprendrait le domaine de production et Caddy demanderait son certificat. Connecte-toi, ouvre quelques notes et une image, puis supprime ce serveur de test.

### 9.6 Reconstruire sur un nouveau serveur (panne, changement d'hébergeur)

1. Crée le nouveau serveur, fais pointer le DNS vers lui (§ 3.2 et 3.3).
2. Dépose le code et lance `install.sh` avec le même domaine (§ 3.4 et 3.5). Ignore le lien administrateur affiché.
3. Copie l'archive sur le nouveau serveur et restaure-la **avec sa configuration** :

   ```bash
   sudo /opt/grimoire/deploy/restore.sh /root/grimoire-AAAAMMJJ-HHMMSS.tar.gz --with-env
   ```

   `--with-env` reprend l'ancien `.env` (clés VAPID, clé Anthropic, réglages ; les clés de notification créées par l'appli, `data/vapid.json`, sont de toute façon dans l'archive) ; l'uid de l'application est réajusté automatiquement. Les comptes, sessions et connecteurs Claude des joueurs continuent de fonctionner.

**En une commande, avec un rapport (3.2) : `reprise.sh`.** Les étapes 2 et 3 sont enchaînées par `deploy/reprise.sh`, lancé depuis une copie du code sur le serveur neuf (archive de version décompressée dans `/root/grimoire`, ou `git clone`) :

```bash
sudo bash /root/grimoire/deploy/reprise.sh /root/grimoire-AAAAMMJJ-HHMMSS.tar.gz
```

Le script vérifie l'archive (lisible, base et configuration présentes), lance `install.sh` avec le domaine et l'e-mail de l'archive, restaure avec `--with-env`, contrôle la santé, la version, le contenu de la base et l'accès HTTPS, puis écrit un **rapport daté** (`/var/log/grimoire-reprise-AAAAMMJJ-HHMMSS.txt`, lisible par root seulement) : le temps de chaque étape, le total comparé à l'objectif de 30 minutes, et ce qui reste à faire. Il ne rallume rien de ce qui écrit hors du serveur (sauvegarde continue, copie vers ton ordinateur, durcissement) : le rapport donne les commandes. Options : `--domaine test-grimoire.mondomaine.fr` pour un **exercice** sur un serveur d'essai (la configuration de l'archive n'est alors pas reprise telle quelle : ni courriels, ni copie rclone, ni IA, ni ping), `--email`, `--sans-systeme` (Docker déjà installé : pas d'`install.sh`, le code est utilisé là où il est), `--rapport DOSSIER`, `--yes`. Une copie chiffrée (§ 9.8) se déchiffre d'abord sur ton ordinateur : le script la refuse, la clé ne va jamais sur le serveur.

Répétée sous Docker (dépôt, `test/forge/lib/repetition-sauvegarde.mjs`), la reprise prend moins d'une minute une fois Docker installé ; sur un serveur vraiment neuf, compte en plus l'installation des paquets et de Docker et le téléchargement des images (quelques minutes, selon le réseau de l'hébergeur).

### 9.7 Sauvegarde continue : revenir à la minute près (3.2)

La sauvegarde de la nuit fait perdre jusqu'à 24 heures d'écritures. La **sauvegarde continue** les réduit à une minute : chaque minute, `deploy/continu.sh` relève les transactions validées du journal de SQLite (WAL) et les range hors des données, dans `CONTINU_DIR` (par défaut `/var/backups/grimoire/continu`, root seulement). Une chaîne commence par une copie cohérente de la base, puis un segment par minute avec des écritures ; une nouvelle chaîne commence chaque jour et chaque fois que SQLite recommence son journal. Les chaînes de plus de `CONTINU_JOURS` jours (3 par défaut) sont retirées. Le site n'est jamais interrompu.

**Elle est coupée par défaut** : rien ne tourne tant que tu ne l'as pas allumée, et une mise à jour ne l'allume jamais.

```bash
sudo /opt/grimoire/deploy/continu.sh --verifier     # allumée ou non, dernier relevé, période couverte ; ne modifie rien
sudo /opt/grimoire/deploy/continu.sh --appliquer    # l'allume : première copie, puis un relevé par minute (/etc/cron.d/grimoire-continu)
sudo /opt/grimoire/deploy/continu.sh --retirer      # l'éteint ; le journal déjà fait est gardé (--effacer : l'efface aussi)
```

Depuis ton ordinateur : `node scripts/serveur.mjs continu --verifier`, `--appliquer`, `--retirer` (la même chose, après `OUI`). Le journal est dans `/var/log/grimoire-continu.log`.

**Restaurer à la minute** : la base revient telle qu'elle était au dernier relevé avant la minute donnée (heure du serveur). Les fichiers envoyés, le secret et `.env` actuels sont gardés ; la base actuelle est mise de côté comme pour toute restauration (§ 9.4), et l'ancien état revient tout seul si l'application ne redémarre pas.

```bash
sudo /opt/grimoire/deploy/restore.sh --a "2026-12-09 14:32"            # demande RESTAURER, puis restaure
sudo /opt/grimoire/deploy/restore.sh --a "2026-12-09 14:32" --check    # reconstruit et vérifie cette base, sans rien modifier
```

Pendant la restauration, le relevé est suspendu ; ensuite, une nouvelle chaîne commence.

**Le journal voyage avec la copie quotidienne** : `node scripts/serveur.mjs copie` (§ 9.2) rapatrie aussi, par lots, les fichiers du journal qui manquent sur ton ordinateur (dossier `continu/` des copies, empreinte vérifiée, gardés 7 jours). Si le serveur est perdu, tu peux reconstruire sur ton ordinateur la base d'une minute donnée, puis la déposer sur le serveur neuf :

```bash
node scripts/continu.mjs restaurer --dossier ~/Sauvegardes/grimoire/continu --a "2026-12-09 14:32" --vers grimoire.db
# copies chiffrées (§ 9.8) : ajoute --cle ~/.grimoire-cle-sauvegardes
```

`continu.sh --verifier` montre si elle est allumée, l'heure du dernier relevé, la période couverte et la place prise.

### 9.8 Chiffrer les copies qui arrivent sur ton ordinateur (3.2)

Les archives contiennent `.env`, le secret et les hachages des mots de passe. Pour que les copies rangées sur ton ordinateur (copie quotidienne, journal continu, `sauvegarde`) soient chiffrées, crée une clé, **une seule fois**, sur ton ordinateur :

```bash
node scripts/serveur.mjs cle --creer          # écrit ~/.grimoire-cle-sauvegardes (600) et affiche son empreinte, jamais la clé
```

puis ajoute à ta configuration (§ 10.6) : `"chiffrement": "~/.grimoire-cle-sauvegardes"`. Les copies suivantes arrivent en `….tar.gz.chiffre` (AES-256-GCM, avec l'empreinte de la clé dans l'en-tête : une autre clé ou un fichier modifié sont refusés). La clé reste sur ton ordinateur : elle n'est jamais envoyée au serveur ni écrite dans une archive. **Garde-en une copie ailleurs** (gestionnaire de mots de passe, clé USB) : sans elle, les copies chiffrées sont illisibles. Une clé existante n'est jamais remplacée. Le test de restauration mensuel (§ 9.5) déchiffre dans un dossier temporaire, effacé ensuite.

Pour envoyer une copie chiffrée sur un serveur (restauration, reprise), déchiffre-la d'abord :

```bash
node scripts/chiffre.mjs dechiffrer ~/Sauvegardes/grimoire/grimoire-AAAAMMJJ-HHMMSS.tar.gz.chiffre    # --cle F, --vers F
```

### 9.9 Restauration ciblée depuis l'appli (3.2)
<!-- aide: restauration-ciblee -->

Pour retrouver **une seule chose** sans tout remettre en arrière (et sans perdre ce que les autres ont écrit depuis) : **Réglages → Administration → Sauvegardes → Restauration ciblée** (administrateur ou co-administrateur « sauvegardes »). Choisis une sauvegarde faite depuis l'appli, puis une campagne, puis :

- **une entrée supprimée** (ou mise à la corbeille depuis) : elle revient telle qu'elle était, avec ses commentaires ;
- **une fiche de personnage** telle qu'elle était dans la sauvegarde, ou **à un moment de son journal** (bouton « À une date… ») ;
- **toute la campagne** : elle revient **en nouvelle campagne**, à côté de l'actuelle ; rien d'existant n'est remplacé.

Un **aperçu** montre d'abord ce qui changera ; à la confirmation, **une sauvegarde automatique est faite juste avant**, puis seul l'élément choisi est écrit, et le geste s'inscrit au journal. Les sauvegardes elles-mêmes ne sont jamais modifiées. Pour remettre **tout** le serveur à une date, c'est toujours `restore.sh` (§ 9.4).

---

## 10. Mises à jour
<!-- aide: mises-a-jour -->

### 10.1 Mettre à jour de 1.3.x vers 2.0 (pas à pas)

La 2.0 se pose comme toute mise à jour, avec `update.sh`. Elle garde **toutes** les données : au premier démarrage, l'application ajoute trois migrations (`005_admin_display`, `006_xp_awards`, `007_index_perf`) qui ne font que **créer des tables et des index** ; aucune donnée existante n'est modifiée ni supprimée. Les fiches 1.3 s'ouvrent telles quelles (seules les attaques changent : frappe à mains nues ajoutée, Arts martiaux du moine ; voir le [journal des versions](CHANGELOG.md)). Aucun réglage n'est obligatoire.

Compte une demi-heure, dont 3 à 5 minutes de construction pendant lesquelles le site reste en ligne, puis 5 à 10 secondes de coupure. Choisis un moment sans soirée en cours et préviens la table.

Il te faut l'archive **`grimoire-v2.0.0.tar.gz`** du dossier de version `plateforme/v2.0/` (dans ton dossier de projet, sur ton ordinateur). C'est le format que prend `update.sh --archive` ; le `.zip` du même dossier sert à lire le code.

**1. Regarder l'état actuel** (sur le serveur) :

```bash
curl -s https://grimoire.mondomaine.fr/api/health          # {"ok":true,"version":"1.3.3"}
sudo /opt/grimoire/deploy/admin.sh doctor                   # aucun ✗ avant de commencer
df -h /                                                     # au moins 2 Go libres pour la construction
```

**2. Sauvegarder, et vérifier la sauvegarde.** `update.sh` en fait une lui-même, mais une sauvegarde vérifiée juste avant, et copiée chez toi, est la meilleure assurance :

```bash
sudo /opt/grimoire/deploy/backup.sh --manual
sudo /opt/grimoire/deploy/restore.sh --check --latest      # « Test de restauration réussi » : rien n'est modifié
sudo ls -lh /var/backups/grimoire/manuelle                  # note le nom de la dernière archive
```

Puis, **sur ton ordinateur**, rapatrie-la (connexion en root ; avec un autre utilisateur, voir § 9.2) :

```bash
scp 'root@203.0.113.10:/var/backups/grimoire/manuelle/grimoire-*.tar.gz' .
```

**3. Envoyer l'archive de la 2.0 au serveur** (sur ton ordinateur, dans le dossier où elle se trouve) :

```bash
scp grimoire-v2.0.0.tar.gz root@203.0.113.10:~/        # ou debian@…
```

Sur le serveur, vérifie qu'elle est complète (la commande affiche le chemin du fichier, sans erreur) :

```bash
tar -tzf ~/grimoire-v2.0.0.tar.gz grimoire-v2.0.0/package.json
```

**4. Lancer la mise à jour** :

```bash
sudo /opt/grimoire/deploy/update.sh --archive ~/grimoire-v2.0.0.tar.gz
```

Le script ne pose aucune question. Dans l'ordre, il affiche :

1. `Sauvegarde avant mise à jour…` : une archive de plus dans `/var/backups/grimoire/manuelle` (tout s'arrête si elle échoue) ;
2. `Déballage de …` puis `Code mis à jour depuis l'archive.` : le code de `/opt/grimoire` est remplacé ; **`deploy/.env` et `deploy/data` ne sont jamais touchés** ;
3. `Construction de la nouvelle image (le site reste en ligne)…` (3 à 5 minutes) ;
4. `Redémarrage…` : la 2.0 démarre et applique les migrations 005, 006 et 007 ;
5. `Contrôle de santé…` (3 minutes au plus), puis `Grimoire de la Guilde 2.0.0 en service.` et `Accessible en HTTPS : https://grimoire.mondomaine.fr` ;
6. `Sauvegarde d'avant mise à jour : /var/backups/grimoire/manuelle/grimoire-AAAAMMJJ-HHMMSS.tar.gz` : **note ce chemin**, il sert au retour arrière ;
7. le bilan de santé.

Si le contrôle de santé échoue, le script **remet tout seul l'image précédente** (la 1.3.3) et affiche les derniers messages de l'application et la commande de restauration : voir « Retour arrière » plus bas.

**5. Vérifier** :

```bash
curl -s https://grimoire.mondomaine.fr/api/health          # {"ok":true,"version":"2.0.0"}
sudo /opt/grimoire/deploy/admin.sh doctor
cd /opt/grimoire/deploy && sudo docker compose ps          # app « (healthy) », caddy « Up »
```

Dans le bilan, cherche `✓ Grimoire 2.0.0`, `✓ Schéma à jour (migrations : 7)` et aucun `✗`. Puis, dans l'application :

- connecte-toi : la **« Visite de l'interface »** s'ouvre une fois (trois écrans) ;
- ouvre une fiche connue (Tobin : mêmes PV, CA et initiative qu'avant) et le Sac ;
- **Réglages → Administration** : la liste **Comptes** et le **Journal d'administration** sont là ; **Sauvegardes** → **Sauvegarder maintenant** fait une première archive dans l'appli ; **Santé du serveur** → **Vérifier** donne le même bilan que `admin.sh doctor` ;
- le connecteur Claude n'a pas besoin d'être reconnecté : les nouveaux outils apparaissent dans les nouvelles conversations.

**6. Prévenir la table.** Envoie le [guide du joueur](GUIDE_JOUEUR.md) et le [guide du MJ](GUIDE_MJ.md) aux MJ de tes campagnes ; tous deux sont aussi dans l'appli (**Plus → Aide** ; le bouton **Guide du MJ** n'apparaît qu'au MJ). Deux réglages à faire une fois :

- le MJ : **Réglages → Campagne → Réglages de jeu** : **Progression des personnages** (Points d'expérience ou Jalons) et **Statistiques des monstres pour les joueurs** ;
- chaque joueur qui lance de vrais dés : **Ce soir → Dés → Mes dés : Mes vrais dés**.

Une fiche sans XP compte désormais le seuil de son niveau (2 700 XP au niveau 4) : rien à corriger à la main.

**7. Nouveaux réglages facultatifs** (`deploy/.env`). Rien n'est obligatoire ; les valeurs par défaut conviennent à une table. Les trois réglages `LOGIN_*` figurent, en commentaire, dans le `deploy/.env.example` de la 2.0 ; ton `deploy/.env`, que la mise à jour garde tel quel, ne les contient pas : ajoute à la main la ligne que tu veux changer.

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `LOGIN_RATE_LIMIT` | 10 | **changé en 2.0** : ne compte plus que les connexions **ratées** par minute et par adresse IP (une table entière derrière la même box se connecte d'un coup) |
| `LOGIN_ACCOUNT_LIMIT` | 30 | nouveau : échecs sur un même compte en 15 minutes, toutes adresses confondues, au-delà desquels les appareils **inconnus** sont ralentis (jamais de blocage du compte) |
| `LOGIN_ACCOUNT_SPACING` | 30 | nouveau : secondes entre deux essais d'un appareil inconnu une fois ce plafond atteint ; un appareil déjà connecté à ce compte n'est pas ralenti |
| `KEEP_APP_BACKUPS` | 5 | nouveau : nombre de sauvegardes faites depuis l'appli gardées dans `data/backups/` (de 1 à 50) ; n'a aucun effet sur les sauvegardes de `backup.sh` |

```bash
sudo nano /opt/grimoire/deploy/.env        # par exemple LOGIN_ACCOUNT_LIMIT=20
cd /opt/grimoire/deploy && sudo docker compose up -d
```

**Retour arrière.** Ce que les scripts permettent vraiment :

- **Pendant la mise à jour**, si la 2.0 ne répond pas : `update.sh` remet **tout seul** l'image 1.3.3. Les migrations déjà appliquées restent dans la base ; elles n'ont fait qu'ajouter des tables, et la 1.3.3 démarre normalement dessus (vérifié). Si des données te semblent abîmées, lance la commande `restore.sh` que le script affiche. Transmets ensuite ses messages au développeur.
- **Après une mise à jour réussie**, si la 2.0 pose problème à l'usage : remets d'abord le **code** de la 1.3.3, puis les **données** d'avant la mise à jour, dans cet ordre.

  1. Fabrique l'archive de la 1.3.3 à partir du `.zip` du dossier de version `plateforme/v1.3/` (envoyé sur le serveur avec `scp`), puis remets ce code :

     ```bash
     sudo apt-get install -y unzip
     cd ~ && unzip grimoire-v1.3.3-source.zip && tar -czf grimoire-v1.3.3.tar.gz grimoire-v1.3.3
     sudo /opt/grimoire/deploy/update.sh --archive ~/grimoire-v1.3.3.tar.gz
     ```

     Le script sauvegarde d'abord l'état 2.0 (garde cette archive), construit la 1.3.3 et vérifie qu'elle répond.

  2. Restaure la sauvegarde faite **avant** la mise à jour vers la 2.0 (le chemin affiché à l'étape 4, ou celle de l'étape 2), puis tape `RESTAURER` :

     ```bash
     sudo /opt/grimoire/deploy/restore.sh /var/backups/grimoire/manuelle/grimoire-AAAAMMJJ-HHMMSS.tar.gz
     ```

     Tout ce qui a été écrit depuis la mise à jour est perdu (les données remplacées sont mises de côté dans `/var/backups/grimoire/avant-restauration-…`) : préviens la table.

  3. Vérifie : `curl -s https://grimoire.mondomaine.fr/api/health` répond `"version":"1.3.3"`, et `admin.sh doctor`.

  Pour repasser en 2.0 plus tard : `sudo /opt/grimoire/deploy/update.sh --archive ~/grimoire-v2.0.0.tar.gz`.

Si tu avais installé depuis un dépôt git (§ 3.4 A), `sudo /opt/grimoire/deploy/update.sh` (sans `--archive`) récupère la 2.0 par `git pull` ; le retour arrière du code se fait alors comme au § 10.4.

### 10.2 Mettre à jour le Grimoire (cas général)

```bash
sudo /opt/grimoire/deploy/update.sh
```

Dans l'ordre, le script :

1. fait une **sauvegarde complète** (annule tout si elle échoue) ;
2. récupère le nouveau code (`git pull`) ;
3. construit la nouvelle image **pendant que l'ancienne version continue de servir** ;
4. **depuis la 2.13 : bascule sans coupure** (§ 10.8) : la nouvelle version démarre à côté de l'ancienne, le site passe sur elle dès qu'elle répond, et l'ancienne reste prête pour un retour instantané pendant 10 minutes. Si la bascule n'est pas possible ou échoue à une étape, le script revient à la situation d'avant et passe à la méthode habituelle : il redémarre l'application (environ 5 à 10 secondes de coupure ; l'arrêt est propre, les clients se reconnectent seuls et les écritures faites hors ligne sont rejouées) ;
5. vérifie la santé pendant 3 minutes au plus ; **en cas d'échec, il remet automatiquement l'image précédente** et affiche les messages d'erreur, ainsi que la commande pour restaurer la sauvegarde faite au point 1 si des données semblaient abîmées.

Pour finir, il affiche le chemin de la sauvegarde faite avant la mise à jour et lance le bilan de santé (`admin.sh doctor`).

Si tu as installé depuis une archive (§ 3.4 B), fournis la nouvelle. Pour une version stable, prends le `.tar.gz` de son dossier de version (`grimoire-vX.Y.Z.tar.gz`) ; sinon, fabrique-le depuis le dépôt :

```bash
# sur ton ordinateur
git archive --format=tar.gz --prefix=grimoire/ -o grimoire-nouveau.tar.gz HEAD
scp grimoire-nouveau.tar.gz root@203.0.113.10:~/
# sur le serveur
sudo /opt/grimoire/deploy/update.sh --archive ~/grimoire-nouveau.tar.gz
```

Ton `deploy/.env` et tes données ne sont jamais remplacés par une mise à jour. Une nouvelle version peut apporter des réglages facultatifs (courriels, taille des fichiers audio, plafond d'IA…) : ils ont une valeur par défaut, rien n'est à faire, mais compare de temps en temps ton `deploy/.env` avec `deploy/.env.example` (le journal des versions et le § 16 les décrivent) pour profiter de ceux qui t'intéressent, puis `cd /opt/grimoire/deploy && sudo docker compose up -d` pour les appliquer.

**Côté joueurs.** L'appli installée sur les téléphones et les ordinateurs garde une copie d'elle-même (hors ligne). Après une mise à jour du serveur, elle télécharge la nouvelle version et affiche « Une nouvelle version du Grimoire est prête » : toucher **Recharger** (ou fermer puis rouvrir l'appli). Depuis la 2.0.1, ce message revient à chaque ouverture tant que la nouvelle version attend, et l'appli se recharge d'elle-même, une fois, si elle reçoit les textes d'une autre version (ce qui donnait des libellés bruts comme « fd.tab.dashboard » juste après le passage en 2.0.0). **Depuis la 4.0.1**, plus rien à toucher : à la visite suivante, la nouvelle version s'installe, s'active, efface les anciennes copies et recharge l'appli d'elle-même (le message « Recharger » ne reste qu'en secours).

**Quand mettre à jour.** Pas le jour d'une session de jeu ni la veille au soir : une table qui découvre un écran changé au moment de jouer perd du temps, et un souci se corrige mal pendant la partie. Une grande version s'essaie d'abord à côté de la vraie (§ 10.7). Un correctif de sécurité, lui, n'attend pas.

**Relance `update.sh` une fois par mois même sans nouveauté** : il reconstruit l'image avec les derniers correctifs de sécurité de Node.js et de Debian, et met à jour Caddy.

### 10.3 Dépôt privé : mises à jour par git avec une clé de déploiement

Si le dépôt est privé sur GitHub, donne au serveur un accès en lecture seule :

```bash
sudo install -d -m 700 -o grimoire -g grimoire /home/grimoire/.ssh
sudo -u grimoire ssh-keygen -t ed25519 -N '' -f /home/grimoire/.ssh/id_ed25519 -C "grimoire@serveur"
sudo cat /home/grimoire/.ssh/id_ed25519.pub
```

Ajoute cette clé dans GitHub : dépôt → *Settings* → *Deploy keys* → *Add deploy key* (sans cocher l'écriture). Puis :

```bash
sudo -u grimoire sh -c 'ssh-keyscan github.com >> ~/.ssh/known_hosts'
sudo -u grimoire git -C /opt/grimoire remote set-url origin git@github.com:COMPTE/DEPOT.git
sudo -u grimoire git -C /opt/grimoire pull --ff-only
```

(Si tu avais installé depuis une archive, `/opt/grimoire` n'est pas un dépôt git : continue avec `update.sh --archive`.)

### 10.4 Revenir à une version précise

```bash
sudo -u grimoire git -C /opt/grimoire log --oneline | head -n 20    # repère la version
sudo -u grimoire git -C /opt/grimoire checkout COMMIT
cd /opt/grimoire/deploy && sudo docker compose up -d --build app
```

Pour revenir ensuite à la dernière version : `sudo -u grimoire git -C /opt/grimoire checkout main` puis `update.sh`. Si la version récente avait modifié la base, restaure aussi la sauvegarde faite avant la mise à jour (§ 9.4). Installation depuis une archive : `update.sh --archive` avec l'archive `.tar.gz` de la version voulue, puis `restore.sh` si besoin (exemple complet au § 10.1, « Retour arrière »).

### 10.5 Le système

Les mises à jour de sécurité de Debian/Ubuntu s'installent seules chaque jour (`unattended-upgrades`), avec un redémarrage à 4 h 30 seulement quand c'est nécessaire ; Docker relance alors le Grimoire tout seul. Une fois par mois, fais aussi le reste des mises à jour et un peu de ménage :

```bash
sudo apt-get update && sudo apt-get full-upgrade -y
sudo docker system prune -f                 # images et conteneurs inutilisés
sudo docker builder prune -f --filter until=720h
```

Vérifie s'il reste un redémarrage en attente : `ls /var/run/reboot-required` (s'il existe, `sudo reboot` à un moment calme).

### 10.6 Déployer depuis ton ordinateur (`scripts/serveur.mjs`)

Plutôt que d'envoyer l'archive puis de te connecter au serveur, tu peux tout lancer depuis ton ordinateur, dans le dossier du dépôt. Il faut Node.js 22 ou plus et le client OpenSSH (fourni avec Windows 10 et 11, macOS et Linux) ; rien d'autre à installer.

Le script enchaîne les étapes et s'arrête à la première erreur :

1. **les vérifications, sans rien modifier** : l'archive (complète, c'est bien le Grimoire, quelle version), le serveur (version en service, place libre, pas d'autre mise à jour en cours) et, si tu l'as configuré, OVHcloud ;
2. **un instantané du VPS** chez OVHcloud (facultatif) : une copie de tout le serveur, à restaurer en dernier recours ;
3. **l'envoi de l'archive**, avec contrôle de son empreinte SHA-256 à l'arrivée ;
4. **`update.sh --archive`, lancé en tâche détachée** sur le serveur : son journal s'affiche en direct, et une coupure de ta connexion ne l'interrompt pas (`suivre` reprend l'affichage) ;
5. **le contrôle** de `https://grimoire.mondomaine.fr/api/health`, qui doit donner la nouvelle version ;
6. **la copie sur ton ordinateur** de la sauvegarde faite par `update.sh` juste avant la mise à jour (même en cas d'échec, puisque c'est là qu'elle sert), puis un bilan avec les commandes de retour arrière.

Rien n'est modifié avant que tu aies tapé `OUI` (ou passé `--oui`). Aucun secret n'est affiché.

**Côté serveur**, il faut un compte qui se connecte par clé SSH et peut utiliser `sudo` sans mot de passe (ou `root`). Connecte-toi une fois à la main (`ssh -i ~/.ssh/ma_cle utilisateur@203.0.113.10`) pour accepter la clé du serveur : le script refuse un serveur inconnu.

**La configuration** se fait une fois, dans `~/.grimoire-deploy.json` (sous Windows : `%USERPROFILE%\.grimoire-deploy.json`) :

```json
{
  "hote": "203.0.113.10",
  "utilisateur": "deploy",
  "cle": "~/.ssh/grimoire_deploy",
  "domaine": "grimoire.mondomaine.fr",
  "sauvegardes": "~/Sauvegardes/grimoire",
  "ovh": { "vps": "vps-1a2b3c4d.vps.ovh.net", "conf": "~/.ovh.conf" }
}
```

Champs facultatifs : `port` (22), `racine` (`/opt/grimoire`), `ssh` (chemin du client), `sauvegardes` (sans lui, pas de copie chez toi), `garder` (rangement des copies quotidiennes, § 9.2), `chiffrement` (3.2 : fichier de la clé qui chiffre les copies, § 9.8) et `ovh` (sans lui, pas d'instantané). Le fichier `~/.ovh.conf` a le format de la bibliothèque officielle python-ovh : `endpoint=ovh-eu` dans `[default]`, puis `application_key`, `application_secret` et `consumer_key` dans `[ovh-eu]`. Crée le jeton sur <https://eu.api.ovh.com/createToken/> avec au moins `GET /auth/currentCredential`, `GET /vps/*`, `POST /vps/*/createSnapshot` et `DELETE /vps/*/snapshot`. L'option « Instantané » du VPS doit être souscrite.

**Les commandes** (`npm run serveur -- …` marche aussi) :

```bash
node scripts/serveur.mjs etat                                       # état du serveur, des sauvegardes et d'OVH ; ne modifie rien
node scripts/serveur.mjs deployer chemin/grimoire-vX.Y.Z.tar.gz --essai   # vérifie tout et montre le plan, sans rien modifier
node scripts/serveur.mjs deployer chemin/grimoire-vX.Y.Z.tar.gz           # demande OUI, puis déploie
node scripts/serveur.mjs suivre                                     # après une coupure : la suite du journal
node scripts/serveur.mjs retour                                     # 2.13 : pendant la fenêtre de retour, revient à la version d'avant (§ 10.8)
node scripts/serveur.mjs sauvegarde                                 # copie ici la dernière sauvegarde du serveur
node scripts/serveur.mjs sauvegarde --nouvelle                      # en fait une d'abord, puis la copie
node scripts/serveur.mjs copie                                      # copie quotidienne : copie, rangement, test de restauration (§ 9.2)
node scripts/serveur.mjs copie --installer                          # la planifie chaque jour (tâche Windows ; ailleurs, ligne cron)
node scripts/serveur.mjs deposer chemin/grimoire-vX.Y.Z.tar.gz      # 3.2 : dépose l'archive ; l'appli montre ses notes et la commande
node scripts/serveur.mjs continu --verifier                         # 3.2 : sauvegarde continue (§ 9.7) ; --appliquer / --retirer
node scripts/serveur.mjs cle --creer                                # 3.2 : clé qui chiffre les copies sur ton ordinateur (§ 9.8)
node scripts/serveur.mjs durcir --verifier                          # 3.2 : durcissement du serveur (§ 12) ; --appliquer / --retirer
```

**Mise à jour vue depuis l'appli (3.2).** `deposer` envoie l'archive (empreinte contrôlée) et la range dans les données du serveur, sans rien lancer. **Réglages → Administration → Mise à jour** montre alors l'archive déposée, sa version (plus récente ou plus ancienne que celle en service), ses notes de version, et **la commande exacte** à lancer sur le serveur (`sudo /opt/grimoire/deploy/update.sh --archive …`), avec un bouton pour la copier. Pendant la mise à jour, la page suit les étapes (sauvegarde, construction, bascule, contrôle de santé, fenêtre de retour) et affiche la commande de retour (`update.sh --retour`) tant que la fenêtre est ouverte ; un échec est signalé avec le nom du journal. L'appli ne lance jamais rien sur le serveur : elle n'en a pas les droits. La première mise à jour depuis la 3.1 est faite par le `update.sh` de la 3.1, qui ne renseigne pas encore la page : elle la suit à partir de la mise à jour suivante. Les archives déposées sont gardées dans `deploy/data/maj/` (les 3 plus récentes).

Options de `deployer` : `--oui` (pas de question ; indispensable hors d'un terminal), `--sans-instantane`, `--remplacer-instantane` et `--version-anterieure`. OVHcloud ne garde **qu'un seul** instantané par VPS : s'il en existe déjà un, le script s'arrête avant toute modification, et ne le supprime qu'avec `--remplacer-instantane` (irréversible). Une archive plus ancienne que la version en service est refusée sans `--version-anterieure`, car revenir au code d'avant ne remet pas les données dans leur état d'avant (voir `restore.sh`, § 9.4).

**Retour arrière.** `update.sh` remet tout seul l'image précédente si la nouvelle version ne répond pas. Après une mise à jour réussie, le bilan donne les recours, dans l'ordre où les essayer : pendant la fenêtre de retour d'une mise à jour sans coupure (2.13, § 10.8), `node scripts/serveur.mjs retour`, instantané et sans redémarrage ; redéployer l'archive précédente avec `--version-anterieure` ; restaurer la sauvegarde d'avant mise à jour avec `restore.sh`, qui efface ce qui a été écrit depuis ; en dernier recours, restaurer l'instantané dans l'espace client OVHcloud (**VPS** → **Instantané** → **Restaurer**), qui remet tout le serveur à l'heure de l'instantané.

Sur le serveur, l'archive envoyée reste dans `~/grimoire-maj/` (pratique pour revenir à cette version) et le journal de chaque mise à jour dans `/var/log/grimoire-maj-AAAAMMJJ-HHMMSS.log`. Les sauvegardes copiées chez toi contiennent `.env` et les comptes des joueurs : garde ce dossier pour toi.

### 10.7 Essayer une version avant de la déployer

Depuis la 2.7, `scripts/serveur.mjs essai` fait tourner une nouvelle version **à côté** du vrai Grimoire, sur une **copie** des données, à sa propre adresse : tu l'essaies avec tes vrais comptes, tes campagnes et tes fiches, puis tu déploies (§ 10.6) ou tu jettes l'essai. Les joueurs ne voient rien : le vrai Grimoire continue de tourner.

```bash
node scripts/serveur.mjs essai chemin/grimoire-vX.Y.Z.tar.gz --dry-run   # à blanc : le plan et le script, sans se connecter
node scripts/serveur.mjs essai chemin/grimoire-vX.Y.Z.tar.gz             # demande OUI, puis prépare l'essai (5 min environ)
node scripts/serveur.mjs essai --etat                                     # où en est l'essai ; ne modifie rien
node scripts/serveur.mjs essai --effacer                                  # arrête l'essai et efface sa copie des données
```

**Ce que fait l'essai.** Sur le même serveur (rien à louer), le script :

1. copie la dernière sauvegarde du serveur (ou, avec `--nouvelle`, en fait une neuve d'abord avec `backup.sh`) dans `/var/lib/grimoire-essai/data`. La base en service n'est jamais ouverte, et ni les clés des notifications push (`vapid.json`) ni `.env` ne sont copiés ;
2. construit l'image `grimoire-app:essai` (3 à 5 minutes ; le vrai Grimoire reste en ligne) ;
3. la démarre dans un projet Docker à part, `grimoire-essai` (conteneur `grimoire-essai`), avec les réglages de `deploy/.env` (seulement lus) et la variable **`GRIMOIRE_ESSAI=1`** ;
4. la rend joignable à `https://essai.grimoire.mondomaine.fr` par le Caddy en service, rechargé sans coupure.

**Rien ne sort d'un essai.** Avec `GRIMOIRE_ESSAI=1`, l'application n'envoie aucune notification push, aucun message Slack et aucun courriel. Elle ne lance ni les rappels d'expédition ni les alertes aux administrateurs, et n'utilise pas la clé Anthropic du serveur ni celle d'une campagne (Claude dans l'appli marche seulement avec la clé personnelle de qui s'en sert). Un bandeau « Environnement d'essai » s'affiche en haut de chaque écran, avec la date de la copie, et l'onglet du navigateur s'appelle « Essai · … ». Une archive d'avant la 2.7 ne sait pas couper ses sorties : le script la refuse.

**Ce qui n'est pas touché** : la base, le conteneur et `deploy/.env` du vrai Grimoire, ses sauvegardes et l'instantané OVHcloud. Le seul geste vers la production est le rechargement de Caddy (`caddy reload`, sans coupure ; si la configuration était refusée, Caddy garde l'ancienne). Ce qui est fait dans l'essai n'est jamais reporté dans le vrai Grimoire.

**L'adresse de l'essai.** Ajoute une fois, chez ton registraire, un enregistrement DNS `essai.grimoire.mondomaine.fr` vers le serveur : un `CNAME` vers `grimoire.mondomaine.fr`, ou les mêmes `A`/`AAAA` que lui (gratuit). Caddy demande le certificat HTTPS tout seul. Une autre adresse se choisit avec `--adresse essai-grimoire.mondomaine.fr`. Pourquoi un sous-domaine plutôt qu'un autre port ? Les navigateurs ne distinguent pas les cookies par port : sur `grimoire.mondomaine.fr:8443`, la session de l'essai remplacerait celle du vrai Grimoire. Et il n'y a aucun port de plus à ouvrir dans le pare-feu.

**Sans adresse publique (tunnel SSH).** L'essai écoute aussi sur `127.0.0.1:3100` du serveur, invisible depuis Internet. C'est le chemin à prendre tant que le DNS n'est pas prêt, et pour essayer **la 2.7 elle-même** : le Caddy en service ne sert les adresses d'essai qu'à partir de la 2.7 (ligne `import /etc/caddy/essai.d/*.caddy` du `Caddyfile`). Le bilan du script donne la commande :

```bash
ssh -i ~/.ssh/grimoire_deploy -p 22 -N -L 3100:127.0.0.1:3100 deploy@203.0.113.10
# puis, dans le navigateur de ton ordinateur : http://localhost:3100
```

**Bon à savoir.**

- On se connecte à l'essai avec ses identifiants habituels (c'est une copie des comptes) ; la session du vrai Grimoire n'est pas partagée.
- Un seul essai à la fois : en relancer un remplace le précédent, copie des données comprise. Après un redémarrage du serveur, l'essai reste arrêté (relance `essai`).
- L'essai prend environ 1 Go de disque (image et copie) : le script demande 3 Go libres. Efface-le une fois l'essai fini (`essai --effacer`) ; `etat` et `deployer` te le rappellent tant qu'il existe.
- Installation sans Docker (§ 14) : pas d'environnement d'essai.

**Essai sur une copie pseudonymisée (3.2).** Avec `--pseudonymiser`, la copie est transformée **avant tout démarrage** par `scripts/pseudonymiser.mjs` (lancé dans l'image de l'essai, sans réseau) : identifiants, noms affichés et adresses des comptes remplacés par des pseudonymes (`joueur-…`, prénom inventé, `…@essai.invalid`), noms des joueurs remplacés partout où ils apparaissent (textes partagés, journaux), textes privés (notes privées et leurs versions, messages chuchotés, limites et retours de sécurité, mots des cadeaux et des demandes de jet) remplacés par un texte factice de même forme, sessions, jetons, clés, codes et abonnements effacés, index de recherche reconstruits, fichier réécrit sans pages libres. Le secret de la production n'est pas copié (l'essai crée le sien). On essaie ainsi sur des volumes réels sans exposer les joueurs. C'est **déterministe** (mêmes pseudonymes d'un essai à l'autre, grâce à une clé gardée sur le serveur dans `/var/lib/grimoire-pseudonymes/cle`, root seulement, jamais copiée) et **irréversible** (aucune table de correspondance). Personne ne peut se connecter avec son mot de passe : le bilan donne les identifiants pseudonymes des administrateurs, et `sudo docker exec grimoire-essai node scripts/admin.mjs reset-link joueur-xxxxxxxx` crée un lien de connexion. Les fichiers envoyés gardés pour soi (une photo dans une note privée, un document personnel) sont retirés de la copie et leur nom remplacé ; les fichiers partagés (images, cartes) et ceux qu'une page partagée montre encore (image des joueurs d'une carte sous brouillard) sont copiés tels quels. Si la pseudonymisation échoue, la copie est effacée et l'essai n'est pas démarré.

```bash
node scripts/serveur.mjs essai chemin/grimoire-vX.Y.Z.tar.gz --pseudonymiser
```

**Chaque nuit (facultatif, coupé par défaut).** Une fois un essai pseudonymisé en place, `deploy/essai-nuit.sh` peut remplacer ses données chaque nuit à 4 h 45 par une copie pseudonymisée de la dernière sauvegarde (même code, même image). La copie est pseudonymisée à part, avant de remplacer les données de l'essai : en cas d'échec, l'essai garde ses données d'avant. Une mise à jour ne l'allume jamais, et `essai --effacer` l'éteint.

```bash
sudo /opt/grimoire/deploy/essai-nuit.sh --verifier     # allumé ou non, dernier passage ; ne modifie rien
sudo /opt/grimoire/deploy/essai-nuit.sh --appliquer    # l'allume (/etc/cron.d/grimoire-essai-nuit)
sudo /opt/grimoire/deploy/essai-nuit.sh --passage      # un rafraîchissement tout de suite
sudo /opt/grimoire/deploy/essai-nuit.sh --retirer      # l'éteint (l'essai reste)
```

Journal : `/var/log/grimoire-essai-nuit.log`.
- Sur le serveur : le journal de chaque essai est dans `/var/log/grimoire-essai-AAAAMMJJ-HHMMSS.log` ; ses fichiers sont dans `/var/lib/grimoire-essai/` (`docker-compose.yml`, `essai.env`, `code/`, `data/`, `caddy/`).

### 10.8 Mise à jour sans coupure (2.13) : bascule, fenêtre de retour, repli

Depuis la 2.13, `update.sh` met à jour **sans couper le site** (installation Docker). Une fois la nouvelle image construite :

1. la nouvelle version démarre **à côté de l'ancienne**, dans un second conteneur (`relais`, même base de données, mêmes réglages) ; l'ancienne continue de servir ;
2. quand la nouvelle répond (contrôle de santé), que Caddy la joint par le réseau interne, **Caddy bascule vers elle** (rechargement sans coupure) ; le script vérifie la configuration active de Caddy et, si l'accès HTTPS répondait avant, qu'il sert bien la nouvelle version ;
3. l'ancienne version **se met en retrait** : elle ferme ses flux temps réel (les navigateurs se reconnectent aussitôt à la nouvelle) et suspend ses tâches de fond (rappels, courriels, alertes : jamais envoyés deux fois), mais elle reste en marche ;
4. pendant la **fenêtre de retour** (`UPDATE_RETURN_MINUTES`, 10 minutes par défaut), `sudo /opt/grimoire/deploy/update.sh --retour` (ou `node scripts/serveur.mjs retour` depuis ton ordinateur) **revient tout de suite** à l'ancienne version, sans redémarrage ;
5. à la fin de la fenêtre, tout seul, la nouvelle version reprend sa place habituelle (service `app`, recréé pendant que le relais sert), Caddy revient à elle et le relais s'arrête. `sudo /opt/grimoire/deploy/update.sh --terminer` le fait tout de suite ; `--etat` dit où en est la bascule.

**Repli automatique.** Si la bascule n'est pas possible (installation sans Docker, Caddy ou `docker-compose.yml` d'une version d'avant, moins de 300 Mo de mémoire libre pour faire tourner deux versions, `UPDATE_MODE=classique`, option `--classique`) ou si une étape échoue (la nouvelle version ne répond pas, Caddy refuse la configuration, ne joint pas le relais, ne sert pas la nouvelle version), le script **revient à la situation d'avant** (Caddy sur l'ancienne version, relais arrêté) puis applique la méthode habituelle : redémarrage (5 à 10 secondes de coupure), contrôle de santé, retour automatique à l'image précédente. Le site n'est jamais laissé sans version qui répond.

**Bon à savoir.**
- Pendant la bascule, les deux versions partagent la base SQLite. La nouvelle applique ses migrations en démarrant (elles ne font qu'ajouter) : un retour garde ce que la nouvelle a écrit, comme un retour arrière classique (`restore.sh` si besoin, avec la sauvegarde affichée).
- Les navigateurs ouverts gardent l'ancien client jusqu'au message « Une nouvelle version du Grimoire est prête » (§ 10.2, « Côté joueurs »), comme avant.
- Si le Caddyfile ou l'image de Caddy ont changé, Caddy redémarre une fois, à la fin de la fenêtre (une à deux secondes).
- Si le serveur redémarre pendant la fenêtre, l'ancienne version repart seule et sert le site ; la mise à jour suivante (ou `update.sh --terminer`) termine la bascule, toujours sans coupure.
- Une restauration (`restore.sh`) pendant la fenêtre interrompt d'abord la bascule. Pendant la fenêtre, `admin.sh` s'adresse à la version en service.
- Journal de la fin automatique : `/var/lib/grimoire-bascule/journal.log` ; état : `/var/lib/grimoire-bascule/etat`.
- (3.0.1) Le script vérifie chaque étape dans la configuration active de Caddy, lue par son API d'administration (`127.0.0.1:2019` dans le conteneur de Caddy). Si elle est illisible, la bascule n'est pas tentée : redémarrage habituel. Si une mise à jour s'est arrêtée pendant la bascule alors que Caddy sert toujours l'ancienne version, la suivante (ou `--terminer`) arrête le relais et garde l'ancienne, puis refait la bascule. `node scripts/serveur.mjs etat` montre ce que Caddy sert vraiment.
- (3.0.1) `update.sh --archive` installe d'abord les scripts de mise à jour de la nouvelle version (`update.sh`, `lib.sh`), puis repart avec eux : un correctif de ces scripts sert dès son installation.

**Première mise à jour depuis la 2.12 (ou avant).** Elle est faite par le `update.sh` **déjà installé** sur le serveur, celui de ta version actuelle : c'est lui qui tourne quand tu lances la mise à jour (le nouveau fichier ne prend effet qu'à la fois suivante). Elle se passe donc **exactement comme avant** : sauvegarde, construction, redémarrage de l'application (5 à 10 secondes de coupure), contrôle de santé et retour automatique à l'image précédente en cas d'échec ; comme `docker-compose.yml` change (second conteneur `relais`, jamais démarré par `docker compose up`), Caddy est aussi redémarré, une à deux secondes. Rien à faire de plus. **À partir de la mise à jour suivante**, `update.sh` de la 2.13 fait la bascule sans coupure. Le plan affiché par `node scripts/serveur.mjs deployer` dit laquelle des deux méthodes servira.

### 10.9 Plusieurs instances sur un même serveur (3.2)

**L'instance unique reste le mode normal** : un serveur, un Grimoire, autant de MJ et de campagnes qu'on veut. Si un autre groupe veut **son propre Grimoire** (ses comptes, son administrateur, ses données à lui), `deploy/instance.sh` installe sur le même serveur une **instance isolée** : son domaine, sa base, ses fichiers, son secret, ses sauvegardes et son conteneur à elle. Le Caddy de l'installation principale les sert toutes, avec un certificat HTTPS chacune. Rien ne se fait sans commande : une mise à jour (`update.sh`) ne crée, ne démarre ni ne met à jour aucune instance.

```bash
sudo /opt/grimoire/deploy/instance.sh --verifier                                    # instances, état, version ; ne modifie rien
sudo /opt/grimoire/deploy/instance.sh --appliquer jeudi --domaine jeudi.exemple.fr   # crée (données vides) et démarre l'instance
sudo docker exec -it grimoire-i-jeudi node scripts/admin.mjs create-admin <identifiant>   # son premier administrateur
sudo /opt/grimoire/deploy/instance.sh --mettre-a-jour                               # après update.sh : les instances, une par une
sudo /opt/grimoire/deploy/instance.sh --retirer jeudi                               # arrête l'instance ; ses données sont gardées
```

- **Avant** : un enregistrement DNS (A/AAAA) du nouveau domaine vers ce serveur, et l'installation principale en service, en 2.7 ou plus (son Caddy importe le dossier des sites supplémentaires).
- **Ce qui est séparé** : tout est dans `/var/lib/grimoire-instances/<nom>/` : `instance.env` (ses réglages ; rien n'est repris de `deploy/.env` de l'installation principale : ni clé Claude du serveur, ni clés push, ni courriel ; ajoute-y les variables voulues, mêmes noms que `deploy/.env.example`, puis relance `--appliquer <nom>`), `docker-compose.yml`, `data/` (base, fichiers, secret) et `data/backups/` (ses sauvegardes). Projet Compose, conteneur et image s'appellent `grimoire-i-<nom>` / `grimoire-app:i-<nom>` ; son site est `/var/lib/grimoire-essai/caddy/instance-<nom>.caddy`.
- **Sauvegardes** : `--appliquer` pose une sauvegarde quotidienne de chaque instance (3 h 50, `/etc/cron.d/grimoire-instances`, retirée avec la dernière instance) ; les 14 plus récentes sont gardées dans son `data/backups/`. `--sauvegarder [nom]` en fait une tout de suite. La copie vers ton ordinateur (`serveur.mjs copie`) ne concerne que l'installation principale : récupère au besoin le dossier `data/backups/` d'une instance par `scp`. Pour restaurer une instance : `--retirer`, remplacer `data/grimoire.db` du dossier gardé par la copie voulue, le renommer en `<nom>`, puis `--appliquer <nom>`.
- **Mise à jour en série** : `update.sh` met à jour l'installation principale (et construit l'image `grimoire-app:latest`) ; `--mettre-a-jour` passe ensuite chaque instance sur cette image, **une par une** : sauvegarde, redémarrage (quelques secondes de coupure pour cette instance), contrôle de santé. Au premier échec, l'instance revient à son image précédente et **la mise à jour s'arrête** : les suivantes ne sont pas touchées (la commande les cite). `--verifier` dit pour chacune si elle est à jour (`a_jour=1`).
- **Ressources** : chaque instance est un processus Node.js de plus (comptez 100 à 200 Mo de mémoire chacune).
- Répété sous Docker (dépôt, `test/forge/lib/repetition-instances.mjs`) : deux instances créées en 3 secondes chacune derrière le Caddy commun, comptes séparés, puis une seule des deux mise à jour (3 secondes, sauvegarde comprise), l'autre restée sur sa version.

---

## 11. Surveillance

**État et santé** :

```bash
cd /opt/grimoire/deploy
sudo docker compose ps                      # app doit être « (healthy) »
sudo docker compose logs -f app             # journal de l'application (Ctrl+C pour quitter)
sudo docker compose logs --since 1h caddy   # journal de Caddy (certificats, erreurs de proxy)
sudo /opt/grimoire/deploy/admin.sh doctor   # bilan de santé complet, avec la marche à suivre
sudo /opt/grimoire/deploy/admin.sh stats    # comptes, campagnes, taille de la base, dernière sauvegarde
df -h /                                     # place disque
sudo tail -n 20 /var/log/grimoire-backup.log
```

Les administrateurs ont le même bilan dans l'appli : **Réglages → Administration → Santé du serveur → Vérifier**.

Les journaux Docker sont limités à 5 fichiers de 10 Mo par service : ils ne rempliront pas le disque.

**Alertes dans l'appli** (2.2.1, rien à installer) : le Grimoire refait le bilan de santé toutes les heures. Si une sauvegarde manque ou prend du retard, si le disque se remplit, si la base, le schéma ou le client web ont un problème, ou si des erreurs apparaissent, chaque administrateur reçoit une notification dans la cloche (et en push sur les appareils où il l'a acceptée), un rappel par jour tant que ça dure, puis « Réglé ». **Réglages → Administration → Alertes automatiques** montre les problèmes en cours, propose « Vérifier maintenant » et « M'envoyer une alerte d'essai » (pratique pour vérifier le push de ton téléphone). Les réglages `ALERTS=0` (couper le passage automatique) et `ALERTS_EVERY_MIN` (minutes entre deux passages, 60 par défaut) vont dans `deploy/.env`. Rien ne part hors du serveur.

**Journal des erreurs** : **Réglages → Administration → Journal des erreurs** regroupe les erreurs internes du serveur et celles que les navigateurs des membres rencontrent (combien de fois, où, quand, avec quelle version). « Copier le rapport » donne un texte à coller à Claude ou à qui maintient l'appli ; « Marquer comme vue » calme l'alerte. Aucune donnée de jeu n'y entre (ni texte des notes, ni identifiant dans les adresses), et les erreurs sont gardées 30 jours.

**Tâches planifiées et entretien de la base** (2.13, rien à faire) : la fermeture des sondages à l'heure dite, les courriels et leurs nouveaux essais, les rappels, les alertes et le ménage sont des tâches gardées dans la base. Un redémarrage ou une mise à jour n'en perd aucune ; une tâche échue pendant l'arrêt passe une fois au redémarrage ; un seul processus les exécute, même pendant une mise à jour. Une tâche qui échoue plusieurs fois de suite apparaît dans le journal des erreurs (endroit `tâche:<nom>`). Chaque nuit, le Grimoire contrôle l'intégrité de la base (2 h, heure du serveur), met à jour ses statistiques (4 h) et, une fois par semaine (5 h), la compacte si elle a perdu assez de place. Le bilan de santé montre le dernier contrôle (alerte s'il est en défaut ou s'il n'a pas tourné depuis 48 h), les tâches en retard (alerte au-delà de 15 minutes) et les requêtes lentes depuis le démarrage (plus de `SLOW_QUERY_MS` millisecondes, 50 par défaut ; elles sont aussi écrites dans le journal de l'application, une fois par heure au plus).

**Être prévenu hors de l'appli** (facultatif, gratuit) : utile si le serveur entier tombe, puisque l'appli ne peut alors plus rien envoyer.

- **healthchecks.io** (offre gratuite : 20 contrôles) : crée un contrôle « quotidien, tolérance 2 h », copie son URL de ping (`https://hc-ping.com/…`) dans `HEALTHCHECK_PING_URL` de `deploy/.env`. `backup.sh` signale le début, la réussite ou l'échec de chaque sauvegarde ; tu reçois un e-mail si elle échoue ou ne passe pas.
- **Uptime Kuma** (logiciel libre, à installer **sur une autre machine** que le serveur surveillé, par exemple un Raspberry Pi) ou tout service de surveillance HTTP : surveille `https://grimoire.mondomaine.fr/api/health` (réponse attendue : `"ok":true`) et l'expiration du certificat.

---

## 12. Sécurité

Ce que fait `install.sh`, et ce qui reste à ta charge :

| Mesure | État après installation | Vérifier |
| --- | --- | --- |
| Connexion SSH par clé uniquement, root sans mot de passe | activé si tu as répondu oui (`/etc/ssh/sshd_config.d/01-grimoire.conf`) | `sudo sshd -T \| grep -E 'passwordauth\|permitroot'` |
| Pare-feu : seuls SSH (limité), 80 et 443 ouverts | activé | `sudo ufw status verbose` |
| fail2ban : bannissement après 5 échecs SSH en 10 min | activé | `sudo fail2ban-client status sshd` |
| Mises à jour de sécurité automatiques | activé | `systemctl status unattended-upgrades` |
| Application sans privilèges : utilisateur non root, aucune capacité Linux, port 3000 jamais publié | activé (`docker-compose.yml`) | `sudo docker compose ps` (seul Caddy publie 80/443) |
| HTTPS partout, HSTS, en-têtes de sécurité (CSP…) | activé (Caddy + application) | test sur securityheaders.com |
| Secrets : `deploy/.env` lisible par root seulement ; `data/secret` et `data/vapid.json` en 600, propriété du compte de l'application, dans un dossier 750 ; archives en 600 dans un dossier 700 | activé | `sudo ls -l /opt/grimoire/deploy/.env /opt/grimoire/deploy/data` |

**Vérifier et compléter (3.2) : `durcir.sh`.** Ces réglages peuvent s'effacer avec le temps (paquet retiré, pare-feu coupé à la main, image jamais reconstruite). `durcir.sh --verifier` les contrôle sans rien modifier : mises à jour de sécurité automatiques, pare-feu (SSH, 80 et 443 seulement), fail2ban pour SSH, image du Grimoire à jour (Node.js, Debian), redémarrage en attente, connexion SSH par clé. Son résultat apparaît aussi dans le bilan de santé (point « Hôte »), et `node scripts/serveur.mjs durcir --verifier` y ajoute l'audit des dépendances (`npm audit`), fait sur ton ordinateur.

```bash
sudo /opt/grimoire/deploy/durcir.sh --verifier                   # lecture seule : rapport point par point
sudo /opt/grimoire/deploy/durcir.sh --appliquer                  # met en place ce qui manque
sudo /opt/grimoire/deploy/durcir.sh --appliquer --image-hebdo    # et reconstruit l'image chaque dimanche à 5 h 30
sudo /opt/grimoire/deploy/durcir.sh --retirer                    # défait exactement ce que --appliquer a fait
```

**Rien ne change tout seul** : une mise à jour n'appelle jamais `durcir.sh`. La configuration de SSH (`sshd_config`) n'est jamais modifiée ; avant d'activer le pare-feu, les ports SSH (ceux de `sshd -T` et celui de ta connexion) sont autorisés, et sans port SSH connu le pare-feu n'est pas touché : l'accès par clé n'est jamais coupé. Ce que `--appliquer` change est noté dans `/var/lib/grimoire-durcir/etat`, que `--retirer` relit. La reconstruction hebdomadaire lance `update.sh --reconstruire` (même code, image reconstruite avec les derniers correctifs de Node.js et de Debian, bascule sans coupure, retour automatique à l'image précédente si la santé échoue) ; journal : `/var/log/grimoire-image.log`. `sudo /opt/grimoire/deploy/update.sh --reconstruire` le fait à la main.

Bonnes pratiques :

- **Ne publie jamais le port de l'application** (pas de `ports:` sous `app`) : Docker ouvre les ports publiés en contournant ufw.
- Le groupe `docker` équivaut à root : n'y ajoute personne.
- Garde ta clé SSH privée protégée par une phrase de passe ; si tu changes d'ordinateur, ajoute la nouvelle clé dans `/root/.ssh/authorized_keys` avant de retirer l'ancienne.
- Utilise un mot de passe unique et long pour ton compte administrateur du Grimoire, et active la **double authentification** (2.7 : **Réglages → Connexion et sécurité**, appli d'authentification ou clé d'accès). **Réglages → Administration → Double authentification** peut la rendre obligatoire pour les administrateurs et pour les MJ (ou `admin.sh 2fa-obligation --admins oui --gms oui`). Les clés d'accès ne marchent que si `BASE_URL` est l'adresse HTTPS du site avec son nom de domaine (pas une adresse IP) : les navigateurs les lient à ce nom. Si tu changes de domaine, les clés d'accès déjà créées ne marchent plus (l'appli d'authentification, si). Téléphone perdu et plus de codes de secours : `admin.sh 2fa-reset IDENTIFIANT` (aussi pour ton propre compte).
- Envoie les invitations en privé ; une invitation non utilisée expire seule (14 jours par défaut).
- Départ d'un joueur, appareil perdu : **Réglages → Administration → Comptes** (« Déconnecter partout », « Bloquer »), ou en ligne de commande `admin.sh revoke-sessions IDENTIFIANT` (déconnecte partout, Claude compris) ou `admin.sh disable IDENTIFIANT` (bloque le compte). Bloquer un compte invalide aussi les liens, invitations et écrans de table qu'il avait créés ; la personne, si elle donne son bon mot de passe, lit que son compte est bloqué.
- Une archive téléchargée depuis **Réglages → Administration → Sauvegardes** contient toutes les données et le secret du serveur : garde-la chiffrée. Chaque sauvegarde et chaque téléchargement sont inscrits au journal d'administration.
- Mots de passe : trop d'échecs **ralentissent** les appareils inconnus (délai qui double depuis une même adresse, puis un essai toutes les 30 secondes sur le compte) sans jamais bloquer le vrai propriétaire sur ses appareils habituels (`LOGIN_RATE_LIMIT`, `LOGIN_ACCOUNT_LIMIT`, `LOGIN_ACCOUNT_SPACING`, § 10.1).
- Ne mets jamais `deploy/.env`, une archive de sauvegarde ou `data/` dans un dépôt git ou un partage public. Chiffre les copies extérieures (§ 9.3).
- Si tu soupçonnes une fuite de la clé Anthropic : révoque-la dans la console Anthropic et remplace-la.

---

## 13. Dépannage
<!-- aide: depannage -->

**Premier réflexe** : `cd /opt/grimoire/deploy && sudo docker compose ps && sudo docker compose logs --tail 50 app caddy`.

### Le certificat HTTPS n'est pas obtenu (erreur de certificat, site injoignable)

1. Le DNS pointe-t-il vers le serveur ? `getent ahosts grimoire.mondomaine.fr` sur le serveur doit donner son adresse. Si tu as mis un enregistrement `AAAA`, l'IPv6 doit vraiment fonctionner (`curl -6 https://grimoire.mondomaine.fr` depuis une machine en IPv6), sinon supprime-le : l'autorité de certification essaie l'IPv6 en priorité.
2. Les ports 80 et 443 sont-ils ouverts ? `sudo ufw status`, et le pare-feu de l'hébergeur s'il y en a un (console Hetzner ou OVHcloud).
3. Lis ce que dit Caddy : `sudo docker compose logs caddy | grep -i -E 'error|challenge|certificate'`.
4. Pas de proxy CDN devant (Cloudflare : nuage gris).
5. Ne redémarre pas en boucle : Caddy réessaie seul, et les autorités limitent le nombre d'échecs par heure.

### « 502 Bad Gateway » ou page d'erreur de Caddy

L'application ne répond pas : `sudo docker compose logs --tail 100 app`. Causes fréquentes :

- **`EACCES: permission denied`** sur `/data` : le dossier de données n'appartient pas au bon utilisateur. Corrige :

  ```bash
  cd /opt/grimoire/deploy
  sudo chown -R "$(sudo grep -E '^APP_UID=' .env | cut -d= -f2):$(sudo grep -E '^APP_GID=' .env | cut -d= -f2)" data
  sudo docker compose up -d
  ```

- disque plein : `df -h /` puis `sudo docker system prune -f` ;
- une variable mal écrite dans `.env` (pas d'espace autour du `=`, pas de guillemets).

### Les pages ne se mettent pas à jour en temps réel (SSE)

- Avec le `Caddyfile` fourni, le flux `/api/campaigns/…/events` n'est ni mis en tampon (`flush_interval -1`) ni compressé. Si tu as modifié le Caddyfile, vérifie ces deux points.
- Si un autre proxy est placé devant (Cloudflare en mode proxy, nginx, proxy d'entreprise), il met souvent les réponses en tampon : passe le DNS en « DNS only », ou dans nginx `proxy_buffering off;`.
- Côté navigateur : les outils de développement (onglet Réseau) doivent montrer une requête `events` qui reste ouverte, avec un `ping` toutes les 25 secondes.

### Le connecteur Claude échoue

Suis d'abord le tableau de dépannage de [CONNECTEUR_CLAUDE.md](CONNECTEUR_CLAUDE.md). Côté serveur :

1. `curl https://grimoire.mondomaine.fr/.well-known/oauth-protected-resource` doit renvoyer `"resource":"https://grimoire.mondomaine.fr/mcp"`. Une autre adresse (`http://`, `localhost`, ancien domaine) : corrige `BASE_URL` dans `deploy/.env` puis `sudo docker compose up -d`.
2. `curl -i -X POST https://grimoire.mondomaine.fr/mcp` doit répondre `401` avec l'en-tête `www-authenticate`.
3. **Filtrage par adresse IP** : Claude se connecte depuis les serveurs d'Anthropic. Si tu restreins l'accès au serveur (pare-feu de l'hébergeur, liste blanche), autorise les adresses sortantes d'Anthropic publiées dans leur documentation : **`160.79.104.0/21`** et **`153.61.208.0/20`** (IPv4) au 2 décembre 2026. Sans filtrage, rien à faire.
4. **Horloge du serveur** : les jetons expirent après une heure ; une horloge décalée les rend invalides. `timedatectl` doit afficher `System clock synchronized: yes` ; sinon `sudo timedatectl set-ntp true`.
5. Le journal de l'application montre les requêtes refusées : `sudo docker compose logs --since 10m app`.

### Je ne peux plus me connecter au site (mot de passe oublié)

Pour un joueur : **Réglages → Administration → Comptes**, son compte, **Lien de réinitialisation** ; le lien s'affiche une seule fois, à usage unique : envoie-le en privé. En ligne de commande, la même chose, ou le mot de passe directement :

```bash
sudo /opt/grimoire/deploy/admin.sh reset-link IDENTIFIANT          # lien à envoyer (72 h par défaut, --hours pour changer)
sudo /opt/grimoire/deploy/admin.sh reset-password IDENTIFIANT      # nouveau mot de passe saisi au clavier
```

Dans les deux cas, le compte est déconnecté de partout (site et Claude). Si les courriels sont réglés (§ 8.2) et que son adresse est vérifiée, le joueur peut aussi passer par **Mot de passe oublié ?** sur l'écran de connexion. La double authentification reste active : si la personne a aussi perdu son téléphone et ses codes de secours, **Réglages → Administration → Double authentification → Réinitialiser**, ou `sudo /opt/grimoire/deploy/admin.sh 2fa-reset IDENTIFIANT`.

### Je ne peux plus me connecter au serveur en SSH

Utilise la **console de secours** de l'hébergeur (console VNC/KVM dans l'interface web Hetzner ou OVHcloud), connecte-toi, puis corrige `/root/.ssh/authorized_keys` ou supprime `/etc/ssh/sshd_config.d/01-grimoire.conf` et `sudo systemctl reload ssh`. Si fail2ban t'a banni : `sudo fail2ban-client set sshd unbanip TON.ADRESSE.IP`.

### Une sauvegarde échoue

`sudo tail -n 30 /var/log/grimoire-backup.log`, puis relance à la main `sudo /opt/grimoire/deploy/backup.sh --manual` pour voir le message complet (place disque, application arrêtée, rclone mal configuré…).

Depuis l'appli (**Sauvegarder maintenant**) : « Une sauvegarde est déjà en cours. » ou « Une sauvegarde vient d’être faite » (une à la fois, pas deux en 30 secondes) : attends un peu ; « Place insuffisante pour une sauvegarde » : il faut au moins deux fois la taille des données de libre, fais de la place (`df -h /`, anciennes archives de `data/backups/`).

### La mise à jour a échoué

Si la bascule sans coupure a échoué (2.13, § 10.8), le journal le dit (« Bascule sans coupure impossible (…) ») : le script est revenu à l'ancienne version puis a essayé la méthode habituelle ; la suite se lit comme ci-dessous. `sudo /opt/grimoire/deploy/update.sh --etat` dit s'il reste une bascule en cours.

`update.sh` est revenu automatiquement à l'image précédente : le site fonctionne avec l'ancienne version. Les messages affichés expliquent la cause ; transmets-les au développeur. Rien n'est perdu : une sauvegarde a été faite juste avant (son chemin est affiché). Pour la 2.0, voir aussi « Retour arrière » au § 10.1.

---

## 14. Alternative sans Docker (systemd + Caddy natif)

À réserver à qui préfère éviter Docker. Les scripts `backup.sh`, `restore.sh`, `update.sh` et `admin.sh` détectent ce mode tout seuls (présence du service `grimoire.service`). Les mesures de sécurité de `install.sh` (§ 12) sont à appliquer à la main ou en reprenant ses sections.

1. **Paquets et Node.js 24 LTS** (binaire officiel de nodejs.org, vérifié par somme de contrôle ; pour un serveur ARM, remplace `x64` par `arm64`) :

   ```bash
   sudo apt-get update && sudo apt-get install -y curl git rsync xz-utils python3 make g++ ufw fail2ban unattended-upgrades
   cd /tmp
   BASE=https://nodejs.org/dist/latest-v24.x
   FILE=$(curl -fsSL $BASE/SHASUMS256.txt | grep -oE 'node-v[0-9.]+-linux-x64\.tar\.xz' | head -n 1)
   curl -fsSLO "$BASE/$FILE"
   curl -fsSL $BASE/SHASUMS256.txt | grep " $FILE\$" | sha256sum -c -
   sudo tar -xJf "$FILE" -C /usr/local --strip-components=1 --no-same-owner
   node --version                              # v24.…
   ```

2. **Utilisateur et code** :

   ```bash
   sudo useradd --system --user-group --create-home --home-dir /home/grimoire --shell /usr/sbin/nologin grimoire
   sudo mkdir -p /opt/grimoire
   sudo rsync -a --exclude=/node_modules ~/grimoire/ /opt/grimoire/
   sudo chown -R grimoire:grimoire /opt/grimoire
   cd /opt/grimoire
   sudo -u grimoire npm ci --no-audit --no-fund
   sudo -u grimoire node scripts/build.mjs
   sudo -u grimoire npm prune --omit=dev
   ```

3. **Configuration** : copie `deploy/.env.example` en `deploy/.env` (root, droits 600) et remplis-le comme au § 3.5. Laisse **commentées** les lignes `DATA_DIR`, `PORT` et `TRUST_PROXY` : elles viennent du service (`DATA_DIR=/var/lib/grimoire`).

   ```bash
   sudo install -m 600 /opt/grimoire/deploy/.env.example /opt/grimoire/deploy/.env
   sudo nano /opt/grimoire/deploy/.env
   ```

4. **Service** :

   ```bash
   sudo cp /opt/grimoire/deploy/grimoire.service /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now grimoire
   systemctl status grimoire
   curl http://127.0.0.1:3000/api/health
   sudo journalctl -u grimoire | grep invite     # lien du compte administrateur
   ```

5. **Caddy natif** (dépôt officiel, procédure de caddyserver.com) :

   ```bash
   sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl
   curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
   curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
   sudo chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
   sudo apt-get update && sudo apt-get install -y caddy
   sudo cp /opt/grimoire/deploy/Caddyfile /etc/caddy/Caddyfile
   sudo systemctl edit caddy
   ```

   Dans l'éditeur qui s'ouvre, ajoute (le même Caddyfile sert, l'application étant en local) :

   ```ini
   [Service]
   EnvironmentFile=/opt/grimoire/deploy/.env
   Environment=UPSTREAM_HOST=127.0.0.1
   ```

   ```bash
   sudo systemctl restart caddy
   sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw allow 443/udp && sudo ufw limit 22/tcp && sudo ufw --force enable
   ```

6. **Sauvegardes** : même ligne cron qu'au § 9.1 dans `/etc/cron.d/grimoire`. Mises à jour : `sudo /opt/grimoire/deploy/update.sh` (dépendances, construction du client, redémarrage, retour au code précédent en cas d'échec).

---

## 15. Import d'une sauvegarde HQ (Tobin HQ, Mass Baf' HQ)

Le Grimoire importe la sauvegarde JSON de n'importe quelle appli « … HQ » (Tobin HQ, Mass Baf' HQ…) : personnage, résumés de session, notes, registres (chaussures gauches, carnet des boulangeries, pains donnés), groupe, bestiaire et illustrations. Ouvre la campagne de destination, puis **Réglages → Données → « Importer une sauvegarde « … HQ » »**, **Choisir le fichier**. Un aperçu montre l'appli d'origine, le thème du personnage et tout ce qui sera créé ; s'il existe déjà un personnage du même nom, il le signale. **Importer (en privé)** confirme ; ensuite, **Suivre le thème de mon personnage** applique son thème. Tout arrive dans ton espace privé, tu publies ensuite ce que tu veux.

Fais une sauvegarde manuelle du serveur juste avant (`sudo /opt/grimoire/deploy/backup.sh --manual`) : en cas de mauvaise surprise, la restauration (§ 9.4) te ramène à l'état d'avant. Limites : 2 Mo par fichier, 10 imports et 60 aperçus par heure et par personne ; un bonus « du MJ » contenu dans la sauvegarde devient un bonus ordinaire « à confirmer par le MJ ».

---

## 16. Aide-mémoire : commandes et réglages

### Commandes

Toutes depuis le serveur, avec `sudo` (ou en root).

| Besoin | Commande |
| --- | --- |
| État des services | `cd /opt/grimoire/deploy && sudo docker compose ps` |
| Journal de l'application | `sudo docker compose logs -f app` |
| Redémarrer l'application | `sudo docker compose restart app` |
| Appliquer une modification de `.env` | `sudo docker compose up -d` |
| Arrêter / relancer tout | `sudo docker compose down` / `sudo docker compose up -d` |
| Sauvegarde immédiate | `sudo /opt/grimoire/deploy/backup.sh --manual` |
| Tester la dernière sauvegarde | `sudo /opt/grimoire/deploy/restore.sh --check --latest` |
| Restaurer | `sudo /opt/grimoire/deploy/restore.sh` |
| Restaurer une archive faite depuis l'appli | `sudo /opt/grimoire/deploy/restore.sh /opt/grimoire/deploy/data/backups/grimoire-AAAAMMJJ-HHMMSS.tar.gz` |
| Mettre à jour | `sudo /opt/grimoire/deploy/update.sh` |
| Lien administrateur | `sudo /opt/grimoire/deploy/admin.sh invite --admin` |
| Inviter dans une campagne | `sudo /opt/grimoire/deploy/admin.sh invite --campaign ID --role player` |
| Liste des comptes / campagnes | `sudo /opt/grimoire/deploy/admin.sh list-users` / `list-campaigns` |
| Mettre à jour depuis une archive | `sudo /opt/grimoire/deploy/update.sh --archive ~/grimoire-vX.Y.Z.tar.gz` |
| Revenir à la version d'avant (fenêtre de retour, 2.13) | `sudo /opt/grimoire/deploy/update.sh --retour` |
| Où en est la bascule / la terminer | `sudo /opt/grimoire/deploy/update.sh --etat` / `--terminer` |
| Bilan de santé | `sudo /opt/grimoire/deploy/admin.sh doctor` |
| Mot de passe oublié | `sudo /opt/grimoire/deploy/admin.sh reset-password IDENTIFIANT` |
| Lien de réinitialisation à envoyer | `sudo /opt/grimoire/deploy/admin.sh reset-link IDENTIFIANT` |
| Journal d'administration | `sudo /opt/grimoire/deploy/admin.sh audit` |
| Déconnecter partout (site + Claude) | `sudo /opt/grimoire/deploy/admin.sh revoke-sessions IDENTIFIANT` |
| Bloquer / débloquer un compte | `sudo /opt/grimoire/deploy/admin.sh disable IDENTIFIANT` / `enable IDENTIFIANT` |
| Réinitialiser la double authentification | `sudo /opt/grimoire/deploy/admin.sh 2fa-reset IDENTIFIANT` |
| Double authentification obligatoire | `sudo /opt/grimoire/deploy/admin.sh 2fa-obligation --admins oui --gms oui` (sans option : l'état actuel) |
| Chiffres clés | `sudo /opt/grimoire/deploy/admin.sh stats` |
| Vérifier le Caddyfile | `sudo docker compose exec caddy caddy validate --config /etc/caddy/Caddyfile` |
| Recharger Caddy sans coupure | `sudo docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile` |
| Journal de l'environnement d'essai | `sudo docker logs -f grimoire-essai` |
| Sauvegarde continue : état / allumer / éteindre (3.2) | `sudo /opt/grimoire/deploy/continu.sh --verifier` / `--appliquer` / `--retirer` |
| Restaurer la base à une minute précise (3.2) | `sudo /opt/grimoire/deploy/restore.sh --a "AAAA-MM-JJ HH:MM"` |
| Reconstruire sur un serveur neuf (3.2) | `sudo bash /root/grimoire/deploy/reprise.sh /root/grimoire-AAAAMMJJ-HHMMSS.tar.gz` |
| Durcissement : vérifier / appliquer / retirer (3.2) | `sudo /opt/grimoire/deploy/durcir.sh --verifier` / `--appliquer` / `--retirer` |
| Reconstruire l'image (correctifs Node.js et Debian, 3.2) | `sudo /opt/grimoire/deploy/update.sh --reconstruire` |
| Essai pseudonymisé rafraîchi chaque nuit : état / allumer / éteindre (3.2) | `sudo /opt/grimoire/deploy/essai-nuit.sh --verifier` / `--appliquer` / `--retirer` |
| Instances isolées : état / créer / mettre à jour en série / retirer (3.2) | `sudo /opt/grimoire/deploy/instance.sh --verifier` / `--appliquer NOM --domaine DOMAINE` / `--mettre-a-jour` / `--retirer NOM` |

`admin.sh` accepte `--json` pour une sortie machine et `--help` pour la liste complète.

Depuis ton ordinateur : `node scripts/serveur.mjs etat`, `deployer`, `sauvegarde`, `suivre`, `deposer`, `continu`, `durcir` (§ 10.6), `cle` (§ 9.8), `essai` (§ 10.7) ; `node scripts/chiffre.mjs dechiffrer` (§ 9.8).

### Réglages de `deploy/.env`

Tous les réglages du serveur, avec leur valeur quand la ligne est absente ou vide. `deploy/.env.example` les décrit dans le même ordre ; après une modification : `cd /opt/grimoire/deploy && sudo docker compose up -d`.

| Variable | Par défaut | Rôle |
| --- | --- | --- |
| `DOMAIN` | *(obligatoire)* | nom de domaine du Grimoire (Caddy et certificat HTTPS) |
| `BASE_URL` | *(obligatoire)* | `https://` suivi exactement de `DOMAIN`, sans `/` final : liens des invitations et des courriels, connecteur Claude, clés d'accès (§ 12) |
| `ACME_EMAIL` | *(obligatoire)* | adresse de contact pour le certificat HTTPS |
| `TZ` | `Europe/Paris` | fuseau horaire (journaux, noms des sauvegardes) |
| `APP_UID` / `APP_GID` | 1000 | identifiants de l'utilisateur `grimoire` de l'hôte (`id grimoire`), propriétaire de `deploy/data` |
| `NODE_VERSION` | 24 | version majeure de Node.js dans l'image |
| `LOG_LEVEL` | `info` | niveau du journal : `debug`, `info`, `warn`, `error` |
| `MAX_UPLOAD_MB` | 8 | taille maximale d'un fichier envoyé (images, cartes, documents), en Mo |
| `MAX_AUDIO_MB` | 20 | taille maximale d'un fichier audio de l'ambiance sonore (2.9), en Mo ; il compte dans la place de la campagne |
| `MAX_REQUEST_BODY` | `25MB` | plus grosse requête acceptée par Caddy : à garder au-dessus de `MAX_UPLOAD_MB` et de `MAX_AUDIO_MB` |
| `MAX_CAMPAIGN_IMPORT_MB` | 2048 | taille maximale d'une archive de campagne importée (2.6, § 5) ; envoyée par morceaux de 4 Mo, elle n'a pas à suivre `MAX_REQUEST_BODY` |
| `SESSION_DAYS` | 60 | durée d'une connexion au site, en jours |
| `LOGIN_RATE_LIMIT` | 10 | connexions **ratées** par minute et par adresse IP (appli, invitations, liens de réinitialisation, page de connexion du connecteur) |
| `LOGIN_ACCOUNT_LIMIT` / `LOGIN_ACCOUNT_SPACING` | 30 / 30 | au-delà de 30 échecs sur un même compte en 15 minutes, un essai toutes les 30 secondes pour les appareils inconnus du compte (§ 12) |
| `API_TOKEN_RATE_LIMIT` | 120 | requêtes par minute et par jeton d'API personnel (3.1 : scripts et robots du groupe, `/api/v1`) ; au-delà, le script doit attendre une minute |
| `SECRET` | créé au premier démarrage (`deploy/data/secret`) | clé de signature et de chiffrement (clés API, double authentification) ; si tu la fixes, ne la change plus jamais |
| `ANTHROPIC_API_KEY` | vide | clé Anthropic du serveur pour l'IA dans l'appli (§ 7) |
| `AI_MODEL` / `AI_MODEL_FAST` | `claude-sonnet-5-5` / `claude-haiku-5-5` | modèles de l'IA dans l'appli |
| `AI_PER_HOUR` | 60 | requêtes par heure et par compte à l'IA payée par la clé de la campagne ou du serveur (avec sa propre clé : 300) |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | créées au premier démarrage | clés des notifications push (§ 8.1) ; ne plus les changer |
| `VAPID_SUBJECT` | `mailto:admin@example.com` | contact donné aux services de push : `mailto:` suivi d'une vraie adresse |
| `SMTP_URL` / `MAIL_FROM` | vide | courriels facultatifs (2.7, § 8.2) ; vide : aucune fonction de courriel |
| `SPOTIFY_CLIENT_ID` | vide | identifiant client de ton application Spotify (4.0, § 8.3) ; vide : aucune fonction Spotify |
| `OAUTH_EXTRA_REDIRECT_URIS` | vide | adresses de retour OAuth en plus de claude.ai, claude.com et `http://localhost:*`, séparées par des virgules |
| `KEEP_APP_BACKUPS` | 5 | sauvegardes faites depuis l'appli gardées dans `deploy/data/backups` (1 à 50, § 9.1) |
| `ALERTS` / `ALERTS_EVERY_MIN` | `1` / 60 | `ALERTS=0` coupe les alertes automatiques aux administrateurs ; minutes entre deux passages (5 à 1440, § 11) |
| `SLOW_QUERY_MS` / `SLOW_QUERY_SAMPLE` | 50 / 1 | requêtes lentes de la base (2.13) : au-delà de ce nombre de millisecondes, une requête est comptée dans le bilan de santé et écrite au journal (une fois par heure au plus) ; `0` coupe la mesure ; part des requêtes mesurées, de 0 à 1 (§ 11) |
| `BACKUP_DIR` | `/var/backups/grimoire` | dossier des archives de `backup.sh` (§ 9.1) |
| `KEEP_DAILY` / `KEEP_WEEKLY` / `KEEP_MANUAL` | 7 / 4 / 10 | archives quotidiennes, hebdomadaires et manuelles gardées |
| `RCLONE_REMOTE` | vide | copie hors serveur avec rclone (§ 9.3) |
| `HEALTHCHECK_PING_URL` | vide | adresse de ping healthchecks.io, prévenue à chaque sauvegarde (§ 11) |
| `CONTINU_DIR` | `$BACKUP_DIR/continu` | dossier du journal de la sauvegarde continue (3.2, § 9.7) |
| `CONTINU_JOURS` | 3 | jours de journal continu gardés sur le serveur (3.2, § 9.7) |
| `UPDATE_MODE` | `bascule` | `classique` : `update.sh` redémarre l'application au lieu de la bascule sans coupure (2.13, § 10.8) |
| `UPDATE_RETURN_MINUTES` | 10 | durée de la fenêtre de retour après une bascule sans coupure (0 : pas de fenêtre ; 1440 au plus) |

Ne mets pas dans `deploy/.env` : `PORT`, `DATA_DIR`, `TRUST_PROXY` et `NODE_ENV`, imposés par `docker-compose.yml` (ou `grimoire.service` sans Docker) ; `GRIMOIRE_ESSAI`, `GRIMOIRE_ESSAI_COPIE` et `VAPID_AUTO`, posés par `scripts/serveur.mjs essai` pour l'environnement d'essai seulement (§ 10.7) ; `DB_FILE`, `SRD_DIR`, `WEB_DIST` et `SOURCE_MAPS`, qui servent au développement ; `GRIMOIRE_TEST_GRAINE` et `GRIMOIRE_TEST_HORLOGE` (2.13), hasard et horloge de test pour rejouer un échec à l'identique, `GRIMOIRE_TEST_VERSION` (4.3), version figée pendant les captures de la Forge, `GRIMOIRE_TEST_DISCORD` (3.2), qui accepte un faux webhook Discord local pour les tests de bout en bout, et `GRIMOIRE_TEST_SPOTIFY` (4.0), qui remplace Spotify par une doublure locale pour les tests, tous ignorés quand `NODE_ENV=production` (image Docker, `grimoire.service`).

---

## 17. Checklist finale

- [ ] `https://grimoire.mondomaine.fr` s'ouvre avec un cadenas, `…/api/health` répond `"ok":true`.
- [ ] `sudo /opt/grimoire/deploy/admin.sh doctor` n'affiche aucun `✗`.
- [ ] `sudo docker compose ps` : `app` est `(healthy)`, `caddy` est `Up`.
- [ ] Ton compte administrateur existe et tu t'y connectes ; le lien d'installation est utilisé.
- [ ] La campagne est créée, le MJ et les joueurs ont reçu leur lien en privé et ont créé leur compte.
- [ ] Un joueur a branché le connecteur Claude et Claude voit ses notes (et pas celles des autres).
- [ ] SSH : connexion par clé testée dans un second terminal, mot de passe désactivé (`sudo sshd -T | grep passwordauthentication` → `no`).
- [ ] `sudo ufw status` : seuls SSH, 80 et 443 ouverts.
- [ ] `sudo fail2ban-client status sshd` répond.
- [ ] La sauvegarde de la nuit est passée (`/var/log/grimoire-backup.log`), et `restore.sh --check` sur la dernière archive est vert.
- [ ] Copie hors serveur configurée (rclone chiffré, ou au minimum la sauvegarde de l'hébergeur) ; la phrase secrète est notée ailleurs.
- [ ] (Facultatif) Courriels réglés (§ 8.2) : la ligne **Courriels** du bilan de santé est verte et le courriel d'essai est arrivé (pas dans les indésirables).
- [ ] (Facultatif) healthchecks.io et une surveillance de `/api/health` te préviennent par e-mail.
- [ ] Rappel mensuel noté dans ton agenda : `update.sh`, mises à jour système, `restore.sh --check`.

---

## 18. Sources

Prix, offres et procédures vérifiés le 2 décembre 2026 :

- Hetzner, offres Cloud *Cost-Optimized* (CX23, CAX11 ; prix HT IPv4 incluse, sauvegardes, disponibilité) : <https://www.hetzner.com/cloud/cost-optimized>
- Hetzner, ajustement de prix du 15 juin 2026 : <https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/>
- Hetzner, offres *Regular Performance* (CPX22) : <https://www.hetzner.com/cloud/regular-performance>
- Hetzner, Storage Box (prix) : <https://www.hetzner.com/storage/storage-box> et accès SSH/SFTP port 23 : <https://docs.hetzner.com/storage/storage-box/access/access-ssh-rsync-borg/>
- OVHcloud, VPS (VPS-1 : 2 vCores, 4 Go, 40 Go, 3,81 € HT / 4,57 € TTC) : <https://www.ovhcloud.com/fr/vps/>
- OVHcloud, nom de domaine `.fr` : <https://www.ovhcloud.com/fr/domains/tld/fr/>
- Docker Engine sur Debian et Ubuntu (dépôt officiel, fichier `docker.sources`) : <https://docs.docker.com/engine/install/debian/> et <https://docs.docker.com/engine/install/ubuntu/>
- Calendrier de Node.js (22 : fin le 30 avril 2027 ; 24 : fin le 30 avril 2028) : <https://endoflife.date/nodejs> et <https://nodejs.org/en/about/releases/>
- Caddy : `reverse_proxy` (`flush_interval`, en-têtes `X-Forwarded-*`), `encode`, `header`, `request_body`, installation Debian : <https://caddyserver.com/docs/caddyfile/directives/reverse_proxy>, <https://caddyserver.com/docs/caddyfile/directives/encode>, <https://caddyserver.com/docs/caddyfile/directives/header>, <https://caddyserver.com/docs/caddyfile/directives/request_body>, <https://caddyserver.com/docs/install>
- Adresses IP d'Anthropic (sortantes : `160.79.104.0/21`, `153.61.208.0/20`) : <https://platform.claude.com/docs/en/api/ip-addresses>
- rclone, SFTP et Hetzner Storage Box : <https://rclone.org/sftp/>
- healthchecks.io, offre gratuite (20 contrôles) : <https://healthchecks.io/pricing/>
