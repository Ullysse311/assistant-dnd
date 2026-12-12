# -*- coding: utf-8 -*-
"""Atelier (3.0, chantier atelier-design) : la page cachée #/atelier montre chaque composant du système de design dans
chaque apparence (4.0, finitions-c : les apparences actives remplacent les huit familles de thèmes de la 3.x), de jour et
de nuit ; tout texte mesurable y passe l'AA (4,5:1, 3:1 pour les icônes et
les grands titres). Liens depuis l'Aide et les Réglages. États vides utiles (illustration, phrase, exemple, action) et
erreurs utiles (cause, remède, « Réessayer ») sur les écrans du wiki et du MJ. Faux serveur (mode démo)."""
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, low_contrast, first_campaign_dashboard, set_prefs

# premium-socle : l'ordre du registre est celui du prototype (Atlas, Veillée, Sylve, Arcanes, Estampe)
APPARENCES = ['topo', 'enseigne', 'carnet', 'codex', 'taille-douce']
COMPOSANTS = ['type', 'prof', 'bouton', 'carte', 'feuille', 'jauge', 'puce', 'onglet', 'champ', 'liste', 'bandeau', 'vide']


def open_atelier(b, w=1366, h=900):
    ctx, p = new_page(b, w=w, h=h)
    login(p)
    go(p, '#/atelier')
    p.wait_for_selector('#view .at-comp', timeout=8000)
    # les feuilles de chaque apparence arrivent à part
    p.wait_for_function("document.documentElement.dataset.apparencesPretes === 'oui'", timeout=8000)
    settle(p, 300)
    return ctx, p


@test('atelier : chaque composant dans chaque apparence, contraste AA de jour et de nuit')
def atelier_familles(b):
    ctx, p = open_atelier(b)
    for c in COMPOSANTS:
        fams = p.eval_on_selector_all(f'#at-{c} .at-fam', '(els) => els.map((e) => e.dataset.apparence + "/" + e.dataset.mode)')
        assert fams == [f'{a}/jour' for a in APPARENCES], f'{c} : {fams}'
    # chaque panneau prend bien la serif et le fond de son apparence (pas ceux de la page) ; premium-socle : le texte est
    # partout en Instrument Sans, seule la serif (titres de page) change d'une apparence à l'autre
    fonts = p.eval_on_selector_all('#at-type .at-in', '(els) => els.map((e) => getComputedStyle(e).fontFamily.split(",")[0])')
    assert set(fonts) == {'"Instrument Sans"'}, f'police du texte : {fonts}'
    serifs = p.eval_on_selector_all('#at-type .at-in', '(els) => els.map((e) => getComputedStyle(e).getPropertyValue("--serif").split(",")[0].trim())')
    assert len(set(serifs)) == len(APPARENCES), f'serifs des apparences : {serifs}'
    fonds = p.eval_on_selector_all('#at-carte .at-in', '(els) => els.map((e) => getComputedStyle(e).backgroundColor)')
    assert len(set(fonds)) == len(APPARENCES), f'fonds des apparences : {fonds}'
    bad = low_contrast(p)
    assert not bad, f'contraste insuffisant (jour) : {bad}'
    shot(p, 'atelier-jour-1366', full_page=False)
    p.click('[data-a="at-mode"][data-v="nuit"]')
    settle(p, 400)
    assert p.eval_on_selector_all('#view .at-fam[data-mode="nuit"]', '(els) => els.length') == len(COMPOSANTS) * len(APPARENCES)
    bad = low_contrast(p)
    assert not bad, f'contraste insuffisant (de nuit) : {bad}'
    shot(p, 'atelier-nuit-1366')
    # un seul composant
    # (premium-composants : rubans et ornements retirés de la charte ; le filtre se vérifie sur les bandeaux)
    p.select_option('select[data-bind="comp"]', 'bandeau')
    settle(p, 500)
    assert p.eval_on_selector_all('#view .at-comp', '(els) => els.map((e) => e.id)') == ['at-bandeau']
    assert_clean(p, 'atelier')
    ctx.close()


@test('atelier : téléphone sans débordement, liens depuis l’Aide et les Réglages')
def atelier_liens(b):
    ctx, p = open_atelier(b, w=390, h=844)
    no_overflow(p, 'atelier 390')
    go(p, '#/settings/apparence')
    settle(p, 400)
    if not p.query_selector('#view a[href="#/atelier"]'):
        go(p, '#/settings')
        settle(p, 400)
    assert p.query_selector('#view a[href="#/atelier"]'), 'lien Réglages → Atelier'
    go(p, '#/campaigns')
    p.click('a.ccard >> text=Mages de Toulouse')
    settle(p, 500)
    cid = p.evaluate("location.hash.split('/')[2]")
    go(p, f'#/c/{cid}/aide')
    p.wait_for_selector('#view [data-key="atelier"] a[href="#/atelier"]', timeout=8000)
    p.click('#view [data-key="atelier"] a[href="#/atelier"]')
    p.wait_for_selector('#view .at-comp', timeout=8000)
    assert_clean(p, 'atelier liens')
    ctx.close()


@test('états vides et erreurs utiles : exemple et action, cause et remède, « Réessayer » qui relit')
def vides_erreurs(b):
    ctx, p = new_page(b, w=390, h=844)
    login(p)
    first_campaign_dashboard(p)
    cid = p.evaluate("location.hash.split('/')[2]")
    # erreur réseau sur un écran jamais chargé : cause + remède + Réessayer (pas un simple « Failed to fetch »)
    p.evaluate('window.__GDG.api.mock.offline = true')
    go(p, f'#/c/{cid}/citations')
    p.wait_for_selector('#view .c-erreur', timeout=8000)
    err = p.eval_on_selector('#view .c-erreur', '(e) => ({ code: e.dataset.code, cause: e.querySelector(".c-erreur-cause")?.textContent, remede: e.querySelector(".c-erreur-remede")?.textContent, retry: !!e.querySelector("[data-a=wk-retry], [data-a=mj-retry], [data-a=esp-retry]") })')
    assert err['code'] == 'offline' and 'réseau' in err['cause'] and 'Wi-Fi' in err['remede'] and err['retry'], err
    bad = low_contrast(p)
    assert not bad, f'contraste de l’erreur : {bad}'
    shot(p, 'erreur-utile-390')
    p.evaluate('window.__GDG.api.mock.offline = false')
    p.click('#view .c-erreur .c-erreur-a .btn')
    p.wait_for_selector('#view .c-erreur', state='detached', timeout=8000)
    # la démo n'a pas encore de citation : état vide utile (phrase, exemple, action ou formulaire au-dessus)
    p.wait_for_selector('#view .c-vide', timeout=8000)
    vide = p.eval_on_selector('#view .c-vide', '(e) => ({ t: e.querySelector(".c-vide-t")?.textContent, ex: e.querySelector(".c-vide-ex")?.textContent })')
    assert vide['t'] and vide['ex'], vide
    bad = low_contrast(p)
    assert not bad, f'contraste de l’état vide : {bad}'
    shot(p, 'etat-vide-390')
    # relations : aucune notée dans la démo, l'état vide a aussi son exemple
    go(p, f'#/c/{cid}/relations')
    p.wait_for_selector('#view .c-vide .c-vide-ex', timeout=8000)
    assert 'meunière' in p.eval_on_selector('#view .c-vide .c-vide-ex', '(e) => e.textContent')
    assert_clean(p, 'vides et erreurs')
    ctx.close()


# Libellés de la barre du bas coupés au milieu d'un mot (une ligne de plus que de mots) ou rognés.
COUPES = """() => [...document.querySelectorAll('.tabs .tab span')].filter((s) => s.offsetParent).map((s) => {
  const r = document.createRange(); r.selectNodeContents(s);
  const lignes = new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
  return { t: s.textContent.trim(), lignes, mots: s.textContent.trim().split(/\\s+/).length, rogne: s.scrollWidth > s.clientWidth + 1 };
}).filter((o) => o.lignes > o.mots || o.rogne)"""


@test('atelier : barre du bas, aucun libellé coupé au milieu d’un mot dans chaque apparence (360 et 390 px, FR et EN)')
def barre_libelles(b):
    for lang, user in (('fr', 'julien'), ('en', 'sarah')):
        for w in (360, 390):
            ctx, p = new_page(b, w=w, h=800, lang=lang)
            login(p, user)
            first_campaign_dashboard(p)
            assert p.eval_on_selector_all('.tabs .tab span', '(els) => els.filter((e) => e.offsetParent).length') >= 4
            # 4.0 (finitions-c) : les apparences remplacent les huit familles de thèmes (polices et cadres propres)
            for a in APPARENCES:
                set_prefs(p, look={'jour': a, 'nuit': a, 'mode': 'jour'})
                p.wait_for_function("(a) => document.documentElement.dataset.apparence === a", arg=a, timeout=8000)
                p.evaluate("document.fonts.ready"); settle(p, 300)
                bad = p.evaluate(COUPES)
                assert not bad, f'{lang} {w} px, {a} : {bad}'
            if lang == 'fr' and w == 360:
                set_prefs(p, look={'jour': 'enseigne', 'nuit': 'enseigne', 'mode': 'jour'})
                p.wait_for_function("document.documentElement.dataset.apparence === 'enseigne'", timeout=8000); settle(p, 300)
                shot(p, 'atelier-barre-enseigne-360')
            set_prefs(p, look=None)
            assert_clean(p, f'barre {lang} {w}')
            ctx.close()
