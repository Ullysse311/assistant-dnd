# -*- coding: utf-8 -*-
"""Outils communs des tests de bout en bout du client web (Playwright Python + Chrome).

Un scénario est un fichier test/e2e/scenarios/<nom>.py qui importe ce module et décore ses fonctions :

    from lib import test, new_page, login, shot, no_overflow, assert_clean

    @test('dés : lancer un d20')
    def _(b):
        ctx, p = new_page(b)          # ?mock=1 (faux serveur) par défaut ; real=True pour le vrai serveur
        login(p)
        ...
        assert_clean(p)               # aucune erreur dans la console
        ctx.close()

run.py lance l'assemblage, un serveur statique local (et, avec --real, le vrai serveur), puis les scénarios.
"""
import json, os, re, time, traceback

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SHOTS = os.path.join(os.path.dirname(__file__), 'shots')
os.makedirs(SHOTS, exist_ok=True)
# navigateur : GDG_CHROME s'il est donné, sinon Chrome du système sous Linux, sinon le Chromium de Playwright (Windows, macOS)
CHROME = os.environ.get('GDG_CHROME') or ('/usr/bin/google-chrome' if os.path.exists('/usr/bin/google-chrome') else None)
PASSWORD = 'grimoire-demo'
# 19 thèmes : 14 de la planche Claude Design, John, l'antre du MJ, Ren (3.0), clair et sombre
THEMES = ['clair', 'sombre', 'grimoire', 'atlas', 'forge', 'feerique', 'antre-mj', 'taverne', 'atelier-lefty', 'mimique',
          'tobin', 'mass-baf', 'aldwyn', 'saz', 'alyiosha', 'joe', 'buttercup', 'john', 'ren']

# fresh : appelé avant le premier scénario « vrai serveur » de chaque fichier (run.py repart alors de données neuves)
# claim (4.3, Forge express) : avec --jobs, réserve un fichier de scénarios pour ce processus (False : un autre l'a pris)
CFG = {'base': None, 'real': None, 'filter': '', 'verbose': False, 'fresh': None, 'claim': None}
TESTS = []
RESULTS = []


def test(name, real=False):
    """Déclare un test. real=True : ne tourne que si le vrai serveur est lancé (run.py --real)."""
    def deco(fn):
        TESTS.append({'name': name, 'fn': fn, 'real': real, 'mod': fn.__module__})
        return fn
    return deco


def run_all(browser):
    last_mod = None
    claimed = {}
    for t in TESTS:
        if CFG['filter'] and not any(f in t['name'] for f in CFG['filter'].split('||')):
            continue
        # --jobs (4.3) : chaque processus prend le fichier suivant encore libre, au moment de le commencer
        if CFG['claim'] and claimed.setdefault(t['mod'], None) is None:
            claimed[t['mod']] = bool(CFG['claim'](t['mod']))
        if CFG['claim'] and not claimed[t['mod']]:
            continue
        if t['real'] and not CFG['real']:
            RESULTS.append((t['name'], 'IGNORÉ', 0, 'vrai serveur absent (--real)'))
            continue
        t0 = time.time()
        try:
            # chaque fichier de scénarios part des données de démonstration telles que semées (aucune dépendance à
            # l'ordre des fichiers) ; les scénarios d'un même fichier se suivent sur les mêmes données
            if t['real'] and CFG['fresh'] and t['mod'] != last_mod:
                CFG['fresh']()
                last_mod = t['mod']
            t['fn'](browser)
            RESULTS.append((t['name'], 'OK', round(time.time() - t0, 1), ''))
        except Exception as e:  # noqa: BLE001
            # la ligne du scénario d'abord (la fin de la pile, gardée tronquée, est souvent dans Playwright)
            where = ''.join(traceback.format_list([f for f in traceback.extract_tb(e.__traceback__) if '/scenarios/' in f.filename.replace('\\', '/')]))
            RESULTS.append((t['name'], 'ÉCHEC', round(time.time() - t0, 1), f'{e}\n{where}{traceback.format_exc()[-1800:]}'))
        finally:
            # contextes laissés ouverts par un scénario (échec avant son nettoyage) : fermés, sinon leurs flux temps réel
            # se reconnectent et prennent la place des pages des scénarios suivants (5 connexions au plus par compte)
            for c in list(browser.contexts):
                try:
                    c.close()
                except Exception:  # noqa: BLE001
                    pass
        print(f"  {RESULTS[-1][1]:7} {t['name']} ({RESULTS[-1][2]} s)", flush=True)


def _block_fonts(route):
    # pas d'accès à Google Fonts dans le bac à sable : réponse vide (évite erreurs et attentes)
    ctype = 'text/css' if 'googleapis' in route.request.url else 'font/woff2'
    route.fulfill(status=200, body='', headers={'Content-Type': ctype, 'Access-Control-Allow-Origin': '*'})


def new_page(browser, w=390, h=844, scheme='light', mock=True, hash='#/login', query='', real=False, lang='fr', reduced=True, touch=False):
    """Nouveau contexte isolé (stockage vierge) et page ouverte sur l'appli. touch : écran tactile (pointeur grossier,
    cibles de 44 px de acces-2.css)."""
    ctx = browser.new_context(viewport={'width': w, 'height': h}, color_scheme=scheme, device_scale_factor=1, locale='fr-FR' if lang == 'fr' else 'en-GB', has_touch=touch,
                              reduced_motion='reduce' if reduced else 'no-preference', service_workers='block' if 'nosw' in query else 'allow',
                              bypass_csp=real)  # les attentes de Playwright évaluent du JS (interdit par la CSP du serveur)
    ctx.route(re.compile(r'https://fonts\.(googleapis|gstatic)\.com/.*'), _block_fonts)
    page = ctx.new_page()
    page.errors = []

    def on_console(m):
        if m.type == 'error' and 'favicon' not in m.text:
            page.errors.append(m.text)
    page.on('console', on_console)
    page.on('pageerror', lambda e: page.errors.append('PAGEERROR ' + str(e)))
    base = CFG['real'] if real else CFG['base']
    q = query or ('?mock=1' if mock and not real else '?e2e=1')
    if real and 'e2e' not in q:
        q += '&e2e=1'
    page.goto(f'{base}/{q}{hash}')
    page.wait_for_selector('body.ready', timeout=15000)
    return ctx, page


def login(page, user='julien', pw=PASSWORD):
    page.wait_for_selector('form[data-form="login"]')
    page.fill('#f-username', user)
    page.fill('#f-password', pw)
    page.click('form[data-form="login"] button[type="submit"]')
    page.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=10000)
    settle(page)


def settle(page, ms=250):
    """Laisse passer les rendus (requestAnimationFrame) et les réponses du faux serveur."""
    page.wait_for_timeout(ms)
    page.evaluate('() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))')


def cocher(cible, sel=None, coche=True, timeout=10000):
    """Coche (ou décoche) une case et attend que son état tienne. `.check()` de Playwright clique puis relit l'état
    aussitôt : sous charge, l'écran se redessine entre les deux (case remplacée par le rendu, ou relue depuis le magasin
    avant la réponse du serveur) et l'appel échoue (« Clicking the checkbox did not change its state ») alors que le
    clic a porté. Ici : un seul clic, puis l'état attendu, relu sur la case à jour, jusqu'à `timeout` ; jamais de second
    clic (il annulerait le premier). Même exigence que `.check()` : la case finit dans l'état voulu, sinon l'essai échoue.
    cible : une page (avec sel) ou un Locator."""
    loc = cible.locator(sel) if sel is not None else cible
    loc.wait_for(state='visible', timeout=timeout)
    if loc.is_checked() != coche:
        loc.click()
    fin = time.time() + timeout / 1000
    while loc.is_checked() != coche:
        if time.time() > fin:
            raise AssertionError(f"case {'cochée' if coche else 'décochée'} attendue : {sel or loc}")
        time.sleep(0.1)


def go(page, h):
    page.evaluate(f'location.hash = {json.dumps(h)}')
    settle(page, 350)


def set_prefs(page, **prefs):
    page.evaluate('(p) => window.__GDG.prefs.setUserPrefs(p)', prefs)
    settle(page, 200)


def nav_hrefs(page):
    """2.0 : toutes les adresses de navigation offertes : barre des espaces, rail, onglets de l'espace et plan de la
    campagne du menu de l'en-tête (qui remplace la feuille « Plus » de la 1.x)."""
    hrefs = page.evaluate("Array.from(document.querySelectorAll('#rail a, #tabs a, #subnav a')).map((a) => a.getAttribute('href'))")
    if page.locator('#top [data-a="menu-open"]').count():
        page.click('#top [data-a="menu-open"]')
        page.wait_for_selector('dialog.sheet[open] .menu-sheet', timeout=5000)
        hrefs += page.evaluate("Array.from(document.querySelectorAll('dialog.sheet[open] a')).map((a) => a.getAttribute('href'))")
        page.keyboard.press('Escape')
        settle(page, 300)
    return [h for h in hrefs if h]


def fiche_menu(page, action):
    """2.0 : les contrôles secondaires de la fiche (photo, historique, réglages, suivi…) sont dans le menu « ⋯ »."""
    page.click('[data-a="f-menu"]')
    page.wait_for_selector('dialog.sheet[open].fd-fiche-menu', timeout=5000)
    page.click(f'dialog.sheet[open].fd-fiche-menu [data-a="{action}"]')
    settle(page, 300)


def no_overflow(page, label):
    sw = page.evaluate('document.documentElement.scrollWidth')
    iw = page.evaluate('window.innerWidth')
    if sw > iw + 1:
        wide = page.evaluate('''() => Array.from(document.querySelectorAll('body *')).filter((e) => e.getBoundingClientRect().right > innerWidth + 1)
            .slice(0, 6).map((e) => e.tagName.toLowerCase() + '.' + String(e.className).replace(/\\s+/g, '.') + ' →' + Math.round(e.getBoundingClientRect().right))''')
        raise AssertionError(f'{label} : débordement horizontal {sw} > {iw} : {wide}')


LOW_CONTRAST = r"""([sel, min]) => {
  // couleurs calculées : rgb/rgba directement ; les autres espaces (OKLCH des thèmes 3.0, color(srgb …) de color-mix) sont
  // ramenés en sRGB par un canevas d'un pixel (sans quoi la mesure serait sautée en silence)
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const g2 = cv.getContext('2d', { willReadFrequently: true });
  const rgba = (c) => {
    const m = String(c).match(/^rgba?\(([^)]+)\)/);
    if (m) { const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1]; }
    if (!c || c === 'transparent' || !g2) return null;
    const a = /\/\s*([\d.]+)(%?)\s*\)$/.exec(String(c)); const alpha = a ? Number(a[1]) / (a[2] ? 100 : 1) : 1;
    if (alpha <= 0) return [0, 0, 0, 0];
    g2.clearRect(0, 0, 1, 1); g2.fillStyle = '#000'; g2.fillStyle = String(c).replace(/\s*\/\s*[\d.]+%?\s*\)$/, ')'); g2.fillRect(0, 0, 1, 1);
    const d = g2.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], alpha];
  };
  // grain procédural des matières (3.0, SVG feTurbulence, opacité plafonnée) : la mesure se fait sur la couleur de la surface
  const grainOnly = (img) => !img.replace(/url\("data:image\/svg\+xml[^"]*feTurbulence[^"]*"\)/g, '').replace(/[\s,]/g, '');
  const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const lum = (c) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  // fond effectif : on remonte jusqu'à un fond opaque ; un dégradé ou une image rend la mesure impossible (null)
  const backOf = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.backgroundImage && cs.backgroundImage !== 'none' && !grainOnly(cs.backgroundImage)) return null;
      const c = rgba(cs.backgroundColor);
      if (c && c[3] > 0) { layers.push(c); if (c[3] >= 1) break; }
    }
    if (!layers.length || layers[layers.length - 1][3] < 1) return null;
    return layers.reduceRight((acc, c) => (acc ? over(c, acc) : c), null);
  };
  const out = [];
  const roots = Array.from(document.querySelectorAll(sel));
  for (const root of roots) {
    for (const el of root.querySelectorAll('*')) {
      if (el.closest(':disabled, [aria-disabled="true"], [inert], .sr, [hidden]')) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility !== 'visible' || Number(cs.opacity) < 0.95) continue;
      const isIcon = el.tagName.toLowerCase() === 'svg';
      const hasText = !isIcon && Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
      if (!isIcon && !hasText) continue;
      let faded = false;
      for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) if (Number(getComputedStyle(e).opacity) < 0.95) { faded = true; break; }
      if (faded) continue;
      const fg = rgba(cs.color); const bg = backOf(el);
      if (!fg || !bg) continue;
      const k = ratio(over(fg, bg), bg);
      const px = parseFloat(cs.fontSize) || 16; const big = px >= 24 || (px >= 18.66 && Number(cs.fontWeight) >= 700);
      const need = isIcon || big ? 3 : min;
      if (k < need) out.push(`${el.tagName.toLowerCase()}.${String(el.className?.baseVal ?? el.className).trim().replace(/\s+/g, '.')} « ${(el.textContent || '').trim().slice(0, 30)} » ${k.toFixed(2)}:1 (dans ${el.parentElement?.className || el.parentElement?.tagName})`);
    }
  }
  return Array.from(new Set(out)).slice(0, 12);
}"""


def low_contrast(page, sel='#view, dialog.sheet[open]', min=4.5):
    """Textes et icônes visibles dont le contraste avec leur fond (opaque, uni) est sous le seuil WCAG AA (4,5:1 pour le
    texte, 3:1 pour les icônes). Les éléments désactivés, estompés ou posés sur un dégradé/une image ne sont pas mesurés."""
    return page.evaluate(LOW_CONTRAST, [sel, min])


def shot(page, name, full_page=False):
    path = os.path.join(SHOTS, name + '.png')
    page.screenshot(path=path, full_page=full_page)
    return path


def assert_clean(page, label=''):
    errs = [e for e in page.errors if 'net::ERR' not in e or '/api/' in e]
    assert not errs, f'{label} erreurs console : {errs[:5]}'


def first_campaign_dashboard(page):
    """Après connexion : va au tableau de bord de la campagne « Mages de Toulouse »."""
    if page.evaluate("location.hash.startsWith('#/campaigns')"):
        page.click('a.ccard >> text=Mages de Toulouse')
        settle(page, 400)
    page.wait_for_selector('.view-dashboard', timeout=8000)


def contact_sheet(files, out, cols=6, width=260, label=True):
    """Assemble des captures en planche (pour les regarder d'un coup d'œil)."""
    from PIL import Image, ImageDraw
    ims = [Image.open(f).convert('RGB') for f in files]
    if not ims:
        return None
    thumbs = []
    for f, im in zip(files, ims):
        h = int(im.height * width / im.width)
        t = im.resize((width, h))
        if label:
            ImageDraw.Draw(t).rectangle([0, h - 18, width, h], fill=(0, 0, 0))
            ImageDraw.Draw(t).text((4, h - 15), os.path.basename(f)[:-4], fill=(255, 255, 255))
        thumbs.append(t)
    rows = (len(thumbs) + cols - 1) // cols
    th = max(t.height for t in thumbs)
    sheet = Image.new('RGB', (cols * (width + 8) + 8, rows * (th + 8) + 8), (40, 40, 40))
    for i, t in enumerate(thumbs):
        sheet.paste(t, (8 + (i % cols) * (width + 8), 8 + (i // cols) * (th + 8)))
    path = os.path.join(SHOTS, out + '.png')
    sheet.save(path)
    return path
