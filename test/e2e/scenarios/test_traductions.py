# -*- coding: utf-8 -*-
"""4.2 (chantier traductions) : parcours automatique des deux langues contre le VRAI serveur (run.py --real).

Une table bilingue : chaque joueur lit l'appli dans sa langue. Ce parcours visite, pour un compte en anglais (sarah) et
un compte en français (remy), chaque écran des deux campagnes (la campagne de démo avec son MJ et une campagne tenue par
les joueurs), les fiches de règles du SRD 5.2.1 de chaque genre (en tête : guerrier, moine, roublard ; tieffelin, orc,
halfelin ; leurs aptitudes, dons, historiques, bottes, équipement), les fiches de personnage, la montée de niveau et la
création guidée (espèce, historique, classe), au PC (1366 px).

Sur chaque écran (texte visible, étiquettes, titres et infobulles ; contenu écrit par les membres retiré) :
- en anglais : aucun mot propre au français (dictionnaire français et textes français du SRD), aucun accent français,
  aucun élément marqué `lang="fr"` hors du choix de langue ;
- en français : aucun mot propre à l'anglais (dictionnaire anglais et textes anglais du SRD, hors termes de jeu marqués
  `lang="en"` : ils suivent la préférence termsStyle, c'est voulu) et aucun texte de règles laissé en anglais (élément
  `lang="en"` de plus de trois mots hors des termes de jeu).
GDG_TRAD_REPORT=<fichier> : écrit tous les constats (audit) au lieu d'échouer."""
import glob, json, os, re
from lib import test, new_page, login, settle, go, fiche_menu, no_overflow, assert_clean, PASSWORD, ROOT

REPORT = os.environ.get('GDG_TRAD_REPORT')
S = 'dialog.sheet[open]'
SEED = {}


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


_VOC = {}


def vocab():
    """Mots (5 lettres et plus) des données du SRD : anglais (champs hors « fr ») et français (champs « fr », web/data/fr)."""
    if not _VOC:
        en, fr = set(), set()

        def walk(v, into, skip_fr):
            if isinstance(v, dict):
                for k, x in v.items():
                    if skip_fr and 'fr' in k.lower():
                        walk(x, fr, False)
                    elif k == 'vf':
                        walk(x, fr, False)
                    else:
                        walk(x, into, skip_fr)
            elif isinstance(v, list):
                for x in v:
                    walk(x, into, skip_fr)
            elif isinstance(v, str):
                into.update(w.lower() for w in re.findall(r'[A-Za-zÀ-ÿœŒ]{3,}', v))
        # srd-index.json : rangées [genre, id, anglais, français, …] sans clés : hors du vocabulaire anglais (ses noms
        # français et anciens noms y entreraient)
        for f in glob.glob(os.path.join(ROOT, 'web', 'data', 'srd-*.json')):
            if f.endswith('srd-index.json'):
                continue
            with open(f, encoding='utf-8') as fh:
                walk(json.load(fh), en, True)
        for f in glob.glob(os.path.join(ROOT, 'web', 'data', 'fr', '*.json')) + [os.path.join(ROOT, 'web', 'data', 'lexique.json')]:
            with open(f, encoding='utf-8') as fh:
                walk(json.load(fh), fr, False)
        _VOC['en'] = sorted(en)
        _VOC['fr'] = sorted(fr)
    return _VOC


CHECK = r"""([lang, strip, userWords, voc]) => {
  const D = window.__GDG.i18n.DICTS;
  const issues = [];
  const roots = ['#top', '#subnav', '#view', '#tabs', '#rail'].map((s) => document.querySelector(s)).filter((e) => e && !e.hidden)
    .concat(Array.from(document.querySelectorAll('dialog.sheet[open]')));
  const other = lang === 'en' ? 'fr' : 'en';
  // texte visible hors saisies et hors éléments marqués d'une autre langue (termes de jeu : préférence du joueur)
  const skip = `textarea, input, select, option, [contenteditable], [hidden], script, style, [lang]:not([lang="${lang}"])`;
  const textOf = (r) => {
    const w = document.createTreeWalker(r, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement?.closest(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    const parts = []; for (let n = w.nextNode(); n; n = w.nextNode()) parts.push(n.nodeValue); return parts.join(' ');
  };
  // boutons « prononcer / copier » d'une phrase à dire en anglais à la table : leur étiquette cite la phrase (voulu)
  const attrs = roots.flatMap((r) => Array.from(r.querySelectorAll('[aria-label],[title],[placeholder],[alt]')))
    .filter((e) => !e.closest(`[lang]:not([lang="${lang}"])`) && !e.matches('[data-a="reg-speak"], [data-a="ou-copy"], [data-text]'))
    .map((e) => ['aria-label', 'title', 'placeholder', 'alt'].map((a) => e.getAttribute(a) || '').join(' ')).join(' \n ');
  let txt = roots.map((r) => textOf(r)).join('\n') + '\n' + attrs;
  for (const s of strip) if (s && s.length > 2) txt = txt.split(s).join(' ');
  const user = new Set(userWords);
  if (!window.__only || window.__onlyLang !== lang) {
    const words = (s) => String(s).replace(/\{\w+\}/g, ' ').match(/[A-Za-zÀ-ÿœŒ]{3,}/g) || [];
    const flat = (v) => (v && typeof v === 'object' ? Object.values(v).join(' ') : String(v));
    const mine = new Set(Object.values(D[lang]).flatMap((v) => words(flat(v)).map((w) => w.toLowerCase())).concat(voc[lang]));
    const theirs = Object.values(D[other]).flatMap((v) => words(flat(v)).map((w) => w.toLowerCase())).concat(voc[other]);
    window.__only = new Set(theirs.filter((w) => !mine.has(w) && /[a-zà-ÿ]/.test(w)));
    window.__mine = mine;
    window.__onlyLang = lang;
  }
  const hits = new Set();
  // terme de jeu en texte simple selon termsStyle (« Bludgeoning (Contondant) », « Darkvision (18 m) (Vision dans le
  // noir) ») : le mot anglais suivi, dans le même groupe, d'une parenthèse dans la langue du lecteur est voulu
  const ownParen = (s) => /[éèêàùçôîœâû]/.test(s) || (s.match(/[A-Za-zÀ-ÿœŒ]{3,}/g) || []).some((x) => window.__mine.has(x.toLowerCase()) && !window.__only.has(x.toLowerCase()));
  const pairTerm = (i) => { const m2 = /^[^.()·|;!?\n]*?(?:\([^()]*\d[^()]*\)\s*)?\(([^()]+)\)/.exec(txt.slice(i, i + 90)); return lang === 'fr' && !!m2 && ownParen(m2[1]); };
  for (const m of txt.matchAll(/[A-Za-zÀ-ÿœŒ]{5,}/g)) {
    const w = m[0].toLowerCase();
    if (window.__only.has(w) && !user.has(w) && !pairTerm(m.index)) hits.add(txt.slice(Math.max(0, m.index - 30), m.index + m[0].length + 20).replace(/\s+/g, ' ').trim());
  }
  if (hits.size) issues.push(`mot ${other === 'fr' ? 'français' : 'anglais'} : ` + Array.from(hits).slice(0, 6).join(' | '));
  if (lang === 'en') {
    const acc = (txt.match(/[^\s]*[éèêàùçôîœ«»][^\s]*/g) || []).filter((w) => !(w.match(/[A-Za-zÀ-ÿœŒ]+/g) || []).every((x) => user.has(x.toLowerCase())));
    if (acc.length) issues.push('accent en anglais : ' + Array.from(new Set(acc)).slice(0, 6).join(' | '));
  }
  // texte marqué de l'autre langue (hors termes de jeu, choix de langue, contenu des membres) : texte resté non traduit
  const marked = roots.flatMap((r) => Array.from(r.querySelectorAll(`[lang="${other}"]`)))
    .filter((e) => e.offsetParent !== null && !e.closest('.term, option, select, .lang-pick, [data-key="lang"], [data-member], .ou-attrib, .vis-attrib') && !e.classList.contains('term'))
    // phrase à dire en anglais à la table (lexique, fiche : boutons prononcer / copier à côté) : voulu
    .filter((e) => !e.closest('li, .reg-phrase, .sv-say')?.querySelector('.reg-say, [data-a="reg-speak"], [data-a="ou-copy"]'))
    .filter((e) => !e.parentElement?.closest(`[lang="${other}"]`))
    .map((e) => e.textContent.replace(/\s+/g, ' ').trim())
    .filter((s) => s.split(' ').length > 3 && !strip.some((x) => x && s.includes(x)));
  if (marked.length) issues.push(`texte en ${other === 'fr' ? 'français' : 'anglais'} (lang="${other}") : ` + marked.slice(0, 4).map((s) => s.slice(0, 90)).join(' | '));
  return issues;
}"""


def wait_ready(p):
    try:
        p.wait_for_function("() => !document.querySelector('#view .lazy-wait, #view [aria-busy=\"true\"]')", timeout=8000)
    except Exception:  # noqa: BLE001
        return False
    settle(p, 250)
    return True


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


def strip_list(p, cid):
    """Contenu écrit par les membres (titres, noms, corps, fiches) : ni français ni anglais « de l'interface »."""
    out = api(p, 'GET', f'/api/campaigns/{cid}/entries?limit=500')['body'] or {}
    names = [e.get('title') or '' for e in out.get('items', [])]
    chars = (api(p, 'GET', f'/api/campaigns/{cid}/characters')['body'] or {}).get('items', [])
    names += [c.get('name') or '' for c in chars]
    texts = strings_of(out, []) + strings_of(chars, [])
    for c in chars:
        full = api(p, 'GET', f"/api/campaigns/{cid}/characters/{c['id']}")['body'] or {}
        sheet = full.get('sheet') or {}
        # objets, notes et textes saisis par le joueur (les données SRD de la fiche gardent leur langue d'origine)
        texts += strings_of({k: sheet.get(k) for k in ('notes', 'inventory', 'journal', 'story', 'bio', 'appearance', 'allies', 'name')}, [])
    camp = api(p, 'GET', f'/api/campaigns/{cid}')['body'] or {}
    names += [camp.get('name') or '', (camp.get('settings') or {}).get('guildName') or '', (camp.get('settings') or {}).get('mjHors') or '']
    names += [m.get('displayName') or '' for m in (api(p, 'GET', f'/api/campaigns/{cid}/members')['body'] or {}).get('items', [])]
    names += ['Rémy', 'Mages de Toulouse', 'Grimoire de la Guilde', 'Guild Grimoire', 'Français', 'English', 'Entre nous']
    words = sorted(set(w.lower() for t in texts + names for w in re.findall(r'[A-Za-zÀ-ÿœŒ]+', t)))
    return sorted(set(n for n in names if n), key=len, reverse=True), words


# exceptions motivées : (écran, texte du constat, raison)
EXCEPTIONS = [
    (r' aide$', r'^mot anglais : [^|]*flurry[^|]*$', 'aide de la barre de commande : « flurry » est un raccourci accepté tel quel par le parseur (shared/rules/parser.js)'),
]


def check(p, label, lang, ctxs, found):
    wait_ready(p)
    strip, uwords = ctxs
    for i in p.evaluate(CHECK, [lang, strip, uwords, vocab()]):
        if any(re.search(a, label) and re.search(b, i) for a, b, _ in EXCEPTIONS):
            continue
        found.append(f'{label} : {i}')
    miss = p.evaluate('Array.from(window.__GDG?.i18n?.missing || [])')
    if miss:
        found.append(f'{label} : clé absente : ' + ', '.join(miss[:6]))
        p.evaluate('window.__GDG.i18n.missing.clear()')


def self_test(p, lang, ctxs):
    """Le détecteur voit bien une phrase de l'autre langue (sinon un parcours « sans constat » ne prouverait rien)."""
    probe = 'Ton personnage récupère ses emplacements de sorts après un repos long' if lang == 'en' else 'Your character regains spent spell slots when finishing a long rest'
    p.evaluate("(t) => { const e = document.createElement('p'); e.id = 'trad-probe'; e.textContent = t; document.querySelector('#view').appendChild(e); }", probe)
    got = p.evaluate(CHECK, [lang, ctxs[0], ctxs[1], vocab()])
    p.evaluate("() => document.getElementById('trad-probe')?.remove()")
    assert any(('mot français' if lang == 'en' else 'mot anglais') in g for g in got), f'détecteur aveugle ({lang}) : {got}'


def open_as(b, user, lang):
    ctx, p = new_page(b, w=1366, h=900, real=True, lang=lang)
    login(p, user)
    assert api(p, 'PATCH', '/api/me', {'lang': lang})['status'] == 200
    p.reload()
    p.wait_for_selector('body.ready', timeout=15000)
    p.evaluate(f"window.__GDG.i18n.setLang('{lang}')")
    settle(p, 400)
    return ctx, p


def seed(b):
    """Une campagne tenue par les joueurs (sarah l'organise, remy y joue) et, dans les deux campagnes, un guerrier
    tieffelin (sarah) et un roublard halfelin (remy) ; la campagne de démo a déjà un moine orc (remy)."""
    if SEED:
        return SEED
    ca, pa = new_page(b, real=True)
    login(pa, 'julien')
    users = api(pa, 'GET', '/api/admin/users')['body']
    items = users['items'] if isinstance(users, dict) else users
    sarah = next(u['id'] for u in items if u['username'] == 'sarah')
    assert api(pa, 'POST', f'/api/admin/campaign-rights/{sarah}', {'confirm': True, 'maxCampaigns': 1})['status'] == 200
    main = next(c['id'] for c in api(pa, 'GET', '/api/campaigns')['body']['items'] if c['name'] == 'Mages de Toulouse')
    ca.close()
    cs, ps = new_page(b, real=True, lang='en')
    login(ps, 'sarah')
    c2 = api(ps, 'POST', '/api/campaigns/entre-joueurs', {'name': 'Entre nous', 'mjHors': 'Max'})
    assert c2['status'] == 201, c2
    cj = c2['body']['id']
    inv = api(ps, 'POST', f'/api/campaigns/{cj}/invites', {'role': 'player'})['body']
    cr, pr = new_page(b, real=True)
    login(pr, 'remy')
    assert api(pr, 'POST', f"/api/invites/{inv['token']}/accept", {})['status'] == 201
    chars = {}
    for cid in (main, cj):
        r = api(ps, 'POST', f'/api/campaigns/{cid}/characters', {'name': 'Ilsa', 'shareGroup': 'full', 'options': {'class': 'fighter', 'subclass': 'champion', 'species': 'tiefling', 'level': 3}})
        assert r['status'] == 201, r
        chars[(cid, 'sarah')] = r['body']['id']
        r = api(pr, 'POST', f'/api/campaigns/{cid}/characters', {'name': 'Pip', 'shareGroup': 'full', 'options': {'class': 'rogue', 'subclass': 'thief', 'species': 'halfling', 'level': 3}})
        assert r['status'] == 201, r
        chars[(cid, 'remy')] = r['body']['id']
    cs.close(); cr.close()
    SEED.update({'main': main, 'joueurs': cj, 'chars': chars})
    return SEED


# fiches de règles visitées : les priorités de la table (guerrier, moine, roublard ; tieffelin, orc, halfelin) puis un
# exemple de chaque genre de l'index
PRIORITY = [('classe', 'fighter'), ('classe', 'monk'), ('classe', 'rogue'), ('espece', 'tiefling'), ('espece', 'orc'), ('espece', 'halfling'),
            ('espece', 'elf'), ('espece', 'dragonborn'), ('sousclasse', 'champion'), ('sousclasse', 'warrior-of-the-open-hand'), ('sousclasse', 'thief'),
            ('aptitude', 'fighter-second-wind'), ('aptitude', 'monk-martial-arts'), ('aptitude', 'rogue-sneak-attack'), ('aptitude', 'life-domain-spells'),
            ('don', 'alert'), ('don', 'savage-attacker'), ('don', 'grappler'), ('maitrise', 'vex'), ('propriete', 'finesse'),
            ('equipement', 'longsword'), ('equipement', 'chain-mail'), ('equipement', 'thieves-tools'), ('equipement', 'burglars-pack'),
            ('objet', 'bag-of-holding'), ('sort', 'fireball'), ('monstre', 'goblin-warrior'), ('poison', 'assassins-blood')]


def rules_pages():
    with open(os.path.join(ROOT, 'web', 'data', 'srd-index.json'), encoding='utf-8') as fh:
        idx = json.load(fh)
    seen = {k for k, _ in PRIORITY}
    out = list(PRIORITY)
    for r in idx:
        if r[0] not in seen:
            seen.add(r[0]); out.append((r[0], r[1]))
    return out


def views_of(p):
    return [v['id'] for v in sorted(p.evaluate("""() => Array.from(window.__GDG.app.views.values()).map((v) => ({ id: v.id, scope: v.scope || 'campaign', auth: v.auth !== false }))"""), key=lambda x: x['id'])
            if v['auth'] and v['scope'] != 'global' and v['id'] not in ('notfound', 'e', 'imprimer', 'chronique')]


def first_radio(p, name):
    if p.locator(f'{S} input[name="{name}"]:checked').count():
        return
    loc = p.locator(f'{S} label:has(input[name="{name}"])')
    if loc.count():
        loc.first.click(); settle(p, 150)


def open_details(p):
    p.evaluate("document.querySelectorAll('dialog.sheet[open] details, #view details').forEach((d) => { d.open = true; })")
    settle(p, 150)


def creation(p, label, lang, ctxs, found):
    """Création guidée : espèces (tieffelin, orc, halfelin), historiques (criminel, soldat), classes (guerrier, moine,
    roublard), avec leurs textes dépliés ; puis abandon (rien n'est créé)."""
    if p.locator('[data-a="f-menu"]').count():
        fiche_menu(p, 'esp-new-char')
    else:
        p.click('[data-a="esp-new-char"] >> nth=0')
    p.wait_for_selector(S)
    p.fill(f'{S} #f-name', 'Essai')
    p.click(f'{S} [data-sa="next"]'); settle(p, 600)
    p.wait_for_selector('dialog.sheet[open].g2-create', timeout=8000)
    for sp in ('tiefling', 'orc', 'halfling'):
        p.click(f'{S} label:has(input[name="species"][value="{sp}"])'); settle(p, 300)
        open_details(p)
        check(p, f'{label} création espèce {sp}', lang, ctxs, found)
    for n in ['size', 'o-legacy']:
        first_radio(p, n)
    p.click(f'{S} [data-sa="next"]'); settle(p, 400)
    for bg in ('criminal', 'soldier', 'acolyte', 'sage'):
        p.click(f'{S} label:has(input[name="bg"][value="{bg}"])'); settle(p, 300)
        first_radio(p, 'gs')
        open_details(p)
        check(p, f'{label} création historique {bg}', lang, ctxs, found)
    p.click(f'{S} [data-sa="next"]'); settle(p, 400)
    for cl in ('fighter', 'monk', 'rogue'):
        p.click(f'{S} label:has(input[name="cls"][value="{cl}"])'); settle(p, 300)
        open_details(p)
        check(p, f'{label} création classe {cl}', lang, ctxs, found)
        # bottes d'arme du guerrier : leur nom dans la langue du joueur (« Slow » restait en anglais, mot trop court
        # pour le détecteur)
        if cl == 'fighter' and p.locator(f'{S} [data-key="cl-wm"]').count():
            wm = p.inner_text(f'{S} [data-key="cl-wm"]')
            want = 'Ralentissement' if lang == 'fr' else 'Slow'
            if want not in wm:
                found.append(f'{label} création classe fighter : botte « {want} » absente : {wm[:160]}')
    p.keyboard.press('Escape'); settle(p, 300)
    if p.locator(S).count():
        p.keyboard.press('Escape'); settle(p, 300)


def level_up(p, label, lang, ctxs, found):
    """Montée de niveau d'un personnage du joueur : chaque étape vérifiée, puis abandon."""
    p.click('[data-a="f-lvl"]'); p.wait_for_selector(f'{S}.g2-sheet'); settle(p, 600)
    for i in range(6):
        open_details(p)
        check(p, f'{label} montée étape {i + 1}', lang, ctxs, found)
        first_radio(p, 'sub')
        if p.locator(f'{S} input[name="feat"]').count() and not p.locator(f'{S} input[name="feat"]:checked').count():
            p.click(f'{S} label:has(input[name="feat"][value="later"])'); settle(p, 150)
        if p.locator(f'{S} [data-sa="go"]').count() or not p.locator(f'{S} [data-sa="next"]').count():
            break
        p.click(f'{S} [data-sa="next"]'); settle(p, 300)
    p.keyboard.press('Escape'); settle(p, 300)


def walk(b, user, lang, found, cids, chars):
    seed(b)
    ctx, p = open_as(b, user, lang)
    try:
        for name, cid in cids:
            go(p, f'#/c/{cid}'); settle(p, 600)
            ctxs = strip_list(p, cid)
            tag = f'{user} {lang} {name}'
            self_test(p, lang, ctxs)
            for v in views_of(p):
                p.errors.clear()
                go(p, f'#/c/{cid}/{v}')
                check(p, f'{tag} {v}', lang, ctxs, found)
            for kind, rid in rules_pages():
                go(p, f'#/c/{cid}/regles/{kind}/{rid}')
                open_details(p)
                check(p, f'{tag} règles {kind}/{rid}', lang, ctxs, found)
            for (c, _), ch in chars.items():
                if c != cid:
                    continue
                go(p, f'#/c/{cid}/fiche/{ch}'); settle(p, 400)
                open_details(p)
                check(p, f'{tag} fiche {ch}', lang, ctxs, found)
            mine = chars.get((cid, user))
            if mine:
                go(p, f'#/c/{cid}/fiche/{mine}'); settle(p, 500)
                for flow in (level_up, creation):
                    try:
                        flow(p, tag, lang, ctxs, found)
                    except Exception as e:  # noqa: BLE001 : un parcours bloqué est un constat, pas un arrêt du reste
                        found.append(f'{tag} {flow.__name__} : parcours interrompu ({str(e).splitlines()[0][:160]})')
                        for _ in range(3):
                            if p.locator(S).count():
                                p.keyboard.press('Escape'); settle(p, 300)
                        go(p, f'#/c/{cid}/fiche/{mine}'); settle(p, 400)
            clean(p)
    finally:
        ctx.close()


def report(found, tag):
    if REPORT:
        with open(REPORT, 'a', encoding='utf-8') as fh:
            fh.write(f'\n## {tag} ({len(found)})\n' + '\n'.join(found) + '\n')
        return
    assert not found, f'{len(found)} constat(s) :\n' + '\n'.join(found[:40])


@test('traductions : parcours anglais (sarah) de chaque écran, des fiches de règles, de la fiche, de la montée et de la création', real=True)
def t_en(b):
    s = seed(b)
    found = []
    walk(b, 'sarah', 'en', found, [('demo', s['main']), ('joueurs', s['joueurs'])], s['chars'])
    report(found, 'sarah en')


@test('traductions : parcours français (remy) de chaque écran, des fiches de règles, de la fiche, de la montée et de la création', real=True)
def t_fr(b):
    s = seed(b)
    found = []
    walk(b, 'remy', 'fr', found, [('demo', s['main']), ('joueurs', s['joueurs'])], s['chars'])
    report(found, 'remy fr')


def rules_text(p, cid, kind, rid):
    go(p, f'#/c/{cid}/regles/{kind}/{rid}')
    p.wait_for_selector(f'[data-key="det-{kind}-{rid}"]', timeout=10000); settle(p, 500)
    open_details(p)
    return p.inner_text('#view')


def terms_style(p, style):
    go(p, '#/settings')
    p.wait_for_selector('input[name="termsStyle"]', state='attached', timeout=10000)
    p.click(f'label:has(input[name="termsStyle"][value="{style}"])'); settle(p, 500)


@test('traductions : fiches de règles en français jusque dans les valeurs (épée longue, arc long, tieffelin, champion, moine, règle) ; rien de changé en anglais', real=True)
def t_valeurs(b):
    s = seed(b)
    cid = s['main']
    cr, pr = open_as(b, 'remy', 'fr')
    cs, ps = open_as(b, 'sarah', 'en')
    try:
        # termes bilingues (réglage par défaut) : le terme anglais garde son français entre parenthèses
        txt = rules_text(pr, cid, 'equipement', 'longsword')
        for want in ('Arme de guerre de corps à corps', '1d8', 'Tranchant', 'Polyvalente', '(1d10)', 'Sape', '15 po'):
            assert want in txt, f'{want} : {txt[:700]}'
        assert '15 gp' not in txt and 'Martial Weapons' not in txt, txt[:700]
        # termes en français seulement : plus un mot anglais dans les valeurs
        terms_style(pr, 'french')
        txt = rules_text(pr, cid, 'equipement', 'longsword')
        for want in ('Arme de guerre de corps à corps', '1d8 Tranchant', 'Polyvalente (1d10)', 'Sape', '15 po', '3 lb'):
            assert want in txt, f'{want} : {txt[:700]}'
        assert not re.search(r'Martial|Slashing|Versatile|\bSap\b|\bgp\b', txt), txt[:700]
        txt = rules_text(pr, cid, 'equipement', 'longbow')
        assert re.search(r'Munitions \(portée 45/180\u00a0?m ; flèche\)', txt), txt[:900]
        txt = rules_text(pr, cid, 'equipement', 'amulet')
        assert 'Symbole sacré' in txt and 'Holy Symbol' not in txt, txt[:600]
        # espèce : taille, table officielle des héritages fiélons, trait sans « (60 ft.) »
        txt = rules_text(pr, cid, 'espece', 'tiefling')
        assert 'Moyenne ou Petite' in txt and 'Medium' not in txt, txt[:600]
        assert 'Héritages fiélons' in txt and 'Abyssal' in txt and 'Infernal' in txt, txt[:2500]
        assert 'ft.' not in txt and 'Vision dans le noir (18\u00a0m)' in txt, txt[:1500]
        # sous-classe : classe et devise officielle (une seule fois) ; aptitudes de sous-classe d'une classe : nom français
        txt = rules_text(pr, cid, 'sousclasse', 'champion')
        assert 'Guerrier' in txt and 'Visez l’excellence physique au combat' in txt and 'Pursue Physical Excellence' not in txt, txt[:600]
        assert txt.count('Visez l’excellence physique au combat') == 1, 'devise une seule fois (plus dans la description)'
        txt = rules_text(pr, cid, 'classe', 'monk')
        assert 'Credo de la Paume' in txt and 'Warrior of the Open Hand' not in txt, txt[:3000]
        # règle : chapitre du SRD français, une seule fois
        txt = rules_text(pr, cid, 'outil', 't-travel-pace')
        assert 'Boîte à outils ludique' in txt and 'Gameplay Toolbox' not in txt, txt[:600]
        assert txt.count('Boîte à outils ludique') == 1, txt[:600]
        no_overflow(pr, 'règles FR 1366')
        terms_style(pr, 'bilingual')
        # Sarah, en anglais : les valeurs d'origine
        txt = rules_text(ps, cid, 'equipement', 'longsword')
        for want in ('Martial Melee Weapons', '1d8 Slashing', 'Versatile (1d10)', 'Sap', '15 gp'):
            assert want in txt, f'{want} : {txt[:700]}'
        txt = rules_text(ps, cid, 'sousclasse', 'champion')
        assert 'Pursue Physical Excellence in Combat' in txt and 'Visez' not in txt, txt[:600]
        txt = rules_text(ps, cid, 'espece', 'tiefling')
        assert 'Medium or Small' in txt and 'Darkvision (60\u00a0ft)' in txt, txt[:1500]
        clean(pr); assert_clean(pr, 'remy')
        clean(ps); assert_clean(ps, 'sarah')
    finally:
        cr.close(); cs.close()
