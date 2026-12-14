# -*- coding: utf-8 -*-
"""La Forge, couche QA9 « Affichage » (3.0, chantier qa9-vitesse) : la partie navigateur, lancée par
test/forge/couches/qa9-affichage.mjs (ou seule).

Usage : python3 test/forge/lib/affichage.py --sortie=<dossier> [--niveau=chantier|version|nuit]
          [--parties=captures,acces,perf,impression,horsligne,moteurs] [--navigateur=chromium|firefox|webkit] [--plan]
          [--combos=fr:390:registre,en:1366:forge] [--roles=remy,noah] [--ecrans=<filtre>] [--dist=<client assemblé>]
          [--references]
Seul le vrai serveur (données de scripts/dev-seed.mjs dans un dossier temporaire, comme test/e2e/run.py --real) est
utilisé ; rien d'autre n'est touché. Résultat : <sortie>/qa9.json (chiffres, problèmes, avertissements, captures
changées, éléments couverts) ; captures, différences, planche et arbres d'accessibilité dans <sortie>.

- captures : chaque écran de la visite (test/e2e/scenarios/test_visite.py : toutes les vues enregistrées et les écrans
  de détail) pour chaque combinaison langue × largeur × thème (combos_par_defaut : par paires sur les deux thèmes les
  plus difficiles ; au niveau version, chaque autre thème en plus sur les écrans clés), animations figées, zones vivantes masquées
  (test/forge/donnees/qa9-masques.json) ; comparées au pixel (comparer.py, Pillow) aux références du dossier
  GRIMOIRE_CAPTURES (par défaut ../captures-reference à côté du dépôt), dont les empreintes sont gardées dans le dépôt
  (test/forge/donnees/captures-manifeste.json). Sans références : captures prises, comparaison sautée (avertissement).
  --references (re)prend les références et réécrit le manifeste : JAMAIS lancé par la Forge, seulement sur accord du
  propriétaire du dépôt, après lecture de la planche.
- acces : règles d'audit maison sur chaque écran capturé (langue de la page, un titre h1 et des niveaux qui se suivent,
  noms accessibles, rôles ARIA connus, références aria-* existantes, aucun tabindex positif ni élément focalisable caché,
  images avec alt, repères main et navigation, contraste AA calculé, cibles de 44 px au doigt) ; et l'arbre
  d'accessibilité lu comme un lecteur d'écran (instantané ARIA de Playwright) pour les parcours clés, gardé en texte.
  Un constat connu et justifié (test/forge/donnees/exceptions-qa9.json) passe en avertissement.
- perf (Chromium) : images par seconde pendant les changements d'écran (processeur ralenti ×4), tâches longues
  (PerformanceObserver), mémoire après 200 navigations (ramasse-miettes forcé avant chaque mesure).
- impression : feuille d'impression (navigation masquée, contenu visible) et PDF de la fiche (Chromium).
- horsligne : après une visite, l'appli redémarre sans réseau depuis le service worker (écran « hors ligne » de l'appli,
  pas la page d'erreur du navigateur), puis repart quand le réseau revient.
- moteurs : chaque moteur (chromium, firefox, webkit) est lancé ; un moteur absent de cette machine est signalé
  (avertissement), jamais fatal : Firefox et WebKit tournent sur une machine qui les a.
Banc visuel (4.0 ; parties hors du passage par défaut, lancées par scripts/banc-visuel.mjs ou à la main) :
- style : sur chaque écran capturé, inventaire des valeurs calculées (tailles, familles, graisses, hauteurs de ligne,
  couleurs, rayons, ombres, espacements, bordures, durées ; valeurs hors jetons du thème) et contraste APCA de chaque
  texte (avertissement seulement : la porte reste le contraste AA) ; banc-page.mjs, injecté dans la page ;
- axe : axe-core (règles WCAG 2.0 à 2.2, A et AA) sur chaque écran capturé, constats « serious » et « critical » ;
- planches : une planche JPEG par écran (une ligne par thème, une colonne par largeur) ;
- galerie : sortie de chaque générateur et rendu de carte (galerie_cartes.py), plusieurs graines (--graines).
--themes=a,b (avec --largeurs, --langues) remplace les combinaisons par la matrice complète ; --ecrans=cles se limite
aux écrans clés. Sortie en plus : <sortie>/banc.json (mesures par capture), planches/, galerie/, galerie.json.
Les mesures de vitesse dépendent de la charge de la machine : seuils larges, plusieurs essais, médiane.
"""
import argparse
import importlib.util
import json
import os
import re
import shutil
import statistics
import sys
import tempfile
import time
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
E2E = os.path.join(ROOT, 'test', 'e2e')
DONNEES = os.path.join(ROOT, 'test', 'forge', 'donnees')
MANIFESTE = os.path.join(DONNEES, 'captures-manifeste.json')
MASQUES = os.path.join(DONNEES, 'qa9-masques.json')
EXCEPTIONS = os.path.join(DONNEES, 'exceptions-qa9.json')
sys.path.insert(0, E2E)
sys.path.insert(0, HERE)

AP = argparse.ArgumentParser(description='Forge QA9 : affichage')
AP.add_argument('--sortie', default=os.path.join(ROOT, 'forge-rapport', 'qa9'))
AP.add_argument('--niveau', default='chantier')
AP.add_argument('--parties', default='captures,acces,perf,impression,horsligne,moteurs')
AP.add_argument('--navigateur', default='chromium', choices=['chromium', 'firefox', 'webkit'])
AP.add_argument('--combos', default='')
AP.add_argument('--roles', default='')
AP.add_argument('--ecrans', default='')
AP.add_argument('--dist', default='')
AP.add_argument('--references', action='store_true')
AP.add_argument('--navigations', type=int, default=200)
AP.add_argument('--plan', action='store_true', help='montre les combinaisons, rôles et moteur sans rien lancer')
# 4.0 (banc visuel) : matrice d'apparences (chaque thème × chaque largeur × chaque langue), galerie des cartes
AP.add_argument('--themes', default='', help='thèmes à capturer (matrice complète thèmes × largeurs × langues)')
AP.add_argument('--largeurs', default='', help='largeurs de la matrice (défaut 390,1366,1920)')
AP.add_argument('--langues', default='', help='langues de la matrice (défaut fr)')
AP.add_argument('--graines', default='grimoire,lanterne,ossuaire', help='graines des générateurs de la galerie')
ARGS = AP.parse_args() if __name__ == '__main__' else AP.parse_args([])

if ARGS.dist:
    os.environ['GDG_DIST'] = os.path.abspath(ARGS.dist)

import lib  # noqa: E402  (test/e2e/lib.py)
import banc_visuel  # noqa: E402  (test/forge/lib/banc_visuel.py)


def charger_module(nom, chemin):
    spec = importlib.util.spec_from_file_location(nom, chemin)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


RESULTAT = {'chiffres': {}, 'problemes': [], 'avertissements': [], 'captures': [], 'couvre': [], 'parties': {}}


def probleme(message, ou='test/forge/lib/affichage.py', bloque=True):
    RESULTAT['problemes'].append({'message': message, 'ou': ou, **({} if bloque else {'bloque': False})})


def avertir(message, ou='test/forge/lib/affichage.py'):
    RESULTAT['avertissements'].append({'message': message, 'ou': ou})


def chiffre(cle, v):
    RESULTAT['chiffres'][cle] = v


def dossier_references():
    return os.path.abspath(os.environ.get('GRIMOIRE_CAPTURES') or os.path.join(ROOT, '..', 'captures-reference'))


# --------------------------------------------------------------------------------------------- figer et masquer
FIGER = """*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }
html { scroll-behavior: auto !important; }
::view-transition-group(*), ::view-transition-image-pair(*), ::view-transition-old(*), ::view-transition-new(*) { animation: none !important; }"""

# 4.2 : heure figée du navigateur. Seule la date est figée (Date, Date.now, Intl.DateTimeFormat sans date) ; les
# minuteries et les images d'animation restent celles du navigateur. L'horloge factice de Playwright
# (page.clock.set_fixed_time) faisait passer toutes les minuteries et tous les requestAnimationFrame de la page par une
# seule chaîne de promesses : le 14 décembre 2026, une prise de références s'est arrêtée net sur un écran (plus aucune
# image d'animation, attente sans fin).
DATE_FIGEE = """((iso) => {
  const R = Date, T = R.parse(iso);
  function D(...a) { if (!new.target) return new R(T).toString(); return a.length ? new R(...a) : new R(T); }
  D.prototype = R.prototype; D.now = () => T; D.parse = R.parse; D.UTC = R.UTC;
  globalThis.Date = D;
  const P = Intl.DateTimeFormat.prototype, format = Object.getOwnPropertyDescriptor(P, 'format').get, parts = P.formatToParts;
  Object.defineProperty(P, 'format', { configurable: true, get() { const f = format.call(this); return (d) => f(d === undefined ? T : d); } });
  P.formatToParts = function (d) { return parts.call(this, d === undefined ? T : d); };
})(%s);"""


def masques_de(p, selecteurs):
    """Rectangles (dans la fenêtre) des zones vivantes visibles : [x, y, largeur, hauteur]."""
    return p.evaluate("""(sels) => {
      const out = [];
      for (const s of sels) for (const e of document.querySelectorAll(s)) {
        const r = e.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth) out.push([r.left, r.top, r.width, r.height]);
      }
      return out;
    }""", selecteurs)


# --------------------------------------------------------------------------------------------- audit d'accessibilité
AUDIT = r"""([lang]) => {
  const issues = [];
  const add = (s) => issues.push(s);
  const vis = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const view = document.getElementById('view');
  const roots = ['#top', '#subnav', '#view', '#tabs', '#rail'].map((s) => document.querySelector(s)).filter((e) => e && !e.hidden)
    .concat(Array.from(document.querySelectorAll('dialog.sheet[open]')));
  const dans = (sel) => roots.flatMap((r) => Array.from(r.querySelectorAll(sel)));
  // langue de la page
  if (document.documentElement.lang !== lang) add(`html lang="${document.documentElement.lang}" au lieu de « ${lang} »`);
  // titres : un h1 visible dans l'écran, niveaux sans saut
  const h1 = Array.from(view?.querySelectorAll('h1') || []).filter(vis);
  const gere = view?.querySelector('.card.empty, [role="alert"], .lazy-fail, [data-key="gm-only"]');
  if (!h1.length && !gere) add('aucun titre h1');
  if (h1.length > 1) add(`${h1.length} titres h1`);
  let prec = 0;
  for (const h of Array.from(view?.querySelectorAll('h1, h2, h3, h4, h5, h6') || []).filter(vis)) {
    const n = Number(h.tagName[1]);
    if (prec && n > prec + 1) { add(`saut de niveau de titre : h${prec} → h${n} « ${h.textContent.trim().slice(0, 40)} »`); break; }
    prec = n;
  }
  // noms accessibles
  const nom = (e) => (e.getAttribute('aria-label') || (e.getAttribute('aria-labelledby') || '').split(/\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' ')
    || e.textContent || e.getAttribute('title') || e.querySelector('img[alt]')?.getAttribute('alt') || '').trim();
  for (const e of dans('button, a[href], [role="button"], [role="tab"], [role="link"], [role="menuitem"], [role="checkbox"], [role="switch"]')) {
    if (vis(e) && !nom(e)) add('sans nom accessible : ' + e.outerHTML.slice(0, 90));
  }
  for (const e of dans('input:not([type="hidden"]), select, textarea')) {
    if (!vis(e) && e.type !== 'radio' && e.type !== 'checkbox') continue;
    if (!(e.labels?.length || e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.getAttribute('title'))) add('champ sans étiquette : ' + e.outerHTML.slice(0, 90));
  }
  // rôles ARIA connus, références aria-* existantes
  const ROLES = new Set('alert alertdialog application article banner button cell checkbox columnheader combobox complementary contentinfo dialog document feed figure form grid gridcell group heading img link list listbox listitem log main marquee math menu menubar menuitem menuitemcheckbox menuitemradio meter navigation none note option presentation progressbar radio radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider spinbutton status switch tab table tablist tabpanel term textbox timer toolbar tooltip tree treegrid treeitem'.split(' '));
  for (const e of document.querySelectorAll('[role]')) {
    for (const r of e.getAttribute('role').trim().split(/\s+/)) if (r && !ROLES.has(r)) { add(`rôle ARIA inconnu « ${r} » : ` + e.outerHTML.slice(0, 80)); break; }
  }
  for (const a of ['aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-owns', 'aria-activedescendant']) {
    for (const e of document.querySelectorAll(`[${a}]`)) {
      if (!vis(e) && a !== 'aria-controls') continue;
      for (const id of e.getAttribute(a).trim().split(/\s+/)) if (id && !document.getElementById(id)) { add(`${a} vers un id absent « ${id} »`); break; }
    }
  }
  // ordre de tabulation : pas de tabindex positif ; rien de focalisable sous aria-hidden
  for (const e of document.querySelectorAll('[tabindex]')) if (Number(e.getAttribute('tabindex')) > 0) add('tabindex positif : ' + e.outerHTML.slice(0, 80));
  for (const e of document.querySelectorAll('[aria-hidden="true"] a[href], [aria-hidden="true"] button:not([disabled]), [aria-hidden="true"] input:not([disabled]), [aria-hidden="true"] [tabindex="0"]')) {
    if (vis(e)) { add('élément focalisable sous aria-hidden : ' + e.outerHTML.slice(0, 80)); break; }
  }
  // images
  for (const e of dans('img')) if (vis(e) && !e.hasAttribute('alt')) add('image sans alt : ' + e.outerHTML.slice(0, 90));
  // repères
  if (document.querySelectorAll('main, [role="main"]').length !== 1) add('repère main absent ou en double');
  const ids = new Set(); for (const e of document.querySelectorAll('[id]')) { if (ids.has(e.id)) { add('id en double : ' + e.id); break; } ids.add(e.id); }
  // cibles au doigt (fenêtre étroite, pointeur grossier)
  const petites = [];
  if (innerWidth < 600 && matchMedia('(pointer: coarse)').matches) {
    for (const e of dans('button, a.btn, [role="button"], select, .chip')) {
      if (!vis(e) || e.closest('.toast, .prose, #rail') || e.matches('.top-help')) continue;
      const r = e.getBoundingClientRect();
      if (r.width > 0 && (r.width < 43.5 || r.height < 43.5)) petites.push(`${Math.round(r.width)}×${Math.round(r.height)} ${e.tagName.toLowerCase()}.${String(e.className).trim().split(/\s+/).slice(0, 2).join('.')}`);
    }
  }
  return { issues, petites };
}"""

PARCOURS = [
    # (nom, adresse relative à la campagne ou absolue, rôle)
    ('connexion', '#/login', None),
    ('ce-soir', '', 'joueur'),
    ('fiche', '/fiche', 'joueur'),
    ('wiki', '/wiki', 'joueur'),
    ('des', '/des', 'joueur'),
    # 3.2 (lot 10, UX9) : parcours clés de l'accessibilité (combat, carte, réglages d'apparence)
    ('combat', '/combat', 'joueur'),
    ('carte', '/carte', 'joueur'),
    ('apparence', '/settings/apparence', 'joueur'),
]


def lecture_ecran(p):
    """L'arbre d'accessibilité de la page, comme un lecteur d'écran le parcourt (instantané ARIA de Playwright)."""
    try:
        return p.locator('body').aria_snapshot()
    except Exception as e:  # noqa: BLE001
        return f'(instantané indisponible : {e})'


def regles_arbre(texte):
    """Constats sur l'arbre lu : repères, titre de niveau 1, boutons et liens nommés."""
    out = []
    if not re.search(r'^\s*- main\b', texte, re.M):
        out.append('arbre : pas de repère « main »')
    if not re.search(r'heading [^\n]*\[level=1\]', texte):
        out.append('arbre : pas de titre de niveau 1')
    for m in re.finditer(r'^\s*- (button|link)\s*(?::|$)', texte, re.M):
        out.append(f'arbre : {m.group(1)} sans nom')
        break
    return out


# --------------------------------------------------------------------------------------------- moteurs
def lancer_navigateur(pw, nom):
    if nom == 'chromium':
        return pw.chromium.launch(executable_path=lib.CHROME, headless=True, args=['--no-sandbox'])
    return getattr(pw, nom).launch(headless=True)


def partie_moteurs(pw):
    dispo = []
    for nom in ('chromium', 'firefox', 'webkit'):
        try:
            b = lancer_navigateur(pw, nom)
            ctx = b.new_context()
            pg = ctx.new_page()
            pg.set_content('<!DOCTYPE html><html lang="fr"><title>t</title><main><h1>QA9</h1></main></html>')
            assert pg.inner_text('h1') == 'QA9'
            ctx.close(); b.close()
            dispo.append(nom)
        except Exception as e:  # noqa: BLE001
            avertir(f'moteur {nom} absent de cette machine (il tournera là où il est installé) : {str(e).splitlines()[0][:140]}')
    chiffre('moteurs_disponibles', len(dispo))
    RESULTAT['parties']['moteurs'] = dispo
    if not dispo:
        probleme('aucun moteur de navigateur ne démarre')


# --------------------------------------------------------------------------------------------- captures et accès
def exceptions_acces():
    """Constats d'accessibilité connus et justifiés (test/forge/donnees/exceptions-qa9.json) : avertissements, pas problèmes."""
    try:
        return json.load(open(EXCEPTIONS, encoding='utf-8')).get('acces', [])
    except (OSError, ValueError):
        return []


def excepte(excs, constat, ou):
    """L'exception qui couvre ce constat partout où il a été vu (motif, et thèmes si la ligne en donne), sinon None."""
    for e in excs:
        if not re.search(e['motif'], constat):
            continue
        themes = e.get('themes')
        if themes and not all(any(o.endswith(f' {t}') for t in themes) for o in ou):
            continue
        return e
    return None


# écrans clés capturés dans chaque thème au niveau version (les autres écrans le sont dans les deux thèmes difficiles)
ECRANS_CLES = r'^(dashboard|session|fiche|des|combat|wiki|wiki-npc|carte|carnet|quetes|bilan|settings-apparence)$'


def combos_par_defaut(niveau, themes, difficiles=None):
    """Langue × largeur × thème, en (langue, largeur, thème, filtre d'écrans ou None pour tous).

    Chantier : couverture par paires (chaque langue avec chaque largeur, chaque langue avec chaque thème, chaque largeur
    avec chaque thème) sur les deux thèmes les plus difficiles, tous les écrans. Version : la même couverture complète,
    plus chaque autre thème à chaque largeur (langues alternées) sur les écrans clés (ECRANS_CLES) : tous les thèmes
    sont vus sans multiplier les captures par vingt."""
    largeurs = [390, 820, 1366, 1920]
    langues = ['fr', 'en']
    difficiles = [t for t in (difficiles or themes[:2]) if t]
    out = []
    for i, w in enumerate(largeurs):
        for j, t in enumerate(difficiles[:2]):
            out.append((langues[(i + j) % 2], w, t, None))
    if niveau in ('version', 'nuit'):
        for k, t in enumerate([t for t in themes if t not in difficiles[:2]]):
            for i, w in enumerate(largeurs):
                out.append((langues[(i + k) % 2], w, t, ECRANS_CLES))
    return out


def largeurs_de():
    return [int(x) for x in (ARGS.largeurs or '390,1366,1920').split(',') if x]


def langues_de():
    return [x for x in (ARGS.langues or 'fr').split(',') if x]


def combos_matrice(themes, largeurs, langues):
    """Banc visuel : la matrice complète thème × largeur × langue (une apparence de plus = un thème de plus)."""
    return [(lang, w, t, None) for t in themes for w in largeurs for lang in langues]


def filtre_ecrans():
    """--ecrans : expression sur la clé de l'écran ; « cles » : les écrans clés (ECRANS_CLES)."""
    return ECRANS_CLES if ARGS.ecrans == 'cles' else ARGS.ecrans


# banc visuel : index des captures et mesures (style, APCA, axe-core) par capture
BANC = {'captures': [], 'style': {}, 'apca': {}, 'axe': {}, 'maison': {}, 'erreurs': []}


def ouvrir(b, visite, user, w, lang, theme):
    ctx, p, cid = visite.open_as(b, user, w=w, h=844 if w < 600 else (1180 if w < 1000 else (900 if w < 1600 else 1080)), lang=lang)
    assert visite.api(p, 'PATCH', '/api/me', {'lang': lang})['status'] == 200
    p.evaluate(f"location.hash = '#/c/{cid}'")
    if FIGE.get('navigateur'):
        ctx.add_init_script(DATE_FIGEE % json.dumps(FIGE['navigateur']))  # dates relatives (« il y a 2 h ») identiques d'un passage à l'autre
    p.reload()
    p.wait_for_selector('body.ready', timeout=20000)
    p.evaluate(f"window.__GDG.i18n.setLang('{lang}')")
    if '@' in theme:
        # 4.0 (apparences-a) : une apparence et son mode (« taille-douce@nuit ») : prefs.look, matière par défaut
        app, mode = theme.split('@', 1)
        p.evaluate("([a, m]) => window.__GDG.prefs.setUserPrefs({ look: { jour: a, nuit: a, mode: m } })", [app, mode])
        p.wait_for_function("([a, m]) => document.documentElement.dataset.apparence === a && document.documentElement.dataset.mode === m", arg=[app, mode], timeout=15000)
        p.wait_for_function("() => document.fonts.status === 'loaded'", timeout=10000)
    else:
        p.evaluate("(t) => window.__GDG.prefs.setUserPrefs({ theme: t })", theme)
        p.wait_for_function("(t) => document.documentElement.classList.contains('theme-' + t)", arg=theme, timeout=10000)
    p.add_style_tag(content=FIGER)
    lib.settle(p, 400)
    return ctx, p, cid


AU_REPOS = """() => new Promise((ok) => { let y = -1, n = 0, k = 0;
  const t = () => { const v = window.scrollY; if (v === y) n++; else { n = 0; y = v; } if (n >= 3 || ++k > 240) ok(); else requestAnimationFrame(t); };
  requestAnimationFrame(t); })"""


# 4.2 : changement d'écran fini : transition de vue terminée (core/app.js pose data-vt le temps de la transition) et
# écran à la demande arrivé (#view porte aria-busy pendant la patience). Une capture prise au milieu d'une transition
# montrait une page vide (14 décembre 2026).
ECRAN_POSE = "() => !document.documentElement.dataset.vt && !document.getElementById('view')?.hasAttribute('aria-busy')"
# 4.2 : un lien direct vers une section des réglages y ramène à chaque rendu pendant 1,5 s (views/settings.js,
# gotoUntil) ; après, la page ne bouge plus d'elle-même. Les captures des réglages attendent la fin de cette fenêtre
# avant de remonter en haut : sinon un rendu tardif redescendait vers la section, selon l'instant.
FENETRE_REGLAGES = 1.6


def ecran_pose(p):
    try:
        p.wait_for_function(ECRAN_POSE, timeout=8000)
    except Exception:  # noqa: BLE001  (le constat viendra de la capture elle-même)
        pass


def au_repos(p):
    """Attend que la page ne défile plus (trois images de suite au même endroit, 4 s au plus) : un lien vers une section
    des réglages la fait venir en défilement doux, et l'en-tête replié comme l'onglet actif suivent le défilement à
    l'image suivante. Sans cela, la capture dépendait de l'instant (références du 14 décembre 2026 : 16 écrans sur 816
    changés d'un passage à l'autre sur le même code)."""
    p.evaluate(AU_REPOS)


def partie_captures(b, visite, combos, roles, sortie, references, faire_acces, faire_style=False, faire_axe=False):
    cfg = json.load(open(MASQUES, encoding='utf-8'))
    ref_dir = dossier_references()
    manifeste = json.load(open(MANIFESTE, encoding='utf-8')) if os.path.exists(MANIFESTE) else {'v': 1, 'captures': {}}
    if references:
        manifeste = {'v': 1, '_': manifeste.get('_', ''), 'pris': time.strftime('%Y-%m-%d'), 'captures': {}}
    comparables = bool(manifeste.get('captures')) and os.path.isdir(ref_dir) and not references
    if not references and not manifeste.get('captures'):
        avertir("aucune capture de référence (manifeste vide) : captures prises, comparaison sautée. Les références se prennent sur accord, par « python3 test/forge/lib/affichage.py --references ».")
    elif not references and not os.path.isdir(ref_dir):
        avertir(f'dossier des références absent ({ref_dir}, réglable par GRIMOIRE_CAPTURES) : comparaison sautée')
    import comparer
    visite.seed(b)
    n = changees = acces_n = 0
    acces_constats = {}
    petites = {}
    changes = []
    vues_couvertes = set()
    for role in roles:
        for (lang, w, theme, filtre) in combos:
            ctx, p, cid = ouvrir(b, visite, role, w, lang, theme)
            try:
                for key, h, _roles in visite.routes_for(p, 'gm' if role == 'noah' else 'player'):
                    if (filtre_ecrans() and not re.search(filtre_ecrans(), key)) or (filtre and not re.search(filtre, key)):
                        continue
                    p.errors.clear()
                    p.evaluate(f'location.hash = {json.dumps(h)}')
                    arrivee = time.monotonic()
                    lib.settle(p, 250)
                    visite.wait_ready(p)
                    ecran_pose(p)
                    if re.search(r'/settings/[\w-]+$', h):
                        reste = FENETRE_REGLAGES - (time.monotonic() - arrivee)
                        if reste > 0:
                            p.wait_for_timeout(int(reste * 1000))
                    if p.locator(visite.TOP).count() and key != 'dashboard':
                        p.keyboard.press('Escape'); lib.settle(p, 200)
                    au_repos(p)  # 4.1 : un défilement doux (section des réglages) fini avant de remonter
                    p.evaluate('window.scrollTo(0, 0)')
                    au_repos(p)  # en-tête déplié et onglet actif suivis (écoutes sur requestAnimationFrame)
                    combo = f'{role}-{lang}-{w}-{theme}'
                    cle = f'{combo}/{key}'
                    rel = f'captures/{cle}.png'
                    chemin = os.path.join(sortie, rel)
                    os.makedirs(os.path.dirname(chemin), exist_ok=True)
                    masques = masques_de(p, cfg['selecteurs'])
                    p.screenshot(path=chemin, animations='disabled', caret='hide')
                    n += 1
                    BANC['captures'].append({'cle': cle, 'role': role, 'lang': lang, 'w': w, 'theme': theme, 'key': key, 'rel': rel})
                    v = re.match(r'#/c/[^/]+/([\w-]+)', h)
                    if v:
                        vues_couvertes.add(v.group(1))
                    if references:
                        dest = os.path.join(ref_dir, rel)
                        os.makedirs(os.path.dirname(dest), exist_ok=True)
                        shutil.copyfile(chemin, dest)
                        with open(dest + '.masques.json', 'w', encoding='utf-8') as fh:
                            json.dump(masques, fh)
                        manifeste['captures'][cle] = comparer.empreinte(dest)
                    elif comparables and cle in manifeste['captures']:
                        ref = os.path.join(ref_dir, rel)
                        if not os.path.exists(ref):
                            probleme(f'référence manquante : {rel}', ref)
                        elif comparer.empreinte(ref) != manifeste['captures'][cle]:
                            probleme(f'référence modifiée hors manifeste : {rel}', ref)
                        else:
                            mref = ref + '.masques.json'
                            mm = masques + (json.load(open(mref, encoding='utf-8')) if os.path.exists(mref) else [])
                            r = comparer.comparer(ref, chemin, masques=mm, tolerance=cfg.get('tolerance', 24), seuil=cfg.get('seuil', 0.002),
                                                  diff=os.path.join(sortie, f'differences/{cle}.png'))
                            if r['change']:
                                changees += 1
                                avant = os.path.join(sortie, f'avant/{cle}.png')
                                os.makedirs(os.path.dirname(avant), exist_ok=True)
                                shutil.copyfile(ref, avant)
                                changes.append({'ecran': f'{key} ({lang}, {w} px, {theme}, {role})', 'nom': cle, 'avant': f'avant/{cle}.png', 'apres': rel,
                                                'diff': f'differences/{cle}.png', 'raison': r['raison']})
                            else:
                                try:
                                    os.remove(os.path.join(sortie, f'differences/{cle}.png'))
                                except OSError:
                                    pass
                    elif comparables:
                        avertir(f'capture sans référence (écran ou combinaison nouveaux) : {cle}')
                    if faire_acces:
                        res = p.evaluate(AUDIT, [lang])
                        lc = lib.low_contrast(p)
                        for i in res['issues'] + [f'contraste : {x}' for x in lc[:3]]:
                            acces_constats.setdefault(i, set()).add(f'{key} {lang} {w} {theme}')
                        for t in res['petites']:
                            petites.setdefault(t, set()).add(key)
                        acces_n += 1
                        BANC['maison'][cle] = res['issues'] + [f'contraste : {x}' for x in lc[:3]] + [f'cible de moins de 44 px : {t}' for t in res['petites']]
                    if faire_style or faire_axe:
                        m = banc_visuel.mesurer(p, style=faire_style, axe=faire_axe)
                        for k in ('style', 'apca', 'axe'):
                            if m[k] is not None:
                                BANC[k][cle] = m[k]
                        BANC['erreurs'] += [f'{cle} : {e}' for e in m['erreurs']]
            finally:
                ctx.close()
    chiffre('captures', n)
    chiffre('captures_changees', changees)
    chiffre('vues_capturees', len(vues_couvertes))
    RESULTAT['couvre'] += [f'ecran:{v}' for v in sorted(vues_couvertes)]
    if references:
        manifeste['captures'] = dict(sorted(manifeste['captures'].items()))
        with open(MANIFESTE, 'w', encoding='utf-8') as fh:
            json.dump(manifeste, fh, indent=1, ensure_ascii=False)
            fh.write('\n')
        print(f'références : {n} captures dans {ref_dir}, manifeste {MANIFESTE}')
    if changes:
        RESULTAT['captures'] = changes
        comparer.planche(changes, os.path.join(sortie, 'planche.html'))
        probleme(f'{changees} capture(s) changée(s) : planche avant/après {os.path.join(sortie, "planche.html")} (les références ne changent qu’avec l’accord du propriétaire)', 'forge-rapport/qa9/planche.html')
    if faire_acces:
        chiffre('ecrans_audites', acces_n)
        chiffre('constats_acces', len(acces_constats))
        chiffre('cibles_petites', len(petites))
        with open(os.path.join(sortie, 'acces-constats.txt'), 'w', encoding='utf-8') as fh:
            for i, ou in sorted(acces_constats.items()):
                fh.write(f'{i}\n    ({"; ".join(sorted(ou)[:6])}{"…" if len(ou) > 6 else ""})\n')
            for t, ou in sorted(petites.items()):
                fh.write(f'cible de moins de 44 px : {t} ({", ".join(sorted(ou)[:6])})\n')
        excs = exceptions_acces()
        for i, ou in sorted(acces_constats.items()):
            texte = f'accessibilité : {i} ({"; ".join(sorted(ou)[:3])}{"…" if len(ou) > 3 else ""})'
            exc = excepte(excs, i, ou)
            if exc:
                avertir(f'{texte} — exception : {exc["raison"]}', 'test/forge/donnees/exceptions-qa9.json')
            else:
                probleme(texte, 'forge-rapport/qa9/acces-constats.txt')
        for t, ou in sorted(petites.items()):
            probleme(f'accessibilité : cible de moins de 44 px au doigt : {t} ({", ".join(sorted(ou)[:3])})', 'forge-rapport/qa9/acces-constats.txt')


def partie_arbres(b, visite, sortie):
    """Parcours clés lus comme un lecteur d'écran, en français et en anglais."""
    n = 0
    os.makedirs(os.path.join(sortie, 'acces'), exist_ok=True)
    for lang, user in (('fr', 'remy'), ('en', 'sarah')):
        ctx, p = lib.new_page(b, w=390, h=844, real=True, lang=lang, touch=True)
        try:
            texte = lecture_ecran(p)
            for c in regles_arbre(texte):
                probleme(f'{c} (connexion, {lang})', f'forge-rapport/qa9/acces/connexion-{lang}.txt')
            open(os.path.join(sortie, 'acces', f'connexion-{lang}.txt'), 'w', encoding='utf-8').write(texte)
            n += 1
            lib.login(p, user)
            if p.evaluate("location.hash.startsWith('#/campaigns')"):
                p.click('a.ccard >> nth=0')
            p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
            cid = p.evaluate("location.hash.split('/')[2]")
            for nom, suite, _r in PARCOURS[1:]:
                p.evaluate(f"location.hash = '#/c/{cid}{suite}'")
                lib.settle(p, 300)
                visite.wait_ready(p)
                texte = lecture_ecran(p)
                open(os.path.join(sortie, 'acces', f'{nom}-{lang}.txt'), 'w', encoding='utf-8').write(texte)
                for c in regles_arbre(texte):
                    probleme(f'{c} ({nom}, {lang})', f'forge-rapport/qa9/acces/{nom}-{lang}.txt')
                n += 1
        finally:
            ctx.close()
    chiffre('arbres_lus', n)


# --------------------------------------------------------------------------------------------- performance
FPS = """(ms) => new Promise((ok) => {
  const t = []; const t0 = performance.now();
  const f = (now) => { t.push(now); if (now - t0 < ms) requestAnimationFrame(f); else ok(t); };
  requestAnimationFrame(f);
})"""


def partie_perf(b, navigations):
    ctx, p = lib.new_page(b, w=390, h=844, real=True, touch=True, reduced=False)
    try:
        lib.login(p, 'remy')
        if p.evaluate("location.hash.startsWith('#/campaigns')"):
            p.click('a.ccard >> nth=0')
        p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
        cid = p.evaluate("location.hash.split('/')[2]")
        cdp = ctx.new_cdp_session(p)
        vues = ['', '/fiche', '/wiki', '/quetes', '/des']
        # échauffement : chaque écran une fois (morceaux et données en cache)
        for v in vues:
            p.evaluate(f"location.hash = '#/c/{cid}{v}'"); lib.settle(p, 400)
        # tâches longues pendant un tour des écrans
        p.evaluate("""() => { window.__longues = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__longues.push(e.duration); })
                                .observe({ type: 'longtask', buffered: false }); } catch (e) { window.__longues = null; } }""")
        for v in vues * 2:
            p.evaluate(f"location.hash = '#/c/{cid}{v}'"); lib.settle(p, 300)
        longues = p.evaluate('window.__longues')
        if longues is None:
            avertir('tâches longues : PerformanceObserver « longtask » indisponible dans ce moteur')
        else:
            chiffre('taches_longues', len(longues))
            chiffre('tache_longue_max_ms', round(max(longues) if longues else 0))
            if longues and max(longues) > 1500:
                probleme(f'tâche longue de {round(max(longues))} ms pendant un changement d’écran (seuil large : 1 500 ms, machine partagée)')
        # images par seconde pendant les changements d'écran, processeur ralenti ×4 (téléphone moyen), médiane de 3
        cdp.send('Emulation.setCPUThrottlingRate', {'rate': 4})
        mesures = []
        for essai in range(3):
            p.evaluate("""([cid, vues]) => { let i = 0; const go = () => { if (i >= vues.length) return; location.hash = '#/c/' + cid + vues[i++]; setTimeout(go, 350); }; go(); }""", [cid, vues])
            t = p.evaluate(FPS, 1800)
            if len(t) > 2:
                mesures.append((len(t) - 1) / ((t[-1] - t[0]) / 1000))
        cdp.send('Emulation.setCPUThrottlingRate', {'rate': 1})
        if mesures:
            med = statistics.median(mesures)
            chiffre('images_par_seconde', round(med))
            if med < 20:
                probleme(f'animation des changements d’écran à {round(med)} images/s (processeur ×4 ; seuil large : 20, machine partagée)')
            elif med < 50:
                avertir(f'animation des changements d’écran à {round(med)} images/s (processeur ×4) : sous les 60 visés, mesure faussée par la charge de la machine ?')
        # mémoire après N navigations (ramasse-miettes forcé avant chaque mesure)
        cdp.send('HeapProfiler.enable')

        def tas():
            cdp.send('HeapProfiler.collectGarbage'); lib.settle(p, 150); cdp.send('HeapProfiler.collectGarbage')
            return cdp.send('Runtime.getHeapUsage')['usedSize']
        for v in vues * 4:
            p.evaluate(f"location.hash = '#/c/{cid}{v}'"); lib.settle(p, 120)
        avant = tas()
        for i in range(navigations):
            p.evaluate(f"location.hash = '#/c/{cid}{vues[i % len(vues)]}'")
            p.wait_for_function("() => !document.querySelector('#view .lazy-wait')", timeout=10000)
            p.wait_for_timeout(60)
        apres = tas()
        chiffre('navigations', navigations)
        chiffre('memoire_avant_ko', round(avant / 1024))
        chiffre('memoire_apres_ko', round(apres / 1024))
        croissance = apres - avant
        if croissance > max(30 * 1024 * 1024, avant * 0.5):
            probleme(f'mémoire après {navigations} navigations : {round(avant / 1048576, 1)} → {round(apres / 1048576, 1)} Mo (fuite ?)')
        p.errors[:] = [e for e in p.errors if 'status of 401' not in e]
        if p.errors:
            probleme('console pendant les mesures : ' + ' | '.join(e[:150] for e in p.errors[:3]))
    finally:
        ctx.close()


# --------------------------------------------------------------------------------------------- impression, hors ligne
def partie_impression(b, sortie, chromium):
    ctx, p = lib.new_page(b, w=1366, h=900, real=True)
    try:
        lib.login(p, 'remy')
        if p.evaluate("location.hash.startsWith('#/campaigns')"):
            p.click('a.ccard >> nth=0')
        p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
        cid = p.evaluate("location.hash.split('/')[2]")
        for nom, suite in (('wiki', '/wiki'), ('fiche', '/fiche'), ('regles', '/regles/sort/fireball')):
            p.evaluate(f"location.hash = '#/c/{cid}{suite}'"); lib.settle(p, 400)
            p.wait_for_function("() => !document.querySelector('#view .lazy-wait')", timeout=10000)
            p.emulate_media(media='print')
            etat = p.evaluate("""() => ({ nav: ['#rail', '#tabs', '#top'].map((s) => document.querySelector(s)).filter((e) => e && e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none').map((e) => e.id),
                                         vue: !!document.querySelector('#view') && document.querySelector('#view').getClientRects().length > 0 })""")
            p.emulate_media(media='screen')
            if etat['nav']:
                probleme(f'impression ({nom}) : la navigation reste imprimée ({", ".join(etat["nav"])})')
            if not etat['vue']:
                probleme(f'impression ({nom}) : le contenu de l’écran n’est pas imprimé')
        if chromium:
            p.evaluate(f"location.hash = '#/c/{cid}/fiche'"); lib.settle(p, 300)
            tobin = p.evaluate("location.hash.split('/')[4] || ''")
            p.evaluate(f"location.hash = '#/c/{cid}/imprimer/fiche{('/' + tobin) if tobin else ''}'")
            lib.settle(p, 800)
            p.wait_for_function("() => !document.querySelector('#view .lazy-wait')", timeout=15000)
            pdf = p.pdf(format='A4', print_background=True)
            pages = len(re.findall(rb'/Type\s*/Page[^s]', pdf))
            chiffre('pdf_octets', len(pdf))
            chiffre('pdf_pages', pages)
            open(os.path.join(sortie, 'fiche.pdf'), 'wb').write(pdf)
            if len(pdf) < 2000 or pages < 1:
                probleme(f'PDF de la fiche vide ou illisible ({len(pdf)} octets, {pages} page(s))')
        else:
            avertir('PDF : seulement avec Chromium (page.pdf)')
        RESULTAT['couvre'].append('ecran:imprimer')
    finally:
        ctx.close()


def partie_horsligne(b):
    ctx, p = lib.new_page(b, w=390, h=844, real=True, touch=True)
    try:
        lib.login(p, 'remy')
        p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=10000)
        p.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true)", timeout=30000)
        p.wait_for_function("!!navigator.serviceWorker.controller", timeout=30000)
        # le service worker garde toute la version à son installation : on attend qu'il ait fini
        p.wait_for_function("""() => caches.keys().then(async (ks) => { for (const k of ks) { const c = await caches.open(k); if ((await c.keys()).some((r) => /\\/dist\\/chunks\\//.test(r.url))) return true; } return false; })""", timeout=60000)
        ctx.set_offline(True)
        p.reload(wait_until='domcontentloaded')
        p.wait_for_selector('body.ready', timeout=20000)
        etat = p.evaluate("() => ({ vue: document.querySelector('#view [data-view]')?.dataset.view || null, titre: document.title })")
        if etat['vue'] not in ('offline', 'dashboard', 'campaigns'):
            probleme(f'hors ligne : l’appli ne redémarre pas depuis le service worker ({etat})')
        ctx.set_offline(False)
        if etat['vue'] == 'offline':
            try:  # l'appli réessaie d'elle-même au retour du réseau : le bouton peut déjà avoir disparu
                p.click('#view [data-a="offline-retry"]', timeout=3000)
            except Exception:  # noqa: BLE001
                pass
        p.wait_for_function("() => ['dashboard', 'campaigns'].includes(document.querySelector('#view [data-view]')?.dataset.view)", timeout=20000)
        chiffre('hors_ligne', 1)
    finally:
        ctx.close()


# --------------------------------------------------------------------------------------------- banc visuel
def partie_planches(sortie, combos):
    """Une planche par écran : une ligne par thème, une colonne par largeur (planches/*.jpg)."""
    themes = list(dict.fromkeys(c[2] for c in combos))
    largeurs = sorted(set(c[1] for c in combos))
    faites = banc_visuel.planches_matrice(BANC['captures'], sortie, os.path.join(sortie, 'planches'), themes, largeurs)
    chiffre('planches', len(faites))


def partie_galerie(b, visite, sortie, themes):
    """Galerie des cartes et des générateurs (galerie_cartes.py), puis ses planches."""
    import galerie_cartes
    graines = [g for g in ARGS.graines.split(',') if g]
    liste = galerie_cartes.partie_galerie(b, visite, lib, sortie, themes, graines, FIGER, avertir, probleme)
    chiffre('galerie_captures', len(liste))
    faites = banc_visuel.planches_galerie(liste, sortie, os.path.join(sortie, 'planches'), graines, themes)
    chiffre('galerie_planches', len(faites))
    RESULTAT['couvre'].append('ecran:carte')


# --------------------------------------------------------------------------------------------- données figées
# Les captures ne se comparent que sur les mêmes données : --references garde à côté des références une copie des
# données semées (dev-seed + données de la visite), les identifiants de la visite et l'heure du serveur ; chaque
# comparaison repart de cette copie, avec la même horloge (serveur : GRIMOIRE_TEST_HORLOGE, outil de test qui n'agit
# jamais en production ; navigateur : heure figée de Playwright, deux heures plus tard).
FIGE = {}


def horloges(iso):
    import datetime
    t = datetime.datetime.fromisoformat(iso.replace('Z', '+00:00'))
    return iso, (t + datetime.timedelta(hours=2)).isoformat().replace('+00:00', 'Z')


def donnees_figees():
    d = os.path.join(dossier_references(), 'donnees')
    return d if os.path.exists(os.path.join(d, 'visite.json')) else None


def figer_donnees(real, visite):
    """--references : copie des données semées (serveur arrêté le temps de la copie), identifiants et heure."""
    d = os.path.join(dossier_references(), 'donnees')
    real.proc.terminate(); real.proc.wait(10); real.proc = None
    shutil.rmtree(d, ignore_errors=True)
    shutil.copytree(real.data, os.path.join(d, 'data'))
    with open(os.path.join(d, 'visite.json'), 'w', encoding='utf-8') as fh:
        json.dump({'seed': visite.SEED, 'horloge': FIGE['serveur']}, fh, ensure_ascii=False, indent=1)
    lib.CFG['real'] = real.start(real.data)


# --------------------------------------------------------------------------------------------- lancement
def plan():
    """Ce qui sera capturé : combinaisons (langue, largeur, thème), rôles, moteur, parties, dossier des références."""
    themes = [t for t in (ARGS.themes or os.environ.get('QA9_THEMES') or 'registre,registre-nuit').split(',') if t]
    difficiles = [t for t in (os.environ.get('QA9_DIFFICILES') or ','.join(themes[:2])).split(',') if t]
    if ARGS.combos:
        combos = [(c.split(':')[0], int(c.split(':')[1]), c.split(':')[2], None) for c in ARGS.combos.split(',') if c]
    elif ARGS.themes:
        combos = combos_matrice(themes, largeurs_de(), langues_de())
    else:
        combos = combos_par_defaut(ARGS.niveau, themes, difficiles)
    roles = [r for r in (ARGS.roles or ('remy,noah' if ARGS.niveau in ('version', 'nuit') else 'remy')).split(',') if r]
    return {'niveau': ARGS.niveau, 'themes': themes, 'combos': combos, 'roles': roles, 'navigateur': ARGS.navigateur,
            'parties': [x for x in ARGS.parties.split(',') if x], 'references': dossier_references()}


def main():
    if ARGS.plan:
        print(json.dumps(plan(), ensure_ascii=False))
        return 0
    from playwright.sync_api import sync_playwright
    sortie = os.path.abspath(ARGS.sortie)
    os.makedirs(sortie, exist_ok=True)
    parties = [x for x in ARGS.parties.split(',') if x]
    t0 = time.time()
    run = charger_module('run_e2e', os.path.join(E2E, 'run.py'))
    visite = charger_module('visite_qa9', os.path.join(E2E, 'scenarios', 'test_visite.py'))
    captures = 'captures' in parties or ARGS.references
    if ('style' in parties or 'axe' in parties) and 'captures' not in parties:
        parties.append('captures')  # les mesures du banc se prennent sur chaque écran capturé
    fige = donnees_figees() if captures and not ARGS.references else None
    if fige:
        info = json.load(open(os.path.join(fige, 'visite.json'), encoding='utf-8'))
        FIGE['serveur'], FIGE['navigateur'] = horloges(info['horloge'])
        visite.SEED.update(info['seed'])
    elif ARGS.references:
        FIGE['serveur'], FIGE['navigateur'] = horloges(time.strftime('%Y-%m-%dT%H:%M:00.000Z', time.gmtime()))
    if FIGE:
        os.environ['GRIMOIRE_TEST_HORLOGE'] = FIGE['serveur']
    real = run.RealServer()
    try:
        if fige:
            real.data = tempfile.mkdtemp(prefix='gdg-qa9-')
            shutil.copytree(os.path.join(fige, 'data'), real.data, dirs_exist_ok=True)
            lib.CFG['real'] = real.start(real.data)
        else:
            lib.CFG['real'] = real.fresh()
        lib.CFG['base'] = lib.CFG['real']
        combos, roles = plan()['combos'], plan()['roles']
        chiffre('combinaisons', len(combos))
        with sync_playwright() as pw:
            if 'moteurs' in parties:
                partie_moteurs(pw)
            try:
                b = lancer_navigateur(pw, ARGS.navigateur)
            except Exception as e:  # noqa: BLE001
                avertir(f'moteur {ARGS.navigateur} absent : {str(e).splitlines()[0][:160]} ; parties navigateur sautées')
                b = None
            if b:
                chromium = ARGS.navigateur == 'chromium'
                if ARGS.references:
                    visite.seed(b)
                    figer_donnees(real, visite)
                etapes = [
                    ('captures', lambda: partie_captures(b, visite, combos, roles, sortie, ARGS.references, 'acces' in parties,
                                                         'style' in parties, 'axe' in parties)),
                    ('planches', lambda: partie_planches(sortie, combos)),
                    ('galerie', lambda: partie_galerie(b, visite, sortie, plan()['themes'])),
                    ('acces', lambda: partie_arbres(b, visite, sortie)),
                    ('perf', lambda: partie_perf(b, ARGS.navigations) if chromium else avertir('perf : mesures par le protocole de Chromium seulement')),
                    ('impression', lambda: partie_impression(b, sortie, chromium)),
                    ('horsligne', lambda: partie_horsligne(b)),
                ]
                for nom, fn in etapes:
                    if nom not in parties and not (nom == 'captures' and ARGS.references):
                        continue
                    t = time.time()
                    try:
                        fn()
                    except Exception as e:  # noqa: BLE001
                        probleme(f'{nom} : {type(e).__name__} : {str(e).splitlines()[0][:300] if str(e) else ""}')
                        traceback.print_exc()
                    RESULTAT['parties'][nom] = round(time.time() - t)
                    print(f'QA9 {nom} : {round(time.time() - t)} s', flush=True)
                b.close()
    finally:
        real.close()
    chiffre('secondes', round(time.time() - t0))
    if BANC['captures'] and ('style' in parties or 'axe' in parties or 'planches' in parties):
        banc_visuel.ecrire_json(os.path.join(sortie, 'banc.json'), BANC)
        if BANC['erreurs']:
            avertir(f"banc visuel : {len(BANC['erreurs'])} mesure(s) en échec, dont {BANC['erreurs'][0][:200]}")
    with open(os.path.join(sortie, 'qa9.json'), 'w', encoding='utf-8') as fh:
        json.dump(RESULTAT, fh, indent=1, ensure_ascii=False)
    for pb in RESULTAT['problemes'][:60]:
        print(('· ' if pb.get('bloque') is False else '✗ ') + pb['message'])
    print(json.dumps(RESULTAT['chiffres'], ensure_ascii=False))
    return 0 if not any(pb.get('bloque') is not False for pb in RESULTAT['problemes']) else 1


if __name__ == '__main__':
    sys.exit(main())
