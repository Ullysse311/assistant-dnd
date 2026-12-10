# -*- coding: utf-8 -*-
"""Chantier D « Cartes » contre le VRAI serveur (run.py --real) : le MJ (noah, anglais, PC) génère une région en hexagones
et un donjon sous brouillard, dessine, révèle et prévient la table ; julien (français, téléphone) ne reçoit que les cases
révélées (API et écran) ; pose d'un repère au clavier et par formulaire (B-16) ; export PNG ; captures 390 / 1366 px,
FR / EN, MJ / joueur, thèmes clair, sombre et de personnage (copiées dans /tmp/ws-d-shots)."""
import os, re, shutil, tempfile
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

ST = {}
TOP = 'dialog.sheet[open]:not(.out)'
EXTRA = os.path.join(tempfile.gettempdir(), 'ws-d-shots')


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def open_as(b, user, w=1366, h=900, lang='fr'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang)
    login(p, user)
    p.wait_for_selector('.view-dashboard, .view-ecran-mj', timeout=10000)
    settle(p, 400)
    ST['cid'] = p.evaluate("location.hash.split('/')[2]")
    return ctx, p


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


def snap(p, name, full=False):
    path = shot(p, 'cartes_' + name, full_page=full)
    os.makedirs(EXTRA, exist_ok=True)
    shutil.copy(path, os.path.join(EXTRA, os.path.basename(path)))


def set_theme(p, theme):
    u = p.evaluate('window.__GDG.app.me?.username')
    ST.setdefault('theme0', {}).setdefault(u, p.evaluate('window.__GDG.prefs.userPrefs().theme'))
    p.evaluate('(t) => window.__GDG.prefs.setUserPrefs({ theme: t })', theme)
    settle(p, 400)


def done(ctx, p):
    u = p.evaluate('window.__GDG.app.me?.username')
    t0 = ST.get('theme0', {}).get(u)
    if t0 and p.evaluate('window.__GDG.prefs.userPrefs().theme') != t0:
        p.evaluate('(t) => window.__GDG.prefs.setUserPrefs({ theme: t })', t0)
        settle(p, 900)
    ctx.close()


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


def stage_click(p, fx, fy):
    loc = p.locator('.ct-pz')
    loc.scroll_into_view_if_needed()
    settle(p, 150)
    box = loc.bounding_box()
    p.mouse.click(box['x'] + box['width'] * fx, box['y'] + box['height'] * fy)
    settle(p, 250)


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


# ---------------------------------------------------------------------------------------------------------------
@test('cartes : région en hexagones sous brouillard — le MJ révèle et prévient ; julien ne reçoit que les cases révélées', real=True)
def t_hex(b):
    cn, pn = open_as(b, 'noah', lang='en')
    set_theme(pn, 'sombre')
    carte(pn)
    m = new_map(pn, 'The Western Marches', 'hex')
    ST['hex'] = m['id']
    assert m['data']['gen']['seed'] == 'e2e-hex' and m['data']['fog']['on'] is True, m['data'].get('gen')
    # après création : mode brouillard, outil « hexagone et voisins »
    pn.wait_for_selector('[data-a="ct-tool"][data-t="area"][aria-pressed="true"]', timeout=6000)
    left = french_left(pn); assert not left, f'carte (noah) : {left}'
    for fx, fy in ((.3, .35), (.36, .42), (.42, .5)):
        stage_click(pn, fx, fy)
    wait_saved(pn)
    n_btn = pn.inner_text('[data-a="ct-announce"]')
    assert re.search(r'\d+', n_btn) and int(re.search(r'\d+', n_btn).group()) >= 7, n_btn
    # pinceau « révéler » : un trait
    pn.click('[data-a="ct-tool"][data-t="reveal"]'); settle(pn, 200)
    box = pn.locator('.ct-pz').bounding_box()
    pn.mouse.move(box['x'] + box['width'] * .55, box['y'] + box['height'] * .3)
    pn.mouse.down()
    for k in range(12):
        pn.mouse.move(box['x'] + box['width'] * (.55 + k * .02), box['y'] + box['height'] * .3, steps=2)
    pn.mouse.up()
    wait_saved(pn)
    snap(pn, 'hex_noah_desktop_sombre')
    full = api(pn, 'GET', f"/api/campaigns/{ST['cid']}/entries/{m['id']}")['body']
    rev = decode(full['data']['fog']['rev'])
    shown = rev.count('r')
    assert 7 <= shown < len(rev), shown
    # voir comme les joueurs
    pn.click('label:has([data-a="ct-asplayers"])'); settle(pn, 500)
    assert pn.locator('.ct-svg .ct-fog').count() >= 1
    pn.click('label:has([data-a="ct-asplayers"])'); settle(pn, 300)
    # julien (téléphone, français) : seulement les cases révélées, ni graine ni notes
    cj, pj = open_as(b, 'julien', w=390, h=844)
    before = len([n for n in api(pj, 'GET', f"/api/notifications?campaign={ST['cid']}")['body']['items'] if n['kind'] == 'revealed' and n['payload'].get('entryId') == m['id']])
    pn.click('[data-a="ct-announce"]'); settle(pn, 1200)
    notes = [n for n in api(pj, 'GET', f"/api/notifications?campaign={ST['cid']}")['body']['items'] if n['kind'] == 'revealed' and n['payload'].get('entryId') == m['id']]
    assert len(notes) == before + 1, notes
    seen = api(pj, 'GET', f"/api/campaigns/{ST['cid']}/entries/{m['id']}")['body']
    cells = decode(seen['data']['grid']['cells'])
    assert 'gen' not in seen['data'] and 'notes' not in seen['data'] and 'rooms' not in seen['data']
    assert cells.count('?') == len(cells) - shown, (cells.count('?'), len(cells), shown)
    for i, ch in enumerate(cells):
        assert (ch == '?') == (rev[i] != 'r')
    carte(pj, m['id'])
    pj.wait_for_selector('.ct-pz .ct-svg', timeout=8000)
    assert pj.locator('[data-a="ct-mode"]').count() == 0, 'pas d’éditeur pour un joueur'
    assert pj.locator('.ct-svg .ct-fog').count() == 1
    desc = pj.inner_text('#ct-desc')
    # région en hexagones : « hexagones », pas « cases » (QA MJ-13)
    assert f'{shown} hexagones révélés' in desc, desc
    no_overflow(pj, 'hex julien mobile')
    issues = pj.evaluate(A11Y); assert not issues, issues
    snap(pj, 'hex_julien_mobile_clair', full=True)
    set_theme(pj, 'tobin')
    snap(pj, 'hex_julien_mobile_tobin')
    pj.set_viewport_size({'width': 1366, 'height': 900}); settle(pj, 500)
    no_overflow(pj, 'hex julien PC')
    snap(pj, 'hex_julien_desktop_tobin')
    # une case : son nom et son terrain (révélée) ou « Inexploré »
    stage_click(pj, .36, .42)
    pj.wait_for_selector('.ct-cell', timeout=5000)
    assert re.search(r'Hexagone \d{4}', pj.inner_text('.ct-cell'))
    for p in (pn, pj):
        clean(p); assert_clean(p, 'hex')
    done(cn, pn); done(cj, pj)


@test('cartes : écran de table — la carte révélée est cadrée sur la zone découverte et tient au-dessus du pied, en 720p (QA MJ-20)', real=True)
def t_tv_map(b):
    # autonome : sa propre région en hexagones, publiée et en partie révélée (la dernière carte révélée au groupe)
    cn, pn = open_as(b, 'noah', lang='en')
    B = f"/api/campaigns/{ST['cid']}"
    carte(pn)
    m = new_map(pn, 'TV framing marches', 'hex')
    pn.wait_for_selector('[data-a="ct-tool"][data-t="area"][aria-pressed="true"]', timeout=6000)
    for fx, fy in ((.3, .35), (.36, .42)):
        stage_click(pn, fx, fy)
    wait_saved(pn)
    full_w = float(pn.evaluate("document.querySelector('.ct-pz .ct-svg').viewBox.baseVal.width"))
    tok = api(pn, 'POST', B + '/display-tokens', {'label': 'TV e2e'})['body']
    # une carte de plateau laissée sur l'écran par un autre scénario passerait devant : on la retire
    st = api(pn, 'GET', f"/api/display/{tok['token']}")['body']
    if st.get('board'):
        api(pn, 'POST', f"{B}/entries/{st['board']['id']}/board", {'op': 'settings', 'tv': False})
        st = api(pn, 'GET', f"/api/display/{tok['token']}")['body']
    assert not st.get('board') and st['revealed'] and st['revealed']['id'] == m['id'], (st.get('board'), st.get('revealed', {}).get('title'))
    ctx, tv = new_page(b, w=1280, h=720, real=True, lang='en', hash='#/tv/' + tok['token'])
    tv.wait_for_selector('.tv-map svg', timeout=10000)
    settle(tv, 600)
    assert 'TV framing marches' in tv.inner_text('.tv-rev')
    # cadrée sur les hexagones révélés (plus un de marge) : bien moins large que la carte entière
    vb_w = float(tv.evaluate("document.querySelector('.tv-map svg').viewBox.baseVal.width"))
    assert 0 < vb_w < full_w * 0.8, (vb_w, full_w)
    box = tv.evaluate("(() => { const s = document.querySelector('.tv-map svg').getBoundingClientRect(); const f = document.querySelector('.tv-foot').getBoundingClientRect(); return { sb: s.bottom, ft: f.top, vh: innerHeight }; })()")
    assert box['sb'] <= box['ft'] + 1 and box['ft'] <= box['vh'], box
    snap(tv, 'tv_carte_720_en')
    ctx.close()
    # en combat (6 combattants) : l'ordre entier et la carte tiennent dans l'écran, en 1366×768 comme en 1920×1080
    c = api(pn, 'POST', B + '/combats', {'name': 'TV fit', 'combatants': [{'kind': 'npc', 'name': f'Goblin {i}', 'init': 20 - i, 'hp': 7} for i in range(1, 7)]})
    if c['status'] == 409:  # un combat laissé ouvert par un autre scénario : on le termine
        cur = api(pn, 'GET', B + '/combat')['body']['current']
        api(pn, 'POST', f"{B}/combats/{cur['id']}/ops", {'action': 'end'})
        c = api(pn, 'POST', B + '/combats', {'name': 'TV fit', 'combatants': [{'kind': 'npc', 'name': f'Goblin {i}', 'init': 20 - i, 'hp': 7} for i in range(1, 7)]})
    c = c['body']
    try:
        for w, h in ((1366, 768), (1920, 1080)):
            ctx, tv = new_page(b, w=w, h=h, real=True, lang='en', hash='#/tv/' + tok['token'])
            tv.wait_for_selector('.tv-order li', timeout=10000); tv.wait_for_selector('.tv-map svg', timeout=10000); settle(tv, 800)
            fit = tv.evaluate('''(() => { const g = document.querySelector('.tv-grid').getBoundingClientRect(); const o = document.querySelector('.tv-order').getBoundingClientRect();
              const rows = [...document.querySelectorAll('.tv-order li')].map((x) => x.getBoundingClientRect().bottom);
              const svg = document.querySelector('.tv-map svg').getBoundingClientRect(); const f = document.querySelector('.tv-foot').getBoundingClientRect();
              return { rows: Math.max(...rows), order: o.bottom, svg: svg.bottom, grid: g.bottom, foot: f.top, vh: innerHeight, n: rows.length }; })()''')
            snap(tv, f'tv_combat_carte_{w}_en')
            assert fit['n'] == 6 and fit['rows'] <= fit['order'] + 1 and fit['svg'] <= fit['grid'] + 1 and fit['grid'] <= fit['foot'] + 1 and fit['foot'] <= fit['vh'], (w, fit)
            ctx.close()
    finally:
        api(pn, 'POST', f"{B}/combats/{c['id']}/ops", {'action': 'end'})
        api(pn, 'DELETE', f"{B}/display-tokens/{tok['ref']}")
    clean(pn); assert_clean(pn, 'tv carte')
    done(cn, pn)


@test('cartes : donjon — pinceaux, pièce, étiquette, symbole secret, annuler/refaire, export PNG ; vue joueur sans secrets', real=True)
def t_dungeon(b):
    cn, pn = open_as(b, 'noah', lang='en')
    carte(pn)
    m = new_map(pn, 'Crypt of the Lich', 'dungeon')
    ST['dun'] = m['id']
    pn.click('[data-a="ct-mode"][data-m="draw"]'); settle(pn, 400)
    issues = pn.evaluate(A11Y); assert not issues, issues
    left = french_left(pn); assert not left, f'dessin (noah) : {left}'
    pn.click('[data-a="ct-tool"][data-t="water"]'); settle(pn, 150)
    stage_click(pn, .5, .5)
    wait_saved(pn)
    # pièce glissée
    pn.click('[data-a="ct-tool"][data-t="room"]'); settle(pn, 150)
    box = pn.locator('.ct-pz').bounding_box()
    pn.mouse.move(box['x'] + box['width'] * .05, box['y'] + box['height'] * .85); pn.mouse.down()
    pn.mouse.move(box['x'] + box['width'] * .15, box['y'] + box['height'] * .95, steps=6); pn.mouse.up()
    wait_saved(pn)
    after = api(pn, 'GET', f"/api/campaigns/{ST['cid']}/entries/{m['id']}")['body']
    assert len(after['data']['rooms']) == len(m['data']['rooms']) + 1
    # étiquette publique et symbole secret
    pn.click('[data-a="ct-tool"][data-t="label"]'); settle(pn, 150)
    stage_click(pn, .1, .9)
    top(pn); pn.fill(f'{TOP} #f-text', 'Old well room')
    pn.locator(TOP).last.locator('[data-ok]').click(); settle(pn, 400)
    pn.click('[data-a="ct-tool"][data-t="symbol"]'); settle(pn, 150)
    pn.select_option('#ct-sym', 'trap'); settle(pn, 200)
    assert pn.locator('[data-a="ct-symgm"]').is_checked(), 'un piège est secret par défaut'
    stage_click(pn, .12, .92)
    wait_saved(pn)
    d = api(pn, 'GET', f"/api/campaigns/{ST['cid']}/entries/{m['id']}")['body']['data']
    assert any(l['text'] == 'Old well room' for l in d['labels'])
    assert any(s['s'] == 'trap' and s.get('gm') for s in d['symbols'])
    # annuler / refaire
    n_rooms = len(d['rooms'])
    pn.click('[data-a="ct-undo"]'); settle(pn, 200)
    pn.click('[data-a="ct-undo"]'); settle(pn, 200)
    pn.click('[data-a="ct-undo"]'); settle(pn, 200)
    wait_saved(pn)
    assert len(api(pn, 'GET', f"/api/campaigns/{ST['cid']}/entries/{m['id']}")['body']['data']['rooms']) == n_rooms - 1
    pn.click('[data-a="ct-redo"]'); settle(pn, 200)
    pn.click('[data-a="ct-redo"]'); settle(pn, 200)
    pn.click('[data-a="ct-redo"]'); settle(pn, 200)
    wait_saved(pn)
    assert len(api(pn, 'GET', f"/api/campaigns/{ST['cid']}/entries/{m['id']}")['body']['data']['rooms']) == n_rooms
    snap(pn, 'donjon_noah_dessin_desktop')
    # brouillard : toute la salle de l'étiquette
    pn.click('[data-a="ct-mode"][data-m="fog"]'); settle(pn, 300)
    pn.click('[data-a="ct-tool"][data-t="area"]'); settle(pn, 150)
    stage_click(pn, .1, .9)
    wait_saved(pn)
    snap(pn, 'donjon_noah_brouillard_desktop')
    # export PNG
    with pn.expect_download() as dl:
        pn.click('[data-a="ct-png"]')
    assert dl.value.suggested_filename.endswith('.png')
    path = dl.value.path()
    assert os.path.getsize(path) > 20000, os.path.getsize(path)
    shutil.copy(path, os.path.join(EXTRA, 'cartes_export_noah.png'))
    pn.click('[data-a="ct-mode"][data-m=""]'); settle(pn, 600)
    # julien : la salle révélée et l'étiquette, jamais le piège ni les numéros de salle
    cj, pj = open_as(b, 'julien', w=390, h=844)
    seen = api(pj, 'GET', f"/api/campaigns/{ST['cid']}/entries/{m['id']}")['body']['data']
    assert [l['text'] for l in seen['labels']] == ['Old well room'], seen['labels']
    assert not any(s.get('gm') for s in seen['symbols'])
    carte(pj, m['id'])
    pj.wait_for_selector('.ct-svg text.ct-label', timeout=8000)
    assert 'Old well room' in pj.inner_html('.ct-pz')
    assert 'ct-sym gm' not in pj.inner_html('.ct-pz')
    set_theme(pj, 'sombre')
    no_overflow(pj, 'donjon julien mobile')
    snap(pj, 'donjon_julien_mobile_sombre', full=True)
    with pj.expect_download() as dl:
        pj.click('[data-a="ct-png"]')
    shutil.copy(dl.value.path(), os.path.join(EXTRA, 'cartes_export_julien.png'))
    for p in (pn, pj):
        clean(p); assert_clean(p, 'donjon')
    done(cn, pn); done(cj, pj)


@test('cartes : B-16 — repère posé au clavier (flèches + Entrée) et par formulaire (position en %)', real=True)
def t_keyboard(b):
    cj, pj = open_as(b, 'julien', w=390, h=844)
    carte(pj, ST.get('hex'))
    pj.click('[data-a="map-mode"][data-m="pin"]'); settle(pj, 300)
    assert pj.locator('[data-a="map-pos-form"]').count() == 1
    pj.focus('.ct-pz'); settle(pj, 100)
    for _ in range(5):
        pj.keyboard.press('ArrowRight'); settle(pj, 60)
    pj.keyboard.press('Shift+ArrowDown'); settle(pj, 150)
    assert pj.locator('.ct-kcur').count() == 1
    pj.keyboard.press('Enter')
    top(pj)
    pj.fill(f'{TOP} #f-title', 'Gué au clavier')
    pj.locator(TOP).last.locator('[data-ok]').click(); settle(pj, 1000)
    pins = api(pj, 'GET', f"/api/campaigns/{ST['cid']}/entries?type=pin&parent={ST.get('hex')}&full=1")['body']['items']
    k = [x for x in pins if x['title'] == 'Gué au clavier'][0]
    assert abs(k['data']['x'] - .6) < .01 and abs(k['data']['y'] - .6) < .01, k['data']
    # par formulaire
    pj.click('[data-a="map-mode"][data-m="pin"]'); settle(pj, 300)
    pj.click('[data-a="map-pos-form"]')
    top(pj)
    pj.fill(f'{TOP} #f-x', '25'); pj.fill(f'{TOP} #f-y', '75')
    pj.locator(TOP).last.locator('[data-ok]').click(); settle(pj, 500)
    top(pj)
    pj.fill(f'{TOP} #f-title', 'Repère saisi')
    pj.locator(TOP).last.locator('[data-ok]').click(); settle(pj, 1000)
    pins = api(pj, 'GET', f"/api/campaigns/{ST['cid']}/entries?type=pin&parent={ST.get('hex')}&full=1")['body']['items']
    k = [x for x in pins if x['title'] == 'Repère saisi'][0]
    assert abs(k['data']['x'] - .25) < .001 and abs(k['data']['y'] - .75) < .001, k['data']
    snap(pj, 'clavier_julien_mobile')
    clean(pj); assert_clean(pj, 'clavier')
    cj.close()
    # le MJ en anglais : aucun texte français dans le formulaire de position
    cn, pn = open_as(b, 'noah', lang='en')
    carte(pn, ST.get('hex'))
    pn.click('[data-a="map-mode"][data-m="pin"]'); settle(pn, 300)
    pn.click('[data-a="map-pos-form"]'); top(pn)
    left = french_left(pn); assert not left, f'position (noah) : {left}'
    pn.locator(TOP).last.locator('[data-close]').first.click(); settle(pn, 300)
    clean(pn); assert_clean(pn, 'clavier noah')
    cn.close()


@test('cartes : captures FR/EN, 390/1366, MJ et joueur, thèmes clair / sombre / personnage ; création au téléphone', real=True)
def t_shots(b):
    cn, pn = open_as(b, 'noah', w=390, h=844, lang='en')
    carte(pn)
    m = new_map(pn, 'Goblin Cave', 'cave')
    settle(pn, 600)
    no_overflow(pn, 'grotte noah mobile')
    snap(pn, 'grotte_noah_mobile_brouillard', full=True)
    pn.click('[data-a="ct-mode"][data-m="draw"]'); settle(pn, 400)
    no_overflow(pn, 'grotte noah mobile dessin')
    issues = pn.evaluate(A11Y); assert not issues, issues
    snap(pn, 'grotte_noah_mobile_dessin', full=True)
    pn.set_viewport_size({'width': 1366, 'height': 900}); settle(pn, 500)
    no_overflow(pn, 'grotte noah PC')
    snap(pn, 'grotte_noah_desktop_dessin')
    for th in ('clair', 'sombre', 'forge'):
        set_theme(pn, th)
        carte(pn, ST.get('hex'))
        snap(pn, f'hex_noah_desktop_{th}')
    clean(pn); assert_clean(pn, 'captures noah')
    done(cn, pn)
    cj, pj = open_as(b, 'julien', w=1366, h=900)
    carte(pj, ST.get('dun'))
    snap(pj, 'donjon_julien_desktop')
    carte(pj, m['id'])
    assert pj.locator('.ct-svg .ct-fog').count() == 1, 'grotte toute cachée'
    snap(pj, 'grotte_julien_desktop_cachee')
    clean(pj); assert_clean(pj, 'captures julien')
    cj.close()


@test('cartes : lecture hors ligne (copie de la projection sur l’appareil), effacée à la déconnexion', real=True)
def t_offline(b):
    if not ST.get('hex'):
        # 4.0 (finitions-b) : scénario relancé seul (filtre « lecture hors ligne ») : sa propre région, au lieu d'attendre
        # celle du premier scénario du fichier (sinon .ct-pz n'apparaît jamais : aucune carte)
        cn, pn = open_as(b, 'noah')
        carte(pn)
        ST['hex'] = new_map(pn, 'Région hors ligne', 'hex', fog=False)['id']
        cn.close()
    cj, pj = open_as(b, 'julien', w=390, h=844)
    carte(pj, ST.get('hex'))
    pj.wait_for_selector('.ct-pz .ct-svg', timeout=8000)
    uid = pj.evaluate('window.__GDG.app.me.id')
    key = f"gdg.draft:{uid}:{ST['cid']}:carte-copie"
    copy = pj.evaluate('(k) => JSON.parse(localStorage.getItem(k) || "null")', key)
    assert copy and copy['maps'], 'copie enregistrée'
    blob = str(copy)
    assert "'gen'" not in blob and 'e2e-hex' not in blob, 'la copie est la projection reçue (sans graine)'
    # rechargement en ligne, puis coupure du réseau avant d'ouvrir la carte
    go(pj, f"#/c/{ST['cid']}/dashboard")
    pj.reload(); pj.wait_for_selector('body.ready'); pj.wait_for_selector('.view-dashboard', timeout=10000); settle(pj, 600)
    cj.set_offline(True)
    carte(pj, ST.get('hex'))
    pj.wait_for_selector('.ct-offline', timeout=8000)
    assert pj.locator('.ct-pz .ct-svg').count() == 1, 'carte lue depuis la copie'
    snap(pj, 'horsligne_julien_mobile')
    cj.set_offline(False); settle(pj, 1500)
    # déconnexion (action globale « logout ») : la copie disparaît (appareil partagé)
    pj.evaluate("() => { const b = document.createElement('button'); b.dataset.a = 'logout'; document.body.appendChild(b); b.click(); b.remove(); }")
    pj.wait_for_selector('form[data-form="login"]', timeout=8000)
    assert pj.evaluate('(k) => localStorage.getItem(k)', key) is None, 'copie effacée à la déconnexion'
    cj.close()
