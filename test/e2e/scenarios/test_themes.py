# -*- coding: utf-8 -*-
"""Thèmes : contraste AA calculé pour chaque thème (texte ≥ 4,5:1, repères d'interface ≥ 3:1), et application de
chacun des 18 thèmes sans débordement horizontal à 360, 390, 768 et 1366 px, avec captures (planches de contact)."""
import re
from lib import test, new_page, login, settle, set_prefs, shot, no_overflow, assert_clean, first_campaign_dashboard, contact_sheet, THEMES, go

TEXT = 4.5
UI = 3.0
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
]

RESOLVE = r'''(id) => {
  const box = document.createElement('div'); box.className = 'theme-' + id; box.style.cssText = 'position:fixed;left:-9999px;top:0';
  const probe = document.createElement('span'); box.appendChild(probe); document.body.appendChild(box);
  const cs = getComputedStyle(box);
  const color = (v) => { probe.style.color = ''; probe.style.color = v; return getComputedStyle(probe).color; };
  const names = %s;
  const out = {};
  for (const n of names) {
    if (n.startsWith('grad:') || n.startsWith('tex:')) {
      const raw = cs.getPropertyValue(n.split(':')[1]).trim();
      // couches « points » ou « étoiles » (quelques pixels) : décoratives, ignorées
      const layers = raw.split(/,(?![^(]*\))(?=\s*(?:radial|linear|repeating|#|rgb))/);
      const big = layers.filter((l) => !/(\d(\.\d+)?px\s*,\s*transparent|\d(\.\d+)?px \d(\.\d+)?px at|0 0 \/ \d+px)/.test(l)).join(',');
      out[n] = (big.match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g) || []).map(color);
    } else out[n] = color('var(' + n + ')');
  }
  out.bg = color('var(--bg)');
  box.remove();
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


@test('thèmes : contraste AA de chaque thème (calcul)')
def t_contrast(b):
    ctx, p = new_page(b)
    names = sorted({x for pr in PAIRS for x in pr[:2]})
    import json
    fails = []
    for th in THEMES:
        v = p.evaluate(RESOLVE % json.dumps(names), th)
        bg = parse(v['bg'])
        for fg, bk, need in PAIRS:
            f = parse(v[fg]); f = over(f, bg)
            backs = v[bk] if isinstance(v[bk], list) else [v[bk]]
            for c in backs:
                cc = parse(c)
                if bk.startswith('grad:') and cc[3] < 0.99:
                    continue  # bord transparent d'un dégradé
                back = over(cc, bg)
                r = ratio(f, back)
                if r < need:
                    fails.append(f'{th}: {fg} sur {bk} = {r:.2f} (< {need})')
    assert not fails, '\n'.join(fails)
    ctx.close()


@test('thèmes : les 18 thèmes sans débordement à 360, 390, 768 et 1366 px (captures)')
def t_themes(b):
    files = {}
    for w, h in [(360, 740), (390, 844), (768, 1024), (1366, 900)]:
        ctx, p = new_page(b, w=w, h=h)
        login(p)
        first_campaign_dashboard(p)
        p.click('.tpl[data-id="complet"]'); settle(p, 700)
        p.click('.wd[data-w-type="des"] [data-e="1d20"]'); settle(p, 300)
        for th in THEMES:
            set_prefs(p, theme=th)
            settle(p, 120)
            assert f'theme-{th}' in p.evaluate('document.documentElement.className'), th
            no_overflow(p, f'{th} {w}px')
            if w in (390, 1366):
                p.evaluate('scrollTo(0, 0)')
                files.setdefault(w, []).append(shot(p, f'theme_{th}_{w}'))
        # réglages (aperçus des thèmes) et écran de connexion à cette largeur
        go(p, '#/c/c_mages00000/settings')
        no_overflow(p, f'réglages {w}px')
        if w == 390:
            shot(p, 'settings_themes_390', full_page=True)
        if w == 1366:
            shot(p, 'settings_themes_1366', full_page=True)
        assert_clean(p, f'{w}px')
        ctx.close()
    contact_sheet(files[390], 'planche_themes_390', cols=6, width=260)
    contact_sheet(files[1366], 'planche_themes_1366', cols=4, width=420)
