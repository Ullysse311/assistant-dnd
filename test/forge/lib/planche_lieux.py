# -*- coding: utf-8 -*-
"""4.0 (chantier lieux-batiments) : photographie la planche des bâtiments (planche-lieux.mjs) et assemble les planches JPEG.
   python3 test/forge/lib/planche_lieux.py --sortie=<dossier> [--lieux=taverne:auberge:m] [--encres=…] [--modes=jour,nuit]
   [--niveaux=0|tous] [--largeur=900] [--brouillard] [--assembler] [--vignettes]
Sortie : <sortie>/<lieu>--<niveau>--<encre>--<mode>.png ; avec --assembler, <sortie>/planche-<lieu>--<niveau>.jpg
(≤ 1600 px, encres en lignes, jour et nuit en colonnes) ; avec --vignettes, <sortie>/vignettes-<lieu>.jpg (300 px)."""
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
    sortie = arg('sortie', '/tmp/planche-lieux')
    passe = [a for a in sys.argv[1:] if a.split('=')[0] in ('--graine', '--lieux', '--encres', '--modes', '--largeur', '--brouillard', '--niveaux', '--lang')]
    out = subprocess.run(['node', os.path.join(HERE, 'planche-lieux.mjs'), '--sortie=' + sortie] + passe, cwd=ROOT, capture_output=True, text=True, timeout=300)
    if out.returncode != 0:
        print(out.stderr[-3000:])
        sys.exit(1)
    print(out.stdout.strip())
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        p = b.new_page(viewport={'width': 1000, 'height': 800})
        p.goto('file://' + os.path.join(sortie, 'planche.html'))
        p.evaluate('document.fonts.ready')
        p.wait_for_timeout(600)
        ids = p.eval_on_selector_all('body > figure[id]', 'els => els.map(e => e.id)')
        for i in ids:
            p.locator(f'[id="{i}"]').screenshot(path=os.path.join(sortie, i + '.png'))
        b.close()
    print(len(ids), 'captures dans', sortie)
    if '--assembler' in sys.argv:
        assembler(sortie, ids)
    if '--vignettes' in sys.argv:
        vignettes(sortie, ids)


def assembler(sortie, ids):
    from PIL import Image, ImageDraw
    par = {}
    for i in ids:
        lieu, n, a, m = i.split('--')
        par.setdefault((lieu, n), []).append((a, m, i))
    for (lieu, n), lst in par.items():
        cols = 2 if len(lst) > 1 else 1
        w = 780
        cells = []
        for a, m, i in lst:
            im = Image.open(os.path.join(sortie, i + '.png')).convert('RGB')
            k = w / im.width
            cells.append((a, m, im.resize((w, int(im.height * k)), Image.LANCZOS)))
        rows = (len(cells) + cols - 1) // cols
        hh = max(im.height for _, _, im in cells) + 24
        P = Image.new('RGB', (cols * (w + 10) + 10, rows * (hh + 10) + 10), (34, 34, 34))
        d = ImageDraw.Draw(P)
        for k, (a, m, im) in enumerate(cells):
            x = 10 + (k % cols) * (w + 10)
            y = 10 + (k // cols) * (hh + 10)
            d.text((x, y), f'{lieu} niveau {n} : {a} ({m})', fill=(220, 220, 220))
            P.paste(im, (x, y + 20))
        if P.width > 1600:
            P = P.resize((1600, int(P.height * 1600 / P.width)), Image.LANCZOS)
        P.save(os.path.join(sortie, f'planche-{lieu}--{n}.jpg'), quality=86)


def vignettes(sortie, ids):
    """Vignettes de 300 px de large (lisibilité à petite taille), une planche par lieu."""
    from PIL import Image, ImageDraw
    par = {}
    for i in ids:
        lieu, n, a, m = i.split('--')
        par.setdefault(lieu, []).append((n, a, m, i))
    for lieu, lst in par.items():
        w = 300
        cells = []
        for n, a, m, i in lst:
            im = Image.open(os.path.join(sortie, i + '.png')).convert('RGB')
            cells.append((n, a, m, im.resize((w, int(im.height * w / im.width)), Image.LANCZOS)))
        cols = 5
        rows = (len(cells) + cols - 1) // cols
        hh = max(im.height for *_, im in cells) + 18
        P = Image.new('RGB', (cols * (w + 8) + 8, rows * (hh + 8) + 8), (34, 34, 34))
        d = ImageDraw.Draw(P)
        for k, (n, a, m, im) in enumerate(cells):
            x = 8 + (k % cols) * (w + 8)
            y = 8 + (k // cols) * (hh + 8)
            d.text((x, y), f'{a} {m} {n}', fill=(220, 220, 220))
            P.paste(im, (x, y + 16))
        if P.width > 1600:
            P = P.resize((1600, int(P.height * 1600 / P.width)), Image.LANCZOS)
        P.save(os.path.join(sortie, f'vignettes-{lieu}.jpg'), quality=86)


if __name__ == '__main__':
    main()
