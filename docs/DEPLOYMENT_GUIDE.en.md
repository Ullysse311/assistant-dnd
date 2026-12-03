# Deployment guide: Grimoire de la Guilde on your own server

This guide takes you from nothing to a Grimoire that is online, served over HTTPS, backed up every night and easy to update. It is written for someone comfortable with a terminal, but not a professional system administrator. Allow about an hour for the first installation, much of it spent waiting.

> *Version française : [GUIDE_DEPLOIEMENT.md](GUIDE_DEPLOIEMENT.md).*

Every command can be copied as is. Only replace the values in `CAPITALS` and the examples (`grimoire.example.com`, `you@example.com`, `203.0.113.10`, `2001:db8:1234::1`).

> **About the language of the scripts.** The server scripts (`install.sh`, `update.sh`, `backup.sh`, `restore.sh`) and most `admin.sh` commands print their messages in French. This guide quotes them as they appear, with a short English gloss. The health check can answer in English: `admin.sh doctor --lang en`. Yes/no questions end with `[O/n]` or `[o/N]`: `o` stands for *oui* (yes), and `y` works too; the capital letter is the default, used when you just press Enter.

**Contents**

1. [What you will get](#1-what-you-will-get)
2. [Requirements and cost](#2-requirements-and-cost)
3. [Step-by-step installation](#3-step-by-step-installation)
4. [First start: your administrator account](#4-first-start-your-administrator-account)
5. [Campaign, GM and players](#5-campaign-gm-and-players)
6. [Claude connector](#6-claude-connector)
7. [AI in the app (Anthropic key, optional)](#7-ai-in-the-app-anthropic-key-optional)
8. [Push notifications](#8-push-notifications)
9. [Backups and restore](#9-backups-and-restore)
10. [Updates](#10-updates)
11. [Monitoring](#11-monitoring)
12. [Security](#12-security)
13. [Troubleshooting](#13-troubleshooting)
14. [Alternative without Docker (systemd + native Caddy)](#14-alternative-without-docker-systemd--native-caddy)
15. [Migrating from Tobin HQ](#15-migrating-from-tobin-hq)
16. [Command cheat sheet](#16-command-cheat-sheet)
17. [Final checklist](#17-final-checklist)
18. [Sources](#18-sources)

---

## 1. What you will get

```
Internet ──HTTPS (443)──▶ Caddy ──(internal Docker network)──▶ Node.js app ────────▶ deploy/data/
                          automatic certificate                port 3000, never      grimoire.db (SQLite)
                          compression, headers                 exposed directly      uploads/, secret
                          real-time streams
```

- **Caddy** obtains and renews the HTTPS certificate (Let's Encrypt) on its own and passes requests on to the application. It is set up to buffer nothing, so real-time updates (SSE) and the Claude connector work.
- **The application** runs in a Docker container, as a non-root user, with a health check (`/api/health`) every 30 seconds and automatic restart.
- **The data** lives in a single folder, `/opt/grimoire/deploy/data`: the SQLite database, uploaded files and the server secret.
- **Backups** go every night to `/var/backups/grimoire` (7 daily + 4 weekly) and, if you wish, to external storage.
- **The server** is locked down: firewall (SSH, 80 and 443 only), fail2ban, automatic security updates, SSH login with a key.

The deployment files are in `deploy/`:

| File | Purpose |
| --- | --- |
| `install.sh` | complete installation on a fresh VPS |
| `update.sh` | update, with a backup first and automatic rollback |
| `backup.sh` | backup (scheduled every night) |
| `restore.sh` | guided restore, and restore test (`--check`) |
| `admin.sh` | command-line administration (accounts, invitations, statistics, health check) |
| `docker-compose.yml`, `Dockerfile`, `Caddyfile` | description of the containers and of the HTTPS proxy |
| `.env.example` | configuration template (copied to `deploy/.env`) |
| `grimoire.service` | systemd service for the installation without Docker |

---

## 2. Requirements and cost

### 2.1 A server (VPS)

You need a small Linux server rented by the month, with:

- **2 vCPUs, 4 GB of RAM, 40 GB of disk** (plenty for a group of 5 to 10 people);
- **Debian 13** (recommended) or **Ubuntu 24.04 LTS**;
- a public IPv4 address (and IPv6 if possible);
- a data center close to your players (the two examples below are European providers, which keeps the data in the EU).

Two offers that fit, checked on **2 December 2026** on the providers' official sites. Prices are **indicative, monthly and in euros**; the "incl. VAT" figures apply the French VAT rate of 20% (worked out by this guide), and the VAT you actually pay depends on your country and status:

| Offer | Specs | Price | Notes |
| --- | --- | --- | --- |
| **OVHcloud VPS-1** | 2 vCores, 4 GB, 40 GB NVMe, unlimited traffic | €3.81 excl. VAT, i.e. **€4.57 incl. VAT**, "from" price | French host, automatic daily backup included; check the commitment period attached to the price when you order |
| **Hetzner Cloud CX23** (*Cost-Optimized* range) | 2 vCPUs, 4 GB, 40 GB NVMe, 20 TB of traffic | €5.99 excl. VAT with IPv4, i.e. **≈ €7.19 incl. VAT** | Hetzner backups optional (≈ 20% of the server price, from €1.10 excl. VAT); **on 2 December 2026 the official page listed these offers as "currently unavailable"** (limited stock) |

Hetzner raised its prices twice in 2026 (the CX23 went from €3.99 to €5.49 excl. VAT, without IPv4, on 15 June 2026), and the equivalent *Regular Performance* plan (CPX22, 2 vCPUs / 4 GB) costs €19.99 excl. VAT per month in Germany. If the CX23 (or its ARM equivalent, the CAX11, which also works) is not available, choose OVHcloud's VPS-1 instead. **Always check price and availability when you order.**

The Grimoire runs on Intel/AMD (x86_64) as well as ARM (aarch64) processors.

### 2.2 A domain name

You need a domain name (or a subdomain of a domain you already own), for example `grimoire.example.com`. The Claude connector requires **HTTPS on port 443** with a real certificate: a bare IP address is not enough.

Example price: a `.fr` domain at OVHcloud costs €5.99 incl. VAT for the first year, then €9.35 incl. VAT per year on renewal. Prices vary with the extension (`.com`, `.net`…) and the registrar.

At your domain provider (DNS zone), you will create:

| Type | Name | Value |
| --- | --- | --- |
| `A` | `grimoire` | the server's IPv4 address, e.g. `203.0.113.10` |
| `AAAA` | `grimoire` | the server's IPv6 address, e.g. `2001:db8:1234::1` (only if the server has a working IPv6) |

Do not put a CDN proxy in front of the Grimoire (on Cloudflare: **gray** cloud, "DNS only").

### 2.3 Estimated monthly cost

| Item | Cost per month, incl. VAT |
| --- | --- |
| Server (OVHcloud VPS-1 or Hetzner CX23) | €4.57 to €7.19 |
| Host's automatic backup | included (OVHcloud) or ≈ €1.32 (Hetzner, optional) |
| `.fr` domain name (€9.35 per year) | ≈ €0.78 |
| Off-server copy of the backups (optional, e.g. Hetzner Storage Box BX11, 1 TB, €3.20 excl. VAT) | ≈ €3.84 |
| AI in the app (optional) | pay as you go, on your Anthropic account |
| **Total** | **≈ €5.40 to €13 per month** |

### 2.4 What you need on your computer

- A terminal: **Terminal** (macOS, Linux) or **PowerShell** / **Windows Terminal** (Windows 10 and 11 include `ssh`).
- An **SSH key** (created in step 3.1).

---

## 3. Step-by-step installation

### 3.1 Create your SSH key (on your computer)

An SSH key replaces the password for logging in to the server: it is much safer.

```bash
ssh-keygen -t ed25519 -C "julien@grimoire"
```

Press Enter to accept the default location, then choose a passphrase (recommended). Then display the **public key** (the one you can share):

```bash
# macOS, Linux
cat ~/.ssh/id_ed25519.pub
# Windows (PowerShell)
type $env:USERPROFILE\.ssh\id_ed25519.pub
```

The file **without** `.pub` is your private key: never give it to anyone.

### 3.2 Create the server

In your host's control panel:

1. Create a server with the **Debian 13** image (or Ubuntu 24.04), in a European data center (or one close to your players).
2. Add your **public SSH key** (paste the contents of the `.pub` file).
3. Leave IPv4 (and IPv6) enabled.
4. Write down the server's **IPv4 address** (and IPv6).

Depending on the host, you log in as `root` (Hetzner) or as a user created for you, often `debian` or `ubuntu` (OVHcloud; it is given in the delivery email). In the second case you need `sudo` in front of the commands in this guide (they are already written with `sudo`).

### 3.3 Point the domain to the server

At your domain provider, create the `A` record (and `AAAA`) described in § 2.2. Propagation takes from a few minutes to an hour. Check from your computer:

```bash
nslookup grimoire.example.com
```

The answer must be your server's address.

### 3.4 Log in and upload the code

```bash
ssh root@203.0.113.10          # or: ssh debian@203.0.113.10
```

On the first connection, answer `yes` to accept the server's fingerprint.

Then put the Grimoire's code on the server, in one of two ways:

**A. From a reachable git repository** (public repository, or private if you have access set up):

```bash
sudo apt-get update && sudo apt-get install -y git
git clone https://github.com/ACCOUNT/REPO.git ~/grimoire
```

**B. From an archive** (always works, private repository included). On **your computer**, in the project folder:

```bash
git archive --format=tar.gz --prefix=grimoire/ -o grimoire.tar.gz HEAD
scp grimoire.tar.gz root@203.0.113.10:~/        # or debian@…
```

Then **on the server**:

```bash
tar -xzf ~/grimoire.tar.gz -C ~
```

### 3.5 Run the installation

```bash
sudo bash ~/grimoire/deploy/install.sh
```

The script asks its questions first (so that the rest can run unattended). The prompts are in French:

1. **Domain name**, `Nom de domaine du Grimoire (ex. grimoire.mondomaine.fr) :`: type `grimoire.example.com` (without `https://`).
2. **Email address**, `Adresse e-mail de contact (certificats HTTPS, notifications push) :`: used for the HTTPS certificate authority and for push notifications.
3. **Anthropic API key**, `Clé API Anthropic pour l'IA dans l'appli (facultatif, Entrée pour passer) :`: optional, press Enter to skip (see § 7). What you type is not shown. Asked only on the first run.
4. **Disable SSH password login**, `Désactiver la connexion SSH par mot de passe (connexion par clé uniquement, recommandé) ? [O/n]`: answer `o` or `y` (yes) if your key works (you have just used it to log in). Asked only if an SSH key is installed on the server.

It then carries on by itself, showing each step:

- system update, time zone `Europe/Paris` (to use another one, set `TZ=` in `deploy/.env`, for example `TZ=America/New_York`, and run `install.sh` again), swap file if the server has less than 2 GB of RAM;
- installation of **Docker Engine** from the official `download.docker.com` repository (the procedure from docs.docker.com);
- creation of the `grimoire` service user (no password, no login) and copy of the code to **`/opt/grimoire`**;
- creation of `/opt/grimoire/deploy/.env` (permissions 600) with your domain, your email and freshly generated VAPID keys;
- **ufw** firewall (rate-limited SSH, 80, 443 TCP and UDP), **fail2ban** on SSH, **automatic security updates** (with a night-time reboot at 4:30 a.m. only when a kernel update requires it; the `--no-auto-reboot` option prevents it);
- DNS check, build of the image (3 to 5 minutes the first time), start, HTTPS certificate;
- scheduling of the daily backup at 3:30 a.m.;
- display of the **link for creating the administrator account**.

If the DNS does not point to the server yet, the script asks `Continuer quand même ? Caddy réessaiera d'obtenir le certificat HTTPS tout seul. [O/n]` ("Carry on anyway? Caddy will keep trying to get the HTTPS certificate by itself"). The script is safe to run again (for example after fixing the DNS). Useful options: `--domain`, `--email`, `--yes` (no questions at all), `--help`.

> **After disabling SSH password login**, keep your session open and check in a **second terminal** that `ssh root@203.0.113.10` still works before closing the first one.

### 3.6 Check

```bash
cd /opt/grimoire/deploy
sudo docker compose ps
```

Both services, `app` and `caddy`, must be `Up`, and `app` marked `(healthy)`. From your computer, open `https://grimoire.example.com/api/health`: the page shows `{"ok":true,"version":"…"}` with a padlock in the address bar.

Then run the **health check**, which checks the database, the configuration, the web client, notifications, disk space and the latest backup in one go, and says what to do for each item:

```bash
sudo /opt/grimoire/deploy/admin.sh doctor --lang en
```

`✓`: good; `!`: worth a look (for example "No known backup" right after the installation, or "No administrator yet: an administrator invitation is waiting" until you have opened the link from § 4); `✗`: to fix. The command exits with code 1 if any `✗` remains (handy in a monitoring script). Without `--lang en`, it answers in French.

---

## 4. First start: your administrator account

On the very first start, when no account exists, the server writes an **administrator invitation link, valid for 7 days**, to its log. `install.sh` prints it at the end ("Next step: open this link to create YOUR administrator account (valid for 7 days)"):

```
 Étape suivante : ouvre ce lien pour créer TON compte administrateur (valable 7 jours) :
   https://grimoire.example.com/#/invite/Xy7…
```

Open it and choose your username (3 to 32 characters: letters, digits, dot, dash, underscore), your display name and a **strong password** (at least 8 characters; a passphrase of 4 or 5 words is ideal). The page follows your device's language; a switch under the form lets you choose English or French. This account is the server administrator.

Link lost or expired? Three solutions, on the server:

```bash
# find the link in the log (if there are several, the last one is the valid one)
cd /opt/grimoire/deploy && sudo docker compose logs app | grep invite
# create a new administrator link (valid for 7 days)
sudo /opt/grimoire/deploy/admin.sh invite --admin --days 7
# or create the account directly (the password is asked for without being shown;
# --lang en sets the account's interface language)
sudo /opt/grimoire/deploy/admin.sh create-admin julien --name "Julien" --lang en
```

---

## 5. Campaign, GM and players

1. **Create the campaign** in the app with your administrator account: **Settings → Administration → New campaign** (the campaigns screen, empty at first, leads there with its **Create a campaign** button), fill in the **Campaign name**, choose the **Language of shared content** (English or Français), then **Create the campaign**. Whoever creates a campaign automatically becomes its **GM**.
2. **Invite the members**, each with a single-use link (valid for 14 days by default) and a role:
   - `gm`: GM (sees entries with GM visibility, moderates the Campaign wiki, manages members);
   - `player`: player;
   - `guest`: guest, read only.

   You can create the invitations in the app (**Settings → Campaign → Invitations**: choose the **Role** and how long it is **Valid for**, then **Create the link**; this section is shown to the campaign's GM) or from the command line:

   ```bash
   sudo /opt/grimoire/deploy/admin.sh list-campaigns            # find the campaign's ID
   sudo /opt/grimoire/deploy/admin.sh invite --campaign CAMPAIGN_ID --role gm        # for the GM
   sudo /opt/grimoire/deploy/admin.sh invite --campaign CAMPAIGN_ID --role player    # one link per player
   ```

3. **Send each link privately** (direct message, not a public channel): the first person who opens it creates their account with it.
4. **If you are a player and not the GM**: once the real GM has joined (role `gm`), switch yourself to `player` in **Settings → Campaign → Members and roles**. A campaign always keeps at least one GM.

A reminder of the privacy rules: a **Private** note can only be read by its author, not by the GM, not by the administrator, even through the app. (The system administrator who has access to the database file can technically read everything: that is you, so keep that access to yourself.)

---

## 6. Claude connector

Each player can plug **their own** Claude into the Grimoire, with their own rights. The address to enter in Claude is:

```
https://grimoire.example.com/mcp
```

It is also shown in the app under **Settings → Claude connector**. The full procedure (claude.ai, Claude Desktop, mobile, Claude Code, Team/Enterprise plans) and player-side troubleshooting are in **[docs/CONNECTOR_CLAUDE.en.md](CONNECTOR_CLAUDE.en.md)**.

On the server side there is nothing to switch on: the connector works as soon as the site answers over HTTPS on port 443 and `BASE_URL` is exactly `https://` followed by your domain. Quick test from any computer:

```bash
curl -i -X POST https://grimoire.example.com/mcp
# expected: HTTP/2 401 and a header www-authenticate: Bearer resource_metadata="https://grimoire.example.com/.well-known/oauth-protected-resource"
curl https://grimoire.example.com/.well-known/oauth-protected-resource
# expected: "resource":"https://grimoire.example.com/mcp"
```

To cut Claude's access to an account (lost device, any doubt): `sudo /opt/grimoire/deploy/admin.sh revoke-sessions USERNAME`.

---

## 7. AI in the app (Anthropic key, optional)

The AI features built into the Grimoire use an Anthropic API key, in this order of priority:

1. a player's **personal key**, entered in **Settings → In-app AI → My Anthropic key** (it is encrypted on the server);
2. the **campaign key**, entered by the GM in **Settings → Campaign → Campaign Slack and AI → Campaign Anthropic key**;
3. the **server key**, `ANTHROPIC_API_KEY` in `deploy/.env`.

With no key at all, these features are simply hidden. The Claude connector (§ 6) needs no key: it uses each player's own Claude subscription.

To set or change the server key (create it at console.anthropic.com; it is billed per use, so set a spending limit in the console):

```bash
sudo nano /opt/grimoire/deploy/.env        # line ANTHROPIC_API_KEY=sk-ant-…
cd /opt/grimoire/deploy && sudo docker compose up -d
```

---

## 8. Push notifications

`install.sh` generates the VAPID keys and writes them to `deploy/.env` (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:your-address`). Each player then turns notifications on in **Settings → Notifications → Notifications on this device → Turn on for this device**, on each of their devices. On iPhone and iPad, the Grimoire must first be added to the home screen (Share → **Add to Home Screen**).

To generate the keys by hand (if they are empty):

```bash
cd /opt/grimoire/deploy
sudo docker compose run --rm --no-deps app node node_modules/web-push/src/cli.js generate-vapid-keys
# or, on any computer with Node.js: npx web-push generate-vapid-keys
sudo nano .env                              # copy the two keys in
sudo docker compose up -d
```

**Do not change these keys afterwards**: every existing subscription would become invalid (everyone would have to turn notifications on again). They are included in the backups (in the `.env` file, or in `data/vapid.json` if the app generated them itself).

---

## 9. Backups and restore

### 9.1 What is backed up, and when

Every night at **3:30 a.m.** (server time), `backup.sh` (scheduled in `/etc/cron.d/grimoire`):

1. makes a **consistent copy of the SQLite database while the site is running** (`scripts/backup.mjs`, SQLite's online backup API: no downtime, writes in progress are included), then checks the copy (`PRAGMA integrity_check`);
2. packs into an archive named `grimoire-YYYYMMDD-HHMMSS.tar.gz`: the database (`grimoire.db`), uploaded files (`uploads/`), the server secret (`secret`, which encrypts the stored API keys), the notification keys if the app generated them itself (`vapid.json`), the configuration (`.env`) and a `MANIFEST.txt`;
3. keeps **7 daily** and **4 weekly archives** in `/var/backups/grimoire/` (readable by root only);
4. sends the archive off the server if you have set that up (§ 9.3);
5. leaves a marker (`data/backups/last-backup.json`) read by `admin.sh doctor`, `admin.sh stats` and the **Settings → Administration → Server health** screen.

The archives sit in three sub-folders whose names are French: `quotidienne` (daily), `hebdomadaire` (weekly) and `manuelle` (manual). The log is in `/var/log/grimoire-backup.log`. Immediate backup (stored separately, the last 10 are kept):

```bash
sudo /opt/grimoire/deploy/backup.sh --manual
sudo ls -lh /var/backups/grimoire/quotidienne /var/backups/grimoire/hebdomadaire /var/backups/grimoire/manuelle
```

The settings (folder, number of archives, external copy, monitoring) are in `deploy/.env`: `BACKUP_DIR`, `KEEP_DAILY`, `KEEP_WEEKLY`, `KEEP_MANUAL`, `RCLONE_REMOTE`, `HEALTHCHECK_PING_URL`.

The cron line, should you need to recreate it by hand (`sudo nano /etc/cron.d/grimoire`):

```
30 3 * * * root /opt/grimoire/deploy/backup.sh --quiet >> /var/log/grimoire-backup.log 2>&1
```

> The archives contain secrets (`.env`, `secret`) and the password hashes: treat them as sensitive data and **encrypt any copy that leaves the server**.

### 9.2 The 3-2-1 rule

Keep **3 copies** of your data, on **2 different media**, **1 of them off the server**:

| Copy | Where | Set-up |
| --- | --- | --- |
| 1 | the live data, `/opt/grimoire/deploy/data` | automatic |
| 2 | the local archives, `/var/backups/grimoire` | automatic (cron) |
| 3 | off the server: object storage or Storage Box (§ 9.3), plus the host's backup | to set up once |

The host's backup (included at OVHcloud, optional at Hetzner) protects you against losing the server, but not against a mistake you only notice several days later: keep the archives too. Every now and then, download an archive to your computer:

```bash
# on your computer (logging in as root)
scp 'root@203.0.113.10:/var/backups/grimoire/hebdomadaire/grimoire-*.tar.gz' .
```

If you log in as another user (`debian`…), first copy the archive you want into your home folder on the server: `sudo cp /var/backups/grimoire/hebdomadaire/grimoire-YYYYMMDD-HHMMSS.tar.gz ~/ && sudo chown "$USER" ~/grimoire-*.tar.gz`.

### 9.3 Off-server copy with rclone (optional, recommended)

[rclone](https://rclone.org) copies the archives to almost any storage: Hetzner Storage Box (SFTP), S3 object storage (OVHcloud, Scaleway, Backblaze…), Google Drive, and so on. Example with a **Hetzner Storage Box** and **encryption** done on the server:

1. In the Hetzner console, enable **SSH support** on the Storage Box (and **external reachability**), then add the server's root public key:

   ```bash
   sudo ssh-keygen -t ed25519 -N '' -f /root/.ssh/id_ed25519 -C "grimoire-backups"
   sudo cat /root/.ssh/id_ed25519.pub
   ```

2. Install rclone and create root's configuration:

   ```bash
   sudo apt-get install -y rclone
   sudo mkdir -p /root/.config/rclone
   sudo rclone obscure 'A-LONG-SECRET-PASSPHRASE'     # copy the result
   sudo nano /root/.config/rclone/rclone.conf
   ```

   ```ini
   [storagebox]
   type = sftp
   host = uXXXXX.your-storagebox.de
   user = uXXXXX
   port = 23
   key_file = /root/.ssh/id_ed25519

   [grimoire-crypt]
   type = crypt
   remote = storagebox:grimoire
   password = OUTPUT-OF-RCLONE-OBSCURE
   ```

   (`storagebox` and `grimoire-crypt` are names you choose; the rest of this guide uses these two.) **Write the passphrase down somewhere else** (a password manager): without it, the encrypted copies cannot be read.

3. Test, then connect it to the backups:

   ```bash
   sudo rclone lsd storagebox:
   sudo nano /opt/grimoire/deploy/.env        # RCLONE_REMOTE=grimoire-crypt:
   sudo /opt/grimoire/deploy/backup.sh --manual
   sudo rclone ls grimoire-crypt:
   ```

The remote archives follow the same retention as the local ones. If the upload fails, `backup.sh` reports it (exit code 2) without touching the local archive.

### 9.4 Restore

```bash
sudo /opt/grimoire/deploy/restore.sh
```

The script lists the archives (most recent first) and asks which one to use (`Numéro de l'archive à restaurer [1]`: the archive number, 1 = the most recent). It **checks the database inside it**, then asks you to type `RESTAURER` (French for "restore") to go ahead. If the archive's `.env` differs from the current one, it also asks whether to replace `deploy/.env` (default: no). It then stops the application, **sets the current data aside** (in `/var/backups/grimoire/avant-restauration-…`, "before restore": nothing is deleted), puts the archive's data in place, restarts and checks the health. If the application does not start again, it **puts the previous state back by itself**.

To restore a specific archive (for example one fetched from external storage):

```bash
sudo rclone copy grimoire-crypt:quotidienne/grimoire-20261201-033000.tar.gz /root/
sudo /opt/grimoire/deploy/restore.sh /root/grimoire-20261201-033000.tar.gz
```

Anything written after the archive's time is lost: warn your players.

### 9.5 Test the restore (really)

A backup that has never been tested is only a hope. Two levels:

- **Every month (2 minutes)**: check the latest archive without changing anything:

  ```bash
  sudo /opt/grimoire/deploy/restore.sh --check --latest
  ```

  The script extracts the archive, checks the database's integrity and shows what it contains (number of accounts, characters, entries…).

- **Once or twice a year (30 minutes)**: a full restore on a fresh server, as after an outage (§ 9.6), with a test subdomain (`test-grimoire.example.com`). On that test server, restore with `--without-env` instead of `--with-env`, so that it keeps its own domain (the archive's `.env` holds the production domain). Sign in, open a few notes and an image, then delete the test server.

### 9.6 Rebuild on a new server (outage, change of host)

1. Create the new server and point the DNS to it (§ 3.2 and 3.3).
2. Upload the code and run `install.sh` with the same domain (§ 3.4 and 3.5). Ignore the administrator link it prints.
3. Copy the archive to the new server and restore it **with its configuration**:

   ```bash
   sudo /opt/grimoire/deploy/restore.sh /root/grimoire-YYYYMMDD-HHMMSS.tar.gz --with-env
   ```

   `--with-env` brings back the old `.env` (VAPID keys, Anthropic key, settings); the owner of the data files is adjusted automatically to match it. The players' accounts, sessions and Claude connectors keep working.

---

## 10. Updates

### 10.1 Update the Grimoire

```bash
sudo /opt/grimoire/deploy/update.sh
```

In order, the script:

1. makes a **full backup** (and cancels everything if it fails);
2. fetches the new code (`git pull`);
3. builds the new image **while the old version keeps serving**;
4. restarts the application (about 5 to 10 seconds of downtime; the shutdown is clean, clients reconnect by themselves and changes made offline are replayed);
5. checks the health for up to 3 minutes; **if that fails, it automatically puts the previous image back** and prints the error messages, together with the command to restore the backup made in step 1 should any data look damaged.

At the end it prints the path of the pre-update backup and runs the health check (`admin.sh doctor`, in French).

If you installed from an archive (§ 3.4 B), provide the new one:

```bash
# on your computer
git archive --format=tar.gz --prefix=grimoire/ -o grimoire-new.tar.gz HEAD
scp grimoire-new.tar.gz root@203.0.113.10:~/
# on the server
sudo /opt/grimoire/deploy/update.sh --archive ~/grimoire-new.tar.gz
```

An update never replaces your `deploy/.env` or your data.

**Run `update.sh` once a month even when nothing new has been released**: it rebuilds the image with the latest Node.js and Debian security fixes, and updates Caddy.

### 10.2 Private repository: updates through git with a deploy key

If the repository is private on GitHub, give the server read-only access:

```bash
sudo install -d -m 700 -o grimoire -g grimoire /home/grimoire/.ssh
sudo -u grimoire ssh-keygen -t ed25519 -N '' -f /home/grimoire/.ssh/id_ed25519 -C "grimoire@server"
sudo cat /home/grimoire/.ssh/id_ed25519.pub
```

Add this key on GitHub: repository → *Settings* → *Deploy keys* → *Add deploy key* (leave write access unchecked). Then:

```bash
sudo -u grimoire sh -c 'ssh-keyscan github.com >> ~/.ssh/known_hosts'
sudo -u grimoire git -C /opt/grimoire remote set-url origin git@github.com:ACCOUNT/REPO.git
sudo -u grimoire git -C /opt/grimoire pull --ff-only
```

(If you installed from an archive, `/opt/grimoire` is not a git repository: keep using `update.sh --archive`.)

### 10.3 Go back to a specific version

```bash
sudo -u grimoire git -C /opt/grimoire log --oneline | head -n 20    # find the version
sudo -u grimoire git -C /opt/grimoire checkout COMMIT
cd /opt/grimoire/deploy && sudo docker compose up -d --build app
```

To return to the latest version afterwards: `sudo -u grimoire git -C /opt/grimoire checkout main`, then `update.sh`. If the recent version had changed the database, also restore the backup made before the update (§ 9.4).

### 10.4 The operating system

Debian/Ubuntu security updates install themselves every day (`unattended-upgrades`), with a reboot at 4:30 a.m. only when one is needed (unless you installed with `--no-auto-reboot`); Docker then restarts the Grimoire on its own. Once a month, also apply the remaining updates and tidy up a little:

```bash
sudo apt-get update && sudo apt-get full-upgrade -y
sudo docker system prune -f                 # unused images and containers
sudo docker builder prune -f --filter until=720h
```

Check whether a reboot is pending: `ls /var/run/reboot-required` (if the file exists, `sudo reboot` at a quiet moment).

---

## 11. Monitoring

**Status and health**:

```bash
cd /opt/grimoire/deploy
sudo docker compose ps                      # app must be "(healthy)"
sudo docker compose logs -f app             # application log (Ctrl+C to quit)
sudo docker compose logs --since 1h caddy   # Caddy log (certificates, proxy errors)
sudo /opt/grimoire/deploy/admin.sh doctor --lang en   # full health check, with what to do
sudo /opt/grimoire/deploy/admin.sh stats    # accounts, campaigns, database size, latest backup
df -h /                                     # disk space
sudo tail -n 20 /var/log/grimoire-backup.log
```

The same health check is available in the app, for the administrator: **Settings → Administration → Server health → Check**.

Docker logs are capped at 5 files of 10 MB per service: they will not fill the disk.

**Get alerted automatically** (optional, free):

- **healthchecks.io** (free plan: 20 checks): create a check with a period of 1 day and a grace time of 2 hours, and copy its ping URL (`https://hc-ping.com/…`) into `HEALTHCHECK_PING_URL` in `deploy/.env`. `backup.sh` reports the start, success or failure of every backup; you get an email if a backup fails or does not run.
- **Uptime Kuma** (free software, to install **on another machine** than the server it watches, a Raspberry Pi for example) or any HTTP monitoring service: watch `https://grimoire.example.com/api/health` (expected answer: `"ok":true`) and the certificate's expiry.

---

## 12. Security

What `install.sh` does, and what remains up to you:

| Measure | State after installation | Check |
| --- | --- | --- |
| SSH login with a key only, root without a password | on if you answered yes (`/etc/ssh/sshd_config.d/01-grimoire.conf`) | `sudo sshd -T \| grep -E 'passwordauth\|permitroot'` |
| Firewall: only SSH (rate-limited), 80 and 443 open | on | `sudo ufw status verbose` |
| fail2ban: ban after 5 failed SSH attempts in 10 min | on | `sudo fail2ban-client status sshd` |
| Automatic security updates | on | `systemctl status unattended-upgrades` |
| Unprivileged application: non-root user, no Linux capabilities, port 3000 never published | on (`docker-compose.yml`) | `sudo docker compose ps` (only Caddy publishes 80/443) |
| HTTPS everywhere, HSTS, security headers (CSP…) | on (Caddy + application) | test on securityheaders.com |
| Secrets: `deploy/.env` readable by root only, `data/secret` only by the application's service account, archives 600 in a 700 folder | on | `sudo ls -l /opt/grimoire/deploy/.env /opt/grimoire/deploy/data/secret` |

Good practice:

- **Never publish the application's port** (no `ports:` under `app`): Docker opens published ports by going around ufw.
- Membership of the `docker` group is equivalent to root: add nobody to it.
- Keep your private SSH key protected by a passphrase; if you change computers, add the new key to `/root/.ssh/authorized_keys` (or to your user's `~/.ssh/authorized_keys`) before removing the old one.
- Use a long, unique password for your Grimoire administrator account.
- Send invitations privately; an unused invitation expires by itself (14 days by default).
- A player leaves, a device is lost: `admin.sh revoke-sessions USERNAME` (signs out everywhere, Claude included) or `admin.sh disable USERNAME` (blocks the account).
- Never put `deploy/.env`, a backup archive or `data/` in a git repository or a public share. Encrypt external copies (§ 9.3).
- If you suspect the Anthropic key has leaked: revoke it in the Anthropic console and replace it.

---

## 13. Troubleshooting

**First thing to do**: `cd /opt/grimoire/deploy && sudo docker compose ps && sudo docker compose logs --tail 50 app caddy`.

### The HTTPS certificate is not obtained (certificate error, site unreachable)

1. Does the DNS point to the server? `getent ahosts grimoire.example.com` on the server must return its address. If you created an `AAAA` record, IPv6 must really work (`curl -6 https://grimoire.example.com` from a machine with IPv6); otherwise delete the record: the certificate authority tries IPv6 first.
2. Are ports 80 and 443 open? `sudo ufw status`, and the host's own firewall if there is one (Hetzner or OVHcloud console).
3. Read what Caddy says: `sudo docker compose logs caddy | grep -i -E 'error|challenge|certificate'`.
4. No CDN proxy in front (Cloudflare: gray cloud).
5. Do not restart over and over: Caddy retries by itself, and certificate authorities limit the number of failures per hour.

### "502 Bad Gateway" or a Caddy error page

The application is not answering: `sudo docker compose logs --tail 100 app`. Common causes:

- **`EACCES: permission denied`** on `/data`: the data folder does not belong to the right user. Fix it:

  ```bash
  cd /opt/grimoire/deploy
  sudo chown -R "$(sudo grep -E '^APP_UID=' .env | cut -d= -f2):$(sudo grep -E '^APP_GID=' .env | cut -d= -f2)" data
  sudo docker compose up -d
  ```

- disk full: `df -h /`, then `sudo docker system prune -f`;
- a badly written variable in `.env` (no spaces around the `=`, no quotes, no comment at the end of a line).

### Pages do not update in real time (SSE)

- With the supplied `Caddyfile`, the `/api/campaigns/…/events` stream is neither buffered (`flush_interval -1`) nor compressed. If you have edited the Caddyfile, check these two points.
- If another proxy sits in front (Cloudflare in proxy mode, nginx, a corporate proxy), it often buffers responses: switch the DNS to "DNS only", or in nginx use `proxy_buffering off;`.
- In the browser: the developer tools (Network tab) must show an `events` request that stays open, with a `ping` every 25 seconds.

### The Claude connector fails

First go through the troubleshooting table in [CONNECTOR_CLAUDE.en.md](CONNECTOR_CLAUDE.en.md#6-troubleshooting). On the server side:

1. `curl https://grimoire.example.com/.well-known/oauth-protected-resource` must return `"resource":"https://grimoire.example.com/mcp"`. Any other address (`http://`, `localhost`, an old domain): fix `BASE_URL` in `deploy/.env`, then `sudo docker compose up -d`.
2. `curl -i -X POST https://grimoire.example.com/mcp` must answer `401` with the `www-authenticate` header.
3. **IP filtering**: Claude connects from Anthropic's servers. If you restrict access to the server (host firewall, allow list), allow Anthropic's outbound addresses published in their documentation: **`160.79.104.0/21`** and **`153.61.208.0/20`** (IPv4) as of 2 December 2026. Without filtering, there is nothing to do.
4. **Server clock**: tokens expire after one hour; a clock that is off makes them invalid. `timedatectl` must show `System clock synchronized: yes`; otherwise `sudo timedatectl set-ntp true`.
5. The application log shows refused requests: `sudo docker compose logs --since 10m app`.

### I can no longer sign in to the site (forgotten password)

```bash
sudo /opt/grimoire/deploy/admin.sh reset-password USERNAME
```

### I can no longer connect to the server over SSH

Use the host's **rescue console** (VNC/KVM console in the Hetzner or OVHcloud web interface), log in, then fix `/root/.ssh/authorized_keys` or delete `/etc/ssh/sshd_config.d/01-grimoire.conf` and run `sudo systemctl reload ssh`. If fail2ban has banned you: `sudo fail2ban-client set sshd unbanip YOUR.IP.ADDRESS`.

### A backup fails

`sudo tail -n 30 /var/log/grimoire-backup.log`, then run `sudo /opt/grimoire/deploy/backup.sh --manual` by hand to see the full message (disk space, application stopped, rclone misconfigured…).

### The update failed

`update.sh` has automatically gone back to the previous image: the site is running the old version. The messages it printed explain the cause; pass them on to the developer. Nothing is lost: a backup was made just before (its path is printed).

---

## 14. Alternative without Docker (systemd + native Caddy)

Only for those who prefer to avoid Docker. The `backup.sh`, `restore.sh`, `update.sh` and `admin.sh` scripts detect this mode by themselves (when the `grimoire.service` service exists). The security measures of `install.sh` (§ 12) have to be applied by hand, or by reusing its sections.

1. **Packages and Node.js 24 LTS** (official binary from nodejs.org, verified against its checksum; on an ARM server, replace `x64` with `arm64`):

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

2. **User and code**:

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

3. **Configuration**: copy `deploy/.env.example` to `deploy/.env` (owned by root, permissions 600) and fill it in as in § 3.5. Leave the `DATA_DIR`, `PORT` and `TRUST_PROXY` lines **commented out**: these come from the service (`DATA_DIR=/var/lib/grimoire`).

   ```bash
   sudo install -m 600 /opt/grimoire/deploy/.env.example /opt/grimoire/deploy/.env
   sudo nano /opt/grimoire/deploy/.env
   ```

4. **Service**:

   ```bash
   sudo cp /opt/grimoire/deploy/grimoire.service /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now grimoire
   systemctl status grimoire
   curl http://127.0.0.1:3000/api/health
   sudo journalctl -u grimoire | grep invite     # administrator account link
   ```

5. **Native Caddy** (official repository, procedure from caddyserver.com):

   ```bash
   sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl
   curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
   curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
   sudo chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
   sudo apt-get update && sudo apt-get install -y caddy
   sudo cp /opt/grimoire/deploy/Caddyfile /etc/caddy/Caddyfile
   sudo systemctl edit caddy
   ```

   In the editor that opens, add the following (the same Caddyfile works, since the application runs locally):

   ```ini
   [Service]
   EnvironmentFile=/opt/grimoire/deploy/.env
   Environment=UPSTREAM_HOST=127.0.0.1
   ```

   ```bash
   sudo systemctl restart caddy
   sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw allow 443/udp && sudo ufw limit 22/tcp && sudo ufw --force enable
   ```

6. **Backups**: the same cron line as in § 9.1, in `/etc/cron.d/grimoire`. Updates: `sudo /opt/grimoire/deploy/update.sh` (dependencies, client build, restart, and return to the previous code if anything fails).

---

## 15. Migrating from Tobin HQ

The Grimoire can import a Tobin HQ backup (character, notes, registry…). In the app, first open the destination campaign, then go to **Settings → Data → Import from Tobin HQ** and **Choose the file** (the JSON backup exported from Tobin HQ). A preview is shown before anything is imported; confirm with **Import (as private)**: everything arrives as private, and you then choose what to publish. Make a manual server backup just before (`sudo /opt/grimoire/deploy/backup.sh --manual`): if anything goes wrong, a restore (§ 9.4) takes you back to the previous state.

---

## 16. Command cheat sheet

All on the server, with `sudo` (or as root); run the `docker compose` commands from `/opt/grimoire/deploy`.

| Need | Command |
| --- | --- |
| Service status | `cd /opt/grimoire/deploy && sudo docker compose ps` |
| Application log | `sudo docker compose logs -f app` |
| Restart the application | `sudo docker compose restart app` |
| Apply a change to `.env` | `sudo docker compose up -d` |
| Stop / start everything | `sudo docker compose down` / `sudo docker compose up -d` |
| Immediate backup | `sudo /opt/grimoire/deploy/backup.sh --manual` |
| Test the latest backup | `sudo /opt/grimoire/deploy/restore.sh --check --latest` |
| Restore | `sudo /opt/grimoire/deploy/restore.sh` |
| Update | `sudo /opt/grimoire/deploy/update.sh` |
| Health check | `sudo /opt/grimoire/deploy/admin.sh doctor --lang en` |
| Administrator link | `sudo /opt/grimoire/deploy/admin.sh invite --admin` |
| Invite to a campaign | `sudo /opt/grimoire/deploy/admin.sh invite --campaign CAMPAIGN_ID --role player` |
| List accounts / campaigns | `sudo /opt/grimoire/deploy/admin.sh list-users` / `list-campaigns` |
| Forgotten password | `sudo /opt/grimoire/deploy/admin.sh reset-password USERNAME` |
| Sign out everywhere (site + Claude) | `sudo /opt/grimoire/deploy/admin.sh revoke-sessions USERNAME` |
| Block / unblock an account | `sudo /opt/grimoire/deploy/admin.sh disable USERNAME` / `enable USERNAME` |
| Key figures | `sudo /opt/grimoire/deploy/admin.sh stats` |
| Check the Caddyfile | `sudo docker compose exec caddy caddy validate --config /etc/caddy/Caddyfile` |
| Reload Caddy without downtime | `sudo docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile` |

`admin.sh` accepts `--json` for machine-readable output and `--help` for the full list (the help text is in French).

---

## 17. Final checklist

- [ ] `https://grimoire.example.com` opens with a padlock, and `…/api/health` answers `"ok":true`.
- [ ] `sudo docker compose ps`: `app` is `(healthy)`, `caddy` is `Up`.
- [ ] Your administrator account exists and you can sign in to it; the installation link has been used.
- [ ] The campaign is created, the GM and the players received their links privately and created their accounts.
- [ ] A player has connected the Claude connector, and Claude sees their notes (and not other people's).
- [ ] SSH: key login tested in a second terminal, password login disabled (`sudo sshd -T | grep passwordauthentication` → `no`).
- [ ] `sudo ufw status`: only SSH, 80 and 443 open.
- [ ] `sudo fail2ban-client status sshd` answers.
- [ ] The nightly backup has run (`/var/log/grimoire-backup.log`), and `restore.sh --check` on the latest archive is green.
- [ ] Off-server copy set up (encrypted rclone, or at the very least the host's backup); the passphrase is written down elsewhere.
- [ ] `sudo /opt/grimoire/deploy/admin.sh doctor --lang en` shows no `✗`.
- [ ] (Optional) healthchecks.io and monitoring of `/api/health` alert you by email.
- [ ] Monthly reminder in your calendar: `update.sh`, system updates, `restore.sh --check`.

---

## 18. Sources

Prices, offers and procedures checked on 2 December 2026:

- Hetzner, Cloud *Cost-Optimized* offers (CX23, CAX11; prices excl. VAT with IPv4, backups, availability): <https://www.hetzner.com/cloud/cost-optimized>
- Hetzner, price adjustment of 15 June 2026: <https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/>
- Hetzner, *Regular Performance* offers (CPX22): <https://www.hetzner.com/cloud/regular-performance>
- Hetzner, Storage Box (prices): <https://www.hetzner.com/storage/storage-box> and SSH/SFTP access on port 23: <https://docs.hetzner.com/storage/storage-box/access/access-ssh-rsync-borg/>
- OVHcloud, VPS (VPS-1: 2 vCores, 4 GB, 40 GB, €3.81 excl. VAT / €4.57 incl. VAT; French site): <https://www.ovhcloud.com/fr/vps/>
- OVHcloud, `.fr` domain name (French site): <https://www.ovhcloud.com/fr/domains/tld/fr/>
- Docker Engine on Debian and Ubuntu (official repository, `docker.sources` file): <https://docs.docker.com/engine/install/debian/> and <https://docs.docker.com/engine/install/ubuntu/>
- Node.js release schedule (22: end of life 30 April 2027; 24: end of life 30 April 2028): <https://endoflife.date/nodejs> and <https://nodejs.org/en/about/releases/>
- Caddy: `reverse_proxy` (`flush_interval`, `X-Forwarded-*` headers), `encode`, `header`, `request_body`, installation on Debian: <https://caddyserver.com/docs/caddyfile/directives/reverse_proxy>, <https://caddyserver.com/docs/caddyfile/directives/encode>, <https://caddyserver.com/docs/caddyfile/directives/header>, <https://caddyserver.com/docs/caddyfile/directives/request_body>, <https://caddyserver.com/docs/install>
- Anthropic IP addresses (outbound: `160.79.104.0/21`, `153.61.208.0/20`): <https://platform.claude.com/docs/en/api/ip-addresses>
- rclone, SFTP and Hetzner Storage Box: <https://rclone.org/sftp/>
- healthchecks.io, free plan (20 checks): <https://healthchecks.io/pricing/>
