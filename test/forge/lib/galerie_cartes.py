# -*- coding: utf-8 -*-
"""Banc visuel (4.0, chantier banc-visuel) : galerie des cartes et des générateurs (partie « galerie » de QA9,
lancée par test/forge/lib/affichage.py --parties=galerie, sur le vrai serveur de la visite).

Ce qui est capturé, chaque fois avec plusieurs graines (--graines, trois par défaut) :
- la sortie de chaque générateur du Grimoire (shared/mapgen.js, comme le bouton « Générer » du MJ) : donjon, grotte et
  région, chacun en cases carrées et en hexagones ; plus un plan de lieu (murs fins, portes simples, ouvertes,
  verrouillées et secrètes, fenêtres, sols, mobilier, lumières : test/forge/lib/galerie-cartes.mjs), vus par le MJ à
  1366 et 1920 px dans chaque thème demandé, et la carte seule (élément) à 1920 px dans le premier thème ;
- le brouillard côté joueur (carte en partie révélée, téléphone 390 et PC 1366) ;
- l'atlas (monde → région → donjon, repères) ;
- la carte vivante (plateau : jetons, gabarit de sort, lumière) à 390, 1366 et 1920 px ;
- l'écran de table (télévision 1920 × 1080) avec le plateau, puis avec la dernière carte révélée ;
- l'export PNG du MJ et du joueur (fichier téléchargé, gardé tel quel) ;
- les générateurs de texte du MJ (écran Générateurs : chaque onglet, un tirage).
Sortie : <sortie>/galerie/*.png et planches/galerie-*.jpg (une ligne par graine) ; la liste dans galerie.json.
"""
import json
import os
import subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))


def donnees(graines):
    out = subprocess.run(['node', os.path.join(HERE, 'galerie-cartes.mjs'), '--graines=' + ','.join(graines)], cwd=ROOT,
                         capture_output=True, text=True, timeout=120)
    if out.returncode != 0:
        raise RuntimeError('galerie-cartes.mjs : ' + out.stderr[-400:])
    return json.loads(out.stdout)


def rle(s):
    out, i = [], 0
    while i < len(s):
        j = i
        while j < len(s) and s[j] == s[i]:
            j += 1
        out.append(s[i] + (str(j - i) if j - i > 1 else ''))
        i = j
    return ''.join(out)


def brouillard(data, part=0.45):
    """Copie des données avec le brouillard actif, révélé sur la partie gauche (part des colonnes)."""
    g = data['grid']
    cols, rows = g['cols'], g['rows']
    rev = ''.join(''.join('r' if c < cols * part else 'h' for c in range(cols)) for r in range(rows))
    return {**data, 'fog': {'on': True, 'rev': rle(rev)}}


def theme(p, lib, t):
    p.evaluate("(t) => window.__GDG.prefs.setUserPrefs({ theme: t })", t)
    p.wait_for_function("(t) => document.documentElement.classList.contains('theme-' + t)", arg=t, timeout=10000)
    lib.settle(p, 300)


def partie_galerie(b, visite, lib, sortie, themes, graines, figer, avertir, probleme):
    import time
    d = os.path.join(sortie, 'galerie')
    os.makedirs(d, exist_ok=True)
    liste = []
    t0 = time.time()

    def capture(p, nom, element=None, quoi=''):
        chemin = os.path.join(d, nom + '.png')
        if element:
            p.locator(element).first.screenshot(path=chemin, animations='disabled')
        else:
            p.screenshot(path=chemin, animations='disabled', caret='hide')
        liste.append({'nom': nom, 'fichier': os.path.relpath(chemin, sortie), 'quoi': quoi})
        return chemin

    def ouvrir_carte(p, cid, mid, attente='.ct-pz svg'):
        p.evaluate(f"location.hash = '#/c/{cid}/carte/{mid}'")
        p.wait_for_selector(attente, timeout=15000)
        lib.settle(p, 700)
        if p.locator('.ct-pz').count():
            p.locator('.ct-pz').first.scroll_into_view_if_needed()
        lib.settle(p, 300)

    tout = donnees(graines)
    cartes, atlas = tout['cartes'], tout['atlas']
    visite.seed(b)
    cid = visite.SEED['cid']
    B = f'/api/campaigns/{cid}'
    # ---------------------------------------------------------------- MJ : création des cartes, captures par thème
    ctx, p, _ = visite.open_as(b, 'noah', w=1366, h=900, lang='fr')
    ids = {}
    try:
        assert visite.api(p, 'PATCH', '/api/me', {'lang': 'fr'})['status'] == 200
        p.reload(); p.wait_for_selector('body.ready', timeout=20000)
        p.evaluate("window.__GDG.i18n.setLang('fr')")
        for c in cartes:
            r = visite.api(p, 'POST', f'{B}/entries', {'type': 'map', 'title': c['titre'], 'visibility': 'group', 'data': c['data']})
            if r['status'] != 201:
                probleme(f"galerie : carte « {c['titre']} » refusée par le serveur ({r['status']} {str(r['body'])[:160]})")
                continue
            ids[(c['cle'], c['graine'])] = r['body']['id']
        # brouillard côté joueur : une copie en partie révélée de chaque générateur (première graine)
        for c in [c for c in cartes if c['graine'] == graines[0]]:
            r = visite.api(p, 'POST', f'{B}/entries', {'type': 'map', 'title': c['titre'] + ' · brouillard', 'visibility': 'group', 'data': brouillard(c['data'])})
            if r['status'] == 201:
                ids[(c['cle'] + '-brouillard', c['graine'])] = r['body']['id']
        p.add_style_tag(content=figer)
        for t in themes:
            theme(p, lib, t)
            for w, h in ((1366, 900), (1920, 1080)):
                p.set_viewport_size({'width': w, 'height': h})
                for c in cartes:
                    mid = ids.get((c['cle'], c['graine']))
                    if not mid:
                        continue
                    ouvrir_carte(p, cid, mid)
                    capture(p, f"mj-{c['cle']}-{c['graine']}-{t}-{w}", quoi=f"{c['titre']}, MJ, {t}, {w} px")
                    if w == 1920 and t == themes[0]:
                        capture(p, f"carte-{c['cle']}-{c['graine']}", element='.ct-pz', quoi=f"{c['titre']} (carte seule, 1920 px)")
        # générateurs de texte du MJ (noms de PNJ, tavernes, rumeurs, trésors, trésor selon le FP, marchand, tables) :
        # chaque onglet, un tirage, à 1366 px dans le premier thème (le hasard du navigateur : pas de graine)
        theme(p, lib, themes[0])
        p.set_viewport_size({'width': 1366, 'height': 900})
        p.evaluate(f"location.hash = '#/c/{cid}/generateurs'")
        p.wait_for_selector('[data-a="gen-kind"]', timeout=15000)
        lib.settle(p, 400)
        for k in p.eval_on_selector_all('[data-a="gen-kind"]', 'els => els.map((e) => e.dataset.kind)'):
            p.click(f'[data-a="gen-kind"][data-kind="{k}"]')
            lib.settle(p, 400)
            roll = p.locator(f'[data-a="gen-roll"][data-kind="{k}"]')
            if roll.count():
                roll.first.click()
                lib.settle(p, 600)
            p.evaluate('window.scrollTo(0, 0)')
            capture(p, f'texte-{k}', quoi=f'générateur « {k} », MJ, {themes[0]}, 1366 px')
        # export PNG (MJ) : donjon, région et plan de la première graine
        theme(p, lib, themes[0])
        p.set_viewport_size({'width': 1366, 'height': 900})
        for cle in ('donjon', 'region', 'plan', 'grotte-hex'):
            mid = ids.get((cle, graines[0]))
            if not mid:
                continue
            ouvrir_carte(p, cid, mid)
            try:
                with p.expect_download(timeout=15000) as dl:
                    p.click('[data-a="ct-png"]')
                chemin = os.path.join(d, f'export-mj-{cle}.png')
                dl.value.save_as(chemin)
                liste.append({'nom': f'export-mj-{cle}', 'fichier': os.path.relpath(chemin, sortie), 'quoi': f'export PNG du MJ ({cle})'})
            except Exception as e:  # noqa: BLE001
                avertir(f'galerie : export PNG ({cle}) impossible : {str(e).splitlines()[0][:160]}')
        # atlas : monde → région → donjon, reliés par des repères (une fiche de PNJ en plus)
        def mk(body):
            r = visite.api(p, 'POST', f'{B}/entries', body)
            if r['status'] != 201:
                raise RuntimeError(f"atlas : {body.get('title')} refusé ({r['status']} {str(r['body'])[:160]})")
            return r['body']['id']
        monde = mk({'type': 'map', 'title': 'Atlas · le monde connu', 'visibility': 'group', 'data': atlas['monde']})
        region = mk({'type': 'map', 'title': 'Atlas · la marche du nord', 'visibility': 'group', 'data': atlas['region']})
        donjon = mk({'type': 'map', 'title': 'Atlas · la crypte noyée', 'visibility': 'group', 'data': atlas['donjon']})
        pnj = mk({'type': 'npc', 'title': 'Brannoc le passeur', 'visibility': 'group', 'body': 'Prend les pièces, ne pose pas de questions.'})
        for parent, titre, cible, x, y in ((monde, 'La marche du nord', region, 0.3, 0.35), (region, 'Un escalier sous la colline', donjon, 0.62, 0.55),
                                           (region, 'Le bac', pnj, 0.2, 0.7)):
            r = visite.api(p, 'POST', f'{B}/entries', {'type': 'pin', 'title': titre, 'parentId': parent, 'visibility': 'group',
                                                       'data': {'x': x, 'y': y, 'entryId': cible, 'revealed': True}})
            if r['status'] != 201:
                avertir(f"galerie : repère « {titre} » refusé ({r['status']} {str(r['body'])[:120]})")
        for w, h in ((1366, 900), (1920, 1080)):
            p.set_viewport_size({'width': w, 'height': h})
            for nom, mid in (('monde', monde), ('region', region), ('donjon', donjon)):
                ouvrir_carte(p, cid, mid)
                capture(p, f'atlas-{nom}-{w}', quoi=f'atlas, {nom}, MJ, {w} px')
        # carte vivante : plateau sur le plan de lieu (jetons, gabarit de sort, lumière portée)
        mid = ids.get(('plan', graines[0]))
        if mid:
            chars = visite.api(p, 'GET', f'{B}/characters')['body']['items']
            tob = next((x for x in chars if x['name'].startswith('Tobin')), chars[0] if chars else None)
            pl = next(c for c in cartes if c['cle'] == 'plan' and c['graine'] == graines[0])['data']
            S = pl['grid']['cell']
            salle = (pl.get('rooms') or [{'x': 2, 'y': 2, 'w': 4, 'h': 4}])[0]
            cx, cy = (salle['x'] + 1.5) * S, (salle['y'] + 1.5) * S
            toks = [{'id': 'pj', 'k': 'pc', 'name': tob['name'] if tob else 'Héros', 'size': 'M', 'x': cx, 'y': cy, **({'ctrl': tob['ownerId'], 'charId': tob['id']} if tob else {})},
                    {'id': 'ogre', 'k': 'monster', 'name': 'Ogre', 'size': 'L', 'x': cx + 2 * S, 'y': cy + S},
                    {'id': 'gob1', 'k': 'monster', 'name': 'Gobelin', 'size': 'S', 'x': cx + S, 'y': cy - S},
                    {'id': 'gob2', 'k': 'monster', 'name': 'Gobelin archer', 'size': 'S', 'x': cx - S, 'y': cy + 2 * S}]
            r = visite.api(p, 'POST', f'{B}/entries/{mid}/board', {'op': 'add', 'tokens': toks})
            if r['status'] != 200:
                avertir(f"galerie : plateau refusé ({r['status']} {str(r['body'])[:120]})")
            visite.api(p, 'POST', f'{B}/entries/{mid}/board', {'op': 'tplAdd', 'tpl': {'id': 'boule', 'shape': 'sphere', 'x': cx + 2 * S, 'y': cy, 'dir': 0, 'size': 10}})
            for t in themes:
                theme(p, lib, t)
                for w, h in ((1366, 900), (1920, 1080)):
                    p.set_viewport_size({'width': w, 'height': h})
                    ouvrir_carte(p, cid, mid, attente='.ct-tok')
                    capture(p, f'plateau-mj-{t}-{w}', quoi=f'carte vivante (plateau), MJ, {t}, {w} px')
            ids[('plateau', '')] = mid
            # vision et lumière (MJ) : ténèbres, torche du héros
            r1 = visite.api(p, 'POST', f'{B}/entries/{mid}/board', {'op': 'vision', 'on': True, 'ambient': 'dark'})
            r2 = visite.api(p, 'POST', f'{B}/entries/{mid}/board', {'op': 'light', 'light': {'id': 'torche', 'kind': 'torch', 'tok': 'pj'}})
            if r1['status'] == 200 and r2['status'] == 200:
                theme(p, lib, themes[0])
                for w, h in ((1366, 900), (1920, 1080)):
                    p.set_viewport_size({'width': w, 'height': h})
                    ouvrir_carte(p, cid, mid, attente='.ct-tok')
                    capture(p, f'plateau-vision-mj-{w}', quoi=f'carte vivante, vision et torche, MJ, {w} px')
            else:
                avertir(f"galerie : vision refusée ({r1['status']}, {r2['status']})")
            # écran de table : le plateau, puis la dernière carte révélée (un sondage en cours passerait devant : retiré,
            # le serveur de la galerie est une copie jetable)
            for _ in range(5):
                cur = (visite.api(p, 'GET', f'{B}/polls/current')['body'] or {}).get('poll')
                if not cur or not cur.get('id') or visite.api(p, 'DELETE', f"{B}/polls/{cur['id']}")['status'] != 200:
                    break
            visite.api(p, 'POST', f'{B}/entries/{mid}/board', {'op': 'settings', 'tv': True})
            tok = visite.api(p, 'POST', f'{B}/display-tokens', {'label': 'Banc visuel'})['body']
            ct, pt = lib.new_page(b, w=1920, h=1080, real=True, lang='fr', hash='#/tv/' + tok['token'])
            try:
                pt.add_style_tag(content=figer)
                pt.wait_for_selector('.tv', timeout=15000); lib.settle(pt, 1500)
                if not pt.locator('.tv-map svg').count():
                    avertir("galerie : l'écran de table ne montre pas le plateau choisi (capture prise telle quelle)")
                capture(pt, 'tv-plateau-1920', quoi='écran de table, plateau, 1920 × 1080')
                visite.api(p, 'POST', f'{B}/entries/{mid}/board', {'op': 'settings', 'tv': False})
                pt.reload(); pt.wait_for_selector('.tv', timeout=15000); pt.add_style_tag(content=figer); lib.settle(pt, 1500)
                capture(pt, 'tv-revelee-1920', quoi='écran de table, dernière carte révélée, 1920 × 1080')
            finally:
                ct.close()
                visite.api(p, 'DELETE', f"{B}/display-tokens/{tok['ref']}")
    finally:
        ctx.close()
    # ---------------------------------------------------------------- joueur : brouillard, plateau au téléphone, export
    for w, h in ((390, 844), (1366, 900)):
        cj, pj, _ = visite.open_as(b, 'julien', w=w, h=h, lang='fr')
        try:
            pj.add_style_tag(content=figer)
            theme(pj, lib, themes[0])
            for c in [c for c in cartes if c['graine'] == graines[0]]:
                mid = ids.get((c['cle'] + '-brouillard', c['graine']))
                if not mid:
                    continue
                ouvrir_carte(pj, cid, mid)
                capture(pj, f"joueur-brouillard-{c['cle']}-{w}", quoi=f"{c['titre']}, joueur, brouillard, {w} px")
            mid = ids.get(('plateau', ''))
            if mid:
                for t in themes[:2]:
                    theme(pj, lib, t)
                    ouvrir_carte(pj, cid, mid, attente='.ct-tok')
                    capture(pj, f'plateau-joueur-{t}-{w}', quoi=f'carte vivante, joueur, {t}, {w} px')
            if w == 1366:
                mid = ids.get(('donjon-brouillard', graines[0]))
                if mid:
                    theme(pj, lib, themes[0])
                    ouvrir_carte(pj, cid, mid)
                    try:
                        with pj.expect_download(timeout=15000) as dl:
                            pj.click('[data-a="ct-png"]')
                        chemin = os.path.join(d, 'export-joueur-donjon-brouillard.png')
                        dl.value.save_as(chemin)
                        liste.append({'nom': 'export-joueur-donjon-brouillard', 'fichier': os.path.relpath(chemin, sortie), 'quoi': 'export PNG du joueur (brouillard)'})
                    except Exception as e:  # noqa: BLE001
                        avertir(f'galerie : export PNG du joueur impossible : {str(e).splitlines()[0][:160]}')
        finally:
            cj.close()
    with open(os.path.join(sortie, 'galerie.json'), 'w', encoding='utf-8') as fh:
        json.dump({'graines': graines, 'themes': themes, 'captures': liste, 'secondes': round(time.time() - t0)}, fh, ensure_ascii=False, indent=1)
    return liste
