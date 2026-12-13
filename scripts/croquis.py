#!/usr/bin/env python3
"""Croquis originaux du Grimoire (4.0.2, chantier visuels-fideles) : silhouettes d'une seule couleur, dans le style des
icônes de game-icons.net, pour les créatures et les objets qu'aucune icône ne représente fidèlement.

Les sources sont des SVG lisibles (scripts/croquis/<nom>.svg, 512 × 512) : formes noires pour l'encre, formes blanches
pour les découpes (yeux, plis, séparations), traits permis. Ce script rend chaque source dans Chrome (Playwright, comme les
scénarios e2e), suit le contour de l'encre et écrit web/icones/croquis/<nom>.svg : un seul tracé sans couleur dans
<g id="i"> (teinté par currentColor, comme les icônes copiées par scripts/icones.mjs), sans script ni référence.

    python3 scripts/croquis.py [nom ...] [--apercu=<dossier>]   # tous les croquis sans nom ; --apercu : PNG 512 et 32 px

Outil de développement : le résultat est versionné ; le serveur ne lit jamais les sources.
"""
import base64
import math
import os
import re
import sys

RACINE = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SOURCES = os.path.join(RACINE, 'scripts', 'croquis')
SORTIE = os.path.join(RACINE, 'web', 'icones', 'croquis')
COTE = 1024  # rendu à 1024 px, tracé ramené à 512
CHROME = os.environ.get('GDG_CHROME') or ('/usr/bin/google-chrome' if os.path.exists('/usr/bin/google-chrome') else None)

RENDU_JS = """async ([svg, cote]) => {
  const img = new Image();
  img.src = 'data:image/svg+xml;base64,' + svg;
  await img.decode();
  const c = document.createElement('canvas'); c.width = cote; c.height = cote;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cote, cote); g.drawImage(img, 0, 0, cote, cote);
  const d = g.getImageData(0, 0, cote, cote).data;
  const bits = new Uint8Array(cote * cote / 8);
  for (let i = 0; i < cote * cote; i++) if (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2] < 384) bits[i >> 3] |= 1 << (i & 7);
  let s = ''; for (let i = 0; i < bits.length; i++) s += String.fromCharCode(bits[i]);
  return btoa(s);
}"""


def encre(bits, cote):
    """Octets (un bit par pixel) → liste de lignes de booléens."""
    return [[bool(bits[(y * cote + x) >> 3] >> ((y * cote + x) & 7) & 1) for x in range(cote)] for y in range(cote)]


def contours(px, cote):
    """Contours de l'encre le long des bords des pixels, l'encre toujours du même côté : les contours extérieurs et ceux
    des trous tournent en sens contraires (règle de remplissage par défaut, nonzero)."""
    W = cote + 1
    sortants = {}
    def bord(a, b):
        sortants.setdefault(a, []).append(b)
    for y in range(cote):
        ligne = px[y]
        haut = px[y - 1] if y else None
        bas = px[y + 1] if y + 1 < cote else None
        for x in range(cote):
            if not ligne[x]:
                continue
            if not haut or not haut[x]: bord(y * W + x, y * W + x + 1)
            if x + 1 >= cote or not ligne[x + 1]: bord(y * W + x + 1, (y + 1) * W + x + 1)
            if not bas or not bas[x]: bord((y + 1) * W + x + 1, (y + 1) * W + x)
            if x == 0 or not ligne[x - 1]: bord((y + 1) * W + x, y * W + x)
    boucles = []
    while sortants:
        depart = next(iter(sortants))
        boucle = [depart]
        prec, cur = None, depart
        while True:
            choix = sortants[cur]
            if len(choix) == 1:
                nxt = choix.pop()
            else:  # sommet en selle (pixels en diagonale) : on tourne à droite, les deux pixels restent séparés
                px0, py0 = (prec % W, prec // W) if prec is not None else (cur % W - 1, cur // W)
                dx, dy = cur % W - px0, cur // W - py0
                droite = (cur % W - dy) + (cur // W + dx) * W
                nxt = droite if droite in choix else choix[0]
                choix.remove(nxt)
            if not choix:
                del sortants[cur]
            if nxt == depart:
                break
            boucle.append(nxt)
            prec, cur = cur, nxt
        boucles.append([(v % W, v // W) for v in boucle])
    return boucles


def dp(points, eps):
    """Douglas-Peucker sur une ligne ouverte."""
    if len(points) < 3:
        return points
    (x0, y0), (x1, y1) = points[0], points[-1]
    dx, dy = x1 - x0, y1 - y0
    n = math.hypot(dx, dy) or 1e-9
    dmax, imax = -1, 0
    for i in range(1, len(points) - 1):
        x, y = points[i]
        d = abs(dy * x - dx * y + x1 * y0 - y1 * x0) / n if n > 1e-9 else math.hypot(x - x0, y - y0)
        if d > dmax:
            dmax, imax = d, i
    if dmax <= eps:
        return [points[0], points[-1]]
    return dp(points[:imax + 1], eps)[:-1] + dp(points[imax:], eps)


def simplifie(boucle, eps):
    """Boucle fermée simplifiée (coupée en deux au point le plus éloigné du départ)."""
    if len(boucle) < 8:
        return boucle
    x0, y0 = boucle[0]
    loin = max(range(len(boucle)), key=lambda i: (boucle[i][0] - x0) ** 2 + (boucle[i][1] - y0) ** 2)
    a = dp(boucle[:loin + 1], eps)
    b = dp(boucle[loin:] + [boucle[0]], eps)
    return a[:-1] + b[:-1]


def aire(p):
    return sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p))) / 2


def chemin(p, echelle):
    """Tracé lissé : courbes du second degré par les milieux, angles vifs (pointes, griffes) gardés."""
    n = len(p)
    f = lambda v: f'{v * echelle:.1f}'.rstrip('0').rstrip('.')
    pt = lambda q: f'{f(q[0])} {f(q[1])}'
    mid = lambda a, b: ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
    def vif(i):
        a, b, c = p[i - 1], p[i], p[(i + 1) % n]
        u = (b[0] - a[0], b[1] - a[1]); v = (c[0] - b[0], c[1] - b[1])
        nu, nv = math.hypot(*u), math.hypot(*v)
        if nu < 1e-9 or nv < 1e-9:
            return True
        return (u[0] * v[0] + u[1] * v[1]) / (nu * nv) < 0.35  # virage de plus de ~70°
    vifs = [vif(i) for i in range(n)]
    debut = next((i for i in range(n) if vifs[i]), None)
    out = []
    if debut is None:
        out.append(f'M{pt(mid(p[-1], p[0]))}')
        for i in range(n):
            out.append(f'Q{pt(p[i])} {pt(mid(p[i], p[(i + 1) % n]))}')
    else:
        order = [(debut + k) % n for k in range(n)]
        out.append(f'M{pt(p[debut])}')
        for k, i in enumerate(order[1:] + [debut]):
            if vifs[i]:
                out.append(f'L{pt(p[i])}')
            else:
                prev = order[k]
                if vifs[prev]:
                    out.append(f'L{pt(mid(p[prev], p[i]))}')
                out.append(f'Q{pt(p[i])} {pt(mid(p[i], p[(i + 1) % n]))}')
    return ''.join(out) + 'z'


def trace(bits, cote, eps=1.6, aire_min=6):
    px = encre(bits, cote)
    morceaux = []
    for b in contours(px, cote):
        s = simplifie(b, eps)
        if len(s) < 3 or abs(aire(s)) < aire_min:
            continue
        morceaux.append(chemin(s, 512 / cote))
    return ''.join(morceaux)


def svg_icone(d):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><g id="i"><path d="{d}"/></g></svg>\n'


def main():
    from playwright.sync_api import sync_playwright
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    apercu = next((a.split('=', 1)[1] for a in sys.argv[1:] if a.startswith('--apercu=')), None)
    noms = args or sorted(f[:-4] for f in os.listdir(SOURCES) if f.endswith('.svg'))
    os.makedirs(SORTIE, exist_ok=True)
    if apercu:
        os.makedirs(apercu, exist_ok=True)
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        page = nav.new_page()
        page.set_content('<!doctype html><body></body>')
        for nom in noms:
            src = open(os.path.join(SOURCES, f'{nom}.svg'), encoding='utf-8').read()
            if re.search(r'<script|href=|url\(', src, re.I):
                raise SystemExit(f'{nom} : pas de script ni de référence dans une source')
            bits = base64.b64decode(page.evaluate(RENDU_JS, [base64.b64encode(src.encode()).decode(), COTE]))
            d = trace(bits, COTE)
            out = svg_icone(d)
            with open(os.path.join(SORTIE, f'{nom}.svg'), 'w', encoding='utf-8') as fh:
                fh.write(out)
            print(f'{nom} : {len(out)} octets')
            if apercu:
                corps = re.search(r'<g id="i">(.*)</g>', out).group(1)
                html = ('<!doctype html><body style="margin:0;background:#fff">'
                        f'<svg width="512" height="512" viewBox="0 0 512 512" style="fill:#1c1a17">{corps}</svg>'
                        f'<svg width="32" height="32" viewBox="0 0 512 512" style="fill:#1c1a17;margin:8px">{corps}</svg></body>')
                pg = nav.new_page(viewport={'width': 570, 'height': 512})
                pg.set_content(html)
                pg.screenshot(path=os.path.join(apercu, f'{nom}.png'))
                pg.close()
        nav.close()


if __name__ == '__main__':
    main()
