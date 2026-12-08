# -*- coding: utf-8 -*-
"""Comparateur de captures maison de la Forge (QA9 « Affichage », 3.0) : Pillow seulement (outil de développement,
jamais dans le client ni sur le serveur livrés).

- comparer(reference, capture, masques, tolerance, seuil, diff=None) : pixel par pixel ; un pixel « diffère » si l'un de
  ses canaux s'écarte de plus de `tolerance` (0 à 255) ; les rectangles `masques` ([x, y, largeur, hauteur], zones vivantes :
  heures, animations, toasts) sont ignorés ; la capture « change » si la part de pixels différents dépasse `seuil` (0,2 %
  par défaut) ou si la taille n'est plus la même. Avec `diff`, écrit l'image des différences (capture assombrie, pixels
  différents en rouge, zones masquées hachurées en gris).
- planche(lignes, sortie) : page HTML autonome avant / après / différence (chemins relatifs à la page).
- empreinte(chemin) : SHA-256 du fichier (manifeste des références, gardé dans le dépôt).

Seul : python3 test/forge/lib/comparer.py --test (auto-vérification sur des images fabriquées).
"""
import hashlib
import html
import os
import sys

from PIL import Image, ImageChops, ImageDraw


def empreinte(chemin):
    h = hashlib.sha256()
    with open(chemin, 'rb') as fh:
        for bloc in iter(lambda: fh.read(1 << 16), b''):
            h.update(bloc)
    return h.hexdigest()


def _masque(taille, masques):
    """Image L : 255 là où l'on compare, 0 dans les zones masquées."""
    m = Image.new('L', taille, 255)
    if masques:
        d = ImageDraw.Draw(m)
        for r in masques:
            x, y, w, h = [int(round(v)) for v in r[:4]]
            if w > 0 and h > 0:
                d.rectangle([x, y, x + w - 1, y + h - 1], fill=0)
    return m


def comparer(reference, capture, masques=None, tolerance=24, seuil=0.002, diff=None):
    """Rend { change, raison, ratio, pixels, taille }."""
    a = Image.open(reference).convert('RGB')
    b = Image.open(capture).convert('RGB')
    if a.size != b.size:
        if diff:
            _diff_tailles(a, b, diff)
        return {'change': True, 'raison': f'taille {a.size[0]}×{a.size[1]} → {b.size[0]}×{b.size[1]}', 'ratio': 1.0, 'pixels': b.size[0] * b.size[1], 'taille': list(b.size)}
    ecart = ImageChops.difference(a, b)
    # écart maximal des trois canaux, puis seuil de tolérance
    r, g, bl = ecart.split()
    fort = ImageChops.lighter(ImageChops.lighter(r, g), bl).point(lambda v: 255 if v > tolerance else 0)
    m = _masque(a.size, masques)
    fort = ImageChops.multiply(fort, m)
    n = fort.histogram()[255]
    compares = m.histogram()[255] or 1
    ratio = n / compares
    if diff:
        fond = Image.blend(b, Image.new('RGB', b.size, (0, 0, 0)), 0.55)
        rouge = Image.new('RGB', b.size, (255, 32, 32))
        img = Image.composite(rouge, fond, fort)
        if masques:
            gris = Image.new('RGB', b.size, (128, 128, 128))
            hach = Image.new('L', b.size, 0)
            dh = ImageDraw.Draw(hach)
            for x in range(-b.size[1], b.size[0], 8):
                dh.line([(x, 0), (x + b.size[1], b.size[1])], fill=255, width=2)
            hach = ImageChops.multiply(hach, ImageChops.invert(m))
            img = Image.composite(gris, img, hach)
        os.makedirs(os.path.dirname(diff) or '.', exist_ok=True)
        img.save(diff, optimize=True)
    return {'change': ratio > seuil, 'raison': f'{ratio * 100:.2f} % des pixels' if ratio > seuil else '', 'ratio': round(ratio, 6), 'pixels': n, 'taille': list(b.size)}


def _diff_tailles(a, b, diff):
    """Tailles différentes : les deux côte à côte, bord rouge."""
    w, h = a.size[0] + b.size[0] + 12, max(a.size[1], b.size[1])
    img = Image.new('RGB', (w, h), (255, 32, 32))
    img.paste(a, (0, 0))
    img.paste(b, (a.size[0] + 12, 0))
    os.makedirs(os.path.dirname(diff) or '.', exist_ok=True)
    img.save(diff, optimize=True)


def planche(lignes, sortie, titre='Captures changées (QA9)'):
    """lignes : [{ nom, avant, apres, diff, raison }] (chemins relatifs à la page) → page HTML autonome."""
    e = html.escape
    rangs = []
    for l in lignes:
        figs = ''.join(f'<figure><img src="{e(l[k])}" alt="{e(k)}" loading="lazy"><figcaption>{e(t)}</figcaption></figure>'
                       for k, t in (('avant', 'avant'), ('apres', 'après'), ('diff', 'différence')) if l.get(k))
        rangs.append(f'<section><h2>{e(l["nom"])}</h2><p>{e(l.get("raison") or "")}</p><div class="c">{figs}</div></section>')
    page = f"""<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{e(titre)}</title><style>body{{font:15px/1.4 system-ui,sans-serif;margin:1.5rem;background:#f6f4ef;color:#222}}
h1{{font-size:1.4rem}}h2{{font-size:1rem;margin:1.5rem 0 .3rem}}.c{{display:flex;gap:.8rem;flex-wrap:wrap;align-items:flex-start}}
figure{{margin:0;max-width:32%;min-width:240px}}img{{max-width:100%;border:1px solid #bbb;background:#fff}}figcaption{{font-size:.85rem;color:#555}}</style></head>
<body><h1>{e(titre)}</h1><p>{len(lignes)} capture(s) changée(s). Les références ne changent qu'avec l'accord du propriétaire du dépôt.</p>
{''.join(rangs) if rangs else '<p>Aucune capture changée.</p>'}</body></html>"""
    os.makedirs(os.path.dirname(sortie) or '.', exist_ok=True)
    with open(sortie, 'w', encoding='utf-8') as fh:
        fh.write(page)
    return sortie


def _auto_test():
    import tempfile
    d = tempfile.mkdtemp(prefix='qa9-comparer-')
    a = Image.new('RGB', (100, 80), (240, 236, 228))
    ImageDraw.Draw(a).rectangle([10, 10, 50, 30], fill=(30, 60, 120))
    pa = os.path.join(d, 'a.png'); a.save(pa)
    # identique (et petit bruit sous la tolérance) : pas de changement
    b = a.copy(); b.putpixel((70, 70), (245, 240, 232))
    pb = os.path.join(d, 'b.png'); b.save(pb)
    r = comparer(pa, pb)
    assert not r['change'] and r['pixels'] == 0, r
    # un bloc changé : changement, différence écrite
    c = a.copy(); ImageDraw.Draw(c).rectangle([60, 40, 90, 70], fill=(200, 20, 20))
    pc = os.path.join(d, 'c.png'); c.save(pc)
    r = comparer(pa, pc, diff=os.path.join(d, 'diff.png'))
    assert r['change'] and r['pixels'] == 31 * 31, r
    assert os.path.getsize(os.path.join(d, 'diff.png')) > 0
    # le même bloc dans une zone masquée (heure, animation) : ignoré
    r = comparer(pa, pc, masques=[[55, 35, 40, 40]])
    assert not r['change'] and r['pixels'] == 0, r
    # seuil : 1 pixel sur 8000 ne suffit pas, 2 % oui
    e = a.copy(); e.putpixel((5, 5), (0, 0, 0)); pe = os.path.join(d, 'e.png'); e.save(pe)
    assert not comparer(pa, pe)['change']
    assert comparer(pa, pe, seuil=0)['change']
    # taille différente
    f = Image.new('RGB', (100, 90), (240, 236, 228)); pf = os.path.join(d, 'f.png'); f.save(pf)
    r = comparer(pa, pf, diff=os.path.join(d, 'diff2.png'))
    assert r['change'] and 'taille' in r['raison'], r
    # planche et empreinte
    p = planche([{'nom': 'wiki 390 fr', 'avant': 'a.png', 'apres': 'c.png', 'diff': 'diff.png', 'raison': '<b>'}], os.path.join(d, 'planche.html'))
    t = open(p, encoding='utf-8').read()
    assert 'différence' in t and '&lt;b&gt;' in t and '<script' not in t
    assert empreinte(pa) == empreinte(pa) and empreinte(pa) != empreinte(pc)
    print('comparer : auto-vérification réussie')


if __name__ == '__main__':
    if '--test' in sys.argv:
        _auto_test()
    else:
        print(__doc__)
