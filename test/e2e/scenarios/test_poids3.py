# -*- coding: utf-8 -*-
"""4.0 (poids-3) : les écrans ordinaires du tableau de bord (activité, chronologie, citations, Claude, dés, disponibilités,
expéditions, objectifs, recherche, règles, rumeurs, session, succès, voyage) se chargent à la demande, et les morceaux
chargés au geste (modules du tableau de bord, parcours de la fiche, montée de niveau, création guidée) apportent leurs
textes avec eux : le morceau et ses textes partent dès que le doigt se pose, et aucune clé brute ne s'affiche, ni en
français (téléphone 390) ni en anglais (PC 1366)."""
from lib import test, new_page, login, settle, go, assert_clean, fiche_menu

# texte visible de l'écran et des feuilles ouvertes : jetons égaux à une clé du dictionnaire complet (clé brute)
BRUTES = r"""async (lang) => {
  const D = await fetch('/lang/' + lang + '.json', { cache: 'no-store' }).then((r) => r.json());
  const keys = new Set(Object.keys(D).filter((k) => k !== '__build'));
  const roots = ['#top', '#view', '#tabs', '#rail'].map((s) => document.querySelector(s)).filter((e) => e && !e.hidden)
    .concat(Array.from(document.querySelectorAll('dialog.sheet[open]')));
  const attrs = roots.flatMap((r) => Array.from(r.querySelectorAll('[aria-label],[title],[placeholder]')))
    .map((e) => ['aria-label', 'title', 'placeholder'].map((a) => e.getAttribute(a) || '').join(' ')).join(' ');
  const all = roots.map((r) => r.innerText || '').join('\n') + '\n' + attrs;
  const raw = new Set();
  for (const m of all.matchAll(/[a-z][\w-]*(?:\.[\w-]+)+/gi)) if (keys.has(m[0])) raw.add(m[0]);
  return { raw: [...raw].slice(0, 8), tardives: [...(window.__GDG?.i18nx?.tardives || [])].slice(0, 8) };
}"""


def cid(p):
    return p.evaluate("location.hash.split('/')[2]")


def wait_view(p, view, timeout=15000):
    p.wait_for_function("(v) => { const el = document.querySelector('#view [data-view=\"' + v + '\"]'); return !!el && !el.querySelector('.lazy-wait'); }", arg=view, timeout=timeout)
    settle(p, 400)


def propre(p, lang, label):
    r = p.evaluate(BRUTES, lang)
    assert not r['raw'], (label, 'clé brute', r['raw'])
    assert not r['tardives'], (label, 'textes arrivés après coup (dictionnaire complet appelé)', r['tardives'])


def doigt_puis_clic(p, action, zone, lang):
    """Le doigt se pose : le morceau et les textes de sa zone partent ; puis le clic ouvre la feuille."""
    sel = f'#view [data-a="{action}"] >> nth=0'
    p.dispatch_event(sel, 'pointerdown')
    p.wait_for_function("(z) => performance.getEntriesByType('resource').some((e) => e.name.includes(z))", arg=f'i18n-{lang}-{zone}', timeout=8000)
    p.click(sel)
    p.wait_for_selector('dialog.sheet[open]', timeout=8000)
    settle(p, 400)


def modele_combat(p, lang):
    """Tableau de bord vide : le modèle « Combat » pose des modules à la demande (dés…) ; chacun arrive avec ses textes."""
    p.click('#view [data-a="tpl-apply"][data-id="combat"]')
    p.wait_for_selector('#dash-grid > .wd[data-w-type="des"]', timeout=10000)
    p.wait_for_function("(z) => performance.getEntriesByType('resource').some((e) => e.name.includes(z))", arg=f'i18n-{lang}-geste-widgets-des', timeout=8000)
    p.wait_for_function("!document.querySelector('#dash-grid .skel, #dash-grid [aria-busy=\"true\"]')", timeout=8000)
    settle(p, 500)


def fermer(p):
    p.keyboard.press('Escape')
    p.wait_for_function("!document.querySelector('dialog.sheet[open]')", timeout=5000)
    settle(p, 200)


@test('poids-3 : textes des modules et des parcours de la fiche avec leur morceau (doigt posé), écrans à la demande ; 390 FR', real=True)
def t_fr(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'remy')
    wait_view(p, 'dashboard')
    modele_combat(p, 'fr')
    propre(p, 'fr', 'tableau de bord (modèle Combat)')
    C = f'#/c/{cid(p)}'
    go(p, f'{C}/fiche'); wait_view(p, 'fiche')
    propre(p, 'fr', 'fiche')
    # repos court (parcours de Mon espace), bonus d'objet (parcours des objets) : chacun avec ses textes
    doigt_puis_clic(p, 'f-short', 'geste-views-_espace-flows', 'fr')
    propre(p, 'fr', 'repos court'); fermer(p)
    doigt_puis_clic(p, 'g1-bonus-add', 'geste-views-_g1-flows', 'fr')
    propre(p, 'fr', 'bonus'); fermer(p)
    # montée de niveau : son morceau arrive avec ses textes au clic
    p.click('#view [data-a="f-lvl"] >> nth=0')
    p.wait_for_selector('dialog.sheet[open]', timeout=8000)
    p.wait_for_function("performance.getEntriesByType('resource').some((e) => e.name.includes('i18n-fr-geste-views-_perso-niveau'))", timeout=8000)
    settle(p, 600)
    propre(p, 'fr', 'montée de niveau'); fermer(p)
    # nouveau personnage : création guidée proposée par défaut
    fiche_menu(p, 'esp-new-char')
    p.wait_for_selector('dialog.sheet[open]', timeout=8000); settle(p, 600)
    propre(p, 'fr', 'nouveau personnage'); fermer(p)
    # écrans devenus à la demande : squelette, puis l'écran complet, sans clé brute
    for v in ('dispos', 'chronologie', 'regles', 'session', 'des', 'succes'):
        go(p, f'{C}/{v}'); wait_view(p, v)
        assert p.locator('#view .lazy-fail').count() == 0, v
        propre(p, 'fr', v)
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e]
    assert_clean(p, 'poids-3 390 FR')
    ctx.close()


@test('poids-3 : mêmes gestes en anglais sur PC, aucune clé brute ; écran à la demande ouvert depuis le menu (1366 EN)', real=True)
def t_en(b):
    ctx, p = new_page(b, w=1366, h=900, real=True, lang='en')
    login(p, 'sarah')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    wait_view(p, 'dashboard')
    modele_combat(p, 'en')
    propre(p, 'en', 'dashboard (Combat template)')
    C = f'#/c/{cid(p)}'
    go(p, f'{C}/fiche'); wait_view(p, 'fiche')
    propre(p, 'en', 'sheet')
    doigt_puis_clic(p, 'f-short', 'geste-views-_espace-flows', 'en')
    propre(p, 'en', 'short rest'); fermer(p)
    doigt_puis_clic(p, 'g1-bonus-add', 'geste-views-_g1-flows', 'en')
    propre(p, 'en', 'bonus'); fermer(p)
    # un écran à la demande depuis le menu : le doigt posé sur le lien charge le morceau
    lien = '#rail a[href$="/regles"], #view a[href$="/regles"], nav a[href$="/regles"]'
    if p.locator(lien).count():
        p.dispatch_event(f'{lien} >> nth=0', 'pointerdown')
        p.wait_for_function("performance.getEntriesByType('resource').some((e) => /\\/regles-[A-Z0-9]{8}\\.js$/.test(e.name))", timeout=8000)
    go(p, f'{C}/regles'); wait_view(p, 'regles')
    propre(p, 'en', 'rules')
    for v in ('expeditions', 'recherche', 'activite'):
        go(p, f'{C}/{v}'); wait_view(p, v)
        propre(p, 'en', v)
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e]
    assert_clean(p, 'poids-3 1366 EN')
    ctx.close()
