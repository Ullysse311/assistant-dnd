# -*- coding: utf-8 -*-
"""2.10 (revue de l'interface) : visite de CHAQUE écran, contre le VRAI serveur (run.py --real).

Toutes les vues enregistrées (src/views/index.js, lues dans l'appli elle-même : une vue ajoutée plus tard est visitée sans
toucher à ce fichier), plus les écrans de détail (une entrée de chaque type courant et des types récents `plan`,
`ambiance`, `follower`, `poll`, une fiche, une carte, une règle, un guide, le journal des versions, chaque section des
réglages…), pour un joueur (remy), un MJ (noah), un administrateur (julien) et un invité (visiteur), au téléphone
(390 px) et au PC (1366 px), en français et en anglais (la langue du compte change avec celle de l'écran : les textes
du serveur suivent). Les pages publiques (connexion, invitation, mot de passe oublié, liens des courriels, écran de
table) sont visitées sans session.

Sur chaque écran : aucune erreur de console, aucun débordement horizontal, aucune clé de traduction brute (`xxx.yyy`,
clé demandée absente du dictionnaire) ni `undefined` / `NaN` / `[object Object]` / `{variable}` non remplacée, un
titre (h1) ; en anglais, aucun terme de jeu marqué français (`lang="fr"`) et aucun mot propre au dictionnaire français
(hors contenu écrit par les membres) ; champs étiquetés, boutons nommés, identifiants uniques, contraste AA ; au
téléphone (écran tactile), aucune cible de moins de 44 px (relevé : shots/visite_cibles_*.txt). Un lien direct vers un
écran ou une fiche refusés à ce rôle peut donner un 403/404 en console quand l'écran dit pourquoi.
Une capture par écran au téléphone (test/e2e/shots/visite_*), réunies en planches (visite_planche_*).
Fiches des types récents : sondage (le sondage, sans « Modifier »), suivant, plan et ambiance (pas de « Modifier »,
retour vers leur écran) ; livre de campagne : le sondage du fil avec ses réponses. Campagne archivée : aucun geste
d'écriture. GDG_VISITE_REPORT=<fichier> : écrit tous les constats au lieu d'échouer (exploration)."""
import glob, json, os, re
from lib import test, new_page, settle, shot, contact_sheet, low_contrast, PASSWORD, ROOT

TOP = 'dialog.sheet[open]:not(.out)'
SEED = {}
REPORT = os.environ.get('GDG_VISITE_REPORT')  # chemin : écrit tous les constats (exploration) au lieu d'échouer au premier


def clean(p):
    # polices bloquées dans le bac à sable, 401 au démarrage sans session
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def open_as(b, user, w=390, h=844, lang='fr'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang, touch=w < 600)  # téléphone : écran tactile (cibles de 44 px)
    p.wait_for_selector('form[data-form="login"]')
    p.fill('#f-username', user); p.fill('#f-password', PASSWORD)
    p.click('form[data-form="login"] button[type="submit"]')
    p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=10000)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    settle(p, 400)
    return ctx, p, p.evaluate("location.hash.split('/')[2]")


def seed(b):
    """Données de la visite (une fois par fichier) : une entrée de chaque type récent, une carte, une expédition."""
    if SEED:
        return SEED
    cn, pn, cid = open_as(b, 'noah', w=1366, h=900, lang='en')
    B = f'/api/campaigns/{cid}'
    try:
        ids = {}
        r = api(pn, 'POST', f'{B}/entries', {'type': 'map', 'title': 'Western Reaches', 'visibility': 'group', 'data': {
            'grid': {'kind': 'hex', 'cols': 6, 'rows': 5, 'cell': 40, 'orient': 'flat', 'ox': 0, 'oy': 0, 'cells': 'p10f10h10', 'feat': 'a' * 30, 'pal': 'terrain'},
            'width': 380, 'height': 380}})
        assert r['status'] == 201, r
        ids['map'] = r['body']['id']
        r = api(pn, 'POST', f'{B}/entries', {'type': 'quest', 'title': 'Find the blue dragon', 'body': 'Rumours point north.', 'visibility': 'group', 'data': {'status': 'open'}})
        assert r['status'] == 201, r
        ids['quest'] = r['body']['id']
        r = api(pn, 'POST', f'{B}/entries', {'type': 'expedition', 'title': 'The Red Dwarf galleries', 'visibility': 'group', 'collab': True,
                                              'data': {'status': 'scheduled', 'gmApproved': True, 'signups': [], 'date': '2030-01-10', 'time': '20:00'}})
        assert r['status'] == 201, r
        ids['expedition'] = r['body']['id']
        r = api(pn, 'POST', f'{B}/scenes', {'title': 'Beach ambush', 'body': 'Giant crabs.', 'visibility': 'gm'})
        assert r['status'] == 201, r
        ids['plan'] = r['body']['id']
        r = api(pn, 'POST', f'{B}/followers', {'expeditionId': ids['expedition'], 'role': 'guard', 'name': 'Bram', 'days': 3, 'show': 'full'})
        assert r['status'] == 201, r
        ids['follower'] = r['body']['items'][0]['id']
        r = api(pn, 'POST', f'{B}/ambiance/items', {'name': 'Stormy night'})
        assert r['status'] == 201, r
        ids['ambiance'] = r['body']['id']
        items = api(pn, 'GET', f'{B}/entries?limit=200')['body']['items']
        for e in items:
            ids.setdefault(e['type'], e['id'])
        chars = api(pn, 'GET', f'{B}/characters')['body']['items']
        ids['chars'] = {c['name']: c['id'] for c in chars}
        SEED.update({'cid': cid, 'ids': ids})
    finally:
        cn.close()
    # un sondage posé par un joueur pendant la soirée en cours (fermé à la main : il reste « du moment »)
    cr, pr, _ = open_as(b, 'remy', w=1366, h=900)
    try:
        r = api(pr, 'POST', f'/api/campaigns/{cid}/polls', {'question': 'On rentre à la guilde ?', 'options': ['Oui', 'Non'], 'duration': 0})
        assert r['status'] == 201, r
        SEED['ids']['poll'] = r['body']['id']
        e = api(pr, 'GET', f"/api/campaigns/{cid}/entries/{r['body']['id']}")['body'] or {}
        assert e.get('sessionId'), 'le sondage de la visite doit être posé pendant la soirée en cours (données de démo)'
    finally:
        cr.close()
    return SEED


_EN = []


def english_words():
    """Vocabulaire anglais des données du SRD (hors champs français) : un mot qui y figure n'est pas « propre au français »."""
    if not _EN:
        words = set()

        def walk(v):
            if isinstance(v, dict):
                for k, x in v.items():
                    if 'fr' not in k.lower():
                        walk(x)
            elif isinstance(v, list):
                for x in v:
                    walk(x)
            elif isinstance(v, str):
                words.update(w.lower() for w in re.findall(r'[A-Za-z]{5,}', v))
        for f in glob.glob(os.path.join(ROOT, 'web', 'data', 'srd-*.json')):
            with open(f, encoding='utf-8') as fh:
                walk(json.load(fh))
        # mots anglais des textes écrits par le serveur qui sont aussi des mots français de l'interface : « third
        # parties » (politique de confidentialité anglaise, services/donnees-perso.js) contre « tes prochaines parties »
        # (souvenirs-saison, lot 9) ; sans eux, l'écran anglais de l'administrateur était signalé à tort
        words.update(['parties'])
        _EN.extend(sorted(words))
    return _EN


def strings_of(v, out):
    if isinstance(v, dict):
        for x in v.values():
            strings_of(x, out)
    elif isinstance(v, list):
        for x in v:
            strings_of(x, out)
    elif isinstance(v, str):
        out.append(v)
    return out


def routes_for(p, role):
    """Adresses à visiter : toutes les vues de la campagne enregistrées dans l'appli, puis les écrans de détail."""
    cid, ids = SEED['cid'], SEED['ids']
    views = p.evaluate("""() => Array.from(window.__GDG.app.views.values()).map((v) => ({ id: v.id, scope: v.scope || 'campaign', roles: v.roles || null, auth: v.auth !== false, bare: v.layout === 'bare' }))""")
    out = []
    for v in sorted(views, key=lambda x: x['id']):
        if not v['auth'] or v['id'] in ('notfound',):
            continue
        if v['scope'] == 'global':
            if v['id'] in ('campaigns', 'double-auth'):
                out.append((v['id'], f"#/{v['id']}", None))
            continue
        if v['id'] in ('e', 'imprimer', 'chronique'):  # écrans de détail seulement (voir plus bas)
            continue
        out.append((v['id'], f"#/c/{cid}/{v['id']}", v['roles']))
    out.append(('settings-global', '#/settings', None))
    C = f'#/c/{cid}'
    tobin = ids['chars'].get('Tobin') or next(iter(ids['chars'].values()))
    saz = ids['chars'].get('Saz')
    detail = [
        ('wiki-npc', f"{C}/wiki/{ids['npc']}"), ('e-quest', f"{C}/e/{ids['quest']}"), ('e-loot', f"{C}/e/{ids['loot']}"),
        ('e-rumor', f"{C}/e/{ids['rumor']}"), ('e-quote', f"{C}/e/{ids['quote']}"), ('e-session', f"{C}/e/{ids['session']}"),
        ('e-poll', f"{C}/e/{ids['poll']}"), ('e-follower', f"{C}/e/{ids['follower']}"), ('e-plan', f"{C}/e/{ids['plan']}"),
        ('e-ambiance', f"{C}/e/{ids['ambiance']}"), ('e-expedition', f"{C}/e/{ids['expedition']}"), ('e-handout', f"{C}/e/{ids['handout']}"),
        ('carte-map', f"{C}/carte/{ids['map']}"), ('fiche-tobin', f"{C}/fiche/{tobin}"), ('fiche-saz', f"{C}/fiche/{saz}"),
        ('chronique-tobin', f"{C}/chronique/{tobin}"), ('imprimer-fiche', f"{C}/imprimer/fiche/{tobin}"), ('livre', f"{C}/livre"),
        ('regles-sort', f"{C}/regles/sort/fireball"), ('regles-monstre', f"{C}/regles/monstre/goblin-warrior"),
        ('aide-joueur', f"{C}/aide/joueur"), ('aide-journal', f"{C}/aide/journal"), ('session-brief', f"{C}/session/brief"),
        ('bilan-stats', f"{C}/bilan/stats"), ('scenes-live', f"{C}/scenes/live"), ('scenes-clues', f"{C}/scenes/clues"),
        ('scenes-plan', f"{C}/scenes/{ids['plan']}"), ('suivants-exp', f"{C}/suivants/{ids['expedition']}"),
    ]
    out += [(k, h, None) for k, h in detail]
    for sec in ('profil', 'connexion', 'apparence', 'des', 'confidentialite', 'notifications', 'securite', 'claude', 'api', 'ia', 'donnees', 'campagne', 'modules', 'admin', 'apropos'):
        out.append((f'settings-{sec}', f'{C}/settings/{sec}', None))
    return out


CHECK = r"""([lang, strip, userWords]) => {
  const D = window.__GDG.i18n.DICTS;
  const out = { issues: [] };
  const add = (s) => out.issues.push(s);
  const view = document.getElementById('view');
  const roots = ['#top', '#subnav', '#view', '#tabs', '#rail'].map((s) => document.querySelector(s)).filter((e) => e && !e.hidden)
    .concat(Array.from(document.querySelectorAll('dialog.sheet[open]')));
  // texte visible (le contenu écrit par les membres est retiré pour la recherche de mots français)
  const textOf = (r, user) => {
    // texte marqué d'une autre langue (« Français » du choix de langue, terme de jeu : vérifié à part) : pas un oubli de traduction
    const skip = user ? `.prose, textarea, input, select, option, [contenteditable], .md, [hidden], script, style, [lang]:not([lang="${lang}"])` : '[hidden], script, style';
    const w = document.createTreeWalker(r, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement?.closest(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    const parts = []; for (let n = w.nextNode(); n; n = w.nextNode()) parts.push(n.nodeValue); return parts.join(' ');
  };
  const attrs = roots.flatMap((r) => Array.from(r.querySelectorAll('[aria-label],[title],[placeholder],[alt]'))).map((e) => ['aria-label', 'title', 'placeholder', 'alt'].map((a) => e.getAttribute(a) || '').join(' ')).join(' \n ');
  const all = roots.map((r) => r.innerText || '').join('\n') + '\n' + attrs;
  // h1 de l'écran (un écran vide, refusé ou en erreur peut n'avoir que son message)
  const h1 = view && view.querySelector('h1');
  if ((!h1 || !h1.textContent.trim()) && !view?.querySelector('.card.empty, [role="alert"], .lazy-fail')) add('pas de titre h1');
  // valeurs mal formées
  for (const re of [/\bundefined\b/, /\bNaN\b/, /\[object Object\]/, /\bnull\b/, /\{[a-zA-Z]+\}/]) {
    const m = all.match(re); if (m) add(`texte « ${m[0]} » : …${all.slice(Math.max(0, m.index - 40), m.index + 30).replace(/\s+/g, ' ')}…`);
  }
  // clés brutes : un texte égal à une clé du dictionnaire
  const keys = new Set(Object.keys(D.fr));
  const raw = new Set();
  for (const m of all.matchAll(/[a-z][\w-]*(?:\.[\w-]+)+/gi)) if (keys.has(m[0])) raw.add(m[0]);
  if (raw.size) add('clé brute : ' + Array.from(raw).slice(0, 6).join(', '));
  // débordement horizontal
  if (document.documentElement.scrollWidth > innerWidth + 1) {
    const wide = Array.from(document.querySelectorAll('body *')).filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('[hidden]'))
      .slice(0, 4).map((e) => e.tagName.toLowerCase() + '.' + String(e.className?.baseVal ?? e.className).trim().replace(/\s+/g, '.') + '→' + Math.round(e.getBoundingClientRect().right));
    add(`débordement ${document.documentElement.scrollWidth} > ${innerWidth} : ${wide.join(' ')}`);
  }
  // accessibilité : noms, étiquettes, identifiants uniques
  const name = (e) => (e.getAttribute('aria-label') || (e.getAttribute('aria-labelledby') && document.getElementById(e.getAttribute('aria-labelledby'))?.textContent) || e.textContent || e.getAttribute('title') || '').trim();
  for (const r of roots) {
    for (const e of r.querySelectorAll('button, a[href], [role="tab"], [role="button"]')) if (e.offsetParent !== null && !name(e) && !e.querySelector('img[alt]:not([alt=""])')) add('sans nom : ' + e.outerHTML.slice(0, 100));
    for (const e of r.querySelectorAll('input:not([type="hidden"]), select, textarea')) {
      if (e.offsetParent === null && e.type !== 'radio' && e.type !== 'checkbox') continue;
      const ok = e.labels?.length || e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.closest('label') || e.getAttribute('title');
      if (!ok) add('champ sans étiquette : ' + e.outerHTML.slice(0, 100));
    }
  }
  const seen = new Set();
  for (const e of document.querySelectorAll('[id]')) { if (seen.has(e.id) && !out.issues.some((x) => x.includes('id en double : ' + e.id))) add('id en double : ' + e.id); seen.add(e.id); }
  // cibles tactiles (téléphone) : relevées à part (out.small)
  if (innerWidth < 600 && matchMedia('(pointer: coarse)').matches) {
    const target = (e) => (e.matches('input[type="checkbox"], input[type="radio"]') && e.closest('label')) || e;
    out.small = roots.flatMap((r) => Array.from(r.querySelectorAll('button, a.btn, [role="button"], .chip, select, input[type="checkbox"], input[type="radio"]')))
      // .top-help : 22 px dessinés, 44 px de cible (::before, aide.css)
      .filter((e) => e.offsetParent !== null && !e.closest('.toast, .prose, #rail') && !e.matches('.top-help'))
      .map((e) => [e, target(e).getBoundingClientRect()]).filter(([e, r]) => (r.height < 43.5 || r.width < 43.5) && r.width > 0)
      .map(([e, r]) => `${Math.round(r.width)}×${Math.round(r.height)} ${e.tagName.toLowerCase()}.${String(e.className).trim().replace(/\s+/g, '.')}${e.dataset.a ? '[' + e.dataset.a + ']' : ''}`);
  }
  // anglais : aucun terme de jeu marqué français, aucun mot propre au dictionnaire français (hors contenu des membres)
  if (lang === 'en') {
    const frTerms = roots.flatMap((r) => Array.from(r.querySelectorAll('.term[lang="fr"], .term [lang="fr"], .term-fr'))).filter((e) => e.offsetParent !== null);
    if (frTerms.length) add('terme français en anglais : ' + frTerms.slice(0, 4).map((e) => e.textContent.trim().slice(0, 40)).join(' | '));
    if (!window.__frOnly) {
      const words = (s) => String(s).replace(/\{\w+\}/g, ' ').match(/[A-Za-zÀ-ÿœŒ]{5,}/g) || [];
      const flat = (v) => (v && typeof v === 'object' ? Object.values(v).join(' ') : String(v));
      const en = new Set(Object.values(D.en).flatMap((v) => words(flat(v)).map((w) => w.toLowerCase())).concat(window.__enWords || []));
      window.__frOnly = new Set(Object.values(D.fr).flatMap((v) => words(flat(v))).filter((w) => !en.has(w.toLowerCase()) && /[a-zà-ÿ]/.test(w)));
    }
    let txt = roots.map((r) => textOf(r, true)).join('\n') + '\n' + attrs;
    for (const s of strip) if (s && s.length > 2) txt = txt.split(s).join(' ');
    const user = new Set(userWords);
    const hits = new Set();
    for (const m of txt.matchAll(/[A-Za-zÀ-ÿœŒ]{5,}/g)) if (window.__frOnly.has(m[0]) && !user.has(m[0].toLowerCase())) hits.add(txt.slice(Math.max(0, m.index - 25), m.index + m[0].length + 15).replace(/\s+/g, ' '));
    const acc = (txt.match(/[^\s]*[éèêàùçôîœ«»][^\s]*/g) || []).filter((w) => !(w.match(/[A-Za-zÀ-ÿœŒ]+/g) || []).every((x) => user.has(x.toLowerCase())));
    if (hits.size) add('mot français : ' + Array.from(hits).slice(0, 5).join(' | '));
    if (acc.length) add('accent en anglais : ' + Array.from(new Set(acc)).slice(0, 6).join(' | '));
  }
  return out;
}"""


def wait_ready(p):
    """L'écran a fini de charger (vue à la demande, squelettes) ; sinon le constat le dira."""
    try:
        p.wait_for_function("() => !document.querySelector('#view .lazy-wait, #view [aria-busy=\"true\"]')", timeout=8000)
    except Exception:  # noqa: BLE001
        return False
    settle(p, 250)
    return True


def strip_list(p):
    """Contenu écrit par les membres (titres d'entrées, noms) : retiré avant de chercher des mots français ; et les mots
    de tout ce qu'ils ont écrit (corps, données des entrées, fiches, fil de la séance), qui ne comptent pas comme
    « mot français de l'interface »."""
    cid = SEED['cid']
    out = api(p, 'GET', f'/api/campaigns/{cid}/entries?limit=500')['body'] or {}
    names = [e.get('title') or '' for e in out.get('items', [])]
    chars = (api(p, 'GET', f'/api/campaigns/{cid}/characters')['body'] or {}).get('items', [])
    names += [c.get('name') or '' for c in chars]
    texts = strings_of(out, []) + strings_of(chars, [])
    sid = SEED['ids'].get('session')
    if sid:
        texts += strings_of(api(p, 'GET', f'/api/campaigns/{cid}/sessions/{sid}/feed')['body'] or {}, [])
    camp = api(p, 'GET', f'/api/campaigns/{cid}')['body'] or {}
    names += [camp.get('name') or '', (camp.get('settings') or {}).get('guildName') or '']
    names += [m.get('displayName') or '' for m in (api(p, 'GET', f'/api/campaigns/{cid}/members')['body'] or {}).get('items', [])]
    names += ['Rémy', 'Mages de Toulouse', 'Grimoire de la Guilde', 'Français', 'English']
    words = sorted(set(w.lower() for t in texts + names for w in re.findall(r'[A-Za-zÀ-ÿœŒ]+', t)))
    return sorted(set(n for n in names if n), key=len, reverse=True), words


HANDLED = "#view [data-key='gm-only'], #view .card.empty, #view [role='alert'], #view .wk-error, #view .lazy-fail, #view [data-key='tv-bad']"


def check_screen(p, label, lang, strip, uwords, found, small, key):
    ok = wait_ready(p)
    if p.locator(TOP).count() and key != 'dashboard':
        p.keyboard.press('Escape')
    res = p.evaluate(CHECK, [lang, strip, uwords])
    if not ok:
        res['issues'].append('chargement sans fin (squelette ou vue à la demande)')
    miss = p.evaluate('Array.from(window.__GDG?.i18n?.missing || [])')
    if miss:
        res['issues'].append('clé absente du dictionnaire : ' + ', '.join(miss[:6]))
    clean(p)
    # lien direct vers un écran ou une fiche refusés à ce rôle : 403/404 attendus quand l'écran dit pourquoi
    if p.errors and all(re.search(r'status of 40[34]', e) for e in p.errors) and p.locator(HANDLED).count():
        p.errors.clear()
    if p.errors:
        res['issues'].append('console : ' + ' | '.join(e[:200] for e in p.errors[:3]))
    lc = low_contrast(p)
    if lc:
        res['issues'].append('contraste : ' + ' | '.join(lc[:4]))
    for i in res['issues']:
        found.append(f'{label} : {i}')
    for t in res.get('small') or []:
        small.setdefault(t, set()).add(key)


def expect(p, found, label, cond, what):
    if not cond:
        found.append(f'{label} : {what}')


def specific(p, role, key, label, found):
    """Constats propres à un écran (revue 2.10) : fiches des types récents, sondage du livre."""
    gm = role == 'gm'
    if key == 'e-poll':
        expect(p, found, label, p.locator("#view [data-key='wk-poll'] .pl-q").count() == 1, 'fiche du sondage sans le sondage')
        expect(p, found, label, p.locator('#view [data-a="wk-edit"]').count() == 0, 'fiche du sondage avec « Modifier » (refusé par le serveur)')
    if gm and key in ('e-follower', 'e-plan', 'e-ambiance'):
        expect(p, found, label, p.locator('#view [data-a="wk-edit"]').count() == 0, f'{key} : « Modifier » refusé par le serveur')
        expect(p, found, label, p.locator('#view .wk-head .wk-back').count() == 1, f'{key} : pas de retour vers son écran')
    if key == 'livre':
        expect(p, found, label, p.locator('#view .ou-bpoll li').count() >= 2, 'livre : le sondage du fil sans ses réponses')
        if p.locator('#view .ou-bpoll').count() and p.viewport_size['width'] < 600:
            p.locator('#view .ou-bpoll').first.scroll_into_view_if_needed()
            shot(p, 'visite_livre_sondage')


def visit_all(b, user, role, combos, tag):
    seed(b)
    found, small = [], {}
    shots = []
    for (w, lang) in combos:
        ctx, p, cid = open_as(b, user, w=w, h=844 if w < 600 else 900, lang=lang)
        try:
            assert api(p, 'PATCH', '/api/me', {'lang': lang})['status'] == 200
            # vrai rechargement : textes du serveur dans la langue du compte
            p.evaluate(f"location.hash = '#/c/{cid}'")
            p.reload()
            p.wait_for_selector('body.ready', timeout=15000)
            p.evaluate('(w) => { window.__enWords = w; }', english_words())
            p.evaluate(f"window.__GDG.i18n.setLang('{lang}')")
            settle(p, 500)
            strip, uwords = strip_list(p)
            for key, h, roles in routes_for(p, role):
                p.errors.clear()
                p.evaluate('window.__GDG.i18n.missing.clear()')
                p.evaluate(f'location.hash = {json.dumps(h)}')
                settle(p, 300)
                label = f'{tag} {w} {lang} {key}'
                check_screen(p, label, lang, strip, uwords, found, small, key)
                specific(p, role, key, label, found)
                if w < 600:
                    shots.append(shot(p, f'visite_{tag}_{key}'))
        finally:
            ctx.close()
    report(found, small, tag, shots)


def report(found, small, tag, shots):
    if shots:
        for i in range(0, len(shots), 24):
            contact_sheet(shots[i:i + 24], f'visite_planche_{tag}_{i // 24 + 1}', cols=6, width=220)
    # cibles tactiles de moins de 44 px au téléphone (écran tactile) : relevé dans un fichier, et constat
    with open(os.path.join(ROOT, 'test', 'e2e', 'shots', f'visite_cibles_{tag}.txt'), 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(f'{k} ({", ".join(sorted(v)[:8])})' for k, v in sorted(small.items())) + '\n')
    found += [f'{tag} 390 : cible de moins de 44 px au doigt : {k} ({", ".join(sorted(v)[:4])})' for k, v in sorted(small.items())]
    if REPORT:
        with open(REPORT, 'a', encoding='utf-8') as fh:
            fh.write(f'\n## {tag}\n' + '\n'.join(found) + '\n### cibles < 44 px\n' + '\n'.join(f'{k} ({", ".join(sorted(v)[:8])})' for k, v in sorted(small.items())) + '\n')
        return
    assert not found, f'{len(found)} constat(s) :\n' + '\n'.join(found[:40])


@test('visite : chaque écran du joueur (remy) au téléphone en français puis au PC en anglais', real=True)
def t_joueur(b):
    visit_all(b, 'remy', 'player', [(390, 'fr'), (1366, 'en')], 'joueur')


@test('visite : chaque écran du MJ (noah) au téléphone en anglais puis au PC en français', real=True)
def t_mj(b):
    visit_all(b, 'noah', 'gm', [(390, 'en'), (1366, 'fr')], 'mj')


@test('visite : chaque écran de l’administrateur (julien) au téléphone en français puis au PC en anglais', real=True)
def t_admin(b):
    visit_all(b, 'julien', 'player', [(390, 'fr'), (1366, 'en')], 'admin')


@test('visite : chaque écran de l’invité (visiteur) au téléphone en anglais puis au PC en français', real=True)
def t_invite(b):
    visit_all(b, 'visiteur', 'guest', [(390, 'en'), (1366, 'fr')], 'invite')


@test('visite : pages publiques sans session (connexion, invitation, mot de passe oublié, liens des courriels, écran de table)', real=True)
def t_public(b):
    found, small, shots = [], {}, []
    pages = [('login', '#/login'), ('invite', '#/invite/AAAA-BBBB-CCCC'), ('oubli', '#/oubli'), ('reset', '#/reset/abcdefabcdefabcdef'),
             ('courriel', '#/courriel/abcdefabcdefabcdef'), ('desinscription', '#/desinscription/abcdefabcdefabcdef'), ('tv', '#/tv/abcdefabcdefabcdef')]
    for (w, lang) in [(390, 'fr'), (390, 'en'), (1366, 'en')]:
        ctx, p = new_page(b, w=w, h=844 if w < 600 else 900, real=True, lang=lang, touch=w < 600)
        try:
            p.evaluate('(w) => { window.__enWords = w; }', english_words())
            for key, h in pages:
                p.errors.clear()
                p.evaluate('window.__GDG?.i18n?.missing?.clear()')
                p.evaluate(f'location.hash = {json.dumps(h)}')
                settle(p, 400)
                label = f'public {w} {lang} {key}'
                check_screen(p, label, lang, [], [], found, small, key)
                if w < 600 and lang == 'fr':
                    shots.append(shot(p, f'visite_public_{key}'))
        finally:
            ctx.close()
    report(found, small, 'public', shots)


@test('visite : campagne archivée — lecture seule, plus de gestes d’écriture (carnet, wiki, quêtes, fiche, barre de commande)', real=True)
def t_archivee(b):
    seed(b)
    cid = SEED['cid']
    cn, pn, _ = open_as(b, 'noah', w=1366, h=900)
    try:
        assert api(pn, 'POST', f'/api/campaigns/{cid}/lifecycle/archive')['status'] == 200
        cr, pr, _ = open_as(b, 'remy', w=390, h=844)
        try:
            pr.wait_for_selector('#top .cv-archbar', timeout=8000)
            # 4.0 premium : la barre de commande est rangée dans le menu « … » de l'en-tête
            pr.click('#top [data-a="menu-open"]'); pr.wait_for_selector('dialog.sheet[open] .menu-sheet', timeout=3000)
            assert pr.locator('[data-a="cmd-open"]').count() == 0, 'barre de commande dans une campagne archivée'
            pr.keyboard.press('Escape'); pr.wait_for_timeout(300)
            checks = [('carnet', '[data-form="c-add"], [data-a="c-focus"]'), ('wiki', '[data-a="wk-new"]'), ('quetes', '[data-a="wk-q-new"]'),
                      ('moi', '[data-form="moi-note"]'), ('fiche', '[data-a="esp-new-char"], [data-a="f-edit"], [data-a="f-short"], [data-a="f-res"]'),
                      ('expeditions', '[data-a="exp-new"]'), ('documents', '[data-a="doc-new"]')]
            for view, sel in checks:
                pr.evaluate(f"location.hash = '#/c/{cid}/{view}'")
                settle(pr, 400)
                wait_ready(pr)
                # masqué ou désactivé
                live = pr.evaluate("(s) => Array.from(document.querySelectorAll('#view :is(' + s + ')')).filter((e) => !e.disabled).map((e) => e.outerHTML.slice(0, 120))", sel)
                assert not live, f'{view} : geste d’écriture visible dans une campagne archivée : {live[:3]}'
                if view in ('carnet', 'wiki'):
                    shot(pr, f'visite_archivee_{view}')
            pr.evaluate(f"location.hash = '#/c/{cid}/boite'")
            settle(pr, 400)
            wait_ready(pr)
            assert pr.locator('#view [data-form="box-write"]').count() == 0, 'boîte Au MJ : formulaire dans une campagne archivée'
            ro = pr.evaluate("window.__GDG.i18n.t('cv.archived.sub')")  # la langue du compte dépend des visites précédentes
            assert ro in pr.inner_text('#view'), f'boîte Au MJ : pas de « {ro} »'
        finally:
            cr.close()
    finally:
        api(pn, 'POST', f'/api/campaigns/{cid}/lifecycle/unarchive')
        cn.close()
