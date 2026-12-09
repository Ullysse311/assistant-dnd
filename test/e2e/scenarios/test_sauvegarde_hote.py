# -*- coding: utf-8 -*-
"""3.2 (lot 8, chantier sauvegarde-hote, AD2) : Réglages → Administration → Mise à jour, contre le VRAI serveur.

Le scénario lance son propre serveur (données de démonstration neuves, dossier temporaire) pour y DÉPOSER des archives
de version (DATA_DIR/maj/, comme « node scripts/serveur.mjs deposer ») et écrire le repère de deploy/update.sh
(DATA_DIR/backups/maj-etat.json, comme « scripts/backup.mjs --mark-maj ») : aucun accès à un vrai hôte.
Julien (administrateur) voit l'archive déposée, sa version comparée à celle en service, ses notes (texte échappé), la
commande exacte à copier ; puis il suit une mise à jour (étapes) jusqu'à la fenêtre de retour (commande de retour), sans
recharger ; enfin l'échec (commande de restauration). En anglais : aucun mot français. 1280×800 et 390×844."""
import atexit, io, json, os, re, shutil, socket, subprocess, tarfile, tempfile, time, urllib.request
from datetime import datetime, timedelta, timezone
from lib import CFG, ROOT, test, new_page, login, settle, go, shot, no_overflow, assert_clean

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|Mise à jour|Réglages|Copier)\b')
PIEGE = '<img src=x onerror="window.__piege=1">'


def clean(p):
    keep = ('fonts.g', 'Content Security Policy', 'status of 401', 'status of 404')
    p.errors[:] = [e for e in p.errors if not any(k in e for k in keep)]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close(); return port


def archive(dossier, version, notes_fr, notes_en):
    """Archive de version minimale (comme git archive) : package.json et journaux des changements FR/EN."""
    racine = f'grimoire-v{version}'
    f = os.path.join(dossier, f'{racine}.tar.gz')
    with tarfile.open(f, 'w:gz') as t:
        for nom, texte in [('package.json', json.dumps({'name': 'grimoire-de-la-guilde', 'version': version})),
                           ('deploy/update.sh', '#!/usr/bin/env bash\n'),
                           ('docs/CHANGELOG.md', f'# Journal\n\n## {version} (1er janvier 2027) — essai\n\n{notes_fr}\n\n## 3.1.0\n\nAncien.\n'),
                           ('docs/CHANGELOG.en.md', f'# Changelog\n\n## {version} (1 January 2027) — trial\n\n{notes_en}\n')]:
            b = texte.encode('utf-8')
            i = tarfile.TarInfo(f'{racine}/{nom}'); i.size = len(b); i.mtime = int(time.time())
            t.addfile(i, io.BytesIO(b))
    return f


class MajServer:
    def __init__(self):
        self.data = tempfile.mkdtemp(prefix='gdg-e2e-maj-')
        self.port = free_port()
        self.url = f'http://127.0.0.1:{self.port}'
        import __main__
        dist = os.environ.get('GDG_DIST') or getattr(__main__, 'DIST', '') or ''
        self.env = {**os.environ, 'DATA_DIR': self.data, 'LOG_LEVEL': 'warn', 'LOGIN_RATE_LIMIT': '1000', 'ALERTS': '0', 'TRUST_PROXY': '0',
                    'PORT': str(self.port), 'BASE_URL': self.url, **({'WEB_DIST': dist} if dist else {})}
        subprocess.run(['node', 'scripts/dev-seed.mjs', '--reset'], cwd=ROOT, env=self.env, check=True, capture_output=True)
        self.proc = subprocess.Popen(['node', 'server/index.js'], cwd=ROOT, env=self.env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        atexit.register(self.close)
        for _ in range(120):
            try:
                urllib.request.urlopen(self.url + '/api/health', timeout=1)
                return
            except Exception:  # noqa: BLE001
                if self.proc.poll() is not None:
                    break
                time.sleep(0.15)
        self.close()
        raise AssertionError('serveur de la page Mise à jour absent')

    def page(self, b, **kw):
        old = CFG['real']
        CFG['real'] = self.url
        try:
            return new_page(b, real=True, **kw)
        finally:
            CFG['real'] = old

    def deposer(self, *args):
        d = os.path.join(self.data, 'maj')
        os.makedirs(d, exist_ok=True)
        return archive(d, *args)

    def repere(self, **m):
        d = os.path.join(self.data, 'backups')
        os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, 'maj-etat.json'), 'w', encoding='utf-8') as f:
            json.dump(m, f)

    def close(self):
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        self.proc = None
        shutil.rmtree(self.data, ignore_errors=True)


def panneau(p):
    go(p, '#/settings/admin')
    p.wait_for_selector('#ou-s-admin [data-key="ad-maj"]', timeout=10000)
    p.locator('[data-key="ad-maj"]').scroll_into_view_if_needed()
    settle(p, 400)
    return p.locator('[data-key="ad-maj"]')


@test('mise à jour (AD2) : archive déposée, notes échappées, commande à copier ; suivi des étapes jusqu’à la fenêtre de retour ; échec ; anglais (1280 et 390)', real=True)
def t_maj(b):
    srv = MajServer()
    try:
        ctx, p = srv.page(b, w=1280, h=800)
        login(p, 'julien'); settle(p, 600)
        sec = panneau(p)
        assert 'Aucune archive de version déposée' in sec.inner_text(), sec.inner_text()[:400]
        assert 'node scripts/serveur.mjs deposer' in sec.inner_text()
        # deux archives déposées : une plus récente (notes piégées), une plus ancienne
        srv.deposer('9.0.0', f'- Sauvegarde continue chaque minute.\n- Notes piégées : {PIEGE}', '- Continuous backup every minute.')
        srv.deposer('1.0.0', '- Très ancienne.', '- Very old.')
        p.click('[data-a="adm-maj-relire"]'); settle(p, 900)
        sec = p.locator('[data-key="ad-maj"]')
        li = sec.locator('li[data-key="maj-grimoire-v9.0.0.tar.gz"]')
        li.wait_for(timeout=8000)
        txt = li.inner_text()
        assert 'Grimoire 9.0.0' in txt and 'plus récente' in txt, txt[:500]
        assert 'Sauvegarde continue chaque minute.' in txt
        assert PIEGE in li.locator('.maj-notes-texte').inner_text(), 'notes montrées en texte brut'
        assert li.locator('.maj-notes-texte img').count() == 0 and not p.evaluate('window.__piege'), 'aucune balise exécutée'
        cmd = li.locator('.ou-copybox code').inner_text()
        assert cmd == f"sudo /opt/grimoire/deploy/update.sh --archive {srv.data}/maj/grimoire-v9.0.0.tar.gz", cmd
        assert 'plus ancienne' in sec.locator('li[data-key="maj-grimoire-v1.0.0.tar.gz"]').inner_text()
        li.locator('[data-a="ou-copy"]').click(); settle(p, 400)
        assert re.search(r'Copié', p.inner_text('body')), 'copie annoncée'
        shot(p, 'sauvegarde_hote_maj_archive_1280')
        # une mise à jour démarre (repère de deploy/update.sh) : étapes, sans recharger la page
        maintenant = datetime.now(timezone.utc)
        srv.repere(date=maintenant.isoformat().replace('+00:00', 'Z'), phase='construction', racine='/srv/grimoire', versionAvant='3.1.0', versionNouvelle='9.0.0',
                   sauvegarde='/var/backups/grimoire/manuelle/grimoire-20270101-030000.tar.gz')
        p.click('[data-a="adm-maj-relire"]'); settle(p, 900)
        enc = p.locator('[data-key="maj-encours"]')
        enc.wait_for(timeout=8000)
        assert '(3.1.0 → 9.0.0)' in enc.inner_text()
        assert enc.locator('[aria-current="step"]').inner_text().strip() == 'Construction'
        assert enc.locator('li.fait').count() == 1, 'la sauvegarde est faite'
        # la page se relit toute seule (5 s) : la fenêtre de retour apparaît avec sa commande
        fin = int((maintenant + timedelta(minutes=10)).timestamp())
        srv.repere(date=datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z'), phase='fenetre', racine='/srv/grimoire', versionAvant='3.1.0', versionNouvelle='9.0.0', fin=fin)
        p.wait_for_selector('[data-key="maj-fenetre"]', timeout=12000)
        fen = p.locator('[data-key="maj-fenetre"]').inner_text()
        assert 'retour instantané possible jusqu’à' in fen, fen
        assert 'sudo /srv/grimoire/deploy/update.sh --retour' in fen
        assert 'node scripts/serveur.mjs retour' in fen
        assert p.locator('[data-key="maj-encours"] [aria-current="step"]').inner_text().strip() == 'Fenêtre de retour'
        p.locator('[data-key="maj-encours"]').scroll_into_view_if_needed(); settle(p, 300)
        shot(p, 'sauvegarde_hote_maj_fenetre_1280')
        # échec : bandeau et commande de restauration de la sauvegarde d'avant
        srv.repere(date=datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z'), phase='echec', racine='/srv/grimoire', versionAvant='3.1.0', versionNouvelle='9.0.0',
                   sauvegarde='/var/backups/grimoire/manuelle/grimoire-20270101-030000.tar.gz')
        p.click('[data-a="adm-maj-relire"]'); settle(p, 900)
        p.wait_for_selector('[data-key="maj-echec"]', timeout=8000)
        assert 'sudo /srv/grimoire/deploy/restore.sh /var/backups/grimoire/manuelle/grimoire-20270101-030000.tar.gz' in p.inner_text('[data-key="maj-echec"]')
        no_overflow(p, 'mise à jour 1280')
        # téléphone 390 : rien ne déborde, les commandes restent lisibles
        p.set_viewport_size({'width': 390, 'height': 844}); settle(p, 500)
        p.locator('[data-key="ad-maj"]').scroll_into_view_if_needed(); settle(p, 300)
        no_overflow(p, 'mise à jour 390')
        shot(p, 'sauvegarde_hote_maj_390')
        clean(p); assert_clean(p, 'mise à jour (fr)')
        # en anglais : textes natifs, notes anglaises, aucun mot français dans la section
        assert api(p, 'PATCH', '/api/me', {'lang': 'en'})['status'] == 200
        srv.repere(date=datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z'), phase='termine', racine='/srv/grimoire', versionAvant='3.1.0', versionNouvelle='9.0.0')
        ctx.close()
        ctx, p = srv.page(b, w=1280, h=800, lang='en')
        login(p, 'julien'); settle(p, 600)
        sec = panneau(p)
        en = sec.inner_text()
        assert 'Update' in en and 'Release notes' in en and 'Continuous backup every minute.' in en, en[:600]
        assert 'Last update finished on' in en
        bad = [l for l in en.split('\n') if FRENCH.search(l) and 'grimoire' not in l.lower() and 'Très ancienne' not in l]
        assert not bad, bad[:5]
        assert api(p, 'PATCH', '/api/me', {'lang': 'fr'})['status'] == 200
        clean(p); assert_clean(p, 'mise à jour (en)')
        ctx.close()
    finally:
        srv.close()
