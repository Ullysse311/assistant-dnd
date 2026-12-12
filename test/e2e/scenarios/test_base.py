# -*- coding: utf-8 -*-
"""Écrans de base : connexion, langue, invitation, campagnes, réglages, synchro hors ligne, service worker, i18n."""
import json, re
from lib import test, new_page, login, settle, go, set_prefs, shot, no_overflow, assert_clean, first_campaign_dashboard, PASSWORD


@test('connexion : erreur puis succès, redirection, déconnexion')
def t_login(b):
    ctx, p = new_page(b, hash='#/c/c_mages00000/dashboard')
    p.wait_for_selector('form[data-form="login"]')
    assert 'next=' in p.evaluate('location.hash'), 'retour vers la page demandée'
    shot(p, 'base_login_mobile')
    no_overflow(p, 'connexion')
    p.fill('#f-username', 'julien'); p.fill('#f-password', 'mauvais')
    p.click('form[data-form="login"] button[type="submit"]')
    p.wait_for_selector('.form-err:not(:empty)')
    assert 'incorrect' in p.inner_text('.form-err')
    assert p.evaluate("document.activeElement.id") == 'f-password', 'focus sur le mot de passe'
    p.fill('#f-password', PASSWORD)
    p.click('form[data-form="login"] button[type="submit"]')
    p.wait_for_selector('.view-dashboard')
    assert p.evaluate("location.hash").startswith('#/c/c_mages00000'), p.evaluate('location.hash')
    settle(p, 400)
    shot(p, 'base_dashboard_empty_mobile')
    assert_clean(p)
    p.click('[data-a="settings-logout"]') if p.query_selector('[data-a="settings-logout"]') else None
    ctx.close()


@test('langue : bascule FR → EN → FR sur la connexion et dans l’appli')
def t_lang(b):
    ctx, p = new_page(b)
    assert p.inner_text('#login-h').strip() == 'Connexion'
    p.click('label:has(input[name="lang"][value="en"])')
    settle(p)
    assert p.inner_text('#login-h').strip() == 'Sign in', p.inner_text('#login-h')
    assert p.evaluate('document.documentElement.lang') == 'en'
    login(p)
    first_campaign_dashboard(p)
    assert 'Tonight' in p.inner_text('#tabs'), p.inner_text('#tabs')  # 2.0 : espaces (Tonight, Character…)
    go(p, '#/c/c_mages00000/settings')
    p.click('label:has(input[name="lang"][value="fr"])')
    settle(p, 400)
    assert 'Réglages' in p.inner_text('#top'), p.inner_text('#top')
    assert 'Ce soir' in p.inner_text('#tabs') and 'Personnage' in p.inner_text('#tabs'), p.inner_text('#tabs')
    missing = p.evaluate('Array.from(window.__GDG.i18n.missing)')
    assert not missing, f'clés manquantes : {missing}'
    assert_clean(p)
    ctx.close()


@test('i18n : mêmes clés en français et en anglais, aucune valeur vide, pluriels complets')
def t_keys(b):
    ctx, p = new_page(b)
    diff = p.evaluate('''() => { const { fr, en } = window.__GDG.i18n.DICTS; const a = Object.keys(fr), b = Object.keys(en);
      const empty = (d) => Object.entries(d).filter(([k, v]) => typeof v === 'object' ? !v.one || !v.other : !String(v).trim()).map(([k]) => k);
      const shape = a.filter((k) => k in en && (typeof fr[k] === 'object') !== (typeof en[k] === 'object'));
      return { onlyFr: a.filter((k) => !(k in en)), onlyEn: b.filter((k) => !(k in fr)), emptyFr: empty(fr), emptyEn: empty(en), shape }; }''')
    assert not any(diff.values()), diff
    ctx.close()


@test('i18n : termes de jeu (bilingue en français, anglais seul en anglais), formats de date et de nombre')
def t_terms(b):
    ctx, p = new_page(b)
    # 3.0 (UX13) : le dictionnaire anglais arrive à la demande ; setLang('en') bascule seulement quand il est là
    p.evaluate("() => window.__GDG.i18nx.loadLang('en')")
    r = p.evaluate('''() => { const { setLang } = window.__GDG.i18n; const out = {};
      const m = window.__GDG.i18nx; setLang('fr');
      out.fr = m.term('Cunning Action', 'Action rusée'); out.frText = m.termText('Cunning Action', 'Action rusée');
      m.setTermsStyle('french'); out.frFrench = m.termText('Cunning Action', 'Action rusée');
      m.setTermsStyle('english'); out.frEnglish = m.termText('Cunning Action', 'Action rusée'); m.setTermsStyle('bilingual');
      out.num = m.fmtNum(12345.5); out.date = m.fmtDate('2026-12-02T10:00:00Z', 'medium');
      setLang('en'); out.en = m.term('Cunning Action', 'Action rusée'); out.enText = m.termText('Cunning Action', 'Action rusée');
      out.srd = m.srdTermText({ n: 'Acid Arrow', fr: 'Flèche acide' });
      out.numEn = m.fmtNum(12345.5); out.dateEn = m.fmtDate('2026-12-02T10:00:00Z', 'medium'); out.lang = document.documentElement.lang;
      setLang('fr'); return out; }''')
    assert r['fr'].startswith('<span class="term"><b lang="en">Cunning Action</b>') and '(Action rusée)' in r['fr'], r['fr']
    assert r['frText'] == 'Cunning Action (Action rusée)' and r['frFrench'] == 'Action rusée' and r['frEnglish'] == 'Cunning Action', r
    assert 'Action rusée' not in r['en'] and r['enText'] == 'Cunning Action' and r['srd'] == 'Acid Arrow', r
    assert r['lang'] == 'en'
    assert r['num'].replace('\u202f', ' ').replace('\xa0', ' ') == '12 345,5' and r['numEn'] == '12,345.5', r
    assert 'déc.' in r['date'] and 'Dec' in r['dateEn'], r
    ctx.close()


FRENCH_WORDS = ['Réglages', 'Enregistrer', 'Annuler', 'Personnage', 'Rechercher', 'Accueil', 'Connexion', 'Quêtes', 'Dés', 'Notes rapides',
                'Modifier', 'Thème', 'Privé', 'Groupe', 'Bienvenue', 'Campagnes', 'Ouverte', 'En cours', 'Aucun', 'Joueur', 'Se déconnecter',
                'Taille', 'Sombre', 'Clair', 'Densité', 'Sons', 'Lancer', 'Noter', 'Dégâts', 'Soins', 'Modèles', 'Ajouter', 'Synchronisé', 'Hors ligne',
                'Mot de passe', 'Identifiant', 'Entrer', 'Langue', 'Profil', 'Terminé', 'Petit', 'Grand', 'Moyen', 'Automatique', 'Hors ligne', 'Nouvelle page']


def french_left(p):
    txt = p.evaluate("document.body.innerText + ' ' + Array.from(document.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || '')).join(' ')")
    import re
    return [w for w in FRENCH_WORDS if re.search(r'(?<![\wÀ-ÿ])' + re.escape(w) + r'(?![\wÀ-ÿ])', txt)]


@test('version anglaise native : compte anglophone, aucun texte français sur les écrans livrés')
def t_english(b):
    ctx, p = new_page(b, w=1366, h=900, lang='en')
    assert p.evaluate('document.documentElement.lang') == 'en', 'langue du navigateur anglaise avant connexion'
    left = french_left(p); assert not left, f'connexion : {left}'
    login(p, 'sarah')
    p.wait_for_selector('.view-dashboard')
    settle(p, 500)
    assert p.evaluate('document.documentElement.lang') == 'en'
    left = french_left(p); assert not left, f'accueil vide : {left}'
    p.click('.tpl[data-id="complet"]'); settle(p, 900)
    assert 'Druid 4' in p.inner_text('.wd[data-w-type="perso"]'), p.inner_text('.wd[data-w-type="perso"]')
    assert '(' not in p.inner_text('.wd[data-w-type="perso"] .perso-h .small'), 'pas de parenthèses françaises'
    left = french_left(p); assert not left, f'tableau de bord : {left}'
    shot(p, 'base_english_dashboard_desktop')
    p.click('[data-a="dash-edit"]'); settle(p)
    p.click('.dash-bar [data-a="w-add-open"]'); p.wait_for_selector('dialog.sheet[open] .cat')
    left = french_left(p); assert not left, f'catalogue : {left}'
    p.keyboard.press('Escape'); settle(p, 300)
    p.click('[data-a="dash-edit"]'); settle(p)
    go(p, '#/c/c_mages00000/settings')
    left = french_left(p); assert not left, f'réglages : {left}'
    assert p.locator('input[name="termsStyle"]').count() == 0, 'pas de choix des termes en anglais'
    shot(p, 'base_english_settings_desktop', full_page=True)
    go(p, '#/campaigns')
    left = french_left(p); assert not left, f'campagnes : {left}'
    assert_clean(p)
    ctx.close()
    # inscription par invitation dans un navigateur anglais
    ctx, p = new_page(b, lang='en', hash='#/invite/demo-invite')
    p.wait_for_selector('form[data-form="register"]')
    left = french_left(p); assert not left, f'invitation : {left}'
    ctx.close()


@test('invitation : inscription en trois champs et un bouton (le thème se choisit ensuite, dans l’accueil)')
def t_invite(b):
    ctx, p = new_page(b, hash='#/invite/demo-invite')
    p.wait_for_selector('form[data-form="register"]')
    assert 'Mages de Toulouse' in p.inner_text('.auth-h')
    assert p.eval_on_selector_all('form[data-form="register"] input, form[data-form="register"] select', 'els => els.length') == 3
    assert p.locator('.tcard').count() == 0, 'plus de choix de thème à l’inscription'
    no_overflow(p, 'invitation')
    p.fill('#f-displayName', 'Camille')
    p.fill('#f-username', 'Camille !')
    p.fill('#f-password', 'court')
    p.click('form[data-form="register"] button[type="submit"]')
    p.wait_for_selector('.form-err:not(:empty)')
    p.fill('#f-username', 'camille')
    p.fill('#f-password', 'une phrase assez longue')
    shot(p, 'base_invite_mobile', full_page=True)
    p.click('form[data-form="register"] button[type="submit"]')
    p.wait_for_selector('.view-dashboard', timeout=8000)
    settle(p, 600)
    # invitation déjà utilisée
    p.evaluate("location.hash = '#/invite/demo-invite'")
    settle(p, 500)
    assert_clean(p)
    ctx.close()


@test('campagnes : choix, rôle, retour')
def t_campaigns(b):
    ctx, p = new_page(b, w=1366, h=900)
    login(p)
    p.wait_for_selector('.view-campaigns')
    txt = p.inner_text('.clist')
    assert 'Mages de Toulouse' in txt and 'Château-Suif' in txt, txt
    shot(p, 'base_campaigns_desktop')
    no_overflow(p, 'campagnes')
    p.click('a.ccard >> text=Château-Suif')
    p.wait_for_selector('.view-dashboard')
    settle(p, 400)
    assert 'Château-Suif' in p.inner_text('#top'), p.inner_text('#top')  # 2.0 : rail compact, la campagne est en tête
    assert_clean(p)
    ctx.close()


@test('réglages : taille du texte, densité, thème, onglets, profil')
def t_settings(b):
    ctx, p = new_page(b)
    login(p)
    first_campaign_dashboard(p)
    go(p, '#/c/c_mages00000/settings')
    p.wait_for_selector('.view-settings')
    fs0 = p.evaluate("parseFloat(getComputedStyle(document.documentElement).fontSize)")
    p.click('label:has(input[name="textSize"][value="xl"])'); settle(p)
    fs1 = p.evaluate("parseFloat(getComputedStyle(document.documentElement).fontSize)")
    assert fs1 > fs0 * 1.2, (fs0, fs1)
    no_overflow(p, 'réglages texte XL')
    p.click('label:has(input[name="textSize"][value="m"])'); settle(p)
    # 4.0 (socle-v4) : densité de l'apparence (compacte, normale, aérée) ; l'ancien réglage suit
    p.click('label:has(input[name="look-densite"][value="compacte"])'); settle(p)
    assert p.evaluate("document.documentElement.dataset.density") == 'compact'
    assert p.evaluate("document.documentElement.dataset.densite") == 'compacte'
    # 4.0 : plus de choix parmi les anciens thèmes ; un ancien thème enregistré reste traduit (Forge : Topo de nuit)
    set_prefs(p, look=None, theme='forge'); settle(p, 300)
    assert 'theme-forge' in p.evaluate('document.documentElement.className')
    assert p.evaluate("document.documentElement.dataset.mode") == 'nuit'
    shot(p, 'base_settings_forge_mobile')
    # suivre le personnage : Tobin a le thème « tobin »
    p.click('label.check:has(input[data-k="themeFollowsCharacter"])'); settle(p, 300)
    assert 'theme-tobin' in p.evaluate('document.documentElement.className')
    p.click('label.check:has(input[data-k="themeFollowsCharacter"])'); settle(p, 300)
    assert 'theme-forge' in p.evaluate('document.documentElement.className')
    # onglets : la case des réglages est verrouillée
    assert p.is_disabled('input[data-a="tab-toggle"][data-id="settings"]')
    # profil
    p.fill('#f-displayName', 'Julien le Gaucher')
    p.click('form[data-form="profile"] button[type="submit"]')
    p.wait_for_selector('.toast')
    settle(p, 300)
    p.reload(); p.wait_for_selector('body.ready'); settle(p, 500)
    assert 'theme-forge' in p.evaluate('document.documentElement.className'), 'thème conservé au rechargement'
    assert p.evaluate("window.__GDG.app.me.displayName") == 'Julien le Gaucher'
    assert_clean(p)
    ctx.close()


@test('hors ligne : écriture mise en file, indicateur, rejeu au retour du réseau')
def t_offline(b):
    ctx, p = new_page(b)
    login(p)
    first_campaign_dashboard(p)
    p.click('.tpl[data-id="papier"]'); settle(p, 600)
    ctx.set_offline(True)
    settle(p, 200)
    p.fill('form[data-form="note-add"] textarea', 'Note prise sans réseau')
    p.click('form[data-form="note-add"] button[type="submit"]')
    settle(p, 500)
    state = p.evaluate("document.getElementById('sync').dataset.state")
    assert state == 'pending', state
    assert p.evaluate('window.__GDG.api.queue.size()') >= 1
    shot(p, 'base_offline_mobile')
    ctx.set_offline(False)
    p.wait_for_function("window.__GDG.api.queue.size() === 0", timeout=8000)
    settle(p, 600)
    assert p.evaluate("document.getElementById('sync').dataset.state") == 'online'
    notes = p.evaluate("window.__GDG.api.mock.db().entries.filter((e) => e.body === 'Note prise sans réseau').length")
    assert notes == 1, f'rejeu sans doublon : {notes}'
    assert_clean(p)
    ctx.close()


@test('service worker : enregistré, coquille en cache, /api jamais en cache')
def t_sw(b):
    ctx, p = new_page(b, hash='#/login')
    p.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true)", timeout=10000)
    p.wait_for_function("caches.keys().then((k) => k.some((x) => x.startsWith('gdg-shell-')))", timeout=10000)
    keys = p.evaluate("caches.keys()")
    p.reload(); p.wait_for_selector('body.ready')
    p.evaluate("fetch('/api/me').catch(() => null)")
    settle(p, 400)
    p.errors.clear()  # le 401 attendu de cette requête
    cached_api = p.evaluate("""async () => { for (const k of await caches.keys()) { const c = await caches.open(k); for (const r of await c.keys()) if (new URL(r.url).pathname.startsWith('/api/')) return r.url; } return null; }""")
    assert cached_api is None, cached_api
    assert_clean(p)
    ctx.close()
    assert any(k.startswith('gdg-shell-') for k in keys), keys



@test('mise à jour : dictionnaire par /lang (hors des chemins des anciens service workers), version vérifiée')
def t_lang_path(b):
    ctx, p = new_page(b, hash='#/login')
    urls = p.evaluate("performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname)")
    assert '/lang/fr.json' in urls, [u for u in urls if 'i18n' in u or 'lang' in u]
    assert not any(u.startswith('/dist/i18n-') for u in urls), 'plus de dictionnaire par /dist (intercepté par les service workers 1.x et 2.0.0)'
    assert p.evaluate("window.__GDG.i18nx.staleDict()") is False
    assert '__build' not in p.evaluate("Object.keys(window.__GDG.i18n.DICTS.fr)"), 'la marque de version ne devient pas un texte'
    assert_clean(p)
    ctx.close()


@test('mise à jour : dictionnaire d’une autre version → la page se recharge une seule fois')
def t_stale_dict(b):
    ctx, p = new_page(b, hash='#/login', query='?mock=1&nosw')

    def stale(route):
        d = route.fetch().json()
        d['__build'] = 'ancienne-version'
        route.fulfill(status=200, content_type='application/json', body=json.dumps(d))
    ctx.route(re.compile(r'.*/lang/fr\.json.*'), stale)
    loads = []
    p.on('load', lambda: loads.append(1))
    p.reload()
    for _ in range(60):
        if len(loads) >= 2:
            break
        p.wait_for_timeout(200)
    p.wait_for_selector('body.ready', timeout=15000)
    settle(p, 2500)
    assert len(loads) == 2, f'un rechargement manuel + un automatique, pas de boucle : {len(loads)}'
    assert p.evaluate("sessionStorage.getItem('gdg.staleReload')") == p.evaluate('window.__GDG.build')
    assert p.evaluate("window.__GDG.i18nx.staleDict()") is True  # toujours décalé : la garde empêche un 2e rechargement
    p.wait_for_selector('form[data-form="login"]')
    assert_clean(p)
    ctx.close()


@test('mise à jour : une version téléchargée lors d’une visite précédente est proposée au démarrage, « Recharger » l’active')
def t_sw_waiting(b):
    ctx, p = new_page(b, hash='#/login')
    build = p.evaluate('window.__GDG.build')
    upd = p.evaluate("window.__GDG.i18n.t('app.update')")
    p.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true)", timeout=10000)
    # la page est contrôlée par une « ancienne version » du service worker (même script, autre version)
    p.evaluate("""async () => {
      const r = await navigator.serviceWorker.register('sw.js?v=ancienne');
      const w = r.installing || r.waiting;
      if (w && w.state !== 'activated') await new Promise((ok) => { w.addEventListener('statechange', () => w.state === 'activated' && ok()); w.postMessage('skipWaiting'); });
    }""")
    p.wait_for_function("navigator.serviceWorker.controller && navigator.serviceWorker.controller.scriptURL.includes('v=ancienne')", timeout=10000)
    # visite suivante : la nouvelle version se télécharge et attend (message de mise à jour)…
    p.reload(); p.wait_for_selector('body.ready', timeout=15000)
    p.wait_for_function("(b) => navigator.serviceWorker.getRegistration().then((r) => !!(r && r.waiting && r.waiting.scriptURL.includes('v=' + b)))", arg=build, timeout=10000)
    # … le message n'est pas suivi ; visite suivante : la version attend toujours, le message doit revenir (défaut de la 2.0.0)
    p.reload(); p.wait_for_selector('body.ready', timeout=15000)
    p.wait_for_selector('.toast .toast-a', timeout=8000)
    assert upd in p.inner_text('.toast'), p.inner_text('.toast')
    assert p.locator('.toast .toast-a').count() == 1
    with p.expect_navigation(timeout=10000):
        p.click('.toast .toast-a')
    p.wait_for_selector('body.ready', timeout=15000)
    p.wait_for_function("(b) => navigator.serviceWorker.controller && navigator.serviceWorker.controller.scriptURL.includes('v=' + b)", arg=build, timeout=10000)
    settle(p, 800)
    assert p.evaluate("navigator.serviceWorker.getRegistration().then((r) => !r.waiting)"), 'plus rien en attente'
    assert p.locator('.toast .toast-a').count() == 0, 'plus de message après la mise à jour'
    assert_clean(p)
    ctx.close()

A11Y = r'''() => {
  const name = (e) => (e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') && document.getElementById(e.getAttribute('aria-labelledby'))?.textContent || e.textContent || e.getAttribute('title') || '').trim();
  const bad = [];
  for (const e of document.querySelectorAll('button, a[href], [role="tab"]')) if (e.offsetParent !== null && !name(e)) bad.push('sans nom : ' + e.outerHTML.slice(0, 90));
  for (const e of document.querySelectorAll('input:not([type="hidden"]), select, textarea')) {
    const ok = e.labels?.length || e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.closest('label');
    if (!ok) bad.push('champ sans étiquette : ' + e.outerHTML.slice(0, 90));
  }
  for (const e of document.querySelectorAll('[id]')) if (document.querySelectorAll('#' + CSS.escape(e.id)).length > 1) bad.push('id en double : ' + e.id);
  // zone de toucher élargie par un pseudo-élément (::before en position absolue, comme le « ? » de l'en-tête) : comptée
  const hit = (e) => {
    const r = e.getBoundingClientRect(), b = getComputedStyle(e, '::before');
    if (b.content === 'none' || b.position !== 'absolute') return r;
    const out = (v) => Math.max(0, -(parseFloat(v) || 0));
    return { width: r.width + out(b.left) + out(b.right), height: r.height + out(b.top) + out(b.bottom) };
  };
  const small = Array.from(document.querySelectorAll('button, a.btn, .tab, .rail-i, .chip, .seg label')).filter((e) => e.offsetParent !== null && !e.closest('.tcard, .toast'))
    .map((e) => [e, hit(e)]).filter(([e, r]) => r.height < 35.5 || r.width < 35.5).map(([e, r]) => `cible ${Math.round(r.width)}×${Math.round(r.height)} : ${e.outerHTML.slice(0, 70)}`);
  return Array.from(new Set(bad.concat(small)));
}'''


@test('accessibilité : noms, étiquettes, id uniques, cibles tactiles, focus visible (écrans de base)')
def t_a11y(b):
    ctx, p = new_page(b)
    assert not p.evaluate(A11Y), p.evaluate(A11Y)
    login(p)
    first_campaign_dashboard(p)
    p.click('.tpl[data-id="complet"]'); settle(p, 700)
    issues = p.evaluate(A11Y); assert not issues, issues
    p.click('[data-a="dash-edit"]'); settle(p)
    issues = p.evaluate(A11Y); assert not issues, issues
    p.click('[data-a="dash-edit"]'); settle(p)
    go(p, '#/c/c_mages00000/settings')
    issues = p.evaluate(A11Y); assert not issues, issues
    # focus visible au clavier
    p.keyboard.press('Tab'); p.keyboard.press('Tab')
    outline = p.evaluate("getComputedStyle(document.activeElement).outlineStyle")
    assert outline != 'none', outline
    go(p, '#/campaigns')
    issues = p.evaluate(A11Y); assert not issues, issues
    ctx.close()


@test('thème automatique : Registre ou Registre de nuit selon l’appareil (2.0)')
def t_auto(b):
    ctx, p = new_page(b, scheme='dark')
    assert 'theme-registre-nuit' in p.evaluate('document.documentElement.className')
    login(p)
    assert 'theme-registre-nuit' in p.evaluate('document.documentElement.className')
    ctx.close()
    ctx, p = new_page(b, scheme='light')
    assert 'theme-registre' in p.evaluate('document.documentElement.className')
    ctx.close()
