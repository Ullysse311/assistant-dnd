# -*- coding: utf-8 -*-
"""4.0 (chantier cartes-v4) : photographie la planche des encres (planche-encres.mjs) et assemble les planches JPEG.
   python3 test/forge/lib/planche_encres.py --sortie=<dossier> [--graine=…] [--cartes=donjon,grotte] [--encres=…]
   [--modes=jour,nuit] [--largeur=900] [--assembler]
Sortie : <sortie>/<carte>--<encre>--<mode>.png ; avec --assembler, <sortie>/planche-<carte>.jpg (≤ 1600 px)."""
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))


def arg(n, d):
    for a in sys.argv[1:]:
        if a.startswith('--' + n + '='):
            return a.split('=', 1)[1]
    return d


def main():
    sortie = arg('sortie', '/tmp/planche-encres')
    passe = [a for a in sys.argv[1:] if a.split('=')[0] in ('--graine', '--cartes', '--encres', '--modes', '--largeur', '--brouillard')]
    out = subprocess.run(['node', os.path.join(HERE, 'planche-encres.mjs'), '--sortie=' + sortie] + passe, cwd=ROOT, capture_output=True, text=True, timeout=300)
    if out.returncode != 0:
        print(out.stderr[-2000:])
        sys.exit(1)
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        p = b.new_page(viewport={'width': 1000, 'height': 800})
        p.goto('file://' + os.path.join(sortie, 'planche.html'))
        p.wait_for_timeout(300)
        ids = p.eval_on_selector_all('figure', 'els => els.map(e => e.id)')
        for i in ids:
            p.locator('#' + i.replace('--', '\\-\\-')).screenshot(path=os.path.join(sortie, i + '.png'))
        b.close()
    print(len(ids), 'captures dans', sortie)
    if '--assembler' in sys.argv:
        assembler(sortie, ids)


def assembler(sortie, ids):
    from PIL import Image, ImageDraw
    par = {}
    for i in ids:
        c, a, m = i.split('--')
        par.setdefault(c, []).append((a, m, i))
    for c, lst in par.items():
        imgs = [(a, m, Image.open(os.path.join(sortie, i + '.png')).convert('RGB')) for a, m, i in lst]
        cols = 2
        w = 780
        cells = []
        for a, m, im in imgs:
            k = w / im.width
            cells.append((a, m, im.resize((w, int(im.height * k)))))
        rows = (len(cells) + cols - 1) // cols
        hh = max(im.height for _, _, im in cells) + 24
        P = Image.new('RGB', (cols * (w + 10) + 10, rows * (hh + 10) + 10), (34, 34, 34))
        d = ImageDraw.Draw(P)
        for k, (a, m, im) in enumerate(cells):
            x = 10 + (k % cols) * (w + 10)
            y = 10 + (k // cols) * (hh + 10)
            d.text((x, y), f'{c} : {a} ({m})', fill=(220, 220, 220))
            P.paste(im, (x, y + 20))
        if P.width > 1600:
            P = P.resize((1600, int(P.height * 1600 / P.width)))
        P.save(os.path.join(sortie, f'planche-{c}.jpg'), quality=84)


if __name__ == '__main__':
    main()
