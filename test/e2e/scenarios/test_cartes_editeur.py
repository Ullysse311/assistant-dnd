# -*- coding: utf-8 -*-
"""Éditeur de cartes 2.2 contre le VRAI serveur (run.py --real) : plus jamais « tout recommencer ».
noah (MJ, anglais, PC 1366) : outil « Sélectionner » par défaut, choisir un symbole, le glisser, le supprimer seul,
Ctrl+Z / Ctrl+Y, gomme des éléments puis des cases, repère glissé et annulé, générer à nouveau en gardant ses ajouts,
conversion en hexagones annulée, donjon généré en hexagones. noah en français au téléphone (390 px) : région en cases
carrées, choisir une zone peinte et la supprimer, boutons Annuler / Rétablir sous le pouce. Captures dans
test/e2e/shots (cartes_ed_*)."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

ST = {}
TOP = 'dialog.sheet[open]:not(.out)'


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def carte(p, map_id=None):
    go(p, f"#/c/{ST['cid']}/carte{'/' + map_id if map_id else ''}")
    p.wait_for_selector('.view-carte', timeout=8000)
    settle(p, 700)


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def top(p):
    p.wait_for_selector(TOP, timeout=6000)
    settle(p, 150)
    return p.locator(TOP).last


def maybe_confirm(p):
    settle(p, 400)
    loc = p.locator(TOP)
    if loc.count() and loc.last.get_attribute('aria-label') in ('Share with the group', 'Publier au groupe', 'Publier au groupe ?', 'Publish to the group?'):
        loc.last.locator('[data-ok]').click()
        settle(p, 600)


def french_left(p):
    """Mots français de l'interface encore visibles (données des utilisateurs exclues) : vide pour un compte anglais."""
    return p.evaluate(r"""async () => {
      const { DICTS } = window.__GDG.i18n; const fr = DICTS.fr, en = DICTS.en;
      const cid = location.hash.split('/')[2];
      const j = async (u) => { try { return (await (await fetch(u, { credentials: 'same-origin' })).json()).items || []; } catch (e) { return []; } };
      const data = await j(`/api/campaigns/${cid}/entries?limit=500&full=1&withChildren=1`);
      const roots = [document.getElementById('view'), ...document.querySelectorAll('dialog.sheet[open]')].filter(Boolean);
      let txt = roots.map((r) => r.innerText + ' ' + Array.from(r.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => [e.getAttribute('aria-label'), e.getAttribute('title'), e.getAttribute('placeholder')].filter(Boolean).join(' ')).join(' ')).join(' ');
      const user = data.flatMap((e) => [e.title, e.body, e.ownerName, ...(e.data?.labels || []).map((l) => l.text)]).filter(Boolean).map(String);
      for (const u of user.sort((a, b) => b.length - a.length)) if (u.length > 2) txt = txt.split(u).join(' ');
      const flat = (v) => (typeof v === 'object' && v ? Object.values(v).join(' ') : String(v ?? ''));
      const enAll = Object.values(en).map(flat).join('\n');
      const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const word = (x) => new RegExp('(^|[^\\wÀ-ÿ])' + esc(x) + '($|[^\\wÀ-ÿ])');
      const vals = new Set();
      for (const [k, v] of Object.entries(fr)) for (const x of (typeof v === 'object' ? Object.values(v) : [v])) {
        if (typeof x !== 'string' || x.includes('{') || x.length < 4 || flat(en[k]).includes(x) || word(x).test(enAll)) continue;
        vals.add(x);
      }
      return Array.from(vals).filter((x) => word(x).test(txt)).slice(0, 12);
    }""")


A11Y = r'''() => {
  const name = (e) => (e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') && document.getElementById(e.getAttribute('aria-labelledby'))?.textContent || e.textContent || e.getAttribute('title') || '').trim();
  const bad = [];
  const root = document.getElementById('view');
  for (const e of root.querySelectorAll('button, a[href], [role="tab"]')) if (e.offsetParent !== null && !name(e)) bad.push('sans nom : ' + e.outerHTML.slice(0, 90));
  for (const e of root.querySelectorAll('input:not([type="hidden"]), select, textarea')) {
    const ok = e.labels?.length || e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.closest('label');
    if (!ok) bad.push('champ sans étiquette : ' + e.outerHTML.slice(0, 90));
  }
  for (const e of document.querySelectorAll('[id]')) if (document.querySelectorAll('#' + CSS.escape(e.id)).length > 1) bad.push('id en double : ' + e.id);
  const small = Array.from(root.querySelectorAll('button:not(.mj-pin), a.btn, .ct-tool, .seg label')).filter((e) => e.offsetParent !== null)
    .map((e) => [e, e.getBoundingClientRect()]).filter(([e, r]) => r.height < 35.5 || r.width < 35.5).map(([e, r]) => `cible ${Math.round(r.width)}×${Math.round(r.height)} : ${e.outerHTML.slice(0, 70)}`);
  return Array.from(new Set(bad.concat(small)));
}'''


def wait_saved(p):
    # l'enregistrement part ~0,9 s après le dernier geste : on laisse partir la requête, puis on attend « Enregistré »
    settle(p, 1300)
    p.wait_for_function("() => { const s = document.querySelector('.ct-status'); return s && !/Saving|Enregistrement|pending|attente/.test(s.textContent); }", timeout=10000)
    settle(p, 300)


def decode(rle):
    out = []
    for ch, n in re.findall(r'(\D)(\d*)', rle):
        out.append(ch * (int(n) if n else 1))
    return ''.join(out)



CELL = 32


def open_gm(b, w=1366, h=900, lang='en'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang='en')
    login(p, 'noah')
    p.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000)
    settle(p, 400)
    if lang == 'fr':
        p.evaluate("window.__GDG.i18n.setLang('fr')")
        settle(p, 500)
    ST['cid'] = p.evaluate("location.hash.split('/')[2]")
    return ctx, p


def entry(p, mid):
    return api(p, 'GET', f"/api/campaigns/{ST['cid']}/entries/{mid}")['body']


def frac(m, i):
    """Centre d'une case d'une grille carrée générée (décalage nul), en fraction de la carte."""
    g = m['data']['grid']
    c, r = i % g['cols'], i // g['cols']
    return ((c + .5) * g['cell']) / m['data']['width'], ((r + .5) * g['cell']) / m['data']['height']


def stage_box(p):
    loc = p.locator('.ct-pz')
    loc.scroll_into_view_if_needed()
    settle(p, 120)
    return loc.bounding_box()


def click_frac(p, fx, fy):
    box = stage_box(p)
    p.mouse.click(box['x'] + box['width'] * fx, box['y'] + box['height'] * fy)
    settle(p, 250)


def drag_frac(p, a, b, steps=8):
    box = stage_box(p)
    p.mouse.move(box['x'] + box['width'] * a[0], box['y'] + box['height'] * a[1])
    p.mouse.down()
    p.mouse.move(box['x'] + box['width'] * b[0], box['y'] + box['height'] * b[1], steps=steps)
    p.mouse.up()
    settle(p, 300)


def biggest_room(m):
    return max(m['data']['rooms'], key=lambda r: r['w'] * r['h'])


def tool(p, t):
    p.click(f'[data-a="ct-tool"][data-t="{t}"]')
    settle(p, 150)


def new_map(p, title, src, vis='group', fog=True):
    p.click('.view-h [data-a="map-new"]')
    top(p)
    p.fill('#map-title', title)
    p.click(f'{TOP} label:has(input[name="src"][value="{src}"])'); settle(p, 400)
    if src in ('dungeon', 'cave', 'hex'):
        p.wait_for_selector(f'{TOP} [data-ct-prev] svg', timeout=5000)
        p.fill(f'{TOP} #ct-seed', 'e2e-' + src); settle(p, 400)
        box = p.locator(f'{TOP} input[name="fog"]')
        if box.is_checked() != fog:
            p.click(f'{TOP} label:has(input[name="fog"])')
    p.click(f'{TOP} label:has(input[name="vis"][value="{vis}"])')
    p.locator(TOP).last.locator('[data-ok]').click()
    maybe_confirm(p)
    settle(p, 1200)
    items = api(p, 'GET', f"/api/campaigns/{ST['cid']}/entries?type=map&full=1")['body']['items']
    return [m for m in items if m['title'] == title][0]



# ---------------------------------------------------------------------------------------------------------------
@test('cartes éditeur : sélection, glisser, supprimer un seul élément, Ctrl+Z / Ctrl+Y, gommes, repère, générer en gardant, convertir (noah EN, PC)', real=True)
def t_editor_pc(b):
    cn, pn = open_gm(b)
    carte(pn)
    m = new_map(pn, 'Sunken Halls', 'dungeon')
    mid = m['id']
    pn.click('[data-a="ct-mode"][data-m="draw"]'); settle(pn, 400)
    pn.wait_for_selector('[data-a="ct-tool"][data-t="select"][aria-pressed="true"]', timeout=5000)
    assert pn.locator('[data-a="ct-undo"]').count() == 1 and pn.locator('[data-a="ct-redo"]').count() == 1
    room = biggest_room(m)
    cols = m['data']['grid']['cols']
    a = (room['y'] + 1) * cols + room['x'] + 1
    s0 = a + 1
    s1 = a + 1 + cols if room['h'] > 2 else a + 2
    # étiquette et symbole posés
    tool(pn, 'label')
    click_frac(pn, *frac(m, a))
    top(pn); pn.fill(f'{TOP} #f-text', 'Shrine')
    pn.locator(TOP).last.locator('[data-ok]').click(); settle(pn, 400)
    tool(pn, 'symbol')
    pn.select_option('#ct-sym', 'chest'); settle(pn, 150)
    click_frac(pn, *frac(m, s0))
    wait_saved(pn)
    d = entry(pn, mid)['data']
    chest = [s for s in d['symbols'] if s['s'] == 'chest' and s['i'] == s0]
    assert chest and any(l['text'] == 'Shrine' for l in d['labels']), (d['symbols'][-3:], d['labels'][-2:])
    cells0 = d['grid']['cells']
    # « Sélectionner » au clavier (V), puis toucher le symbole : sa carte s'affiche
    pn.focus('.ct-pz'); pn.keyboard.press('v'); settle(pn, 200)
    pn.wait_for_selector('[data-a="ct-tool"][data-t="select"][aria-pressed="true"]', timeout=3000)
    click_frac(pn, *frac(m, s0))
    pn.wait_for_selector('.ct-selcard', timeout=4000)
    assert 'Chest' in pn.inner_text('.ct-selcard'), pn.inner_text('.ct-selcard')
    issues = pn.evaluate(A11Y); assert not issues, issues
    left = french_left(pn); assert not left, f'éditeur (noah) : {left}'
    shot(pn, 'cartes_ed_selection_en_1366')
    # glisser le symbole vers une autre case
    drag_frac(pn, frac(m, s0), frac(m, s1))
    wait_saved(pn)
    d = entry(pn, mid)['data']
    moved = [s for s in d['symbols'] if s['id'] == chest[0]['id']]
    assert moved and moved[0]['i'] == s1, (moved, s1)
    assert d['grid']['cells'] == cells0, 'le dessin ne bouge pas'
    # Suppr : seul le symbole part
    pn.keyboard.press('Delete'); settle(pn, 300)
    wait_saved(pn)
    d = entry(pn, mid)['data']
    assert not [s for s in d['symbols'] if s['id'] == chest[0]['id']]
    assert any(l['text'] == 'Shrine' for l in d['labels']) and d['grid']['cells'] == cells0
    # Ctrl+Z le rend, Ctrl+Y l'enlève, Ctrl+Z le rend
    pn.keyboard.press('Control+z'); wait_saved(pn)
    assert [s for s in entry(pn, mid)['data']['symbols'] if s['id'] == chest[0]['id']], 'Ctrl+Z rend le symbole'
    pn.keyboard.press('Control+y'); wait_saved(pn)
    assert not [s for s in entry(pn, mid)['data']['symbols'] if s['id'] == chest[0]['id']], 'Ctrl+Y le retire'
    pn.keyboard.press('Control+z'); wait_saved(pn)
    assert [s for s in entry(pn, mid)['data']['symbols'] if s['id'] == chest[0]['id']]
    # gomme des éléments (E) : l'étiquette part, le sol reste
    pn.focus('.ct-pz'); pn.keyboard.press('e'); settle(pn, 200)
    pn.wait_for_selector('[data-a="ct-tool"][data-t="erase"][aria-pressed="true"]', timeout=3000)
    assert pn.locator('input[name="ct-erase"][value="items"]').is_checked()
    click_frac(pn, *frac(m, a))
    wait_saved(pn)
    d = entry(pn, mid)['data']
    assert not any(l['text'] == 'Shrine' for l in d['labels']) and d['grid']['cells'] == cells0
    pn.click('[data-a="ct-undo"]'); wait_saved(pn)
    assert any(l['text'] == 'Shrine' for l in entry(pn, mid)['data']['labels']), 'Annuler rend l’étiquette'
    # gomme des cases : une case du sol redevient de la roche
    pn.click('label:has(input[name="ct-erase"][value="cells"])'); settle(pn, 150)
    far = (room['y'] + room['h'] - 1) * cols + room['x'] + room['w'] - 1
    click_frac(pn, *frac(m, far))
    wait_saved(pn)
    assert decode(entry(pn, mid)['data']['grid']['cells'])[far] == '#'
    pn.click('[data-a="ct-undo"]'); wait_saved(pn)
    assert entry(pn, mid)['data']['grid']['cells'] == cells0
    # repère glissé avec « Sélectionner », puis annulé
    pin = api(pn, 'POST', f"/api/campaigns/{ST['cid']}/entries", {'type': 'pin', 'title': 'Lever', 'visibility': 'gm', 'parentId': mid, 'data': {'x': .5, 'y': .5, 'revealed': False}})['body']
    carte(pn, mid)
    if pn.locator('[data-a="ct-mode"][data-m="draw"][aria-pressed="true"]').count() == 0:
        pn.click('[data-a="ct-mode"][data-m="draw"]'); settle(pn, 300)
    tool(pn, 'select')
    pn.wait_for_selector(f'.mj-pin[data-id="{pin["id"]}"]', timeout=5000)
    # saisi par son corps : la pointe (le point posé) est au bord du repère tourné de 45°, le toucher y est incertain
    box = stage_box(pn)
    pb = pn.locator(f'.mj-pin[data-id="{pin["id"]}"]').bounding_box()
    sx, sy = pb['x'] + pb['width'] / 2, pb['y'] + pb['height'] / 2
    pn.mouse.move(sx, sy); pn.mouse.down()
    pn.mouse.move(sx + box['width'] * .12, sy - box['height'] * .1, steps=8)
    pn.mouse.up()
    settle(pn, 1200)
    pd = entry(pn, pin['id'])['data']
    assert abs(pd['x'] - .62) < .02 and abs(pd['y'] - .4) < .02, pd
    pn.click('[data-a="ct-undo"]'); settle(pn, 1500)
    pd = entry(pn, pin['id'])['data']
    assert abs(pd['x'] - .5) < .01 and abs(pd['y'] - .5) < .01, ('annuler remet le repère', pd)
    # générer à nouveau : les ajouts restent (par défaut)
    pn.click('[data-a="ct-regen"]'); top(pn)
    assert pn.locator(f'{TOP} input[name="keep"][value="items"]').is_checked()
    pn.click(f'{TOP} [data-ct-reseed]'); settle(pn, 300)
    left = french_left(pn); assert not left, f'générer (noah) : {left}'
    shot(pn, 'cartes_ed_regen_en_1366')
    seed0 = entry(pn, mid)['data']['gen']['seed']
    pn.locator(TOP).last.locator('[data-ok]').click(); settle(pn, 500)
    wait_saved(pn)
    d = entry(pn, mid)['data']
    assert d['gen']['seed'] != seed0 and d['grid']['cells'] != cells0
    assert any(l['text'] == 'Shrine' for l in d['labels']), 'l’étiquette ajoutée à la main reste'
    assert [s for s in d['symbols'] if s['id'] == chest[0]['id']], 'le symbole ajouté à la main reste'
    # conversion en hexagones, puis annulation
    pn.click('[data-a="ct-convert"]'); top(pn)
    pn.wait_for_selector(f'{TOP} [data-prev] svg', timeout=4000)
    shot(pn, 'cartes_ed_convert_en_1366')
    pn.locator(TOP).last.locator('[data-ok]').click(); settle(pn, 500)
    wait_saved(pn)
    d = entry(pn, mid)['data']
    assert d['grid']['kind'] == 'hex' and any(l['text'] == 'Shrine' for l in d['labels'])
    assert d['grid'].get('pal') == 'dungeon', d['grid'].get('pal')
    no_overflow(pn, 'donjon en hexagones')
    shot(pn, 'cartes_ed_hexdonjon_en_1366')
    pn.focus('.ct-pz'); pn.keyboard.press('Control+z'); wait_saved(pn)
    assert entry(pn, mid)['data']['grid']['kind'] == 'square'
    # nouvelle carte : donjon généré directement en hexagones
    pn.click('[data-a="ct-mode"][data-m=""]'); settle(pn, 500)
    pn.click('.view-h [data-a="map-new"]'); top(pn)
    pn.fill('#map-title', 'Hex Warrens')
    pn.click(f'{TOP} label:has(input[name="src"][value="dungeon"])'); settle(pn, 300)
    pn.click(f'{TOP} label:has(input[name="ggrid"][value="hex"])'); settle(pn, 400)
    pn.wait_for_selector(f'{TOP} [data-orient]:not([hidden])', timeout=3000)
    pn.locator(TOP).last.locator('[data-ok]').click()
    maybe_confirm(pn); settle(pn, 1200)
    hx = [x for x in api(pn, 'GET', f"/api/campaigns/{ST['cid']}/entries?type=map&full=1")['body']['items'] if x['title'] == 'Hex Warrens'][0]
    assert hx['data']['grid']['kind'] == 'hex' and '.' in decode(hx['data']['grid']['cells']), hx['data']['grid']['kind']
    pn.click('[data-a="ct-fog-all"][data-on="1"]'); settle(pn, 400)
    shot(pn, 'cartes_ed_hexdonjon_genere_en_1366')
    clean(pn); assert_clean(pn, 'éditeur PC')
    cn.close()


@test('cartes éditeur : téléphone en français — région en cases carrées, choisir une zone, la supprimer, Annuler / Rétablir (noah FR, 390 px)', real=True)
def t_editor_phone(b):
    cn, pn = open_gm(b, w=390, h=844, lang='fr')
    carte(pn)
    pn.click('.view-h [data-a="map-new"]'); top(pn)
    pn.fill('#map-title', 'Vallée carrée')
    pn.click(f'{TOP} label:has(input[name="src"][value="hex"])'); settle(pn, 400)
    assert pn.locator(f'{TOP} input[name="ggrid"][value="hex"]').is_checked(), 'une région se propose en hexagones'
    pn.click(f'{TOP} label:has(input[name="ggrid"][value="square"])'); settle(pn, 400)
    pn.fill(f'{TOP} #ct-seed', 'e2e-vallee'); settle(pn, 400)
    no_overflow(pn, 'nouvelle carte 390')
    shot(pn, 'cartes_ed_nouvelle_fr_390')
    pn.click(f'{TOP} label:has(input[name="vis"][value="private"])')
    pn.locator(TOP).last.locator('[data-ok]').click(); settle(pn, 1500)
    m = [x for x in api(pn, 'GET', f"/api/campaigns/{ST['cid']}/entries?type=map&full=1")['body']['items'] if x['title'] == 'Vallée carrée'][0]
    g = m['data']['grid']
    cells = decode(g['cells'])
    assert g['kind'] == 'square' and g.get('pal') == 'terrain' and re.search('[pfhm]', cells), (g['kind'], g.get('pal'))
    pn.click('[data-a="ct-mode"][data-m="draw"]'); settle(pn, 500)
    assert pn.locator('input[name="ct-pal"][value="terrain"]').is_checked(), 'palette « Extérieur »'
    no_overflow(pn, 'éditeur 390')
    issues = pn.evaluate(A11Y); assert not issues, issues
    shot(pn, 'cartes_ed_outils_fr_390', full_page=True)
    # une zone de montagne (ou de forêt) : la plus petite, pour qu'un toucher la choisisse entière
    target = 'm' if 'm' in cells else 'f'
    i = cells.index(target)
    fx, fy = ((i % g['cols']) + .5) / g['cols'], ((i // g['cols']) + .5) / g['rows']
    click_frac(pn, fx, fy)
    pn.wait_for_selector('.ct-selcard', timeout=4000)
    assert 'Zone' in pn.inner_text('.ct-selcard')
    shot(pn, 'cartes_ed_zone_fr_390', full_page=True)
    pn.click('.ct-selcard [data-a="ct-sel-del"]'); settle(pn, 300)
    wait_saved(pn)
    after = decode(entry(pn, m['id'])['data']['grid']['cells'])
    assert after[i] != target, 'la zone a pris le terrain d’à côté'
    assert sum(1 for k in range(len(cells)) if cells[k] != after[k]) >= 1
    # Annuler (bouton sous la carte) la rend ; Rétablir la retire
    btn = pn.locator('[data-a="ct-undo"]')
    assert btn.bounding_box()['height'] >= 35
    btn.click(); wait_saved(pn)
    assert decode(entry(pn, m['id'])['data']['grid']['cells']) == cells
    pn.click('[data-a="ct-redo"]'); wait_saved(pn)
    assert decode(entry(pn, m['id'])['data']['grid']['cells'])[i] != target
    # convertir en hexagones (feuille au téléphone)
    pn.click('[data-a="ct-convert"]'); top(pn)
    no_overflow(pn, 'conversion 390')
    shot(pn, 'cartes_ed_convert_fr_390')
    pn.locator(TOP).last.locator('[data-close]').first.click(); settle(pn, 300)
    clean(pn); assert_clean(pn, 'éditeur téléphone')
    cn.close()
