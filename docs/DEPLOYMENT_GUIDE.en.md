# Deployment guide: Grimoire de la Guilde on your own server

This guide takes you from scratch to a Grimoire running online over HTTPS, backed up every night and easy to update. It is written for someone comfortable with a terminal who is not a professional system administrator. Allow about an hour for the first installation, much of it spent waiting.

> *Version française : [GUIDE_DEPLOIEMENT.md](GUIDE_DEPLOIEMENT.md).*

> **Is your Grimoire already installed?** Moving to a new version takes one command: [§ 10.2 "Updating the Grimoire"](#102-updating-the-grimoire-general-case), backup included. A server still on 1.3 goes through [§ 10.1 "Updating from 1.3.x to 2.0"](#101-updating-from-13x-to-20-step-by-step) first (about half an hour, your data is kept).

You can copy every command as is. Just replace the values in `UPPERCASE` and the example values (`grimoire.example.com`, `you@example.com`, `203.0.113.10`, `2001:db8:1234::1`).

> **About the language of the scripts.** The server scripts (`install.sh`, `update.sh`, `backup.sh`, `restore.sh`) and most `admin.sh` commands print their messages in French. This guide quotes them as they appear, with a short English gloss. The health check can report in English: `admin.sh doctor --lang en`. Yes/no questions end with `[O/n]` or `[o/N]`: `o` stands for *oui* (yes), and `y` works too. The uppercase letter is the default, which you get by just pressing Enter.

**Contents**

1. [What you will get](#1-what-you-will-get)
2. [Requirements and cost](#2-requirements-and-cost)
3. [Step-by-step installation](#3-step-by-step-installation)
4. [First start: your administrator account](#4-first-start-your-administrator-account)
5. [Campaign, GM and players](#5-campaign-gm-and-players)
6. [Claude connector](#6-claude-connector)
7. [AI in the app (Anthropic key, optional)](#7-ai-in-the-app-anthropic-key-optional)
8. [Push notifications and email](#8-push-notifications-and-email)
9. [Backups and restore](#9-backups-and-restore)
10. [Updates (including 1.3.x → 2.0)](#10-updates)
11. [Monitoring](#11-monitoring)
12. [Security](#12-security)
13. [Troubleshooting](#13-troubleshooting)
14. [Alternative without Docker (systemd + native Caddy)](#14-alternative-without-docker-systemd--native-caddy)
15. [Importing an HQ backup (Tobin HQ, Mass Baf' HQ)](#15-importing-an-hq-backup-tobin-hq-mass-baf-hq)
16. [Cheat sheet: commands and settings](#16-cheat-sheet-commands-and-settings)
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

- **Caddy** obtains and renews the HTTPS certificate (Let's Encrypt) automatically and forwards requests to the application. It is configured not to buffer anything, so real-time updates (SSE) and the Claude connector work.
- **The application** runs in a Docker container as a non-root user, with a health check (`/api/health`) every 30 seconds and automatic restarts.
- **The data** lives in a single folder, `/opt/grimoire/deploy/data`: the SQLite database, uploaded files and the server secret.
- **Backups** are written every night to `/var/backups/grimoire` (7 daily + 4 weekly) and, optionally, copied to external storage.
- **The server** is locked down: firewall (SSH, 80 and 443 only), fail2ban, automatic security updates, key-based SSH login.

The deployment files are in `deploy/`:

| File | Purpose |
| --- | --- |
| `install.sh` | complete installation on a fresh VPS |
| `update.sh` | update, with a backup first, without downtime since 2.13 (§ 10.8), and automatic rollback |
| `backup.sh` | backup (scheduled every night) |
| `restore.sh` | guided restore, plus a restore test (`--check`) |
| `admin.sh` | command-line administration (accounts, invitations, statistics, health check) |
| `docker-compose.yml`, `Dockerfile`, `Caddyfile` | container and HTTPS proxy definitions |
| `.env.example` | configuration template (copied to `deploy/.env`) |
| `grimoire.service` | systemd service for the installation without Docker |

---

## 2. Requirements and cost

### 2.1 A server (VPS)

You need a small Linux server, rented monthly, with:

- **2 vCPUs, 4 GB of RAM, 40 GB of disk** (plenty for a group of 5 to 10 people);
- **Debian 13** (recommended) or **Ubuntu 24.04 LTS**;
- a public IPv4 address (and IPv6 if possible);
- a data center near your players (both providers below are European, so the data stays in the EU).

Two suitable plans, checked on **December 2, 2026** on the providers' official websites. Prices are **indicative, monthly and in euros**. The "incl. VAT" figures apply the French VAT rate of 20% (calculated for this guide); the VAT you actually pay depends on your country and tax status.

| Plan | Specs | Price | Notes |
| --- | --- | --- | --- |
| **OVHcloud VPS-1** | 2 vCores, 4 GB, 40 GB NVMe, unlimited traffic | €3.81 excl. VAT, i.e. **€4.57 incl. VAT** ("starting at" price) | French provider, automatic daily backup included; when ordering, check the commitment period tied to that price |
| **Hetzner Cloud CX23** (*Cost-Optimized* range) | 2 vCPUs, 4 GB, 40 GB NVMe, 20 TB of traffic | €5.99 excl. VAT including IPv4, i.e. **≈ €7.19 incl. VAT** | optional Hetzner backups (≈ 20% of the server price, from €1.10 excl. VAT); **on December 2, 2026, the official page listed these plans as "currently unavailable"** (limited stock) |

Hetzner raised its prices twice in 2026 (on June 15, 2026, the CX23 went from €3.99 to €5.49 excl. VAT, not counting IPv4), and the equivalent *Regular Performance* plan (CPX22, 2 vCPUs / 4 GB) costs €19.99 excl. VAT per month in Germany. If the CX23 (or its ARM equivalent, the CAX11, which also works) is not available, go with OVHcloud's VPS-1 instead. **Always check price and availability when you order.**

The Grimoire runs on both Intel/AMD (x86_64) and ARM (aarch64) processors.

### 2.2 A domain name

You need a domain name (or a subdomain of a domain you already own), for example `grimoire.example.com`. The Claude connector requires **HTTPS on port 443** with a real certificate: a bare IP address is not enough.

For example, a `.fr` domain at OVHcloud costs €5.99 incl. VAT for the first year, then €9.35 incl. VAT per year to renew. Prices vary by extension (`.com`, `.net`…) and registrar.

In your domain's DNS zone (usually managed at your registrar), you will create:

| Type | Name | Value |
| --- | --- | --- |
| `A` | `grimoire` | the server's IPv4 address, e.g. `203.0.113.10` |
| `AAAA` | `grimoire` | the server's IPv6 address, e.g. `2001:db8:1234::1` (only if the server's IPv6 actually works) |

Do not put a CDN proxy in front of the Grimoire (on Cloudflare: **gray** cloud, "DNS only").

### 2.3 Estimated monthly cost

| Item | Cost per month, incl. VAT |
| --- | --- |
| Server (OVHcloud VPS-1 or Hetzner CX23) | €4.57 to €7.19 |
| Provider's automatic backup | included (OVHcloud) or ≈ €1.32 (Hetzner, optional) |
| `.fr` domain name (€9.35 per year) | ≈ €0.78 |
| Off-server copy of the backups (optional, e.g. Hetzner Storage Box BX11, 1 TB, €3.20 excl. VAT) | ≈ €3.84 |
| AI in the app (optional) | pay as you go, billed to your Anthropic account |
| **Total** | **≈ €5.40 to €13 per month** |

### 2.4 What you need on your computer

- A terminal: **Terminal** (macOS, Linux) or **PowerShell** / **Windows Terminal** (`ssh` is built into Windows 10 and 11).
- An **SSH key** (created in step 3.1).

---

## 3. Step-by-step installation

### 3.1 Create your SSH key (on your computer)

An SSH key replaces your password for logging in to the server, and it is much safer.

```bash
ssh-keygen -t ed25519 -C "julien@grimoire"
```

Press Enter to accept the default location, then choose a passphrase (recommended). Next, display your **public key** (the one that is safe to share):

```bash
# macOS, Linux
cat ~/.ssh/id_ed25519.pub
# Windows (PowerShell)
type $env:USERPROFILE\.ssh\id_ed25519.pub
```

The file **without** `.pub` is your private key: never share it with anyone.

### 3.2 Create the server

In your provider's control panel:

1. Create a server from the **Debian 13** image (or Ubuntu 24.04), in a European data center (or one near your players).
2. Add your **public SSH key** (paste the contents of the `.pub` file).
3. Leave IPv4 (and IPv6) enabled.
4. Write down the server's **IPv4 address** (and IPv6 address).

Depending on the provider, you log in as `root` (Hetzner) or as a user created for you, usually `debian` or `ubuntu` (OVHcloud; the user name is in the email you get when the server is delivered). In that case, commands need `sudo`, which this guide already includes.

### 3.3 Point the domain to the server

In your domain's DNS zone, create the `A` record (and the `AAAA` record) described in § 2.2. Propagation takes anywhere from a few minutes to an hour. Check from your computer:

```bash
nslookup grimoire.example.com
```

It should return your server's address.

### 3.4 Log in and upload the code

```bash
ssh root@203.0.113.10          # or: ssh debian@203.0.113.10
```

The first time you connect, answer `yes` to accept the server's fingerprint.

Then copy the Grimoire code to the server, using one of these two methods:

**A. From a git repository the server can reach** (public, or private if you have access set up):

```bash
sudo apt-get update && sudo apt-get install -y git
git clone https://github.com/ACCOUNT/REPO.git ~/grimoire
```

**B. From an archive** (always works, including for a private repository). On **your computer**, in the project folder:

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

The script asks all its questions up front, so the rest can run unattended. The prompts are in French:

1. **Domain name** (`Nom de domaine du Grimoire (ex. grimoire.mondomaine.fr) :`): enter `grimoire.example.com`, without `https://`.
2. **Email address** (`Adresse e-mail de contact (certificats HTTPS, notifications push) :`): used for the HTTPS certificate authority and for push notifications.
3. **Anthropic API key** (`Clé API Anthropic pour l'IA dans l'appli (facultatif, Entrée pour passer) :`): optional; press Enter to skip (see § 7). Your input is not displayed. Only asked on the first run.
4. **Disable SSH password login** (`Désactiver la connexion SSH par mot de passe (connexion par clé uniquement, recommandé) ? [O/n]`): answer `o` or `y` (yes) if your key works (you just used it to log in). Only asked if an SSH key is installed on the server.

It then carries on unattended, showing each step as it:

- updates the system, sets the time zone to `Europe/Paris` (for another one, set `TZ=` in `deploy/.env`, for example `TZ=America/New_York`, and run `install.sh` again) and adds a swap file if the server has less than 2 GB of RAM;
- installs **Docker Engine** from the official `download.docker.com` repository (following the procedure on docs.docker.com);
- creates the `grimoire` service user (no password, no login) and copies the code to **`/opt/grimoire`**;
- creates `/opt/grimoire/deploy/.env` (permissions 600) with your domain, your email and freshly generated VAPID keys;
- sets up the **ufw** firewall (rate-limited SSH, 80, 443 TCP and UDP), **fail2ban** for SSH and **automatic security updates** (with a reboot at 4:30 a.m. only when a kernel update requires it; the `--no-auto-reboot` option prevents this);
- checks the DNS, builds the image (3 to 5 minutes the first time), starts the services and obtains the HTTPS certificate;
- schedules the daily backup at 3:30 a.m.;
- prints the **link for creating the administrator account**.

If the DNS does not point to the server yet, the script asks `Continuer quand même ? Caddy réessaiera d'obtenir le certificat HTTPS tout seul. [O/n]` ("Continue anyway? Caddy will keep trying to get the HTTPS certificate on its own."). You can safely run the script again, for example after fixing the DNS. Useful options: `--domain`, `--email`, `--yes` (no questions at all), `--help`.

> **After disabling SSH password login**, keep your current session open and, in a **second terminal**, check that `ssh root@203.0.113.10` still works before you close the first one.

### 3.6 Verify the installation

```bash
cd /opt/grimoire/deploy
sudo docker compose ps
```

Both services, `app` and `caddy`, should be `Up`, with `app` marked `(healthy)`. From your computer, open `https://grimoire.example.com/api/health`: the page should show `{"ok":true,"version":"…"}`, with a padlock in the address bar.

Then run the **health check**. In one go, it checks the database, configuration, web client, notifications, disk space and latest backup, and tells you what to do about each item:

```bash
sudo /opt/grimoire/deploy/admin.sh doctor --lang en
```

`✓` means OK; `!` means worth a look (for example "No known backup" right after installation, or "No administrator yet: an administrator invitation is waiting" until you have opened the link from § 4); `✗` means something to fix. The command exits with code 1 if any `✗` remains (handy in a monitoring script). Without `--lang en`, it reports in French.

---

## 4. First start: your administrator account
<!-- aide: premier-demarrage -->

On the very first start, when no account exists yet, the server writes an **administrator invitation link, valid for 7 days**, to its log. `install.sh` prints it at the end ("Next step: open this link to create YOUR administrator account (valid for 7 days)"):

```
 Étape suivante : ouvre ce lien pour créer TON compte administrateur (valable 7 jours) :
   https://grimoire.example.com/#/invite/Xy7…
```

Open it and choose your username (3 to 32 characters: letters, digits, dot, dash, underscore), your display name and a **strong password** (at least 8 characters; a passphrase of 4 or 5 words is ideal). The page uses your device's language; a toggle below the form switches between English and French. This account will be the server administrator.

Lost the link, or has it expired? You have three options on the server:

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
<!-- aide: deploiement-campagne -->

1. **Create the campaign** in the app, signed in with your administrator account: **Settings → Administration → New campaign** (or the **Create a campaign** button on the campaigns screen, which is empty at first). Enter the **Campaign name**, choose the **Language of shared content** (English or Français), then click **Create the campaign**. Administrators create campaigns; since 2.6, they can also give an account the right to create its own ("Self-service GMs", below). Whoever creates a campaign automatically becomes its **GM**.
2. **Invite the members**, each with their own single-use link (valid for 14 days by default) and a role:
   - `gm`: GM (sees entries with GM visibility, moderates the campaign wiki, manages members);
   - `player`: player;
   - `guest`: guest (read-only).

   You can create invitations in the app, under **Settings → Campaign → Invitations** (choose the **Role** and how long the link is **Valid for**, then click **Create the link**; the **Members and roles** and **Invitations** sections are visible only to the campaign's GM), or, as the server administrator, from the command line:

   ```bash
   sudo /opt/grimoire/deploy/admin.sh list-campaigns            # find the campaign's ID
   sudo /opt/grimoire/deploy/admin.sh invite --campaign CAMPAIGN_ID --role gm        # for the GM
   sudo /opt/grimoire/deploy/admin.sh invite --campaign CAMPAIGN_ID --role player    # one link per player
   ```

3. **Send each link privately** (direct message, not a public channel): the first person to open it uses it to create their account.
4. **If you are a player rather than the GM**: once the actual GM has joined (role `gm`), switch yourself to `player` in **Settings → Campaign → Members and roles**. A campaign must always have at least one GM.

**Managing accounts in the app (2.0).** As an administrator, **Settings → Administration** brings together: **Accounts** (search; for each account, its campaigns and roles, last activity, Claude connections, and the actions **Password reset link**, **Sign out everywhere**, **Block** / **Unblock**, **Make administrator** / **Remove administrator rights**), **Pending invitations** (every campaign, with **Revoke**), **Invite without a campaign**, **New campaign** (with a choice of GM), the **Administration log** (updated live), **Backups** (§ 9.1) and **Server health**. Every action asks for confirmation and is written to the log; for the last active administrator, "Remove administrator rights" and "Block" are greyed out (the server refuses anyway), and removing your own administrator rights requires typing your username again. A blocked person who gives the right password reads "This account is blocked: contact the administrator." Details are in the [GM guide](GM_GUIDE.en.md#9-managing-accounts-administrator).

**Campaigns on this server (2.6).** Also in **Settings → Administration**:

- **Self-service GMs**: give an account the right to create its own campaigns, with a maximum number of active campaigns and quotas for each one: file storage (MB) and AI requests per day or per month paid for by the campaign's or the server's key. Useful if you host several tables: each GM gets organized without you, without using up your disk or your Anthropic key (§ 7) without limit. Campaigns from before 2.6 stay unlimited until you set limits.
- **Campaigns on this server**: every campaign with its usage, and for each one **Quotas…**, **Archive…** (read-only for everyone, no more notifications or reminders), **Hand over…** (change GM) and **Export…**.
- **Import a campaign**: takes the `.tar.gz` archive that another Grimoire exported (Settings → Campaign → **Export to another server**). The archive is uploaded in 4 MB chunks: `MAX_REQUEST_BODY` (Caddy) doesn't need to change. Its size is capped by `MAX_CAMPAIGN_IMPORT_MB` (2048 by default): to change it, add `MAX_CAMPAIGN_IMPORT_MB=4096` (for example) to `deploy/.env`, then `sudo docker compose up -d`. Allow about three times the archive's size of free disk space during the import (archive received, files read, files copied); everything goes through `data/tmp/` (`/opt/grimoire/deploy/data/tmp/` with Docker) and is deleted afterwards, like an export archive once downloaded. Each person in the archive is linked to an existing account or to a new account without a usable password: send them a reset link.

A campaign archive is not a backup: it holds a single campaign, the private data of only the members who consented, and neither accounts nor the server secret. To move the **whole** server, use backup and restore (§ 9.6). Details are in the [GM guide](GM_GUIDE.en.md#9-managing-accounts-administrator) (§ 9, "Self-service GMs, quotas and campaigns on this server").

A reminder about privacy: a **Private** note can be read only by its author, not by the GM and not by the administrator, even through the app. (Whoever has access to the database file on the server can technically read everything. That is you, so keep that access to yourself.)

### 5.1 Sharing administration: delegated roles (3.2)
<!-- aide: roles-delegues -->

You don't have to do everything yourself, nor hand out full administration. **Settings → Administration → Delegated roles** gives an account one or more **scopes**:

| Scope | What the person can do |
| --- | --- |
| **Accounts** | see accounts, block, unblock, sign out, create reset links and invitations |
| **Campaigns** | server campaigns, independent GMs and quotas, GM access requests, message to everyone, AI usage |
| **Backups** | back up now, download a backup (password asked again), targeted restore |
| **Monitoring** | server health, error log, alerts |

or the **moderation of a campaign**: the person manages that campaign's members (role, removal) and invitations only.

The server checks the scope on **every** request (not just the display): a co-admin only sees the panels of their scopes and is refused everywhere else. Only you, as full administrator, keep: delegated roles themselves, making someone an administrator, the instance identity, personal data and the two-factor and API token policies. Every role given or removed is written to the administration log.

### 5.2 GM access requests (3.2)
<!-- aide: demandes-acces -->

A member who wants to host their own campaign clicks **"Ask to host my campaign"** on the campaigns screen (campaign name, number of players, a note). You are notified; **Settings → Administration → GM access requests** shows each request with two actions:

- **Accept**: the account becomes an independent GM with the suggested quotas (number of campaigns, file storage, AI requests), which you can adjust, in a single action;
- **Refuse**: with a short note, which the person reads.

The answer is sent by email if email is configured (§ 8.2) and the address verified, otherwise as an in-app notice. A person has one pending request at a time, three per month at most.

### 5.3 Instance identity and public home page (3.2)
<!-- aide: identite-instance -->

**Settings → Administration → Instance identity** (full administrator): a **name** (shown on the sign-in page and in the tab title), an **emblem** (one of the app's drawn motifs, or an imported PNG, WebP or JPEG image, resized in the browser; never SVG) and two **colours**. Nothing changes on the server itself: only the display follows.

The **public home page** is **off by default**. Turned on, it shows on the sign-in page a text you write (in French and in English) and, if you like, the campaigns **whose GM has asked** to appear there (Settings → Campaign → Public home page): only their name and the short pitch written by that GM, never anything else from the campaign. An archived campaign no longer appears.

### 5.4 Personal data (3.2)
<!-- aide: donnees-personnelles -->

If you host people other than yourself, you are responsible for their data. **Settings → Administration → Personal data** (full administrator):

- Template **record of processing activities** and **privacy policy**, in French and in English, generated from your server's configuration (email, notifications, AI, retention periods): download them, fill in the bracketed parts, review them. **It is not legal advice.**
- **Contact** shown in the policy, and the **purge delay** for deleted accounts (30 days by default, from 7 to 365): every night, after that delay, the names of a deleted account still kept in the administration log become "Former member".

Each member exports **their whole account** as one file (Settings → Privacy and sharing → Your data → **Download all my data**): what they wrote or own, never another member's private content nor any secret.

---

## 6. Claude connector

Each player can connect **their own** Claude to the Grimoire, with their own permissions. The address to enter in Claude is:

```
https://grimoire.example.com/mcp
```

It is also shown in the app under **Settings → Claude connector**. The full setup (claude.ai, Claude Desktop, mobile, Claude Code, Team/Enterprise plans) and player-side troubleshooting are covered in **[docs/CONNECTOR_CLAUDE.en.md](CONNECTOR_CLAUDE.en.md)**.

There is nothing to enable on the server: the connector works as soon as the site responds over HTTPS on port 443 and `BASE_URL` is exactly `https://` followed by your domain. To test it quickly from any computer:

```bash
curl -i -X POST https://grimoire.example.com/mcp
# expected: HTTP/2 401 and a header www-authenticate: Bearer resource_metadata="https://grimoire.example.com/.well-known/oauth-protected-resource"
curl https://grimoire.example.com/.well-known/oauth-protected-resource
# expected: "resource":"https://grimoire.example.com/mcp"
```

To revoke Claude's access for an account (lost device, or any doubt): `sudo /opt/grimoire/deploy/admin.sh revoke-sessions USERNAME`.

---

## 7. AI in the app (Anthropic key, optional)

The Grimoire's built-in AI features use an Anthropic API key, in this order of priority:

1. a player's **personal key**, entered in **Settings → In-app AI → My Anthropic key** (stored encrypted on the server);
2. the **campaign key**, entered by the GM in **Settings → Campaign → Campaign Slack, Discord and AI → Campaign Anthropic key**;
3. the **server key**, `ANTHROPIC_API_KEY` in `deploy/.env`.

With no key at all, these features are simply hidden. The Claude connector (§ 6) needs no key: it uses each player's own Claude subscription.

To set or change the server key (create it at console.anthropic.com; it is billed by usage, so set a spending limit in the console):

```bash
sudo nano /opt/grimoire/deploy/.env        # line ANTHROPIC_API_KEY=sk-ant-…
cd /opt/grimoire/deploy && sudo docker compose up -d
```

---

## 8. Push notifications and email

### 8.1 Push notifications

`install.sh` generates the VAPID keys and writes them to `deploy/.env` (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:your-address`). Each player then turns on notifications on each of their devices, in **Settings → Notifications → Notifications on this device → Turn on for this device**. On iPhone and iPad, the Grimoire must first be added to the Home Screen (Share → **Add to Home Screen**).

To generate the keys manually (if they are empty):

```bash
cd /opt/grimoire/deploy
sudo docker compose run --rm --no-deps app node node_modules/web-push/src/cli.js generate-vapid-keys
# or, on any computer with Node.js: npx web-push generate-vapid-keys
sudo nano .env                              # copy the two keys in
sudo docker compose up -d
```

**Never change these keys afterwards**: all existing subscriptions would become invalid, and everyone would have to turn notifications back on. The keys are included in the backups (in the `.env` file, or in `data/vapid.json` if the app generated them itself).

### 8.2 Email (optional)

Without any setting, the Grimoire sends **no** email and no email feature appears: everything works as before (you pass on invitation and reset links yourself). With a sending (SMTP) server, you add:

- **Forgot your password?** on the sign-in screen: a link valid for one hour, sent to the account's **verified** address (the same answer whether the account exists or not, rate-limited per IP address and per account);
- each member's **email address** (Settings → Profile), verified by a link valid for 48 h; never shown to other members;
- **invitation by email** (the GM sends the link they have just created);
- the **weekly summary** (Monday around 8 am, in the campaign’s time zone) and **session and expedition reminders** by email for people with no active push notification, as each person chooses (Settings → Notifications). Every email carries an unsubscribe link (and the `List-Unsubscribe` header).

You need an account with an email sending service (your host's, your domain registrar's or a transactional email service): its SMTP address, a username and a password. Many hosts block outgoing port 25: use port **587** (STARTTLS) or **465** (TLS). So that your emails do not land in spam, declare the sender with that service (SPF and DKIM records for your domain, following its instructions).

```bash
sudo nano /opt/grimoire/deploy/.env
# SMTP_URL=smtp://USERNAME:PASSWORD@smtp.example.com:587
# MAIL_FROM=Grimoire de la Guilde <grimoire@mydomain.com>
cd /opt/grimoire/deploy && sudo docker compose up -d
```

- `smtp://…:587` switches to **STARTTLS** (encrypted); `smtps://…:465` encrypts from the start. The sending server's certificate is always checked. If STARTTLS is not offered, the Grimoire refuses to send in clear text, except to the machine itself (`127.0.0.1`) or with `?tls=off` at the end of the address (a relay on the same private network, not to be used across the Internet).
- A special character in the username or password is written as in a web address: `@` → `%40`, `:` → `%3A`, `/` → `%2F`, `#` → `%23` (example: `smtp://grimoire%40mydomain.com:PASSWORD@smtp.example.com:587`).
- `MAIL_FROM`: the sender shown, `Name <address>` or just the address. Empty: the SMTP username if it looks like an address, otherwise `grimoire@` followed by the domain of `BASE_URL`. Links in emails start from `BASE_URL`: make sure it is right.
- Check: **Settings → Administration → Server health** → the **Email** line (set up, number sent, last failure), then **Send a test email** (to your own address, which you verify first in Settings → Profile). `admin.sh doctor` shows the same line.
- Emails leave from a queue kept in the database (encrypted with the server secret, erased once sent: a restart loses none), never making a page wait; a failure is retried a few times, then noted in the health report and the error log. The SMTP password stays in `deploy/.env` (mode 600): it is never written to the database or the logs.

To turn email off: empty `SMTP_URL` and restart (`docker compose up -d`). Addresses stay recorded, nothing is sent.

---

### 8.3 Music: Spotify (optional, 4.0)
<!-- aide: spotify -->

Without any setting, nothing changes: the table's music stays the ambient sound (the GM's files) and YouTube videos on the table screen, which need nothing from the host. With a **Spotify app** of your own, each member can link **their own** Spotify account (Settings → Music); a GM then controls playback on their TV or speaker (Spotify Connect devices) from the director panel, creates their campaign's playlist and adds tracks to it. The Grimoire never plays the music itself: it controls each person's Spotify app.

What to know first (Spotify's rules, checked in February 2026):

- the app is in **development mode**: it belongs to a **Premium** account (yours), and only the accounts you add by hand in its dashboard can link to it (**5 at most**). An account that was not added gets “Spotify refuses this account”;
- playback controls (play, pause, next, volume, device choice) need a **Premium** account; creating and filling a playlist works with a free account;
- **each host** of the Grimoire creates their own app (never another server's);
- when Spotify plays, the Grimoire's ambient sound stops (Spotify forbids mixing its music with another sound).

Step by step:

1. Go to the Spotify developer dashboard (`developer.spotify.com/dashboard`) with your Premium account and accept the terms.
2. **Create app**: a name (“My table's Grimoire”), a description; **Redirect URI**: the Grimoire's return address, exactly `https://<your domain>/api/spotify/retour` (the same as `BASE_URL`, followed by `/api/spotify/retour`; the administrator also reads it in **Settings → Music**, with a button to copy it). Spotify only accepts `http://` for the loopback address (`http://127.0.0.1:<port>/api/spotify/retour`, never `localhost`). Tick **Web API**, save.
3. In the app's **Settings**, copy the **Client ID** (the “Client secret” is not used: the Grimoire uses PKCE).
4. In **User Management**, add the name and email of the Spotify account of each member who wants to link (5 at most, yours included if you want to link too).
5. On the server:

```bash
sudo nano /opt/grimoire/deploy/.env
# SPOTIFY_CLIENT_ID=the_copied_client_id
cd /opt/grimoire/deploy && sudo docker compose up -d
```

6. Check: **Settings → Music** → **Link my Spotify account**: Spotify asks for consent, then brings you back to the Grimoire with “Linked to the Spotify account…”. Open Spotify on the TV or speaker, then in the GM screen, **Director** panel, **Music** block: the device shows in the list.

What the Grimoire keeps: for each linked account, the Spotify account's id and name, and its access tokens **encrypted** with the server secret (like API keys), never shown nor written to the log; for each GM and each campaign, the id and name of the chosen playlist. **Unlink** erases all of it; deleting an account too. The rights asked from Spotify: read and control playback, read and change playlists (nothing else: no email, no subscription). In a test environment, nothing is sent to Spotify.

To turn Spotify off: empty `SPOTIFY_CLIENT_ID` and restart; linked accounts stay in the database unused (each person can unlink) and the feature disappears. For a member to also remove access on Spotify's side: the “Apps” page of their Spotify account.

YouTube on the table screen needs no setting: the player comes from `youtube-nocookie.com` (the only outside frame the pages' security policy lets through), always visible, controlled without any Google script in the Grimoire's pages.

## 9. Backups and restore
<!-- aide: restauration -->

### 9.1 What is backed up, and when

Every night at **3:30 a.m.** (server time), `backup.sh` (scheduled in `/etc/cron.d/grimoire`):

1. makes a **consistent copy of the SQLite database while the site keeps running** (`scripts/backup.mjs`, using SQLite's online backup API: no downtime, and writes in progress are included), then verifies the copy (`PRAGMA integrity_check`);
2. bundles into a `grimoire-YYYYMMDD-HHMMSS.tar.gz` archive: the database (`grimoire.db`), uploaded files (`uploads/`), the server secret (`secret`, which encrypts the stored API keys), the notification keys if the app generated them itself (`vapid.json`), the configuration (`.env`) and a `MANIFEST.txt`;
3. keeps **7 daily** and **4 weekly archives** in `/var/backups/grimoire/` (readable by root only);
4. copies the archive off the server, if you have set this up (§ 9.3);
5. writes a marker file (`data/backups/last-backup.json`) that `admin.sh doctor`, `admin.sh stats` and the **Settings → Administration → Server health** screen read.

The archives are stored in three subfolders with French names: `quotidienne` (daily), `hebdomadaire` (weekly) and `manuelle` (manual). The log is `/var/log/grimoire-backup.log`. To back up right now (manual backups are stored separately, and the last 10 are kept):

```bash
sudo /opt/grimoire/deploy/backup.sh --manual
sudo ls -lh /var/backups/grimoire/quotidienne /var/backups/grimoire/hebdomadaire /var/backups/grimoire/manuelle
```

The settings (folder, number of archives kept, external copy, monitoring) are in `deploy/.env`: `BACKUP_DIR`, `KEEP_DAILY`, `KEEP_WEEKLY`, `KEEP_MANUAL`, `RCLONE_REMOTE`, `HEALTHCHECK_PING_URL`; those of the continuous backup (§ 9.7): `CONTINU_DIR`, `CONTINU_JOURS`.

**From the app** (administrators): Settings → Administration → **Backups** → “Back up now”. The app makes the same consistent copy of the database and an archive in the same format (without `.env`, which it does not read) in `data/backups/` (`/opt/grimoire/deploy/data/backups/` with Docker); it keeps the `KEEP_APP_BACKUPS` latest ones (5 by default). The screen lists them with their date and size and lets you **download** them (your password is asked again: the archive holds all the data, private notes included, and the server secret; every download is written to the administration log). These archives do not replace the nightly backup: they stay on the server, with no external copy, and `backup.sh` does not copy them into its own archives. The health check recognizes them, and still reports a nightly backup that stopped running.

If you ever need to recreate the cron entry by hand (`sudo nano /etc/cron.d/grimoire`), here it is:

```
30 3 * * * root /opt/grimoire/deploy/backup.sh --quiet >> /var/log/grimoire-backup.log 2>&1
```

> The archives contain secrets (`.env`, `secret`) and password hashes: treat them as sensitive data and **encrypt any copy that leaves the server**.

### 9.2 The 3-2-1 rule

Keep **3 copies** of your data, on **2 different media**, with **1 copy off the server**:

| Copy | Where | Setup |
| --- | --- | --- |
| 1 | the live data, `/opt/grimoire/deploy/data` | automatic |
| 2 | the local archives, `/var/backups/grimoire` | automatic (cron) |
| 3 | off the server: your computer (daily copy, below) or object storage / Storage Box (§ 9.3), plus the provider's backup | one-time setup |

The provider's backup (included with OVHcloud, optional with Hetzner) protects you if the server is lost, but not against a mistake you only notice several days later, so keep the archives too. From time to time, download an archive to your computer:

```bash
# on your computer (logging in as root)
scp 'root@203.0.113.10:/var/backups/grimoire/hebdomadaire/grimoire-*.tar.gz' .
```

If you log in as another user (`debian`…), first copy the archive you want into your home directory on the server: `sudo cp /var/backups/grimoire/hebdomadaire/grimoire-YYYYMMDD-HHMMSS.tar.gz ~/ && sudo chown "$USER" ~/grimoire-*.tar.gz`.

From your computer, `node scripts/serveur.mjs sauvegarde` makes this copy in one command, with its fingerprint checked, whatever the user (§ 10.6).

**Daily copy to your computer** (2.2.1, free, recommended if you have no external storage). Once `scripts/serveur.mjs` is set up (§ 10.6, with the `sauvegardes` field: the folder on your computer where copies land), install the scheduled task, once, in the repository folder:

```bash
node scripts/serveur.mjs copie --installer        # Windows: “Grimoire - copie des sauvegardes” task, every day at 12:30
node scripts/serveur.mjs copie --installer --heure 19:00   # at another time
node scripts/serveur.mjs copie                    # one run right now (what the task runs)
node scripts/serveur.mjs copie --tester           # a run with a restore test
node scripts/serveur.mjs copie --desinstaller     # removes the task
```

Each run:

1. copies the latest nightly backup here (SHA-256 fingerprint checked; nothing is downloaded again if it is already there);
2. tidies old copies: it keeps the 14 latest and the most recent one of each of the last 12 months (adjustable: `"garder": { "jours": 14, "mois": 12 }`, or `"garder": false` to keep everything); only the folder's `grimoire-YYYYMMDD-HHMMSS.tar.gz` files are affected;
3. **tests the restore** on the first run, then every 30 days (and after a failure): the archive is extracted into a temporary folder on your computer, the database is checked (integrity, number of accounts, campaigns, characters, entries), then your repository's Grimoire is started on that data, locally, just long enough to answer `/api/health`. Nothing can reach the players during this test (no notifications, no AI) and the temporary folder is deleted afterwards. `npm ci` must have been run in the repository folder;
4. **records it on the server**: the health check shows the date of the latest copy and test, and administrators get an alert if no copy has arrived for 3 days, if the test fails, or if it has not passed for 45 days.

The task runs under your Windows account, with no window, only when the network is available, and **catches up as soon as the computer starts** if it was off at the scheduled time. Each run adds a line to `copie.log` in the copies folder. Outside Windows, `--installer` prints the line to add to your crontab. These copies hold `.env` and the players' accounts: pick a folder that stays yours (not a shared one).

A `copie.log` line that ends with "repère non noté sur le serveur (…)" (marker not recorded on the server): the copy is on your computer, but the server did not record it, and the health check ends up reporting the off-server copy as late; the reason is in brackets (since 4.3). The server firewall refuses the sixth SSH connection from one address within 30 seconds, and a copy opens one per step (including one per batch of the continuous journal, § 9.7): since 4.3, `copie` spaces out its connections (at most four per 30 seconds) and retries a refused connection once, 30 seconds later. Updating the Grimoire folder on your computer is enough (no need to reinstall the scheduled task): the next copy is recorded and the alert clears.

### 9.3 Off-server copy with rclone (optional, recommended)

[rclone](https://rclone.org) copies the archives to almost any storage service: Hetzner Storage Box (SFTP), S3 object storage (OVHcloud, Scaleway, Backblaze…), Google Drive, and so on. Here is an example with a **Hetzner Storage Box**, with **encryption** done on the server:

1. In the Hetzner console, enable **SSH support** on the Storage Box (and **external reachability**), then add the public key of the server's root user:

   ```bash
   sudo ssh-keygen -t ed25519 -N '' -f /root/.ssh/id_ed25519 -C "grimoire-backups"
   sudo cat /root/.ssh/id_ed25519.pub
   ```

2. Install rclone and create the configuration for root:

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

   (`storagebox` and `grimoire-crypt` are names of your choosing; this guide uses them from here on.) **Store the passphrase somewhere else** (in a password manager): without it, the encrypted copies are unreadable.

3. Test it, then hook it up to the backups:

   ```bash
   sudo rclone lsd storagebox:
   sudo nano /opt/grimoire/deploy/.env        # RCLONE_REMOTE=grimoire-crypt:
   sudo /opt/grimoire/deploy/backup.sh --manual
   sudo rclone ls grimoire-crypt:
   ```

Remote archives follow the same retention policy as local ones. If the upload fails, `backup.sh` reports it (exit code 2) and leaves the local archive untouched.

### 9.4 Restore

```bash
sudo /opt/grimoire/deploy/restore.sh
```

The script lists the archives (most recent first) and asks which one to restore (`Numéro de l'archive à restaurer [1]`: the archive's number, 1 being the most recent). It **checks the database in the archive**, then asks you to type `RESTAURER` (French for "restore") to proceed. If the archive's `.env` differs from the current one, it also asks whether to replace `deploy/.env` (default: no). It then stops the application, **moves the current data aside** (to `/var/backups/grimoire/avant-restauration-…`, "before restore"; nothing is deleted), puts the archive's data in place, restarts the application and checks its health. If the application fails to start again, the script **automatically puts the previous state back**.

To restore a specific archive (for example one fetched from external storage):

```bash
sudo rclone copy grimoire-crypt:quotidienne/grimoire-20261201-033000.tar.gz /root/
sudo /opt/grimoire/deploy/restore.sh /root/grimoire-20261201-033000.tar.gz
```

An archive made from the app is restored the same way (restoring is always done from the command line, with the app stopped); the backups screen shows the exact command:

```bash
sudo /opt/grimoire/deploy/restore.sh /opt/grimoire/deploy/data/backups/grimoire-20261204-101500.tar.gz
```

(the current `.env` is kept: the archive has none). A downloaded archive is restored once copied back to the server.

Anything written after the archive was made is lost, so warn your players.

### 9.5 Test the restore (really)

An untested backup is just a hope. There are two levels:

- **Automatically**: with the daily copy to your computer (§ 9.2), the restore test runs by itself every 30 days, on your computer, and its result shows in the health check (alert if it fails).

- **Every month (2 minutes)**, on the server: check the latest archive without changing anything:

  ```bash
  sudo /opt/grimoire/deploy/restore.sh --check --latest
  ```

  The script extracts the archive, checks the database's integrity and shows what it contains (number of accounts, characters, entries…).

- **Once or twice a year (30 minutes)**: do a full restore on a fresh server, as after an outage (§ 9.6), but give `install.sh` a test subdomain (`test-grimoire.example.com`) and restore **without** the old configuration (`restore.sh … --without-env`). Otherwise the test server would take over the production domain and Caddy would request its certificate. Sign in, open a few notes and an image, then delete the test server.

### 9.6 Rebuild on a new server (outage, change of provider)

1. Create the new server and point the DNS to it (§ 3.2 and 3.3).
2. Upload the code and run `install.sh` with the same domain (§ 3.4 and 3.5). Ignore the administrator link it prints.
3. Copy the archive to the new server and restore it **with its configuration**:

   ```bash
   sudo /opt/grimoire/deploy/restore.sh /root/grimoire-YYYYMMDD-HHMMSS.tar.gz --with-env
   ```

   `--with-env` brings back the old `.env` (VAPID keys, Anthropic key, settings; notification keys generated by the app, in `data/vapid.json`, are in the archive anyway). The owner of the data files is adjusted automatically to the application's UID. The players' accounts, sessions and Claude connectors keep working.

**In one command, with a report (3.2): `reprise.sh`.** Steps 2 and 3 are chained by `deploy/reprise.sh` ("recovery"), run from a copy of the code on the new server (a release archive unpacked into `/root/grimoire`, or a `git clone`):

```bash
sudo bash /root/grimoire/deploy/reprise.sh /root/grimoire-YYYYMMDD-HHMMSS.tar.gz
```

The script checks the archive (readable, database and configuration present), runs `install.sh` with the archive's domain and e-mail, restores with `--with-env`, checks the health, the version, the database contents and HTTPS access, then writes a **dated report** (`/var/log/grimoire-reprise-YYYYMMDD-HHMMSS.txt`, readable by root only): the time of each step, the total compared with the 30-minute target, and what is left to do. It turns nothing back on that writes outside the server (continuous backup, copy to your computer, hardening): the report gives the commands. Options: `--domaine test-grimoire.example.com` for a **drill** on a test server (the archive's configuration is then not taken over as is: no e-mails, no rclone copy, no AI, no ping), `--email`, `--sans-systeme` (Docker already installed: no `install.sh`, the code is used where it is), `--rapport FOLDER`, `--yes`. An encrypted copy (§ 9.8) must first be decrypted on your computer: the script refuses it, the key never goes to the server.

Rehearsed under Docker (repository, `test/forge/lib/repetition-sauvegarde.mjs`), the recovery takes under a minute once Docker is installed; on a really new server, add the installation of the packages and of Docker and the image downloads (a few minutes, depending on the provider's network).

### 9.7 Continuous backup: going back to the minute (3.2)

The nightly backup can lose up to 24 hours of writes. The **continuous backup** reduces that to one minute: every minute, `deploy/continu.sh` collects the committed transactions from SQLite's journal (WAL) and stores them outside the data, in `CONTINU_DIR` (default `/var/backups/grimoire/continu`, root only). A chain starts with a consistent copy of the database, then one segment per minute with writes; a new chain starts every day and whenever SQLite restarts its journal. Chains older than `CONTINU_JOURS` days (3 by default) are removed. The site is never interrupted.

**It is off by default**: nothing runs until you turn it on, and an update never turns it on.

```bash
sudo /opt/grimoire/deploy/continu.sh --verifier     # on or off, last collection, period covered; changes nothing
sudo /opt/grimoire/deploy/continu.sh --appliquer    # turns it on: first copy, then one collection per minute (/etc/cron.d/grimoire-continu)
sudo /opt/grimoire/deploy/continu.sh --retirer      # turns it off; the journal already made is kept (--effacer: erases it too)
```

From your computer: `node scripts/serveur.mjs continu --verifier`, `--appliquer`, `--retirer` (the same, after `OUI`). The log is in `/var/log/grimoire-continu.log`.

**Restoring to the minute**: the database goes back to how it was at the last collection before the given minute (server time). The current uploaded files, secret and `.env` are kept; the current database is set aside as for any restore (§ 9.4), and the previous state comes back by itself if the application does not restart.

```bash
sudo /opt/grimoire/deploy/restore.sh --a "2026-12-09 14:32"            # asks for RESTAURER, then restores
sudo /opt/grimoire/deploy/restore.sh --a "2026-12-09 14:32" --check    # rebuilds and checks that database, without changing anything
```

During the restore, collection is paused; afterwards, a new chain starts.

**The journal travels with the daily copy**: `node scripts/serveur.mjs copie` (§ 9.2) also brings back, in batches, the journal files missing on your computer (`continu/` folder of the copies, fingerprint checked, kept 7 days). If the server is lost, you can rebuild on your computer the database of a given minute, then put it on the new server:

```bash
node scripts/continu.mjs restaurer --dossier ~/Backups/grimoire/continu --a "2026-12-09 14:32" --vers grimoire.db
# encrypted copies (§ 9.8): add --cle ~/.grimoire-cle-sauvegardes
```

`continu.sh --verifier` shows whether it is on, the time of the last collection, the period covered and the space used.

### 9.8 Encrypting the copies that reach your computer (3.2)

The archives contain `.env`, the secret and the password hashes. To have the copies stored on your computer (daily copy, continuous journal, `sauvegarde`) encrypted, create a key, **once**, on your computer:

```bash
node scripts/serveur.mjs cle --creer          # writes ~/.grimoire-cle-sauvegardes (600) and shows its fingerprint, never the key
```

then add to your configuration (§ 10.6): `"chiffrement": "~/.grimoire-cle-sauvegardes"`. The next copies arrive as `….tar.gz.chiffre` (AES-256-GCM, with the key's fingerprint in the header: another key or a modified file are refused). The key stays on your computer: it is never sent to the server nor written into an archive. **Keep a copy of it elsewhere** (password manager, USB stick): without it, the encrypted copies cannot be read. An existing key is never replaced. The monthly restore test (§ 9.5) decrypts into a temporary folder, erased afterwards.

To send an encrypted copy to a server (restore, recovery), decrypt it first:

```bash
node scripts/chiffre.mjs dechiffrer ~/Backups/grimoire/grimoire-YYYYMMDD-HHMMSS.tar.gz.chiffre    # --cle F, --vers F
```

### 9.9 Targeted restore from the app (3.2)
<!-- aide: restauration-ciblee -->

To get back **one thing** without rolling everything back (and without losing what others wrote since): **Settings → Administration → Backups → Targeted restore** (administrator or "backups" co-admin). Pick a backup made from the app, then a campaign, then:

- **a deleted entry** (or one moved to the trash since): it comes back as it was, with its comments;
- **a character sheet** as it was in the backup, or **at a moment of its journal** ("At a date…" button);
- **the whole campaign**: it comes back **as a new campaign**, next to the current one; nothing existing is replaced.

A **preview** first shows what will change; on confirmation, **an automatic backup is made just before**, then only the chosen item is written, and the action goes to the log. Backups themselves are never modified. To put the **whole** server back to a date, it is still `restore.sh` (§ 9.4).

---

## 10. Updates
<!-- aide: mises-a-jour -->

### 10.1 Updating from 1.3.x to 2.0 (step by step)

Version 2.0 goes in like any other update, with `update.sh`. It keeps **all** your data: on first start-up the application adds three migrations (`005_admin_display`, `006_xp_awards`, `007_index_perf`) that only **create tables and indexes**; no existing data is changed or deleted. 1.3 character sheets open as they are (only the attacks change: an Unarmed Strike line is added, and the Monk's Martial Arts now apply; see the [changelog](CHANGELOG.md), in French). No setting is required.

Allow about half an hour, including 3 to 5 minutes of building while the site stays online, then 5 to 10 seconds of downtime. Pick a time when no game is running and let the table know.

You need the **`grimoire-v2.0.0.tar.gz`** archive from the release folder `plateforme/v2.0/` (in your project folder, on your computer). That is the format `update.sh --archive` takes; the `.zip` in the same folder is for reading the code.

**1. Check the current state** (on the server):

```bash
curl -s https://grimoire.example.com/api/health          # {"ok":true,"version":"1.3.3"}
sudo /opt/grimoire/deploy/admin.sh doctor --lang en       # no ✗ before you start
df -h /                                                   # at least 2 GB free for the build
```

**2. Back up, and check the backup.** `update.sh` takes one itself, but a checked backup made just before, and copied to your computer, is the best insurance:

```bash
sudo /opt/grimoire/deploy/backup.sh --manual
sudo /opt/grimoire/deploy/restore.sh --check --latest    # "Test de restauration réussi" (restore test passed): nothing is changed
sudo ls -lh /var/backups/grimoire/manuelle                # note the name of the latest archive
```

Then, **on your computer**, download it (signed in as root; for another user, see § 9.2):

```bash
scp 'root@203.0.113.10:/var/backups/grimoire/manuelle/grimoire-*.tar.gz' .
```

**3. Upload the 2.0 archive to the server** (on your computer, in the folder that holds it):

```bash
scp grimoire-v2.0.0.tar.gz root@203.0.113.10:~/        # or debian@…
```

On the server, check that it is complete (the command prints the file's path, with no error):

```bash
tar -tzf ~/grimoire-v2.0.0.tar.gz grimoire-v2.0.0/package.json
```

**4. Run the update**:

```bash
sudo /opt/grimoire/deploy/update.sh --archive ~/grimoire-v2.0.0.tar.gz
```

The script asks no questions. In order, it prints (in French):

1. `Sauvegarde avant mise à jour…` (backup before the update): one more archive in `/var/backups/grimoire/manuelle` (everything stops if it fails);
2. `Déballage de …` then `Code mis à jour depuis l'archive.` (code updated from the archive): the code in `/opt/grimoire` is replaced; **`deploy/.env` and `deploy/data` are never touched**;
3. `Construction de la nouvelle image (le site reste en ligne)…` (building the new image, the site stays online; 3 to 5 minutes);
4. `Redémarrage…` (restarting): 2.0 starts and applies migrations 005, 006 and 007;
5. `Contrôle de santé…` (health check, 3 minutes at most), then `Grimoire de la Guilde 2.0.0 en service.` and `Accessible en HTTPS : https://grimoire.example.com`;
6. `Sauvegarde d'avant mise à jour : /var/backups/grimoire/manuelle/grimoire-YYYYMMDD-HHMMSS.tar.gz` (pre-update backup): **write this path down**, you need it to roll back;
7. the health check report.

If the health check fails, the script **puts the previous image (1.3.3) back on its own**, and prints the application's last messages and the restore command: see "Rolling back" below.

**5. Verify**:

```bash
curl -s https://grimoire.example.com/api/health          # {"ok":true,"version":"2.0.0"}
sudo /opt/grimoire/deploy/admin.sh doctor --lang en
cd /opt/grimoire/deploy && sudo docker compose ps        # app "(healthy)", caddy "Up"
```

In the report, look for `✓ Grimoire 2.0.0`, `✓ Schema up to date (migrations: 7)` and no `✗`. Then, in the app:

- sign in: the **"Tour of the interface"** opens once (three screens);
- open a sheet you know (same HP, AC and initiative as before) and the Bag;
- **Settings → Administration**: the **Accounts** list and the **Administration log** are there; **Backups** → **Back up now** makes a first archive from the app; **Server health** → **Check** gives the same report as `admin.sh doctor`;
- the Claude connector does not need to be reconnected: the new tools show up in new conversations.

**6. Tell the table.** Send the [player guide](PLAYER_GUIDE.en.md) and the [GM guide](GM_GUIDE.en.md) to the GMs of your campaigns; both are also in the app (**More → Help**; the **GM guide** button only shows for the GM). Two settings to make once:

- the GM: **Settings → Campaign → Game settings**: **Character advancement** (Experience Points or Milestones) and **Monster stats for players**;
- each player who rolls real dice: **Tonight → Dice → My dice: My real dice**.

A sheet without XP now counts as the threshold of its level (2,700 XP at level 4): nothing to fix by hand.

**7. New optional settings** (`deploy/.env`). Nothing is required; the defaults suit a gaming table. The three `LOGIN_*` settings are listed, commented out, in the 2.0 `deploy/.env.example`; your `deploy/.env`, which the update keeps as it is, does not have them: add by hand the line you want to change.

| Variable | Default | Purpose |
| --- | --- | --- |
| `LOGIN_RATE_LIMIT` | 10 | **changed in 2.0**: now counts only **failed** sign-ins per minute and per IP address (a whole table behind the same router can sign in at once) |
| `LOGIN_ACCOUNT_LIMIT` | 30 | new: failed sign-ins on one account within 15 minutes, from any address, beyond which **unknown** devices are slowed down (the account is never locked) |
| `LOGIN_ACCOUNT_SPACING` | 30 | new: seconds between two attempts from an unknown device once that cap is reached; a device that has already signed in to the account is not slowed down |
| `KEEP_APP_BACKUPS` | 5 | new: how many backups made from the app are kept in `data/backups/` (1 to 50); no effect on `backup.sh` backups |

```bash
sudo nano /opt/grimoire/deploy/.env        # for example LOGIN_ACCOUNT_LIMIT=20
cd /opt/grimoire/deploy && sudo docker compose up -d
```

**Rolling back.** What the scripts actually allow:

- **During the update**, if 2.0 does not respond: `update.sh` puts the 1.3.3 image back **on its own**. Migrations already applied stay in the database; they only added tables, and 1.3.3 starts normally on it (tested). If any data looks damaged, run the `restore.sh` command the script prints. Then pass its messages on to the developer.
- **After a successful update**, if 2.0 causes trouble in use: first put the 1.3.3 **code** back, then the **data** from before the update, in that order.

  1. Build the 1.3.3 archive from the `.zip` in the `plateforme/v1.3/` release folder (uploaded to the server with `scp`), then put that code back:

     ```bash
     sudo apt-get install -y unzip
     cd ~ && unzip grimoire-v1.3.3-source.zip && tar -czf grimoire-v1.3.3.tar.gz grimoire-v1.3.3
     sudo /opt/grimoire/deploy/update.sh --archive ~/grimoire-v1.3.3.tar.gz
     ```

     The script first backs up the 2.0 state (keep that archive), builds 1.3.3 and checks that it responds.

  2. Restore the backup taken **before** the update to 2.0 (the path printed in step 4, or the one from step 2), then type `RESTAURER` (French for "restore"):

     ```bash
     sudo /opt/grimoire/deploy/restore.sh /var/backups/grimoire/manuelle/grimoire-YYYYMMDD-HHMMSS.tar.gz
     ```

     Everything written since the update is lost (the replaced data is set aside in `/var/backups/grimoire/avant-restauration-…`): tell the table.

  3. Check: `curl -s https://grimoire.example.com/api/health` returns `"version":"1.3.3"`, and run `admin.sh doctor`.

  To move to 2.0 again later: `sudo /opt/grimoire/deploy/update.sh --archive ~/grimoire-v2.0.0.tar.gz`.

If you installed from a git repository (§ 3.4 A), `sudo /opt/grimoire/deploy/update.sh` (without `--archive`) fetches 2.0 with `git pull`; rolling the code back then works as in § 10.4.

### 10.2 Updating the Grimoire (general case)

```bash
sudo /opt/grimoire/deploy/update.sh
```

The script runs these steps in order:

1. makes a **full backup** (and aborts if the backup fails);
2. fetches the new code (`git pull`);
3. builds the new image **while the current version keeps serving**;
4. **since 2.13: zero-downtime switch** (§ 10.8): the new version starts next to the old one, the site moves to it as soon as it responds, and the old one stays ready for an instant return for 10 minutes. If the switch is not possible or fails at any step, the script goes back to the situation before and falls back to the usual method: it restarts the application (about 5 to 10 seconds of downtime; the shutdown is clean, clients reconnect automatically and changes made offline are replayed);
5. checks the application's health for up to 3 minutes; **if the check fails, it automatically rolls back to the previous image** and prints the error messages, along with the command to restore the step 1 backup in case any data looks damaged.

Finally, it prints the path of the pre-update backup and runs the health check (`admin.sh doctor`, which reports in French).

If you installed from an archive (§ 3.4 B), upload a new archive. For a stable release, use the `.tar.gz` from its release folder (`grimoire-vX.Y.Z.tar.gz`); otherwise build one from the repository:

```bash
# on your computer
git archive --format=tar.gz --prefix=grimoire/ -o grimoire-new.tar.gz HEAD
scp grimoire-new.tar.gz root@203.0.113.10:~/
# on the server
sudo /opt/grimoire/deploy/update.sh --archive ~/grimoire-new.tar.gz
```

An update never overwrites your `deploy/.env` or your data. A new version may bring optional settings (email, audio file size, AI cap…): they have a default value and nothing needs doing, but compare your `deploy/.env` with `deploy/.env.example` now and then (the changelog and § 16 describe them) to pick the ones you want, then run `cd /opt/grimoire/deploy && sudo docker compose up -d` to apply them.

**For players.** The app installed on phones and computers keeps a copy of itself (offline). After a server update it downloads the new version and shows "A new version of the Grimoire is ready": tap **Reload** (or close and reopen the app). Since 2.0.1 this message comes back each time the app opens while the new version is waiting, and the app reloads itself, once, if it receives the texts of another version (which showed raw labels such as "fd.tab.dashboard" right after moving to 2.0.0).

**When to update.** Not on a game day, nor the evening before: a table that finds a changed screen just as it sits down to play loses time, and a problem is hard to fix mid-game. Try a big release next to the real one first (§ 10.7). A security fix, though, does not wait.

**Run `update.sh` once a month, even if there is no new release**: it rebuilds the image with the latest Node.js and Debian security fixes, and updates Caddy.

### 10.3 Private repository: updates via git with a deploy key

If your repository is private on GitHub, give the server read-only access to it:

```bash
sudo install -d -m 700 -o grimoire -g grimoire /home/grimoire/.ssh
sudo -u grimoire ssh-keygen -t ed25519 -N '' -f /home/grimoire/.ssh/id_ed25519 -C "grimoire@server"
sudo cat /home/grimoire/.ssh/id_ed25519.pub
```

Add this key on GitHub: repository → *Settings* → *Deploy keys* → *Add deploy key* (leave *Allow write access* unchecked). Then:

```bash
sudo -u grimoire sh -c 'ssh-keyscan github.com >> ~/.ssh/known_hosts'
sudo -u grimoire git -C /opt/grimoire remote set-url origin git@github.com:ACCOUNT/REPO.git
sudo -u grimoire git -C /opt/grimoire pull --ff-only
```

(If you installed from an archive, `/opt/grimoire` is not a git repository: keep using `update.sh --archive`.)

### 10.4 Roll back to a specific version

```bash
sudo -u grimoire git -C /opt/grimoire log --oneline | head -n 20    # find the version
sudo -u grimoire git -C /opt/grimoire checkout COMMIT
cd /opt/grimoire/deploy && sudo docker compose up -d --build app
```

To return to the latest version later, run `sudo -u grimoire git -C /opt/grimoire checkout main`, then `update.sh`. If the newer version had changed the database, also restore the backup taken before the update (§ 9.4). If you installed from an archive: run `update.sh --archive` with the `.tar.gz` of the version you want, then `restore.sh` if needed (full example in § 10.1, "Rolling back").

### 10.5 The operating system

Debian/Ubuntu security updates are installed automatically every day (`unattended-upgrades`), with a reboot at 4:30 a.m. only when one is required (unless you installed with `--no-auto-reboot`); Docker then restarts the Grimoire automatically. Once a month, also install the remaining updates and clean up a little:

```bash
sudo apt-get update && sudo apt-get full-upgrade -y
sudo docker system prune -f                 # unused images and containers
sudo docker builder prune -f --filter until=720h
```

To check whether a reboot is pending: `ls /var/run/reboot-required` (if the file exists, run `sudo reboot` at a quiet time).

### 10.6 Deploying from your computer (`scripts/serveur.mjs`)

Instead of uploading the archive and then logging in to the server, you can run the whole update from your computer, in the repository folder. You need Node.js 22 or later and the OpenSSH client (included with Windows 10 and 11, macOS and Linux); nothing else to install.

The script runs these steps and stops at the first error:

1. **checks, without changing anything**: the archive (complete, really the Grimoire, which version), the server (version in service, free space, no other update running) and, if configured, OVHcloud;
2. **a snapshot of the VPS** at OVHcloud (optional): a copy of the whole server, to restore as a last resort;
3. **the archive upload**, with its SHA-256 fingerprint checked on arrival;
4. **`update.sh --archive`, started as a detached job** on the server: its log is shown live, and losing your connection does not interrupt it (`suivre`, "follow", picks the display up again);
5. **a check** of `https://grimoire.example.com/api/health`, which must report the new version;
6. **a copy on your computer** of the backup `update.sh` made just before the update (even if the update failed, since that is when it matters), then a summary with the rollback commands.

Nothing is changed until you type `OUI` ("yes") or pass `--oui`. No secret is ever displayed. Like the server scripts, `serveur.mjs` prints its messages in French.

**On the server side**, you need an account that logs in with an SSH key and can use `sudo` without a password (or `root`). Log in once by hand (`ssh -i ~/.ssh/my_key user@203.0.113.10`) to accept the server's key: the script refuses an unknown server.

**Configuration** is done once, in `~/.grimoire-deploy.json` (on Windows: `%USERPROFILE%\.grimoire-deploy.json`). The keys are French: `hote` (host), `utilisateur` (user), `cle` (key), `domaine` (domain), `sauvegardes` (backups folder):

```json
{
  "hote": "203.0.113.10",
  "utilisateur": "deploy",
  "cle": "~/.ssh/grimoire_deploy",
  "domaine": "grimoire.example.com",
  "sauvegardes": "~/Backups/grimoire",
  "ovh": { "vps": "vps-1a2b3c4d.vps.ovh.net", "conf": "~/.ovh.conf" }
}
```

Optional keys: `port` (22), `racine` (install folder, `/opt/grimoire`), `ssh` (path of the client), `sauvegardes` (without it, no copy on your computer), `garder` (tidy-up of the daily copies, § 9.2), `chiffrement` (3.2: file of the key that encrypts the copies, § 9.8) and `ovh` (without it, no snapshot). The `~/.ovh.conf` file uses the format of the official python-ovh library: `endpoint=ovh-eu` under `[default]`, then `application_key`, `application_secret` and `consumer_key` under `[ovh-eu]`. Create the token at <https://eu.api.ovh.com/createToken/> with at least `GET /auth/currentCredential`, `GET /vps/*`, `POST /vps/*/createSnapshot` and `DELETE /vps/*/snapshot`. The VPS "Snapshot" option must be subscribed.

**Commands** (`npm run serveur -- …` works too):

```bash
node scripts/serveur.mjs etat                                       # status of the server, backups and OVH; changes nothing
node scripts/serveur.mjs deployer path/grimoire-vX.Y.Z.tar.gz --essai     # dry run: checks everything and shows the plan
node scripts/serveur.mjs deployer path/grimoire-vX.Y.Z.tar.gz             # asks for OUI, then deploys
node scripts/serveur.mjs suivre                                     # after a dropped connection: the rest of the log
node scripts/serveur.mjs retour                                     # 2.13: during the return window, go back to the previous version (§ 10.8)
node scripts/serveur.mjs sauvegarde                                 # copies the server's latest backup here
node scripts/serveur.mjs sauvegarde --nouvelle                      # makes a new one first, then copies it
node scripts/serveur.mjs copie                                      # daily copy: copy, tidy-up, restore test (§ 9.2)
node scripts/serveur.mjs copie --installer                          # schedules it every day (Windows task; elsewhere, a cron line)
node scripts/serveur.mjs deposer path/grimoire-vX.Y.Z.tar.gz        # 3.2: drops off the archive; the app shows its notes and the command
node scripts/serveur.mjs continu --verifier                         # 3.2: continuous backup (§ 9.7); --appliquer / --retirer
node scripts/serveur.mjs cle --creer                                # 3.2: key that encrypts the copies on your computer (§ 9.8)
node scripts/serveur.mjs durcir --verifier                          # 3.2: server hardening (§ 12); --appliquer / --retirer
```

**Update seen from the app (3.2).** `deposer` ("drop off") sends the archive (fingerprint checked) and stores it in the server's data, without running anything. **Settings → Administration → Update** then shows the archive dropped off, its version (newer or older than the one in service), its release notes, and **the exact command** to run on the server (`sudo /opt/grimoire/deploy/update.sh --archive …`), with a button to copy it. During the update, the page follows the steps (backup, build, switch-over, health check, return window) and shows the return command (`update.sh --retour`) while the window is open; a failure is reported with the name of the log. The app never runs anything on the server: it does not have the rights. The first update from 3.1 is made by 3.1's `update.sh`, which does not feed the page yet: the page follows updates from the next one. The archives dropped off are kept in `deploy/data/maj/` (the 3 most recent).

`deployer` options: `--oui` (no question; required outside a terminal), `--sans-instantane` (no snapshot), `--remplacer-instantane` (replace the snapshot) and `--version-anterieure` (allow an older version). OVHcloud keeps **only one** snapshot per VPS: if one already exists, the script stops before changing anything, and deletes it only with `--remplacer-instantane` (this cannot be undone). An archive older than the version in service is refused without `--version-anterieure`, because going back to older code does not put the data back as it was (see `restore.sh`, § 9.4).

**Rolling back.** `update.sh` puts the previous image back by itself if the new version does not respond. After a successful update, the summary lists the options, in the order to try them: during the return window of a zero-downtime update (2.13, § 10.8), `node scripts/serveur.mjs retour` ("return"), instant and without a restart; deploy the previous archive again with `--version-anterieure`; restore the pre-update backup with `restore.sh`, which erases whatever was written since; as a last resort, restore the snapshot in the OVHcloud control panel (**VPS** → **Snapshot** → **Restore**), which puts the whole server back to the time of the snapshot.

On the server, the uploaded archive stays in `~/grimoire-maj/` (handy to come back to that version) and each update's log in `/var/log/grimoire-maj-YYYYMMDD-HHMMSS.log`. The backups copied to your computer contain `.env` and the players' accounts: keep that folder private.

### 10.7 Try a version before deploying it

Since 2.7, `scripts/serveur.mjs essai` ("trial") runs a new version **next to** the real Grimoire, on a **copy** of the data, at its own address: you try it with your real accounts, campaigns and sheets, then you deploy (§ 10.6) or throw the trial away. Players see nothing: the real Grimoire keeps running.

```bash
node scripts/serveur.mjs essai path/grimoire-vX.Y.Z.tar.gz --dry-run   # dry run: the plan and the script, without connecting
node scripts/serveur.mjs essai path/grimoire-vX.Y.Z.tar.gz             # asks for OUI, then prepares the trial (about 5 min)
node scripts/serveur.mjs essai --etat                                   # trial status; changes nothing
node scripts/serveur.mjs essai --effacer                                # stops the trial and erases its copy of the data
```

**What the trial does.** On the same server (nothing to rent), the script:

1. copies the server's latest backup (or, with `--nouvelle`, makes a fresh one first with `backup.sh`) into `/var/lib/grimoire-essai/data`. The live database is never opened, and neither the push notification keys (`vapid.json`) nor `.env` are copied;
2. builds the `grimoire-app:essai` image (3 to 5 minutes; the real Grimoire stays online);
3. starts it in a separate Docker project, `grimoire-essai` (container `grimoire-essai`), with the settings of `deploy/.env` (read only) and the **`GRIMOIRE_ESSAI=1`** variable;
4. makes it reachable at `https://essai.grimoire.example.com` through the running Caddy, reloaded without downtime.

**Nothing leaves a trial.** With `GRIMOIRE_ESSAI=1`, the application sends no push notification, no Slack message and no email. It runs neither expedition reminders nor administrator alerts, and does not use the server's or a campaign's Anthropic key (in-app Claude only works with the personal key of whoever uses it). A "Trial environment" banner shows at the top of every screen, with the date of the copy, and the browser tab is called "Trial · …". An archive older than 2.7 cannot cut its outputs: the script refuses it.

**What is not touched**: the real Grimoire's database, container and `deploy/.env`, its backups and the OVHcloud snapshot. The only action on production is reloading Caddy (`caddy reload`, no downtime; if the configuration were refused, Caddy keeps the old one). Whatever is done in the trial is never carried over to the real Grimoire.

**The trial's address.** Add once, at your registrar, a DNS record `essai.grimoire.example.com` pointing to the server: a `CNAME` to `grimoire.example.com`, or the same `A`/`AAAA` records (free). Caddy gets the HTTPS certificate by itself. Choose another address with `--adresse trial-grimoire.example.com`. Why a subdomain rather than another port? Browsers do not separate cookies by port: on `grimoire.example.com:8443`, the trial's session would replace the real Grimoire's. And there is no extra port to open in the firewall.

**Without a public address (SSH tunnel).** The trial also listens on the server's `127.0.0.1:3100`, invisible from the Internet. Use this while the DNS is not ready, and to try **2.7 itself**: the running Caddy only serves trial addresses from 2.7 on (line `import /etc/caddy/essai.d/*.caddy` of the `Caddyfile`). The script's summary gives the command:

```bash
ssh -i ~/.ssh/grimoire_deploy -p 22 -N -L 3100:127.0.0.1:3100 deploy@203.0.113.10
# then, in your computer's browser: http://localhost:3100
```

**Good to know.**

- You sign in to the trial with your usual credentials (it is a copy of the accounts); the real Grimoire's session is not shared.
- One trial at a time: starting another one replaces the previous one, copy of the data included. After a server reboot, the trial stays stopped (run `essai` again).
- The trial takes about 1 GB of disk (image and copy): the script asks for 3 GB free. Erase it when you are done (`essai --effacer`); `etat` and `deployer` remind you as long as it exists.
- Installation without Docker (§ 14): no trial environment.

**Trial on a pseudonymised copy (3.2).** With `--pseudonymiser` ("pseudonymise"), the copy is transformed **before anything starts** by `scripts/pseudonymiser.mjs` (run in the trial image, without network): usernames, display names and addresses of the accounts replaced by pseudonyms (`joueur-…`, made-up first name, `…@essai.invalid`), players' names replaced wherever they appear (shared texts, logs), private texts (private notes and their versions, whispered messages, safety limits and feedback, gift and roll-request notes) replaced by a dummy text of the same shape, sessions, tokens, keys, codes and subscriptions erased, search indexes rebuilt, file rewritten without free pages. The production secret is not copied (the trial creates its own). You can thus test on real volumes without exposing the players. It is **deterministic** (same pseudonyms from one trial to the next, thanks to a key kept on the server in `/var/lib/grimoire-pseudonymes/cle`, root only, never copied) and **irreversible** (no mapping table). Nobody can log in with their password: the summary gives the pseudonymous usernames of the administrators, and `sudo docker exec grimoire-essai node scripts/admin.mjs reset-link joueur-xxxxxxxx` creates a login link. Uploaded files kept to oneself (a photo in a private note, a personal document) are removed from the copy and their name replaced; shared files (images, maps) and those a shared page still shows (players' image of a map under fog) are copied as they are. If the pseudonymisation fails, the copy is erased and the trial is not started.

```bash
node scripts/serveur.mjs essai path/grimoire-vX.Y.Z.tar.gz --pseudonymiser
```

**Every night (optional, off by default).** Once a pseudonymised trial is in place, `deploy/essai-nuit.sh` ("nightly trial") can replace its data every night at 4:45 with a pseudonymised copy of the latest backup (same code, same image). The copy is pseudonymised separately, before the trial's data is replaced: if it fails, the trial keeps its previous data. An update never turns it on, and `essai --effacer` turns it off.

```bash
sudo /opt/grimoire/deploy/essai-nuit.sh --verifier     # on or off, last run; changes nothing
sudo /opt/grimoire/deploy/essai-nuit.sh --appliquer    # turns it on (/etc/cron.d/grimoire-essai-nuit)
sudo /opt/grimoire/deploy/essai-nuit.sh --passage      # one refresh right now
sudo /opt/grimoire/deploy/essai-nuit.sh --retirer      # turns it off (the trial stays)
```

Log: `/var/log/grimoire-essai-nuit.log`.
- On the server: each trial's log is in `/var/log/grimoire-essai-YYYYMMDD-HHMMSS.log`; its files are in `/var/lib/grimoire-essai/` (`docker-compose.yml`, `essai.env`, `code/`, `data/`, `caddy/`).

### 10.8 Zero-downtime updates (2.13): switch, return window, fallback

Since 2.13, `update.sh` updates **without taking the site down** (Docker installation). Once the new image is built:

1. the new version starts **next to the old one**, in a second container (`relais`, "relay": same database, same settings); the old one keeps serving;
2. when the new one responds (health check) and Caddy can reach it over the internal network, **Caddy switches to it** (reload without downtime); the script checks Caddy's active configuration and, if HTTPS access was answering before, that it now serves the new version;
3. the old version **steps back**: it closes its real-time streams (browsers reconnect to the new one straight away) and pauses its background jobs (reminders, emails, alerts: never sent twice), but it keeps running;
4. during the **return window** (`UPDATE_RETURN_MINUTES`, 10 minutes by default), `sudo /opt/grimoire/deploy/update.sh --retour` (or `node scripts/serveur.mjs retour` from your computer) **goes back at once** to the old version, without a restart;
5. at the end of the window, on its own, the new version takes its usual place (the `app` service, recreated while the relay serves), Caddy goes back to it and the relay stops. `sudo /opt/grimoire/deploy/update.sh --terminer` ("finish") does it right away; `--etat` ("state") shows where the switch stands.

**Automatic fallback.** If the switch is not possible (installation without Docker, Caddy or `docker-compose.yml` from an older version, less than 300 MB of free memory to run two versions, `UPDATE_MODE=classique`, the `--classique` option) or if a step fails (the new version does not respond, Caddy refuses the configuration, cannot reach the relay, does not serve the new version), the script **goes back to the situation before** (Caddy on the old version, relay stopped) and then applies the usual method: restart (5 to 10 seconds of downtime), health check, automatic rollback to the previous image. The site is never left without a version that responds.

**Good to know.**
- During the switch, both versions share the SQLite database. The new one applies its migrations when it starts (they only add things): a return keeps what the new version wrote, as with a classic rollback (`restore.sh` if needed, with the backup that was printed).
- Open browsers keep the old client until the "A new version of the Grimoire is ready" message (§ 10.2, "For players"), as before.
- If the Caddyfile or the Caddy image changed, Caddy restarts once, at the end of the window (one or two seconds).
- If the server reboots during the window, the old version comes back on its own and serves the site; the next update (or `update.sh --terminer`) finishes the switch, still without downtime.
- A restore (`restore.sh`) during the window interrupts the switch first. During the window, `admin.sh` talks to the version in service.
- Log of the automatic finish: `/var/lib/grimoire-bascule/journal.log`; state: `/var/lib/grimoire-bascule/etat`.
- (3.0.1) The script checks each step in Caddy's active configuration, read through its admin API (`127.0.0.1:2019` inside Caddy's container). If it cannot be read, the switch is not tried: usual restart. If an update stopped during the switch while Caddy still serves the old version, the next one (or `--terminer`) stops the relay and keeps the old version, then switches again. `node scripts/serveur.mjs etat` shows what Caddy really serves.
- (3.0.1) `update.sh --archive` first installs the new version's update scripts (`update.sh`, `lib.sh`), then starts again with them: a fix to those scripts works from its own installation.

**First update from 2.12 (or earlier).** It is run by the `update.sh` **already installed** on the server, the one from your current version: that is the one running when you start the update (the new file only takes effect the next time). So it goes **exactly as before**: backup, build, application restart (5 to 10 seconds of downtime), health check and automatic rollback to the previous image on failure; since `docker-compose.yml` changes (second `relais` container, never started by `docker compose up`), Caddy is restarted too, for one or two seconds. Nothing else to do. **From the following update on**, the 2.13 `update.sh` does the zero-downtime switch. The plan shown by `node scripts/serveur.mjs deployer` says which of the two methods will be used.

### 10.9 Several instances on one server (3.2)

**A single instance remains the normal mode**: one server, one Grimoire, as many GMs and campaigns as you like. If another group wants **its own Grimoire** (its own accounts, its own administrator, its own data), `deploy/instance.sh` installs an **isolated instance** on the same server: its own domain, database, files, secret, backups and container. The main installation's Caddy serves them all, each with its own HTTPS certificate. Nothing happens without a command: an update (`update.sh`) never creates, starts or updates an instance.

```bash
sudo /opt/grimoire/deploy/instance.sh --verifier                                    # instances, status, version; changes nothing
sudo /opt/grimoire/deploy/instance.sh --appliquer jeudi --domaine jeudi.example.org  # creates (empty data) and starts the instance
sudo docker exec -it grimoire-i-jeudi node scripts/admin.mjs create-admin <username>      # its first administrator
sudo /opt/grimoire/deploy/instance.sh --mettre-a-jour                               # after update.sh: the instances, one by one
sudo /opt/grimoire/deploy/instance.sh --retirer jeudi                               # stops the instance; its data is kept
```

- **Before**: a DNS record (A/AAAA) of the new domain pointing to this server, and the main installation running, 2.7 or later (its Caddy imports the extra sites folder).
- **What is separate**: everything lives in `/var/lib/grimoire-instances/<name>/`: `instance.env` (its settings; nothing is taken from the main installation's `deploy/.env`: no server Claude key, no push keys, no email; add the variables you want, same names as `deploy/.env.example`, then run `--appliquer <name>` again), `docker-compose.yml`, `data/` (database, files, secret) and `data/backups/` (its backups). Compose project, container and image are named `grimoire-i-<name>` / `grimoire-app:i-<name>`; its site is `/var/lib/grimoire-essai/caddy/instance-<name>.caddy`.
- **Backups**: `--appliquer` sets up a daily backup of each instance (3:50, `/etc/cron.d/grimoire-instances`, removed with the last instance); the 14 most recent are kept in its `data/backups/`. `--sauvegarder [name]` makes one right away. The copy to your computer (`serveur.mjs copie`) only covers the main installation: fetch an instance's `data/backups/` folder with `scp` if needed. To restore an instance: `--retirer`, replace `data/grimoire.db` in the kept folder with the copy you want, rename the folder back to `<name>`, then `--appliquer <name>`.
- **Updates in series**: `update.sh` updates the main installation (and builds the `grimoire-app:latest` image); `--mettre-a-jour` then moves each instance to that image, **one at a time**: backup, restart (a few seconds of downtime for that instance), health check. On the first failure, that instance goes back to its previous image and **the update stops**: the following ones are not touched (the command lists them). `--verifier` tells for each one whether it is up to date (`a_jour=1`).
- **Resources**: each instance is one more Node.js process (count 100 to 200 MB of memory each).
- Rehearsed under Docker (repository, `test/forge/lib/repetition-instances.mjs`): two instances created in 3 seconds each behind the shared Caddy, separate accounts, then only one of the two updated (3 seconds, backup included), the other one kept on its version.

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

Administrators can run the same health check in the app: **Settings → Administration → Server health → Check**.

Docker logs are capped at 5 files of 10 MB per service, so they will not fill up the disk.

**Alerts in the app** (2.2.1, nothing to install): the Grimoire reruns the health check every hour. If a backup is missing or late, the disk is filling up, the database, schema or web client has a problem, or errors show up, every administrator gets a notification in the bell (plus push on devices where they allowed it), a daily reminder while it lasts, then “Resolved”. **Settings → Administration → Automatic alerts** shows ongoing problems and offers “Check now” and “Send me a test alert” (handy to check push on your phone). The settings `ALERTS=0` (turn off the automatic checks) and `ALERTS_EVERY_MIN` (minutes between two checks, 60 by default) go in `deploy/.env`. Nothing leaves the server.

**Error log**: **Settings → Administration → Error log** groups the server's internal errors and those members' browsers run into (how many times, where, when, with which version). “Copy report” gives you text to paste to Claude or whoever maintains the app; “Mark as seen” calms the alert. No game data goes in (no note text, no identifiers in addresses), and errors are kept for 30 days.

**Scheduled tasks and database upkeep** (2.13, nothing to do): closing polls on time, emails and their retries, reminders, alerts and housekeeping are tasks kept in the database. A restart or an update loses none of them; a task that fell due while the server was down runs once on restart; a single process runs them, even during an update. A task that fails several times in a row shows up in the error log (place `tâche:<name>`). Every night, the Grimoire checks the database's integrity (2 am, server time), refreshes its statistics (4 am) and, once a week (5 am), compacts it if it has lost enough space. The health check shows the last integrity check (alert if it failed or has not run for 48 h), late tasks (alert past 15 minutes) and slow queries since start-up (over `SLOW_QUERY_MS` milliseconds, 50 by default; they are also written to the app log, at most once an hour).

**Get alerted outside the app** (optional, free): useful if the whole server goes down, since the app can then send nothing.

- **healthchecks.io** (free plan: 20 checks): create a check with a period of 1 day and a grace time of 2 hours, and copy its ping URL (`https://hc-ping.com/…`) into `HEALTHCHECK_PING_URL` in `deploy/.env`. `backup.sh` reports the start, success or failure of every backup, and you get an email if a backup fails or does not run.
- **Uptime Kuma** (open source; install it **on a different machine** from the server it monitors, such as a Raspberry Pi) or any HTTP monitoring service: monitor `https://grimoire.example.com/api/health` (expected response: `"ok":true`) and the certificate's expiry date.

---

## 12. Security

What `install.sh` sets up, and what is left to you:

| Measure | After installation | How to check |
| --- | --- | --- |
| Key-only SSH login, root included | enabled if you answered yes (`/etc/ssh/sshd_config.d/01-grimoire.conf`) | `sudo sshd -T \| grep -E 'passwordauth\|permitroot'` |
| Firewall: only SSH (rate-limited), 80 and 443 open | enabled | `sudo ufw status verbose` |
| fail2ban: ban after 5 failed SSH attempts in 10 minutes | enabled | `sudo fail2ban-client status sshd` |
| Automatic security updates | enabled | `systemctl status unattended-upgrades` |
| Unprivileged application: non-root user, no Linux capabilities, port 3000 never published | enabled (`docker-compose.yml`) | `sudo docker compose ps` (only Caddy publishes 80/443) |
| HTTPS everywhere, HSTS, security headers (CSP…) | enabled (Caddy + application) | test at securityheaders.com |
| Secrets: `deploy/.env` readable by root only; `data/secret` and `data/vapid.json` mode 600, owned by the application's account, in a 750 folder; archives 600 in a 700 folder | enabled | `sudo ls -l /opt/grimoire/deploy/.env /opt/grimoire/deploy/data` |

**Check and complete (3.2): `durcir.sh`.** These settings can fade over time (package removed, firewall turned off by hand, image never rebuilt). `durcir.sh --verifier` ("check") checks them without changing anything: automatic security updates, firewall (SSH, 80 and 443 only), fail2ban for SSH, Grimoire image up to date (Node.js, Debian), pending reboot, SSH login by key. Its result also appears in the health report ("Host" item), and `node scripts/serveur.mjs durcir --verifier` adds the dependency audit (`npm audit`), done on your computer.

```bash
sudo /opt/grimoire/deploy/durcir.sh --verifier                   # read-only: item-by-item report
sudo /opt/grimoire/deploy/durcir.sh --appliquer                  # puts in place what is missing
sudo /opt/grimoire/deploy/durcir.sh --appliquer --image-hebdo    # and rebuilds the image every Sunday at 5:30
sudo /opt/grimoire/deploy/durcir.sh --retirer                    # undoes exactly what --appliquer did
```

**Nothing changes by itself**: an update never calls `durcir.sh`. The SSH configuration (`sshd_config`) is never modified; before the firewall is enabled, the SSH ports (those from `sshd -T` and the one of your connection) are allowed, and with no known SSH port the firewall is not touched: key access is never cut. What `--appliquer` changes is recorded in `/var/lib/grimoire-durcir/etat`, which `--retirer` reads back. The weekly rebuild runs `update.sh --reconstruire` (same code, image rebuilt with the latest Node.js and Debian fixes, zero-downtime switch-over, automatic return to the previous image if the health check fails); log: `/var/log/grimoire-image.log`. `sudo /opt/grimoire/deploy/update.sh --reconstruire` does it by hand.

Best practices:

- **Never publish the application's port** (no `ports:` under `app`): Docker bypasses ufw for published ports.
- Membership in the `docker` group is equivalent to root access: do not add anyone to it.
- Protect your private SSH key with a passphrase. If you switch computers, add the new key to `/root/.ssh/authorized_keys` (or to your user's `~/.ssh/authorized_keys`) before removing the old one.
- Use a long, unique password for your Grimoire administrator account, and turn on **two-step verification** (2.7: **Settings → Sign-in security**, authenticator app or passkey). **Settings → Administration → Two-step verification** can require it for administrators and GMs (or `admin.sh 2fa-obligation --admins yes --gms yes`). Passkeys only work when `BASE_URL` is the site's HTTPS address with its domain name (not an IP address): browsers tie them to that name. If you change domains, passkeys created earlier stop working (the authenticator app keeps working). Lost phone and no backup codes left: `admin.sh 2fa-reset USERNAME` (for your own account too).
- Send invitations privately; an unused invitation expires on its own (14 days by default).
- When a player leaves or a device is lost: **Settings → Administration → Accounts** (**Sign out everywhere**, **Block**), or on the command line `admin.sh revoke-sessions USERNAME` (signs the account out everywhere, Claude included) or `admin.sh disable USERNAME` (blocks the account). Blocking an account also invalidates the links, invitations and table screens it had created; if the person gives the right password, they are told their account is blocked.
- An archive downloaded from **Settings → Administration → Backups** holds all the data and the server secret: keep it encrypted. Every backup and every download is written to the administration log.
- Passwords: too many failures **slow down** unknown devices (a delay that doubles from the same address, then one attempt every 30 seconds on the account) without ever locking the real owner out of their usual devices (`LOGIN_RATE_LIMIT`, `LOGIN_ACCOUNT_LIMIT`, `LOGIN_ACCOUNT_SPACING`, § 10.1).
- Never put `deploy/.env`, a backup archive or `data/` in a git repository or on a public share. Encrypt off-server copies (§ 9.3).
- If you suspect the Anthropic key has leaked, revoke it in the Anthropic console and replace it.

---

## 13. Troubleshooting
<!-- aide: depannage -->

**Start here**: `cd /opt/grimoire/deploy && sudo docker compose ps && sudo docker compose logs --tail 50 app caddy`.

### No HTTPS certificate (certificate error, site unreachable)

1. Does the DNS point to the server? On the server, `getent ahosts grimoire.example.com` should return its address. If you created an `AAAA` record, IPv6 must actually work (`curl -6 https://grimoire.example.com` from a machine with IPv6); if it does not, delete the record, because the certificate authority tries IPv6 first.
2. Are ports 80 and 443 open? Check `sudo ufw status`, and the provider's firewall if there is one (Hetzner or OVHcloud console).
3. Read what Caddy says: `sudo docker compose logs caddy | grep -i -E 'error|challenge|certificate'`.
4. Make sure there is no CDN proxy in front (Cloudflare: gray cloud).
5. Do not keep restarting: Caddy retries on its own, and certificate authorities limit the number of failed attempts per hour.

### "502 Bad Gateway" or a Caddy error page

The application is not responding: `sudo docker compose logs --tail 100 app`. Common causes:

- **`EACCES: permission denied`** on `/data`: the data folder is not owned by the right user. To fix it:

  ```bash
  cd /opt/grimoire/deploy
  sudo chown -R "$(sudo grep -E '^APP_UID=' .env | cut -d= -f2):$(sudo grep -E '^APP_GID=' .env | cut -d= -f2)" data
  sudo docker compose up -d
  ```

- a full disk: `df -h /`, then `sudo docker system prune -f`;
- a malformed variable in `.env` (no spaces around the `=`, no quotes, no comment at the end of a line).

### Pages do not update in real time (SSE)

- With the supplied `Caddyfile`, the `/api/campaigns/…/events` stream is neither buffered (`flush_interval -1`) nor compressed. If you have edited the Caddyfile, check both of these.
- If another proxy sits in front (Cloudflare in proxy mode, nginx, a corporate proxy), it often buffers responses: switch the DNS record to "DNS only" or, in nginx, set `proxy_buffering off;`.
- In the browser, the developer tools (Network tab) should show an `events` request that stays open, with a `ping` every 25 seconds.

### The Claude connector does not work

Start with the troubleshooting table in [CONNECTOR_CLAUDE.en.md](CONNECTOR_CLAUDE.en.md#6-troubleshooting). Then, on the server:

1. `curl https://grimoire.example.com/.well-known/oauth-protected-resource` should return `"resource":"https://grimoire.example.com/mcp"`. If it shows any other address (`http://`, `localhost`, an old domain), fix `BASE_URL` in `deploy/.env`, then run `sudo docker compose up -d`.
2. `curl -i -X POST https://grimoire.example.com/mcp` should return `401` with a `www-authenticate` header.
3. **IP filtering**: Claude connects from Anthropic's servers. If you restrict access to the server (provider firewall, allowlist), allow Anthropic's outbound IP ranges, as published in its documentation: **`160.79.104.0/21`** and **`153.61.208.0/20`** (IPv4) as of December 2, 2026. If you do not filter by IP, there is nothing to do.
4. **Server clock**: tokens expire after one hour, and a clock that is off makes them invalid. `timedatectl` should show `System clock synchronized: yes`; if not, run `sudo timedatectl set-ntp true`.
5. The application log shows rejected requests: `sudo docker compose logs --since 10m app`.

### I cannot sign in to the site (forgotten password)

For a player: **Settings → Administration → Accounts**, their account, **Password reset link**; the link is shown only once and works once: send it privately. On the command line, the same thing, or set the password directly:

```bash
sudo /opt/grimoire/deploy/admin.sh reset-link USERNAME          # link to send (72 hours by default; --hours to change)
sudo /opt/grimoire/deploy/admin.sh reset-password USERNAME      # new password typed at the keyboard
```

Either way, the account is signed out everywhere (site and Claude). If email is set up (§ 8.2) and their address is verified, the player can also use **Forgot your password?** on the sign-in screen. Two-step verification stays on: if the person has also lost their phone and backup codes, use **Settings → Administration → Two-step verification → Reset**, or `sudo /opt/grimoire/deploy/admin.sh 2fa-reset USERNAME`.

### I cannot connect to the server over SSH

Use your provider's **rescue console** (VNC/KVM console in the Hetzner or OVHcloud web interface), log in, then fix `/root/.ssh/authorized_keys` or delete `/etc/ssh/sshd_config.d/01-grimoire.conf` and run `sudo systemctl reload ssh`. If fail2ban has banned you: `sudo fail2ban-client set sshd unbanip YOUR.IP.ADDRESS`.

### A backup fails

Check `sudo tail -n 30 /var/log/grimoire-backup.log`, then run `sudo /opt/grimoire/deploy/backup.sh --manual` by hand to see the full error message (disk space, application stopped, rclone misconfigured…).

From the app (**Back up now**): "A backup is already running." or "A backup was just made" (one at a time, not two within 30 seconds): wait a little; "Not enough free space for a backup": at least twice the size of the data must be free, so make room (`df -h /`, old archives in `data/backups/`).

### The update failed

If the zero-downtime switch failed (2.13, § 10.8), the log says so ("Bascule sans coupure impossible (…)", "zero-downtime switch impossible"): the script went back to the old version and then tried the usual method; read on below. `sudo /opt/grimoire/deploy/update.sh --etat` tells you whether a switch is still in progress.

`update.sh` has automatically rolled back to the previous image, so the site is running the old version. The messages it printed explain why; pass them on to the developer. Nothing is lost: a backup was taken just before the update (its path is printed). For 2.0, see also "Rolling back" in § 10.1.

---

## 14. Alternative without Docker (systemd + native Caddy)

For those who would rather not use Docker. The `backup.sh`, `restore.sh`, `update.sh` and `admin.sh` scripts detect this mode automatically (when `grimoire.service` is installed). You have to apply the security measures from `install.sh` (§ 12) by hand, or by reusing the relevant sections of the script.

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

3. **Configuration**: copy `deploy/.env.example` to `deploy/.env` (owned by root, permissions 600) and fill it in as in § 3.5. Leave the `DATA_DIR`, `PORT` and `TRUST_PROXY` lines **commented out**: the service sets them (`DATA_DIR=/var/lib/grimoire`).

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

5. **Native Caddy** (official repository, following the procedure on caddyserver.com):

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

6. **Backups**: add the same cron line as in § 9.1 to `/etc/cron.d/grimoire`. Updates: `sudo /opt/grimoire/deploy/update.sh` (installs dependencies, builds the client, restarts, and reverts to the previous code if anything fails).

---

## 15. Importing an HQ backup (Tobin HQ, Mass Baf' HQ)

The Grimoire imports the JSON backup of any "… HQ" app (Tobin HQ, Mass Baf' HQ…): character, session summaries, notes, logs (left shoes, bakery notebook, bread gifts), party, bestiary and pictures. Open the destination campaign, go to **Settings → Data → Import a "… HQ" backup** and click **Choose the file**. A preview shows the source app, the character's theme and everything that will be created; it also warns you if you already have a character with the same name. Confirm with **Import (as private)**; afterwards, **Follow my character's theme** applies its theme. Everything lands in your private space, and you can then publish whatever you like.

Take a manual server backup right before importing (`sudo /opt/grimoire/deploy/backup.sh --manual`): if anything goes wrong, restoring it (§ 9.4) takes you back to where you were. Limits: 2 MB per file, 10 imports and 60 previews per hour and per person; a "GM" bonus found in the backup becomes an ordinary bonus "to be confirmed by the GM".

---

## 16. Cheat sheet: commands and settings

### Commands

Run all of these on the server with `sudo` (or as root), and run the `docker compose` commands from `/opt/grimoire/deploy`.

| Task | Command |
| --- | --- |
| Service status | `cd /opt/grimoire/deploy && sudo docker compose ps` |
| Application log | `sudo docker compose logs -f app` |
| Restart the application | `sudo docker compose restart app` |
| Apply a change to `.env` | `sudo docker compose up -d` |
| Stop / start everything | `sudo docker compose down` / `sudo docker compose up -d` |
| Back up now | `sudo /opt/grimoire/deploy/backup.sh --manual` |
| Test the latest backup | `sudo /opt/grimoire/deploy/restore.sh --check --latest` |
| Restore | `sudo /opt/grimoire/deploy/restore.sh` |
| Restore an archive made from the app | `sudo /opt/grimoire/deploy/restore.sh /opt/grimoire/deploy/data/backups/grimoire-YYYYMMDD-HHMMSS.tar.gz` |
| Update | `sudo /opt/grimoire/deploy/update.sh` |
| Health check | `sudo /opt/grimoire/deploy/admin.sh doctor --lang en` |
| New administrator link | `sudo /opt/grimoire/deploy/admin.sh invite --admin` |
| Invite to a campaign | `sudo /opt/grimoire/deploy/admin.sh invite --campaign CAMPAIGN_ID --role player` |
| List accounts / campaigns | `sudo /opt/grimoire/deploy/admin.sh list-users` / `list-campaigns` |
| Update from an archive | `sudo /opt/grimoire/deploy/update.sh --archive ~/grimoire-vX.Y.Z.tar.gz` |
| Go back to the previous version (return window, 2.13) | `sudo /opt/grimoire/deploy/update.sh --retour` |
| Where the switch stands / finish it | `sudo /opt/grimoire/deploy/update.sh --etat` / `--terminer` |
| Reset a forgotten password | `sudo /opt/grimoire/deploy/admin.sh reset-password USERNAME` |
| Reset link to send | `sudo /opt/grimoire/deploy/admin.sh reset-link USERNAME` |
| Administration log | `sudo /opt/grimoire/deploy/admin.sh audit` |
| Sign out everywhere (site + Claude) | `sudo /opt/grimoire/deploy/admin.sh revoke-sessions USERNAME` |
| Block / unblock an account | `sudo /opt/grimoire/deploy/admin.sh disable USERNAME` / `enable USERNAME` |
| Reset two-step verification | `sudo /opt/grimoire/deploy/admin.sh 2fa-reset USERNAME` |
| Require two-step verification | `sudo /opt/grimoire/deploy/admin.sh 2fa-obligation --admins yes --gms yes` (no option: current state) |
| Key statistics | `sudo /opt/grimoire/deploy/admin.sh stats` |
| Validate the Caddyfile | `sudo docker compose exec caddy caddy validate --config /etc/caddy/Caddyfile` |
| Reload Caddy without downtime | `sudo docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile` |
| Trial environment log | `sudo docker logs -f grimoire-essai` |
| Continuous backup: status / on / off (3.2) | `sudo /opt/grimoire/deploy/continu.sh --verifier` / `--appliquer` / `--retirer` |
| Restore the database to a given minute (3.2) | `sudo /opt/grimoire/deploy/restore.sh --a "YYYY-MM-DD HH:MM"` |
| Rebuild on a new server (3.2) | `sudo bash /root/grimoire/deploy/reprise.sh /root/grimoire-YYYYMMDD-HHMMSS.tar.gz` |
| Hardening: check / apply / remove (3.2) | `sudo /opt/grimoire/deploy/durcir.sh --verifier` / `--appliquer` / `--retirer` |
| Rebuild the image (Node.js and Debian fixes, 3.2) | `sudo /opt/grimoire/deploy/update.sh --reconstruire` |
| Pseudonymised trial refreshed every night: status / on / off (3.2) | `sudo /opt/grimoire/deploy/essai-nuit.sh --verifier` / `--appliquer` / `--retirer` |
| Isolated instances: status / create / update in series / remove (3.2) | `sudo /opt/grimoire/deploy/instance.sh --verifier` / `--appliquer NAME --domaine DOMAIN` / `--mettre-a-jour` / `--retirer NAME` |

`admin.sh` accepts `--json` for machine-readable output and `--help` for the full list of commands (the help text is in French).

From your computer: `node scripts/serveur.mjs etat` (status), `deployer` (deploy), `sauvegarde` (backup copy), `suivre` (follow), `deposer` (drop off), `continu` (continuous backup), `durcir` (hardening) (§ 10.6), `cle` (key, § 9.8), `essai` (trial, § 10.7); `node scripts/chiffre.mjs dechiffrer` (decrypt, § 9.8).

### Settings in `deploy/.env`

Every server setting, with the value used when the line is missing or empty. `deploy/.env.example` describes them in the same order (its comments are in French); after a change: `cd /opt/grimoire/deploy && sudo docker compose up -d`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `DOMAIN` | *(required)* | the Grimoire's domain name (Caddy and HTTPS certificate) |
| `BASE_URL` | *(required)* | `https://` followed by exactly `DOMAIN`, no trailing `/`: links in invitations and emails, Claude connector, passkeys (§ 12) |
| `ACME_EMAIL` | *(required)* | contact address for the HTTPS certificate |
| `TZ` | `Europe/Paris` | time zone (logs, backup names) |
| `APP_UID` / `APP_GID` | 1000 | IDs of the host's `grimoire` user (`id grimoire`), owner of `deploy/data` |
| `NODE_VERSION` | 24 | Node.js major version in the image |
| `LOG_LEVEL` | `info` | log level: `debug`, `info`, `warn`, `error` |
| `MAX_UPLOAD_MB` | 8 | maximum size of an uploaded file (images, maps, handouts), in MB |
| `MAX_AUDIO_MB` | 20 | maximum size of an ambient sound audio file (2.9), in MB; it counts towards the campaign's storage |
| `MAX_REQUEST_BODY` | `25MB` | largest request Caddy accepts: keep it above `MAX_UPLOAD_MB` and `MAX_AUDIO_MB` |
| `MAX_CAMPAIGN_IMPORT_MB` | 2048 | maximum size of an imported campaign archive (2.6, § 5); it is uploaded in 4 MB chunks, so `MAX_REQUEST_BODY` does not need to follow |
| `SESSION_DAYS` | 60 | how long a sign-in to the site lasts, in days |
| `LOGIN_RATE_LIMIT` | 10 | **failed** sign-ins per minute and per IP address (app, invitations, reset links, the connector's sign-in page) |
| `LOGIN_ACCOUNT_LIMIT` / `LOGIN_ACCOUNT_SPACING` | 30 / 30 | beyond 30 failures on one account within 15 minutes, one attempt every 30 seconds for devices the account does not know (§ 12) |
| `API_TOKEN_RATE_LIMIT` | 120 | requests per minute per personal API token (3.1: the group's scripts and bots, `/api/v1`); beyond that, the script has to wait a minute |
| `SECRET` | created on first start (`deploy/data/secret`) | signing and encryption key (API keys, two-step verification); if you set it, never change it |
| `ANTHROPIC_API_KEY` | empty | the server's Anthropic key for the in-app AI (§ 7) |
| `AI_MODEL` / `AI_MODEL_FAST` | `claude-sonnet-5-5` / `claude-haiku-5-5` | models used by the in-app AI |
| `AI_PER_HOUR` | 60 | requests per hour and per account to the AI paid for by the campaign's or the server's key (with one's own key: 300) |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | created on first start | push notification keys (§ 8.1); never change them afterwards |
| `VAPID_SUBJECT` | `mailto:admin@example.com` | contact given to push services: `mailto:` followed by a real address |
| `SMTP_URL` / `MAIL_FROM` | empty | optional email (2.7, § 8.2); empty: no email feature at all |
| `SPOTIFY_CLIENT_ID` | empty | client ID of your Spotify app (4.0, § 8.3); empty: no Spotify feature |
| `OAUTH_EXTRA_REDIRECT_URIS` | empty | OAuth redirect addresses besides claude.ai, claude.com and `http://localhost:*`, separated by commas |
| `KEEP_APP_BACKUPS` | 5 | backups made from the app kept in `deploy/data/backups` (1 to 50, § 9.1) |
| `ALERTS` / `ALERTS_EVERY_MIN` | `1` / 60 | `ALERTS=0` turns off the automatic alerts to administrators; minutes between two runs (5 to 1440, § 11) |
| `SLOW_QUERY_MS` / `SLOW_QUERY_SAMPLE` | 50 / 1 | slow database queries (2.13): above this many milliseconds, a query is counted in the health check and written to the log (at most once an hour); `0` turns the measurement off; share of queries measured, from 0 to 1 (§ 11) |
| `BACKUP_DIR` | `/var/backups/grimoire` | folder for `backup.sh` archives (§ 9.1) |
| `KEEP_DAILY` / `KEEP_WEEKLY` / `KEEP_MANUAL` | 7 / 4 / 10 | daily, weekly and manual archives kept |
| `RCLONE_REMOTE` | empty | off-server copy with rclone (§ 9.3) |
| `HEALTHCHECK_PING_URL` | empty | healthchecks.io ping address, notified on every backup (§ 11) |
| `CONTINU_DIR` | `$BACKUP_DIR/continu` | folder of the continuous backup journal (3.2, § 9.7) |
| `CONTINU_JOURS` | 3 | days of continuous journal kept on the server (3.2, § 9.7) |
| `UPDATE_MODE` | `bascule` | `classique`: `update.sh` restarts the application instead of the zero-downtime switch (2.13, § 10.8) |
| `UPDATE_RETURN_MINUTES` | 10 | length of the return window after a zero-downtime switch (0: no window; 1440 at most) |

Do not put these in `deploy/.env`: `PORT`, `DATA_DIR`, `TRUST_PROXY` and `NODE_ENV`, set by `docker-compose.yml` (or `grimoire.service` without Docker); `GRIMOIRE_ESSAI`, `GRIMOIRE_ESSAI_COPIE` and `VAPID_AUTO`, set by `scripts/serveur.mjs essai` for the trial environment only (§ 10.7); `DB_FILE`, `SRD_DIR`, `WEB_DIST` and `SOURCE_MAPS`, which are for development; `GRIMOIRE_TEST_GRAINE` and `GRIMOIRE_TEST_HORLOGE` (2.13), test randomness and clock to replay a failure exactly, `GRIMOIRE_TEST_VERSION` (4.3), the version frozen while the Forge takes screenshots, `GRIMOIRE_TEST_DISCORD` (3.2), which accepts a fake local Discord webhook for end-to-end tests, and `GRIMOIRE_TEST_SPOTIFY` (4.0), which replaces Spotify with a local test double, all ignored when `NODE_ENV=production` (Docker image, `grimoire.service`).

---

## 17. Final checklist

- [ ] `https://grimoire.example.com` opens with a padlock, and `…/api/health` returns `"ok":true`.
- [ ] `sudo docker compose ps`: `app` is `(healthy)`, `caddy` is `Up`.
- [ ] Your administrator account exists and you can sign in; the installation link has been used.
- [ ] The campaign exists; the GM and players have received their links privately and created their accounts.
- [ ] A player has set up the Claude connector, and Claude sees their notes (and nobody else's).
- [ ] SSH: key login tested in a second terminal, password login disabled (`sudo sshd -T | grep passwordauthentication` → `no`).
- [ ] `sudo ufw status`: only SSH, 80 and 443 open.
- [ ] `sudo fail2ban-client status sshd` responds.
- [ ] The nightly backup has run (`/var/log/grimoire-backup.log`), and `restore.sh --check` passes on the latest archive.
- [ ] Off-server copy set up (encrypted rclone, or at the very least the provider's backup); the passphrase is stored somewhere else.
- [ ] `sudo /opt/grimoire/deploy/admin.sh doctor --lang en` shows no `✗`.
- [ ] (Optional) Email set up (§ 8.2): the **Email** line of the health report is green and the test email has arrived (not in spam).
- [ ] (Optional) healthchecks.io and monitoring of `/api/health` alert you by email.
- [ ] A monthly reminder is in your calendar: `update.sh`, system updates, `restore.sh --check`.

---

## 18. Sources

Prices, plans and procedures checked on December 2, 2026:

- Hetzner, Cloud *Cost-Optimized* plans (CX23, CAX11; prices excl. VAT including IPv4, backups, availability): <https://www.hetzner.com/cloud/cost-optimized>
- Hetzner, June 15, 2026 price adjustment: <https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/>
- Hetzner, *Regular Performance* plans (CPX22): <https://www.hetzner.com/cloud/regular-performance>
- Hetzner, Storage Box (prices): <https://www.hetzner.com/storage/storage-box> and SSH/SFTP access on port 23: <https://docs.hetzner.com/storage/storage-box/access/access-ssh-rsync-borg/>
- OVHcloud, VPS (VPS-1: 2 vCores, 4 GB, 40 GB, €3.81 excl. VAT / €4.57 incl. VAT; French site): <https://www.ovhcloud.com/fr/vps/>
- OVHcloud, `.fr` domain name (French site): <https://www.ovhcloud.com/fr/domains/tld/fr/>
- Docker Engine on Debian and Ubuntu (official repository, `docker.sources` file): <https://docs.docker.com/engine/install/debian/> and <https://docs.docker.com/engine/install/ubuntu/>
- Node.js release schedule (22: end of life April 30, 2027; 24: end of life April 30, 2028): <https://endoflife.date/nodejs> and <https://nodejs.org/en/about/releases/>
- Caddy: `reverse_proxy` (`flush_interval`, `X-Forwarded-*` headers), `encode`, `header`, `request_body`, installation on Debian: <https://caddyserver.com/docs/caddyfile/directives/reverse_proxy>, <https://caddyserver.com/docs/caddyfile/directives/encode>, <https://caddyserver.com/docs/caddyfile/directives/header>, <https://caddyserver.com/docs/caddyfile/directives/request_body>, <https://caddyserver.com/docs/install>
- Anthropic IP addresses (outbound: `160.79.104.0/21`, `153.61.208.0/20`): <https://platform.claude.com/docs/en/api/ip-addresses>
- rclone, SFTP and Hetzner Storage Box: <https://rclone.org/sftp/>
- healthchecks.io, free plan (20 checks): <https://healthchecks.io/pricing/>
