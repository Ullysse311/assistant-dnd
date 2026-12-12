# -*- coding: utf-8 -*-
"""4.0 (chantier immersion-cartes) contre le VRAI serveur (run.py --real) : la vie des cartes. Le MJ (noah, téléphone
390) règle l'heure (21 h 30) et la pluie du jour ; la pluie et la nuit se voient sur une région et sur une ville
(fenêtres et lanternes allumées, calque animé qui tourne), jamais dans un souterrain (ni pluie ni nuit, seulement ses
feux) ; il coupe la météo de la ville dans les réglages du plateau (plus de nuit ni de pluie) ; animations réduites :
version fixe (pluie dessinée immobile, aucun canevas animé) ; réglage « Vie des cartes » sur « Fixe » : pareil ;
écran de table 1920 × 1080 : la ville sous la pluie, canevas troué sous le jeton. Filtre commun : « immersion-cartes »."""
import json
import os
import subprocess
from lib import test, new_page, login, settle, go, shot, assert_clean, ROOT

# données des cartes, tirées par les générateurs du dépôt (mêmes graines à chaque passage)
GEN = r'''
import { generate, modelToData } from './shared/mapgen.js';
const out = {
  region: { ...modelToData(generate({ type: 'hex', seed: 'e2e-vie' }), { fog: false }), level: 'region' },
  ville: modelToData(generate({ type: 'town', taille: 'bourg', seed: 'e2e-vie', eau: 'riviere' }), { fog: false }),
  donjon: modelToData(generate({ type: 'dungeon', seed: 'e2e-vie' }), { fog: false }),
};
process.stdout.write(JSON.stringify(out));
'''


def donnees():
    r = subprocess.run(['node', '--input-type=module', '-e', GEN], cwd=ROOT, capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr[-400:]
    return json.loads(r.stdout)


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def ouvrir(b, user, w, h, reduced=False, query='?vie=1'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang='fr', reduced=reduced, query=query)
    login(p, user)
    p.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000)
    settle(p, 300)
    return ctx, p, p.evaluate("location.hash.split('/')[2]")


def carte(p, cid, mid):
    go(p, f'#/c/{cid}/carte/{mid}')
    p.wait_for_selector('.ct-pz .ct-svg .cvie', state='attached', timeout=10000)
    p.evaluate('() => document.querySelector(".ct-pz").scrollIntoView({ block: "start" })')
    settle(p, 600)
    return p.evaluate('() => ({ ...document.querySelector(".ct-pz .ct-svg .cvie").dataset })')


@test('immersion-cartes : pluie et nuit sur une région et une ville, rien dans un souterrain ; MJ, animations réduites, réglage, écran de table', real=True)
def t_vie(b):
    D = donnees()
    cn, pn, cid = ouvrir(b, 'noah', 390, 844)
    B = f'/api/campaigns/{cid}'
    ctxs, made, tok = [cn], [], None
    avant = (api(pn, 'GET', B)['body'] or {}).get('settings', {}).get('clock')
    try:
        ids = {}
        for k in ('region', 'ville', 'donjon'):
            r = api(pn, 'POST', f'{B}/entries', {'type': 'map', 'title': f'Vie {k} e2e', 'visibility': 'group', 'data': D[k]})
            assert r['status'] in (200, 201), r
            ids[k] = r['body']['id']
            made.append(r['body']['id'])
        # le MJ règle l'heure et la météo du jour (21 h 30, pluie modérée, vent)
        r = api(pn, 'PATCH', B, {'settings': {'clock': {'minute': 21 * 60 + 30, 'day': 7, 'weather': {'day': 7, 'sky': 'overcast', 'precip': {'kind': 'rain', 'level': 'moderate'}, 'wind': 'windy'}}}})
        assert r['status'] == 200, r
        # ---- région : pluie et nuit, calque animé qui tourne
        v = carte(pn, cid, ids['region'])
        assert v['vie'] == 'region' and v['ciel'] == 'pluie' and v['moment'] in ('evening', 'night'), v
        assert v['mode'] == 'anime', v
        pn.wait_for_selector('.ct-pz .cvie-hote canvas.cvie-c', state='attached', timeout=6000)
        pn.wait_for_function('() => (window.__carteVie?.etat?.().cartes || []).some((c) => c.tourne && c.frames > 5)', timeout=8000)
        assert pn.locator('.ct-pz .cvie .cvie-nuit').count() == 1
        shot(pn, 'immersion_cartes_region_pluie_390_fr')
        # ---- ville : fenêtres et lanternes allumées, pluie, eau, fumées
        v = carte(pn, cid, ids['ville'])
        assert v['vie'] == 'ville' and v['ciel'] == 'pluie', v
        assert pn.locator('.ct-pz .cvie .cvie-carreau').count() == 1, 'fenêtres allumées'
        assert pn.locator('.ct-pz .cvie .cvie-lanterne').count() == 1, 'lanternes'
        pn.wait_for_function('() => (window.__carteVie?.etat?.().cartes || []).some((c) => c.nature === "ville" && c.tourne && c.effets.includes("pluie") && c.effets.includes("lanternes"))', timeout=8000)
        # les noms restent au-dessus du calque (le calque est avant le premier nom dans le dessin)
        assert pn.evaluate('''() => { const s = document.querySelector('.ct-pz .ct-svg'); const k = [...s.children]; const i = k.findIndex((e) => e.classList.contains('cvie')); const t = k.findIndex((e, j) => j > 0 && (e.tagName === 'text' || e.querySelector?.('text'))); return i >= 0 && t > i; }''')
        shot(pn, 'immersion_cartes_ville_pluie_390_fr')
        # ---- souterrain : ni pluie ni nuit
        v = carte(pn, cid, ids['donjon'])
        assert v['vie'] == 'interieur' and v['ciel'] == '' and v['moment'] == '', v
        assert pn.locator('.ct-pz .cvie .cvie-nuit, .ct-pz .cvie .cvie-pluie, .ct-pz .cvie .cvie-ciel').count() == 0
        assert pn.evaluate('() => !(window.__carteVie?.etat?.().cartes || []).some((c) => c.tourne && (c.effets.includes("pluie") || c.effets.includes("brume")))')
        # ---- le MJ coupe la météo et l'heure de la ville (réglages du plateau)
        carte(pn, cid, ids['ville'])
        box = pn.locator('details.ct-bset')
        box.scroll_into_view_if_needed()
        box.locator('summary').click()
        settle(pn, 300)
        chk = pn.locator('input[data-a="bt-meteo"]')
        assert chk.is_checked()
        chk.click()
        pn.wait_for_selector('.ct-pz .cvie[data-coupe="1"]', state='attached', timeout=8000)
        assert pn.locator('.ct-pz .cvie .cvie-nuit').count() == 0
        assert api(pn, 'GET', f'{B}/entries/{ids["ville"]}/board')['status'] == 200
        pn.locator('input[data-a="bt-meteo"]').click()
        pn.wait_for_selector('.ct-pz .cvie[data-ciel="pluie"]', state='attached', timeout=8000)
        clean(pn); assert_clean(pn, 'MJ')
        # ---- animations réduites : version fixe, rien d'animé
        cr, pr, _ = ouvrir(b, 'noah', 390, 844, reduced=True)
        ctxs.append(cr)
        v = carte(pr, cid, ids['ville'])
        assert v['mode'] == 'fixe' and v['ciel'] == 'pluie', v
        assert pr.locator('.ct-pz .cvie .cvie-pluie').count() == 1, 'pluie dessinée immobile'
        settle(pr, 800)
        assert pr.locator('canvas.cvie-c').count() == 0, 'aucun canevas animé'
        shot(pr, 'immersion_cartes_ville_fixe_390_fr')
        clean(pr); assert_clean(pr, 'réduit')
        # ---- réglage de l'appareil « Vie des cartes » : Fixe
        go(pn, f'#/c/{cid}/settings/apparence')
        pn.wait_for_selector('[data-key="a-vie"] input[name="vie-reglage"][value="off"]', state='attached', timeout=8000)
        pn.locator('[data-key="a-vie"] label:has(input[value="off"])').click()
        settle(pn, 300)
        assert pn.evaluate('() => localStorage.getItem("gdg.carte.vie")') == 'off'
        v = carte(pn, cid, ids['ville'])
        assert v['mode'] == 'fixe', v
        settle(pn, 500)
        assert pn.locator('canvas.cvie-c').count() == 0
        pn.evaluate('() => localStorage.removeItem("gdg.carte.vie")')
        # ---- écran de table : la ville sous la pluie, un jeton par-dessus
        mid = ids['ville']
        data = D['ville']
        c = data['grid'].get('cell', 32)
        api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'add', 'tokens': [{'id': 'vie-e2e', 'k': 'npc', 'name': 'Guetteuse', 'size': 'M', 'x': data['grid']['cols'] // 2 * c + c / 2, 'y': data['grid']['rows'] // 2 * c + c / 2}]})
        api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'settings', 'tv': True})
        tok = api(pn, 'POST', B + '/display-tokens', {'label': 'Vie e2e'})['body']
        ct, tv = new_page(b, w=1920, h=1080, real=True, lang='fr', reduced=False, query='?vie=1', hash='#/tv/' + tok['token'])
        ctxs.append(ct)
        tv.wait_for_selector('.tv-board .tv-map svg .cvie[data-ciel="pluie"]', state='attached', timeout=10000)
        tv.wait_for_selector('.tv-board .tv-map canvas.cvie-c', state='attached', timeout=8000)
        tv.wait_for_function('() => (window.__carteVie?.etat?.().cartes || []).some((c) => c.cle.startsWith("tv-") && c.frames > 3)', timeout=8000)
        settle(tv, 800)
        shot(tv, 'immersion_cartes_table_1920_fr')
        clean(tv); assert_clean(tv, 'table')
    finally:
        try:
            if tok:
                api(pn, 'DELETE', f"{B}/display-tokens/{tok['ref']}")
            api(pn, 'PATCH', B, {'settings': {'clock': avant}})
            for i in made:
                api(pn, 'DELETE', f'{B}/entries/{i}')
        finally:
            for c in ctxs:
                c.close()
