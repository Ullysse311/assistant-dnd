# -*- coding: utf-8 -*-
"""Banc visuel (4.0, chantier banc-visuel) : mesures dans la page et planches, pour la partie navigateur de QA9
(test/forge/lib/affichage.py, parties « style », « axe » et « planches »), lancée seule ou par scripts/banc-visuel.mjs.

- mesurer(p, style, axe) : sur l'écran affiché, l'inventaire de style (valeurs calculées des éléments visibles et
  valeurs hors jetons), le contraste APCA de chaque texte (test/forge/lib/banc-page.mjs, injecté dans la page) et les
  constats axe-core « serious » et « critical » (règles WCAG 2.0, 2.1 et 2.2, niveaux A et AA ; axe-core est une
  dépendance de développement, injectée par Playwright, jamais livrée au client) ;
- planches_matrice(...) : une planche par écran (une ligne par thème, une colonne par largeur), en JPEG de 1600 px de
  large au plus ;
- planches_galerie(...) : la galerie des cartes en planches (une ligne par graine, une colonne par générateur).
"""
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
PAGE = os.path.join(HERE, 'banc-page.mjs')
AXE = os.path.join(ROOT, 'node_modules', 'axe-core', 'axe.min.js')
AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
LARGEUR_MAX = 1600

_JS = {}


def script_page():
    """banc-page.mjs sans ses « export », dans une fonction qui pose window.__banc (une seule fois par page)."""
    if 'page' not in _JS:
        src = open(PAGE, encoding='utf-8').read()
        src = re.sub(r'^export\s+', '', src, flags=re.M)
        _JS['page'] = ('(() => { if (window.__banc) return;\n' + src +
                       '\nwindow.__banc = { inventaireStyle, auditApca, apcaLc, wcagRatio };\n})();')
    return _JS['page']


def axe_disponible():
    return os.path.exists(AXE)


AXE_RUN = """async (tags) => {
  const r = await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] });
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => ({
    id: v.id, impact: v.impact, aide: v.help, noeuds: v.nodes.length,
    cible: (v.nodes[0] && v.nodes[0].target || []).join(' ').slice(0, 160),
    resume: ((v.nodes[0] && v.nodes[0].failureSummary) || '').replace(/\\s+/g, ' ').slice(0, 220),
  }));
}"""


def mesurer(p, style=True, axe=True):
    """Mesures de l'écran affiché : { style, apca, axe } (None pour ce qui n'est pas demandé ou a échoué : erreur)."""
    out = {'style': None, 'apca': None, 'axe': None, 'erreurs': []}
    if style:
        try:
            if not p.evaluate('!!window.__banc'):
                p.add_script_tag(content=script_page())
            # les durées de transition se relèvent en mouvement complet (les captures se prennent en mouvement réduit)
            p.emulate_media(reduced_motion='no-preference')
            try:
                out['style'] = p.evaluate('() => window.__banc.inventaireStyle()')
            finally:
                p.emulate_media(reduced_motion='reduce')
            out['apca'] = p.evaluate('() => window.__banc.auditApca()')
        except Exception as e:  # noqa: BLE001
            out['erreurs'].append(f'style : {str(e).splitlines()[0][:200]}')
    if axe and axe_disponible():
        try:
            if not p.evaluate('!!window.axe'):
                p.add_script_tag(path=AXE)
            out['axe'] = p.evaluate(AXE_RUN, AXE_TAGS)
        except Exception as e:  # noqa: BLE001
            out['erreurs'].append(f'axe : {str(e).splitlines()[0][:200]}')
    return out


# --------------------------------------------------------------------------------------------- planches
def _police(taille=15):
    from PIL import ImageFont
    for f in ('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/dejavu/DejaVuSans.ttf'):
        if os.path.exists(f):
            return ImageFont.truetype(f, taille)
    return ImageFont.load_default()


def grille(lignes, colonnes, cellule, dest, titre='', hauteur=None, largeur_max=LARGEUR_MAX, qualite=78):
    """Planche JPEG : lignes × colonnes d'images (chemins ou None), étiquettes en tête de ligne et de colonne.
    lignes et colonnes : listes d'étiquettes ; cellule(i, j) : chemin de l'image ou None. Chaque image est ramenée à la
    même hauteur dans sa ligne (hauteur fixe) ; la planche entière est réduite à largeur_max si besoin."""
    from PIL import Image, ImageDraw
    f, fb = _police(15), _police(19)
    marge, gauche, haut = 10, 120, 34 + (30 if titre else 0)
    images = [[cellule(i, j) for j in range(len(colonnes))] for i in range(len(lignes))]
    # hauteur de ligne : assez pour que la plus large colonne tienne dans la largeur visée
    tailles = {}
    for i, row in enumerate(images):
        for j, c in enumerate(row):
            if c and os.path.exists(c):
                with Image.open(c) as im:
                    tailles[(i, j)] = im.size
    if not tailles:
        return None
    ratio_col = []
    for j in range(len(colonnes)):
        rs = [w / h for (i, jj), (w, h) in tailles.items() if jj == j]
        ratio_col.append(max(rs) if rs else 0.5)
    h = hauteur or max(180, min(620, int((largeur_max - gauche - marge * (len(colonnes) + 1)) / max(0.1, sum(ratio_col)))))
    largeurs = [max(60, int(h * r)) for r in ratio_col]
    W = gauche + sum(largeurs) + marge * (len(colonnes) + 1)
    H = haut + len(lignes) * (h + marge) + marge
    planche = Image.new('RGB', (W, H), (34, 34, 38))
    d = ImageDraw.Draw(planche)
    if titre:
        d.text((marge, 8), titre, fill=(240, 240, 240), font=fb)
    x = gauche + marge
    for j, c in enumerate(colonnes):
        d.text((x, haut - 24), str(c), fill=(220, 220, 220), font=f)
        x += largeurs[j] + marge
    for i, lab in enumerate(lignes):
        y = haut + i * (h + marge)
        for k, morceau in enumerate(str(lab).split('\n')[:4]):
            d.text((marge, y + 4 + k * 18), morceau[:16], fill=(220, 220, 220), font=f)
        x = gauche + marge
        for j in range(len(colonnes)):
            c = images[i][j]
            if c and (i, j) in tailles:
                with Image.open(c) as im:
                    im = im.convert('RGB')
                    w0, h0 = im.size
                    s = min(largeurs[j] / w0, h / h0)
                    t = im.resize((max(1, int(w0 * s)), max(1, int(h0 * s))), Image.LANCZOS)
                    planche.paste(t, (x, y))
            else:
                d.rectangle([x, y, x + largeurs[j], y + h], outline=(80, 80, 80))
                d.text((x + 8, y + 8), '—', fill=(140, 140, 140), font=f)
            x += largeurs[j] + marge
    if W > largeur_max:
        planche = planche.resize((largeur_max, int(H * largeur_max / W)), Image.LANCZOS)
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    planche.save(dest, 'JPEG', quality=qualite, optimize=True, progressive=True)
    return dest


def planches_matrice(index, sortie, dest_dir, themes, largeurs):
    """Une planche par (rôle, langue, écran) : une ligne par thème, une colonne par largeur. index : liste de
    { role, lang, w, theme, key, rel }. Rend la liste des planches écrites."""
    groupes = {}
    for c in index:
        groupes.setdefault((c['role'], c['lang'], c['key']), {})[(c['theme'], c['w'])] = os.path.join(sortie, c['rel'])
    out = []
    for (role, lang, key), cap in sorted(groupes.items()):
        ths = [t for t in themes if any((t, w) in cap for w in largeurs)]
        ws = [w for w in largeurs if any((t, w) in cap for t in ths)]
        if not ths or not ws:
            continue
        dest = os.path.join(dest_dir, f'{key}-{role}-{lang}.jpg')
        r = grille(ths, [f'{w} px' for w in ws], lambda i, j: cap.get((ths[i], ws[j])), dest, titre=f'{key} · {role} · {lang}')
        if r:
            out.append(r)
    return out


def planches_galerie(liste, sortie, dest_dir, graines, themes):
    """Galerie des cartes : une planche par thème et largeur (une ligne par graine, une colonne par générateur), plus
    les cartes seules, le brouillard, l'atlas, le plateau et l'écran de table."""
    par_nom = {x['nom']: os.path.join(sortie, x['fichier']) for x in liste}
    cles = []
    for x in liste:
        m = re.match(r'^mj-(.+?)-(' + '|'.join(map(re.escape, graines)) + r')-', x['nom'])
        if m and m.group(1) not in cles:
            cles.append(m.group(1))
    out = []
    # une planche par générateur : une ligne par graine, une colonne par thème (1366 px), puis la carte seule (1920 px)
    for cle in cles:
        cols = [(t, 1366) for t in themes] + [('seule', 1920)]
        dest = os.path.join(dest_dir, f'galerie-{cle}.jpg')
        r = grille(graines, [f'{t} · {w}' if t != 'seule' else 'carte seule' for t, w in cols],
                   lambda i, j: par_nom.get(f'carte-{cle}-{graines[i]}') if cols[j][0] == 'seule' else par_nom.get(f'mj-{cle}-{graines[i]}-{cols[j][0]}-{cols[j][1]}'),
                   dest, titre=f'Générateur « {cle} » · MJ')
        if r:
            out.append(r)
    reste = [x for x in liste if not x['nom'].startswith(('mj-', 'carte-')) and x['fichier'].endswith('.png')]
    for prefixe, titre in (('joueur-brouillard', 'Brouillard côté joueur'), ('atlas', 'Atlas'), ('plateau', 'Carte vivante (plateau)'),
                           ('tv', 'Écran de table'), ('export', 'Export PNG'), ('texte', 'Générateurs de texte du MJ')):
        # téléphone (390 px, en hauteur) et écrans larges à part : une même grille les rendrait illisibles
        for suffixe, lot in (('-390', [x for x in reste if x['nom'].startswith(prefixe) and x['nom'].endswith('-390')]),
                             ('', [x for x in reste if x['nom'].startswith(prefixe) and not x['nom'].endswith('-390')])):
            if not lot:
                continue
            cols = min(7 if suffixe else 3, len(lot))
            n_lignes = (len(lot) + cols - 1) // cols
            dest = os.path.join(dest_dir, f'galerie-{prefixe}{suffixe}.jpg')
            r = grille([''] * n_lignes, [''] * cols,
                       lambda i, j, lot=lot, cols=cols: (os.path.join(sortie, lot[i * cols + j]['fichier']) if i * cols + j < len(lot) else None),
                       dest, titre=titre + (' (390 px)' if suffixe else '') + ' : ' + ', '.join(x['nom'] for x in lot)[:140])
            if r:
                out.append(r)
    return out


def ecrire_json(chemin, donnees):
    os.makedirs(os.path.dirname(chemin), exist_ok=True)
    with open(chemin, 'w', encoding='utf-8') as fh:
        json.dump(donnees, fh, ensure_ascii=False)
