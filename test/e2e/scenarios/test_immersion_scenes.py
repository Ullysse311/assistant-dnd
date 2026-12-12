# -*- coding: utf-8 -*-
"""Immersion autour de la table (4.0, lot E, chantier immersion-scenes ; vrai serveur : run.py --real).
1. Scène illustrée : le MJ attache une image et un titre à une scène du plan (éditeur), lance la session et commence la
   scène : l'écran de table la montre en plein écran (caméra lente, titre lisible sur un voile calculé : contraste AA
   mesuré sur l'image), le téléphone du joueur montre « Scène en cours » ; jamais le titre ni les notes du plan ; la régie
   « Revenir à la carte » puis « Montrer la scène » ; la scène suivante sans image efface tout (image refusée ensuite).
2. Documents montrés en grand : une lettre (feuille, sceau qui se brise une seule fois sur cet écran), un PNJ (portrait
   encadré) et un lieu (vue) dans trois apparences ; texte réel, sélectionnable, lisible de loin.
3. Mode immersion du joueur (téléphone 390) : demande de jet du MJ en tête, mon tour (pastilles, fin du tour), scène,
   fiche réduite ; nuit par défaut, « Jour » ; sortie par Échap.
4. Animations réduites : image fixe et fondu à l'écran, document sans entrée animée, aucune caméra sur le téléphone ;
   réglage « Mouvements de caméra » du joueur respecté."""
import base64, os, shutil
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, PASSWORD

CID = {}
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'shots', 'immersion-scenes')
os.makedirs(OUT, exist_ok=True)
CAPTION = 'Le moulin sous l’orage'


def snap(p, name, full=False):
    path = shot(p, 'imm_' + name, full_page=full)
    try:
        shutil.copy(path, os.path.join(OUT, name + '.png'))
    except OSError:
        pass


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def status_of(p, url):
    return p.evaluate("async (u) => (await fetch(u, { credentials: 'same-origin' })).status", url)


# images dessinées dans le navigateur : un moulin au crépuscule (brume claire en bas : le voile doit compenser), un
# portrait, une vue de village
ART_JS = """async ([kind]) => {
  const c = document.createElement('canvas'); c.width = 1600; c.height = 900; const g = c.getContext('2d');
  if (kind === 'moulin') {
    const sky = g.createLinearGradient(0, 0, 0, 900); sky.addColorStop(0, '#24324f'); sky.addColorStop(.55, '#d98a4e'); sky.addColorStop(1, '#f1dcb8'); g.fillStyle = sky; g.fillRect(0, 0, 1600, 900);
    g.fillStyle = '#3b4a3a'; g.beginPath(); g.moveTo(0, 640); g.bezierCurveTo(400, 560, 900, 700, 1600, 600); g.lineTo(1600, 900); g.lineTo(0, 900); g.fill();
    g.fillStyle = '#1b1715'; g.fillRect(980, 330, 150, 330); g.beginPath(); g.moveTo(960, 340); g.lineTo(1055, 230); g.lineTo(1150, 340); g.fill();
    g.save(); g.translate(1055, 300); g.strokeStyle = '#1b1715'; g.lineWidth = 16; for (let i = 0; i < 4; i++) { g.rotate(Math.PI / 2); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, 230); g.stroke(); } g.restore();
    g.fillStyle = '#ffd27a'; g.fillRect(1040, 420, 30, 44);
    const fog = g.createLinearGradient(0, 640, 0, 900); fog.addColorStop(0, 'rgba(245,235,220,0)'); fog.addColorStop(1, 'rgba(245,235,220,.95)'); g.fillStyle = fog; g.fillRect(0, 600, 1600, 300);
  } else if (kind === 'portrait') {
    c.width = 900; c.height = 1100;
    const bg = g.createRadialGradient(450, 420, 60, 450, 520, 700); bg.addColorStop(0, '#6d5a7a'); bg.addColorStop(1, '#1e1a24'); g.fillStyle = bg; g.fillRect(0, 0, 900, 1100);
    g.fillStyle = '#2b2230'; g.beginPath(); g.ellipse(450, 1050, 360, 320, 0, Math.PI, 0); g.fill();
    g.fillStyle = '#d9b48f'; g.beginPath(); g.ellipse(450, 470, 150, 190, 0, 0, 7); g.fill();
    g.fillStyle = '#3a2a22'; g.beginPath(); g.ellipse(450, 360, 175, 130, 0, Math.PI, 0); g.fill();
    g.fillStyle = '#c9a227'; g.beginPath(); g.arc(450, 760, 26, 0, 7); g.fill();
  } else {
    const sky = g.createLinearGradient(0, 0, 0, 900); sky.addColorStop(0, '#8fb3d9'); sky.addColorStop(1, '#e8eef2'); g.fillStyle = sky; g.fillRect(0, 0, 1600, 900);
    g.fillStyle = '#5f7f4f'; g.fillRect(0, 620, 1600, 280);
    for (let i = 0; i < 7; i++) { const x = 160 + i * 200; g.fillStyle = ['#b5654a', '#8f4f3a', '#c07a55'][i % 3]; g.beginPath(); g.moveTo(x - 70, 520); g.lineTo(x, 440); g.lineTo(x + 70, 520); g.fill(); g.fillStyle = '#e9dcc4'; g.fillRect(x - 60, 520, 120, 110); }
  }
  const d = c.toDataURL('image/png'); return d.slice(d.indexOf(',') + 1);
}"""


def art_png(p, kind):
    return base64.b64decode(p.evaluate(ART_JS, [kind]))


UPLOAD_JS = """async ([b64, name, vis]) => {
  const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  const fd = new FormData(); fd.append('file', new Blob([u], { type: 'image/png' }), name + '.png'); fd.append('name', name); fd.append('visibility', vis);
  const cid = location.hash.split('/')[2];
  const r = await fetch('/api/campaigns/' + cid + '/assets', { method: 'POST', credentials: 'same-origin', headers: { 'X-Grimoire': '1' }, body: fd });
  return (await r.json()).id;
}"""


def upload(p, kind, name, vis='group'):
    return p.evaluate(UPLOAD_JS, [base64.b64encode(art_png(p, kind)).decode(), name, vis])


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'status of 403' not in e and 'status of 409' not in e and 'status of 404' not in e
                   and 'fonts.g' not in e and 'Content Security Policy' not in e]


def open_as(b, user, w=390, h=844, lang='fr', reduced=True, touch=False):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang, reduced=reduced, touch=touch)
    for attempt in range(3):
        p.wait_for_selector('form[data-form="login"]')
        p.fill('#f-username', user); p.fill('#f-password', PASSWORD)
        p.click('form[data-form="login"] button[type="submit"]')
        try:
            p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=8000)
            break
        except Exception:  # noqa: BLE001
            if attempt == 2:
                raise
            p.wait_for_timeout(5000)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    CID['id'] = p.evaluate("location.hash.split('/')[2]")
    settle(p, 400)
    return ctx, p


def B():
    return f"/api/campaigns/{CID['id']}"


def view(p, name):
    go(p, f"#/c/{CID['id']}/{name}")
    settle(p, 600)


def reset(p):
    for s in api(p, 'GET', B() + '/sessions/live')['body']['items']:
        api(p, 'POST', f"{B()}/sessions/{s['id']}/end", {})
    cur = api(p, 'GET', B() + '/combat')['body']['current']
    if cur:
        api(p, 'POST', f"{B()}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
    for body in ({'action': 'black', 'on': False}, {'action': 'quiet'}, {'action': 'hide'}, {'action': 'timer', 'minutes': 0}, {'action': 'queue', 'op': 'clear'}):
        api(p, 'POST', B() + '/regie', body)
    api(p, 'PATCH', B(), {'settings': {'immersion': {'autoScene': True, 'tvMouvement': True}}})


def tobin(p):
    return next(c for c in api(p, 'GET', B() + '/characters')['body']['items'] if c['mine'] and c['name'].startswith('Tobin'))


def ready_player(pJ, sid):
    """Tobin à 35 PV, personnage actif, inscrit à la session en cours ; le mode Soirée s'ouvre."""
    t = tobin(pJ)
    C = f"{B()}/characters/{t['id']}"
    if (t['sheet'].get('combat') or {}).get('active'):
        api(pJ, 'POST', C + '/actions', {'action': 'combatEnd', 'args': {'recover': False}})
    api(pJ, 'POST', C + '/actions', {'action': 'setHp', 'args': {'value': 35}})
    pJ.evaluate("(p) => window.__GDG.prefs.setUserPrefs(p)", {'dice': 'app'})
    pJ.evaluate("([c, id]) => window.__GDG.prefs.setCampaignPrefs(c, { activeCharacter: id })", [CID['id'], t['id']])
    api(pJ, 'POST', f"{B()}/sessions/{sid}/join", {'characterId': t['id']})
    view(pJ, 'dashboard')
    pJ.evaluate("(c) => window.__GDG.store.invalidate('/api/campaigns/' + c + '/sessions')", CID['id'])
    pJ.wait_for_selector('.sv-mode', timeout=10000)
    return t['id']


def open_tv(b, token, w=1920, h=1080, reduced=False):
    ctx, tv = new_page(b, w=w, h=h, real=True, hash='#/tv/' + token, reduced=reduced)
    tv.wait_for_selector('.tv[data-key="tv"], .tv-scene', timeout=10000)
    settle(tv, 800)
    return ctx, tv


def no_secret(p, label):
    txt = p.evaluate("document.body.innerText + ' ' + Array.from(document.querySelectorAll('[alt],[aria-label],[title]')).map((e) => (e.getAttribute('alt') || '') + (e.getAttribute('aria-label') || '') + (e.getAttribute('title') || '')).join(' ')")
    assert 'SECRET-' not in txt, f'{label} : {txt[:400]}'


# contraste du titre mesuré sur l'image elle-même : chaque pixel sous le titre, recouvert du voile (--fond à l'opacité
# calculée par le client), contre la couleur du titre ; 98 % des pixels au moins à 4,5:1 (tolérance de voileRequis)
CONTRASTE_JS = """async () => {
  const sec = document.querySelector('.scn-tv'); const h = document.getElementById('scn-tv-t'); const img = document.querySelector('.scn-entre .scn-tv-img');
  if (!sec || !h || !img) return null;
  if (!img.complete) await new Promise((r) => { img.onload = r; img.onerror = r; });
  const cv = document.createElement('canvas'); cv.width = 1; cv.height = 1; const g1 = cv.getContext('2d', { willReadFrequently: true });
  const rgb = (c) => { g1.clearRect(0, 0, 1, 1); g1.fillStyle = '#000'; g1.fillStyle = c; g1.fillRect(0, 0, 1, 1); const d = g1.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2]]; };
  const probe = document.createElement('div'); probe.style.background = 'var(--fond)'; sec.appendChild(probe);
  const fond = rgb(getComputedStyle(probe).backgroundColor); probe.remove();
  const texte = rgb(getComputedStyle(h).color);
  const a = Number(getComputedStyle(sec).getPropertyValue('--scn-voile-a'));
  const W = innerWidth, H = innerHeight; const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true });
  const s = Math.max(W / img.naturalWidth, H / img.naturalHeight); const dw = img.naturalWidth * s, dh = img.naturalHeight * s;
  g.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
  const r = h.getBoundingClientRect();
  const px = g.getImageData(Math.max(0, r.left | 0), Math.max(0, r.top | 0), Math.max(1, r.width | 0), Math.max(1, r.height | 0)).data;
  const lum = (c) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (x, y) => { const [m, n] = [lum(x), lum(y)].sort((p, q) => q - p); return (m + 0.05) / (n + 0.05); };
  let bad = 0, n = 0, min = 99;
  for (let i = 0; i < px.length; i += 16) { const b = [0, 1, 2].map((k) => fond[k] * a + px[i + k] * (1 - a)); const q = ratio(texte, b); n++; if (q < 4.5) bad++; if (q < min) min = q; }
  return { a, bad: bad / n, min, top: r.top / H, voile: sec.dataset.voile };
}"""


# ------------------------------------------------------------------------------------------------ 1
@test('immersion · scène illustrée : image attachée par le MJ, montrée à l’écran avec son titre (contraste AA), « Scène en cours » du joueur, régie', real=True)
def t_scene(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900)
    cJ, pJ = open_as(b, 'julien', reduced=False)
    reset(pN)
    tok = None
    ctxs = []
    try:
        plan = api(pN, 'POST', B() + '/scenes', {'title': 'Plan immersion', 'scenes': [
            {'title': 'SECRET-TITRE du moulin', 'notes': 'SECRET-NOTES le meunier ment'}, {'title': 'Deuxième scène'}]})['body']
        sc1 = plan['scenes'][0]['id']
        # le MJ attache l'image et le titre montré à la table depuis l'éditeur de la scène
        view(pN, f"scenes/{plan['id']}")
        pN.click(f'[data-a="sc-edit"][data-id="{sc1}"]')
        pN.wait_for_selector('dialog[open] [data-ill-file]', state='attached', timeout=8000)
        pN.set_input_files('dialog[open] [data-ill-file]', files=[{'name': 'moulin.png', 'mimeType': 'image/png', 'buffer': art_png(pN, 'moulin')}])
        pN.wait_for_selector('dialog[open] .scn-ill-vig img', timeout=10000)
        pN.fill('dialog[open] [name="caption"]', CAPTION)
        snap(pN, 'editeur_scene_1366')
        pN.click('dialog[open] [data-ok]')
        pN.wait_for_selector('dialog[open] [data-ill-file]', state='detached', timeout=8000)
        p1 = api(pN, 'GET', f"{B()}/scenes/{plan['id']}")['body']
        assert p1['scenes'][0]['image'] and p1['scenes'][0]['caption'] == CAPTION, p1['scenes'][0]
        img_id = p1['scenes'][0]['image']
        # le fichier reste réservé aux MJ : le joueur ne l'atteint pas par la route des fichiers
        assert status_of(pJ, f"{B()}/assets/{img_id}") in (403, 404)

        tok = api(pN, 'POST', B() + '/display-tokens', {'label': 'Immersion'})['body']
        ctx, tv = open_tv(b, tok['token'])
        ctxs.append(ctx)
        s = api(pN, 'POST', B() + '/sessions', {'title': 'Session du moulin'})['body']
        ready_player(pJ, s['id'])
        assert pJ.locator('.scn-j').count() == 0, 'rien avant le geste du MJ'
        # le MJ commence la scène depuis son plan : elle se montre toute seule (réglage par défaut)
        api(pN, 'POST', f"{B()}/scenes/{plan['id']}/ops", {'op': 'start', 'args': {'scene': sc1}})
        tv.wait_for_selector('.scn-tv #scn-tv-t', timeout=12000)
        tv.wait_for_function("document.querySelector('.scn-tv')?.dataset.voile === 'mesure'", timeout=8000)
        tv.wait_for_timeout(2200)
        assert tv.inner_text('#scn-tv-t') == CAPTION
        assert 'Session du moulin' in tv.text_content('.scn-tv-bas')
        assert tv.locator('.scn-tv-img.scn-kb').count() >= 1, 'caméra lente'
        kb = tv.evaluate("(() => { const i = document.querySelector('.scn-entre .scn-tv-img'); return { cls: i.className, anim: getComputedStyle(i).animationName, motion: document.documentElement.dataset.motion, style: i.getAttribute('style') }; })()")
        assert kb['anim'] == 'scn-kb', kb
        m = tv.evaluate(CONTRASTE_JS)
        assert m and m['voile'] == 'mesure' and m['bad'] <= 0.02 and m['top'] > 0.55, m
        no_secret(tv, 'écran de table')
        snap(tv, 'scene_tv_1920')
        # le téléphone du joueur : « Scène en cours », l'image et le titre montré à la table, rien du plan
        pJ.wait_for_selector('.sv-mode .scn-j', timeout=10000)
        pJ.wait_for_function("(() => { const i = document.querySelector('.scn-j-img'); return i && i.complete && i.naturalWidth > 0; })()", timeout=8000)
        assert CAPTION in pJ.inner_text('.scn-j') and pJ.locator('.scn-j-tv').count() == 1
        assert pJ.locator('.sv-head [data-a="imm-enter"]').count() == 1 and pJ.locator('.scn-j [data-a="imm-enter"]').count() == 0
        no_secret(pJ, 'joueur')
        sc = api(pJ, 'GET', B() + '/regie/scene')['body']['scene']
        assert sc and sc['tv'] and sc['title'] == CAPTION and status_of(pJ, sc['image']) == 200, sc
        pJ.locator('.scn-j').scroll_into_view_if_needed(); settle(pJ, 400)
        snap(pJ, 'scene_joueur_390')
        # la régie : « Revenir à la carte », la scène reste celle des téléphones ; « Montrer la scène » la remet
        view(pN, 'ecran-mj')
        pN.wait_for_selector('[data-key="rg-scn"] [data-a="rg-scn-back"]', timeout=10000)
        assert CAPTION in pN.inner_text('[data-key="rg-scn"]') and 'SECRET-TITRE' in pN.inner_text('[data-key="rg-scn"]')
        pN.locator('[data-key="rg-scn"]').scroll_into_view_if_needed(); settle(pN, 300)
        snap(pN, 'regie_scene_1366')
        pN.click('[data-key="rg-scn"] [data-a="rg-scn-back"]')
        tv.wait_for_selector('.scn-tv', state='detached', timeout=8000)
        pJ.wait_for_function("document.querySelector('.scn-j') && !document.querySelector('.scn-j-tv')", timeout=8000)
        assert status_of(pJ, sc['image']) == 200, 'toujours la scène en cours des téléphones'
        pN.wait_for_selector('[data-key="rg-scn"] [data-a="rg-scn-show"]', timeout=8000)
        pN.click('[data-key="rg-scn"] [data-a="rg-scn-show"]')
        tv.wait_for_selector('.scn-tv #scn-tv-t', timeout=8000)
        # transition : la scène suivante, sans image, efface la scène (écran, téléphones, image refusée)
        api(pN, 'POST', f"{B()}/scenes/{plan['id']}/ops", {'op': 'next'})
        tv.wait_for_selector('.scn-tv', state='detached', timeout=8000)
        pJ.wait_for_selector('.scn-j', state='detached', timeout=8000)
        assert status_of(pJ, sc['image']) == 404
        assert api(pJ, 'POST', B() + '/regie', {'action': 'scene', 'plan': plan['id'], 'scene': sc1})['status'] == 403
        for p, label in ((tv, 'écran'), (pJ, 'joueur'), (pN, 'MJ')):
            clean(p); assert_clean(p, label)
    finally:
        if tok:
            api(pN, 'DELETE', f"{B()}/display-tokens/{tok['ref']}")
        reset(pN)
        for c in ctxs:
            c.close()
        cJ.close(); cN.close()


# ------------------------------------------------------------------------------------------------ 2
LETTRE = ('Au porteur de ce pli,\n\nLe meunier n’est pas celui qu’il prétend. Sous la troisième meule, une trappe mène aux '
          'caves où l’on entrepose ce qui ne doit pas voir le jour. Venez seuls, à la tombée de la nuit, quand la cloche '
          'aura sonné deux fois. Brûlez ce message après l’avoir lu.\n\nUn ami qui vous veut du bien.')


@test('immersion · documents montrés en grand : lettre scellée (sceau brisé une fois), portrait, vue, trois apparences', real=True)
def t_docs(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900)
    reset(pN)
    tok = None
    ctxs = []
    try:
        api(pN, 'POST', B() + '/sessions', {'title': 'Session des documents'})
        tok = api(pN, 'POST', B() + '/display-tokens', {'label': 'Documents'})['body']
        ctx, tv = open_tv(b, tok['token'])
        ctxs.append(ctx)
        lettre = api(pN, 'POST', B() + '/entries', {'type': 'handout', 'title': 'Un pli sans signature', 'body': LETTRE, 'visibility': 'group'})['body']
        assert api(pN, 'POST', B() + '/regie', {'action': 'show', 'entryId': lettre['id']})['status'] == 200
        tv.wait_for_selector('.tv-rev .dg-doc.dg-lettre', timeout=12000)
        assert tv.locator('.dg-sceau.dg-brise-joue').count() == 1, 'le sceau se brise à la première ouverture'
        assert tv.locator('.cin-tv-m[data-cin-moment="reveal"]').count() == 0, 'pas de parchemin par-dessus'
        tv.wait_for_timeout(2600)
        txt = tv.inner_text('.dg-doc')
        assert 'Un pli sans signature' in txt and 'troisième meule' in txt, txt
        st = tv.evaluate("(() => { const e = document.querySelector('.dg-texte'); const c = getComputedStyle(e); return { sel: c.userSelect, fs: parseFloat(c.fontSize) }; })()")
        assert st['sel'] != 'none' and st['fs'] >= 24, st
        snap(tv, 'document_lettre_topo_1920')
        # le même écran rouvert : le sceau ne se brise plus (déjà ouvert sur cet écran)
        tv.reload(); tv.wait_for_selector('.tv-rev .dg-doc.dg-lettre', timeout=12000); settle(tv, 600)
        assert tv.locator('.dg-sceau.dg-brise-joue').count() == 0 and tv.locator('.dg-sceau.dg-brise').count() == 1
        # un PNJ (portrait encadré) dans l'apparence « codex », un lieu (vue) dans « enseigne »
        por = upload(pN, 'portrait', 'portrait-aldra')
        npc = api(pN, 'POST', B() + '/entries', {'type': 'npc', 'title': 'Aldra la meunière', 'body': 'Farine aux mains, regard qui fuit.', 'visibility': 'group', 'data': {'portrait': por}})['body']
        tv.evaluate("window.__GDG.theme.setPreview({ apparence: 'codex' })"); settle(tv, 800)
        api(pN, 'POST', B() + '/regie', {'action': 'show', 'entryId': npc['id']})
        tv.wait_for_selector('.tv-rev-npc .dg-doc.dg-portrait', timeout=12000)
        tv.wait_for_function("(() => { const i = document.querySelector('.dg-portrait img'); return i && i.complete && i.naturalWidth > 0; })()", timeout=8000)
        tv.wait_for_timeout(1800)
        assert 'Aldra la meunière' in tv.inner_text('.dg-plaque')
        snap(tv, 'document_portrait_codex_1920')
        vue = upload(pN, 'village', 'vue-village')
        place = api(pN, 'POST', B() + '/entries', {'type': 'place', 'title': 'Le hameau des Brumes', 'body': 'Sept maisons serrées autour du gué.', 'visibility': 'group', 'data': {'portrait': vue}})['body']
        tv.evaluate("window.__GDG.theme.setPreview({ apparence: 'enseigne' })"); settle(tv, 800)
        api(pN, 'POST', B() + '/regie', {'action': 'show', 'entryId': place['id']})
        tv.wait_for_selector('.tv-rev-place .dg-doc.dg-vue', timeout=12000)
        tv.wait_for_timeout(1800)
        snap(tv, 'document_vue_enseigne_1920')
        no_secret(tv, 'écran')
        clean(tv); assert_clean(tv, 'écran')
    finally:
        if tok:
            api(pN, 'DELETE', f"{B()}/display-tokens/{tok['ref']}")
        reset(pN)
        for c in ctxs:
            c.close()
        cN.close()


# ------------------------------------------------------------------------------------------------ 3
@test('immersion · mode immersion du joueur (390) : demande de jet, mon tour, scène, fiche réduite, nuit et jour, sortie', real=True)
def t_joueur(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900)
    cJ, pJ = open_as(b, 'julien', reduced=False, touch=True)
    reset(pN)
    try:
        img = upload(pN, 'moulin', 'moulin-imm', 'gm')
        plan = api(pN, 'POST', B() + '/scenes', {'title': 'Plan joueur', 'scenes': [{'title': 'SECRET-TITRE', 'image': img, 'caption': CAPTION}]})['body']
        s = api(pN, 'POST', B() + '/sessions', {'title': 'Session du moulin'})['body']
        tid = ready_player(pJ, s['id'])
        api(pN, 'POST', f"{B()}/scenes/{plan['id']}/ops", {'op': 'start', 'args': {'scene': plan['scenes'][0]['id']}})
        pJ.wait_for_selector('.sv-mode .scn-j', timeout=10000)
        # entrer : depuis l'en-tête du mode Soirée
        pJ.click('.sv-head [data-a="imm-enter"]')
        pJ.wait_for_selector('.imm', timeout=10000)
        pJ.wait_for_function("document.documentElement.dataset.mode === 'nuit'", timeout=5000)
        assert pJ.locator('#top').count() == 0 or not pJ.is_visible('#top'), 'aucun menu'
        assert CAPTION in pJ.inner_text('.imm-scene')
        assert pJ.locator('.imm-fiche .imm-pv-n').inner_text().strip() == '35'
        # le MJ demande un jet ; un combat commence, c'est à Tobin
        api(pN, 'POST', B() + '/roll-requests', {'check': {'type': 'skill', 'id': 'perception'}, 'targets': [tid], 'dc': 12})
        pJ.wait_for_selector('.imm-demandes', timeout=10000)
        c = api(pN, 'POST', B() + '/combats', {'name': 'Moulin', 'combatants': [
            {'kind': 'pc', 'characterId': tid, 'init': 25}, {'kind': 'npc', 'name': 'Goblin 1', 'init': 5, 'hp': 7}]})['body']
        if c.get('turnId') != next(x['id'] for x in c['order'] if x.get('characterId') == tid):
            api(pN, 'POST', f"{B()}/combats/{c['id']}/ops", {'action': 'next', 'args': {}})
        pJ.wait_for_selector('.imm-tour.imm-mien', timeout=10000)
        assert pJ.locator('.imm-mien .imm-pastille').count() == 4
        pJ.click('.imm-mien .imm-pastille[data-k="move"]')
        pJ.wait_for_selector('.imm-mien .imm-pastille[data-k="move"][aria-pressed="true"]', timeout=8000)
        no_overflow(pJ, 'immersion 390 nuit')
        no_secret(pJ, 'immersion')
        settle(pJ, 600)
        snap(pJ, 'immersion_nuit_390')
        snap(pJ, 'immersion_nuit_390_page', full=True)
        pJ.click('[data-a="imm-jour"]')
        pJ.wait_for_function("document.documentElement.dataset.mode !== 'nuit'", timeout=5000)
        settle(pJ, 500)
        no_overflow(pJ, 'immersion 390 jour')
        snap(pJ, 'immersion_jour_390')
        pJ.click('[data-a="imm-jour"]'); settle(pJ, 300)  # la nuit reste le choix de cet appareil pour la suite
        # fin du tour : l'ordre avance
        pJ.click('.imm-mien [data-a="tb-end"]')
        pJ.wait_for_selector('.imm-tour:not(.imm-mien)', timeout=10000)
        assert pJ.locator('.imm-tour .imm-pastille').count() == 1, 'hors de mon tour : la réaction seule'
        # sortir : Échap ramène au tableau de bord et rend l'apparence du compte
        pJ.keyboard.press('Escape')
        pJ.wait_for_selector('.imm', state='detached', timeout=8000)
        pJ.wait_for_function("document.documentElement.dataset.mode !== 'nuit' || !location.hash.includes('immersion')", timeout=5000)
        assert 'immersion' not in pJ.evaluate('location.hash')
        api(pN, 'POST', f"{B()}/combats/{c['id']}/ops", {'action': 'end', 'args': {}})
        for p, label in ((pJ, 'joueur'), (pN, 'MJ')):
            clean(p); assert_clean(p, label)
    finally:
        reset(pN)
        try:
            t = tobin(pJ)
            if (t['sheet'].get('combat') or {}).get('active'):
                api(pJ, 'POST', f"{B()}/characters/{t['id']}/actions", {'action': 'combatEnd', 'args': {'recover': False}})
        except Exception:  # noqa: BLE001
            pass
        cJ.close(); cN.close()


# ------------------------------------------------------------------------------------------------ 4
@test('immersion · animations réduites : image fixe et fondu à l’écran, document sans entrée animée, réglage caméra du joueur', real=True)
def t_reduit(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900)
    cJ, pJ = open_as(b, 'julien', reduced=True)
    cK, pK = open_as(b, 'julien', reduced=False)
    reset(pN)
    tok = None
    ctxs = []
    try:
        img = upload(pN, 'moulin', 'moulin-red', 'gm')
        plan = api(pN, 'POST', B() + '/scenes', {'title': 'Plan réduit', 'scenes': [{'title': 'Réduit', 'image': img, 'caption': CAPTION}]})['body']
        tok = api(pN, 'POST', B() + '/display-tokens', {'label': 'Réduit'})['body']
        ctx, tv = open_tv(b, tok['token'], w=1366, h=768, reduced=True)
        ctxs.append(ctx)
        s = api(pN, 'POST', B() + '/sessions', {'title': 'Session réduite'})['body']
        ready_player(pJ, s['id'])
        api(pN, 'POST', f"{B()}/scenes/{plan['id']}/ops", {'op': 'start', 'args': {'scene': plan['scenes'][0]['id']}})
        tv.wait_for_selector('.scn-tv #scn-tv-t', timeout=12000)
        settle(tv, 900)
        assert tv.locator('.scn-tv-img.scn-kb').count() == 0, 'image fixe'
        assert tv.evaluate("getComputedStyle(document.querySelector('.scn-tv-img')).animationName") == 'none'
        assert tv.evaluate("getComputedStyle(document.querySelector('.scn-tv-bas')).animationName") == 'scn-fondu', 'simple fondu'
        # l'ouverture de la session (moment de l'écran, au-dessus) se termine, la scène est dessous
        tv.wait_for_function("!document.querySelector('.cin-tv-m:not(.cin-tv-out)')", timeout=20000)
        settle(tv, 600)
        snap(tv, 'scene_tv_reduit_1366')
        # téléphone (animations réduites du système) : image fixe
        pJ.wait_for_selector('.scn-j-img', timeout=10000)
        assert pJ.locator('.scn-j-img.scn-kb').count() == 0
        # autre appareil, animations normales : caméra lente ; le réglage « Mouvements de caméra » la coupe
        view(pK, 'dashboard')
        pK.wait_for_selector('.scn-j-img.scn-kb', timeout=10000)
        pK.evaluate("(p) => window.__GDG.prefs.setUserPrefs(p)", {'immersion': {'camera': False, 'entrees': True}})
        settle(pK, 600)
        pK.wait_for_selector('.scn-j-img:not(.scn-kb)', timeout=8000)
        me = api(pK, 'GET', '/api/me')['body']['user']['prefs']
        assert me.get('immersion') == {'camera': False, 'entrees': True}, me.get('immersion')
        pK.evaluate("(p) => window.__GDG.prefs.setUserPrefs(p)", {'immersion': {'camera': True, 'entrees': True}})
        # document montré pendant la scène : il passe devant, sans entrée animée (animations réduites de l'écran)
        h = api(pN, 'POST', B() + '/entries', {'type': 'handout', 'title': 'Avis de recherche', 'body': LETTRE, 'visibility': 'group'})['body']
        api(pN, 'POST', B() + '/regie', {'action': 'show', 'entryId': h['id']})
        tv.wait_for_selector('.tv-rev .dg-doc', timeout=12000)
        assert tv.locator('.scn-tv').count() == 0, 'le plus récent l’emporte'
        assert tv.locator('.dg-doc.dg-entre').count() == 0 and tv.locator('.dg-sceau.dg-brise-joue').count() == 0
        settle(tv, 400)
        snap(tv, 'document_reduit_1366')
        # « Montrer la scène » de la régie : la scène repasse devant le document
        assert api(pN, 'POST', B() + '/regie', {'action': 'scene', 'plan': plan['id'], 'scene': plan['scenes'][0]['id']})['status'] == 200
        tv.wait_for_selector('.scn-tv #scn-tv-t', timeout=8000)
        for p, label in ((tv, 'écran'), (pJ, 'joueur')):
            clean(p); assert_clean(p, label)
    finally:
        if tok:
            api(pN, 'DELETE', f"{B()}/display-tokens/{tok['ref']}")
        reset(pN)
        try:
            pK.evaluate("(p) => window.__GDG.prefs.setUserPrefs(p)", {'immersion': None})
        except Exception:  # noqa: BLE001
            pass
        for c in ctxs:
            c.close()
        cK.close(); cJ.close(); cN.close()
