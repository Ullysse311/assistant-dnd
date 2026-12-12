# -*- coding: utf-8 -*-
"""Thèmes : test de contrat du système de design 2.0.
- Contraste AA calculé pour chaque thème (les 18 de la 1.x, Registre et Registre de nuit ; 3.0 : huit familles + un accent,
  couleurs en OKLCH ramenées en sRGB), le jour ET avec l'ambiance de
  nuit ([data-ambient="night"]) : texte ≥ 4,5:1, repères d'interface ≥ 3:1, y compris les jetons des nouveaux composants
  (bandeau du personnage, onglets d'espace, signet de la barre).
- Chaque thème appliqué sans débordement horizontal à 360, 390, 768 et 1366 px, sur la fiche (bandeau, onglets de
  l'espace, barre ou rail), avec captures et planches de contact."""
import json
import re
from lib import test, new_page, login, settle, set_prefs, shot, no_overflow, assert_clean, first_campaign_dashboard, contact_sheet, THEMES, go, low_contrast

TEXT = 4.5
UI = 3.0
# les 18 thèmes de la 1.x et les deux thèmes 2.0
ALL = ['registre', 'registre-nuit'] + [t for t in THEMES if t not in ('registre', 'registre-nuit')]
# (premier plan, fond, seuil) : variables CSS ; un fond « grad: » est un dégradé (toutes ses couleurs opaques testées)
PAIRS = [
    ('--ink', '--surface', TEXT), ('--ink', '--surface2', TEXT), ('--muted', '--surface', TEXT), ('--muted', '--surface2', TEXT),
    ('--bg-ink', '--bg', TEXT), ('--bg-muted', '--bg', TEXT), ('--bg-ink', 'tex:--texture', UI),
    ('--bg-brand', '--bg', TEXT), ('--bg-bad', '--bg', TEXT),
    ('--brand-ink', '--brand', TEXT), ('--brand', '--surface', TEXT), ('--brand', '--surface2', UI),
    ('--chip-ink', '--chip', TEXT), ('--header-ink', 'grad:--header-bg', TEXT),
    ('--tab-ink', '--tab-bg', TEXT), ('--tab-on', '--tab-bg', TEXT), ('--nav-ink', '--nav-bg', TEXT), ('--brand-ink', '--brand', TEXT),
    ('--ok', '--surface', TEXT), ('--warn', '--surface', TEXT), ('--bad', '--surface', TEXT),
    ('--ok', '--ok-soft', TEXT), ('--warn', '--warn-soft', TEXT), ('--bad', '--bad-soft', TEXT),
    ('--on-solid', '--ok', TEXT), ('--on-solid', '--bad', TEXT),
    ('--ink', '--priv-bg', TEXT), ('--muted', '--priv-bg', TEXT), ('--ink', '--brand-soft', TEXT),
    ('--motif-color', '--emblem-bg', UI), ('--focus', '--surface', UI), ('--control-line', '--surface', UI),
    # composants 2.0 : bandeau du personnage (cartes --hud-bg, tuiles --surface2), PV temporaires, états, onglets d'espace
    ('--hud-ink', '--hud-bg', TEXT), ('--hud-muted', '--hud-bg', TEXT), ('--hud-ink', '--surface2', TEXT), ('--hud-muted', '--surface2', TEXT),
    ('--hud-hp', '--surface2', UI),
    # 2.2 : pastilles d'icône du bilan (icône --brand sur --brand-soft)
    ('--brand', '--brand-soft', UI),
]

RESOLVE = r'''([id, night]) => {
  // le thème mesuré est aussi posé sur <html> le temps de la mesure (jetons facultatifs comme --good non hérités d'un autre)
  // 4.0 (socle-v4) : « id » = mode/accent de l'apparence, posés sur <html> le temps de la mesure (plus de classe de thème)
  const root = document.documentElement; const before = { mode: root.dataset.mode, accent: root.dataset.accent };
  const [mode, accent] = id.split('/'); root.dataset.mode = mode; root.dataset.accent = accent;
  const box = document.createElement('div'); box.style.cssText = 'position:fixed;left:-9999px;top:0';
  if (night) box.dataset.ambient = 'night';
  const host = document.createElement('div'); if (night) host.className = 'ambient-probe'; box.appendChild(host);
  const probe = document.createElement('span'); host.appendChild(probe); document.body.appendChild(box);
  const cs = getComputedStyle(host);
  // couleur calculée, ramenée en sRGB « rgba(r, g, b, a) » (3.0 : les familles sont en OKLCH ; un canevas d'un pixel convertit)
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const g2 = cv.getContext('2d', { willReadFrequently: true });
  const color = (v) => {
    probe.style.color = ''; probe.style.color = v; const c = getComputedStyle(probe).color;
    if (/^rgba?\(/.test(c)) return c;
    const a = /\/\s*([\d.]+)(%%?)\s*\)$/.exec(c); const alpha = a ? Number(a[1]) / (a[2] ? 100 : 1) : 1;
    g2.clearRect(0, 0, 1, 1); g2.fillStyle = '#000'; g2.fillStyle = c.replace(/\s*\/\s*[\d.]+%%?\s*\)$/, ')'); g2.fillRect(0, 0, 1, 1);
    const d = g2.getImageData(0, 0, 1, 1).data; return `rgba(${d[0]}, ${d[1]}, ${d[2]}, ${alpha})`;
  };
  const names = %s;
  const out = {};
  for (const n of names) {
    if (n.startsWith('grad:') || n.startsWith('tex:')) {
      const raw = cs.getPropertyValue(n.split(':')[1]).trim();
      // couches « points » ou « étoiles » (quelques pixels) et réglures (1 px) : décoratives, ignorées
      const layers = raw.split(/,(?![^(]*\))(?=\s*(?:radial|linear|repeating|#|rgb|url))/);
      const big = layers.filter((l) => !/(\d(\.\d+)?px\s*,\s*transparent|\d(\.\d+)?px \d(\.\d+)?px at|0 0 \/ \d+px|transparent 0 \d+px)/.test(l)).join(',');
      // grain des matières (url(data:…feTurbulence…), 3.0) : sans couleur de fond, ignoré ; couleurs en hex, rgb ou oklch
      const flat = big.replace(/url\("[^"]*"\)/g, '');
      out[n] = (flat.match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|oklch\([^)]*\)/g) || []).map(color);
    } else out[n] = color('var(' + n + ')');
  }
  out.bg = color('var(--bg)');
  box.remove();
  root.dataset.mode = before.mode; root.dataset.accent = before.accent;
  return out;
}'''


def parse(c):
    m = re.match(r'rgba?\(([^)]+)\)', c)
    if m:
        v = [float(x) for x in re.split(r'[ ,/]+', m.group(1).strip()) if x]
        return (v[0] / 255, v[1] / 255, v[2] / 255, v[3] if len(v) > 3 else 1.0)
    m = re.match(r'color\(srgb ([^)]+)\)', c)
    if m:
        v = [float(x) for x in re.split(r'[ /]+', m.group(1).strip()) if x]
        return (v[0], v[1], v[2], v[3] if len(v) > 3 else 1.0)
    raise ValueError(c)


def over(c, base):
    a = c[3]
    return tuple(c[i] * a + base[i] * (1 - a) for i in range(3)) + (1.0,)


def lum(c):
    f = lambda x: x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2])


def ratio(a, b):
    la, lb = lum(a), lum(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)


def backs_of(values, bg):
    """Couleurs effectives d'un fond : une couleur, ou les arrêts opaques d'un dégradé ; un voile translucide posé en
    première couche (ambiance de nuit) est composé sur chacun d'eux."""
    if not isinstance(values, list):
        return [over(parse(values), bg)]
    cols = [parse(c) for c in values]
    veil = cols[0] if cols and cols[0][3] < 0.99 and len(cols) > 1 and cols[1] == cols[0] else None
    out = []
    for c in cols:
        if c[3] < 0.99:
            continue  # bord transparent d'un dégradé (ou le voile lui-même)
        base = over(c, bg)
        out.append(over(veil, base) if veil else base)
    return out


# 4.0 (socle-v4) : chaque mode (jour, nuit) de l'apparence par défaut avec chacune de ses six couleurs d'action ; les anciens
# noms de variables restent mesurés (pont du socle vers les rôles), en plus des rôles du contrat
# premium-socle : les accents d'Atlas (topo) sont ceux du prototype (Bleu de Prusse remplace Glace)
APPARENCE = [f'{m}/{a}' for m in ('jour', 'nuit') for a in ('prusse', 'lac', 'alpage', 'gentiane', 'lichen', 'cuivre')]
PAIRS += [('--texte', '--fond', 7.0), ('--texte', '--surface', 7.0), ('--texte-2', '--surface', TEXT), ('--texte-2', '--fond', TEXT),
          ('--action-texte', '--surface', TEXT), ('--sur-action', '--action', TEXT), ('--danger', '--surface', TEXT), ('--marque', '--surface', UI)]


# 4.0 (apparences-a, apparences-b) : Taille-douce, Codex, L'Enseigne et Carnet de rôdeur mesurées de même
# (premium-socle : Estampe, Arcanes, Veillée et Sylve, avec les accents du prototype)
AUTRES = {'taille-douce': ('encre', 'prusse', 'vert-de-gris', 'sepia', 'eveque', 'bistre'),
          'codex': ('amethyste', 'azurite', 'vert-de-gris', 'pourpre', 'sinople', 'bistre'),
          'enseigne': ('cuivre', 'etain', 'vert-de-gris', 'bouteille', 'olive', 'prunelle'),
          'carnet': ('mousse', 'riviere', 'lichen', 'myrtille', 'ecorce', 'bruyere')}


def contrast_failures(p, night=False, liste=None):
    names = sorted({x for pr in PAIRS for x in pr[:2]})
    fails = []
    for th in liste or APPARENCE:
        v = p.evaluate(RESOLVE % json.dumps(names), [th, night])
        bg = parse(v['bg'])
        for fg, bk, need in PAIRS:
            f = over(parse(v[fg]), bg)
            for back in backs_of(v[bk], bg):
                r = ratio(f, back)
                if r < need:
                    fails.append(f'{th}{" (nuit)" if night else ""}: {fg} sur {bk} = {r:.2f} (< {need})')
    return fails


@test('thèmes : contraste AA de l’apparence (jour, nuit, six couleurs d’action), en ambiance de nuit aussi, composants 2.0 compris (calcul)')
def t_contrast(b):
    ctx, p = new_page(b)
    # 4.0 (socle-v4) : l'ambiance de nuit passe l'apparence en mode nuit (mesuré ci-dessus avec chaque couleur d'action)
    fails = contrast_failures(p)
    for app, accents in AUTRES.items():
        set_prefs(p, look={'jour': app, 'nuit': app, 'mode': 'jour'})
        p.wait_for_function(f"document.documentElement.dataset.apparence === '{app}'", timeout=8000)
        fails += [f'{app} {x}' for x in contrast_failures(p, liste=[f'{m}/{a}' for m in ('jour', 'nuit') for a in accents])]
    set_prefs(p, look=None)
    p.evaluate("() => window.__GDG.theme.setAmbient(true)"); p.wait_for_timeout(200)
    assert p.evaluate("document.documentElement.dataset.mode") == 'nuit', 'ambiance de nuit : mode nuit'
    p.evaluate("() => window.__GDG.theme.setAmbient(false)")
    assert not fails, '\n'.join(fails)
    ctx.close()


@test('thèmes : les 21 thèmes sans débordement à 360, 390, 768 et 1366 px (fiche, bandeau, onglets ; captures)', real=True)
def t_themes(b):
    files = {}
    for w, h in [(360, 740), (390, 844), (768, 1024), (1366, 900)]:
        ctx, p = new_page(b, w=w, h=h, real=True)
        login(p)
        cid = p.evaluate("location.hash.split('/')[2]")
        go(p, f'#/c/{cid}/fiche'); settle(p, 900)
        # 4.0 premium : au PC, le bandeau du personnage est dans la carte « moi » de la barre latérale
        p.wait_for_selector('#top .hud, #rail .hud', timeout=8000)
        for th in ALL:
            set_prefs(p, theme=th)
            settle(p, 150)
            assert f'theme-{th}' in p.evaluate('document.documentElement.className'), th
            no_overflow(p, f'{th} {w}px')
            if w in (390, 1366):
                p.evaluate('scrollTo(0, 0)')
                files.setdefault(w, []).append(shot(p, f'theme_{th}_{w}'))
        # ambiance de nuit sur trois reliures (claire, sombre, de personnage)
        p.evaluate("() => { localStorage.setItem('gdg.ambient', 'night'); document.documentElement.dataset.ambient = 'night'; }")
        for th in ('registre', 'grimoire', 'tobin'):
            set_prefs(p, theme=th); settle(p, 150)
            no_overflow(p, f'{th} nuit {w}px')
            if w in (390, 1366):
                files.setdefault(f'n{w}', []).append(shot(p, f'theme_{th}_nuit_{w}'))
        p.evaluate("() => { localStorage.removeItem('gdg.ambient'); delete document.documentElement.dataset.ambient; }")
        set_prefs(p, theme='auto')
        # réglages (aperçus des thèmes) à cette largeur
        go(p, f'#/c/{cid}/settings')
        no_overflow(p, f'réglages {w}px')
        if w == 390:
            shot(p, 'settings_themes_390', full_page=True)
        if w == 1366:
            shot(p, 'settings_themes_1366', full_page=True)
        p.errors[:] = [e for e in p.errors if 'status of 401' not in e]
        assert_clean(p, f'{w}px')
        ctx.close()
    contact_sheet(files[390], 'planche_themes_390', cols=6, width=260)
    contact_sheet(files[1366], 'planche_themes_1366', cols=4, width=420)
    contact_sheet(files['n390'] + files['n1366'], 'planche_nuit', cols=3, width=300)


@test('thèmes : bilan, vues (mode Personnaliser, Mes vues), aide, fiche et rail dans les 21 thèmes, à 390 et 1366 px : aucun débordement, contraste AA mesuré à l’écran (captures)', real=True)
def t_themes_22(b):
    files = {}
    lows = []
    for w, h in [(390, 844), (1366, 900)]:
        ctx, p = new_page(b, w=w, h=h, real=True)
        login(p)
        cid = p.evaluate("location.hash.split('/')[2]")
        saved = p.evaluate("(u) => fetch(u, { credentials: 'same-origin' }).then((r) => r.json())", f'/api/campaigns/{cid}/prefs')
        try:
            go(p, f'#/c/{cid}/bilan/stats'); settle(p, 900)
            p.wait_for_selector('.view-bilan', timeout=8000)
            for th in ALL:
                set_prefs(p, theme=th); settle(p, 150)
                no_overflow(p, f'bilan {th} {w}px')
                lows.extend(f'bilan {th} {w} : {x}' for x in low_contrast(p))
                p.evaluate('scrollTo(0, 0)')
                files.setdefault(f'b{w}', []).append(shot(p, f'theme22_bilan_{th}_{w}'))
            # tableau de bord en mode Personnaliser, puis « Mes vues »
            go(p, f'#/c/{cid}'); settle(p, 900)
            if p.locator('[data-a="sv-mode"][data-to="dash"]').count():
                p.click('[data-a="sv-mode"][data-to="dash"]'); settle(p, 600)
            if not p.locator('[data-a="dash-edit"]').count():
                p.click('[data-a="tpl-apply"]'); settle(p, 600)
            p.click('[data-a="dash-edit"]'); settle(p, 500)
            p.wait_for_selector('.lay-bar', timeout=6000)
            for th in ALL:
                set_prefs(p, theme=th); settle(p, 150)
                no_overflow(p, f'Personnaliser {th} {w}px')
                lows.extend(f'Personnaliser {th} {w} : {x}' for x in low_contrast(p))
                p.evaluate('scrollTo(0, 0)')
                files.setdefault(f'v{w}', []).append(shot(p, f'theme22_vues_{th}_{w}'))
            p.click('[data-a="views-open"]'); settle(p, 400)
            for th in ('registre', 'registre-nuit', 'grimoire', 'tobin'):
                set_prefs(p, theme=th); settle(p, 150)
                no_overflow(p, f'Mes vues {th} {w}px')
                lows.extend(f'Mes vues {th} {w} : {x}' for x in low_contrast(p))
            p.keyboard.press('Escape'); settle(p, 300)
            p.click('[data-a="dash-edit"]'); settle(p, 300)
            if w == 1366:
                # autres écrans de la 2.2 (aide, fiche, rail avec épingles) : contraste mesuré dans chaque thème
                p.evaluate("([u]) => fetch(u, { method: 'PATCH', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: JSON.stringify({ navPins: ['journal', 'des'] }) })", [f'/api/campaigns/{cid}/prefs'])
                for path in ('aide', 'fiche', 'bilan'):
                    go(p, f'#/c/{cid}/{path}'); settle(p, 900)
                    for th in ALL:
                        set_prefs(p, theme=th); settle(p, 120)
                        lows.extend(f'{path} {th} {w} : {x}' for x in low_contrast(p, '#view, dialog.sheet[open], #rail'))
            set_prefs(p, theme='auto')
            p.errors[:] = [e for e in p.errors if 'status of 401' not in e]
            assert_clean(p, f'thèmes 2.2 {w}px')
        finally:
            p.evaluate("([u, b]) => fetch(u, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: JSON.stringify(b) })", [f'/api/campaigns/{cid}/prefs', saved])
            ctx.close()
    assert not lows, '\n'.join(lows[:40]) + f'\n({len(lows)} au total)'
    contact_sheet(files['b390'], 'planche_bilan_390', cols=6, width=260)
    contact_sheet(files['b1366'], 'planche_bilan_1366', cols=4, width=420)
    contact_sheet(files['v390'], 'planche_vues_390', cols=6, width=260)
    contact_sheet(files['v1366'], 'planche_vues_1366', cols=4, width=420)


@test('thème automatique : Registre ou Registre de nuit selon l’appareil ; un thème choisi est gardé')
def t_auto(b):
    ctx, p = new_page(b, scheme='dark')
    assert 'theme-registre-nuit' in p.evaluate('document.documentElement.className')
    login(p)
    assert 'theme-registre-nuit' in p.evaluate('document.documentElement.className')
    set_prefs(p, theme='clair')
    assert 'theme-clair' in p.evaluate('document.documentElement.className'), 'le thème choisi reste'
    ctx.close()
    ctx, p = new_page(b, scheme='light')
    cls = p.evaluate('document.documentElement.className')
    assert 'theme-registre' in cls and 'registre-nuit' not in cls, cls
    ctx.close()
