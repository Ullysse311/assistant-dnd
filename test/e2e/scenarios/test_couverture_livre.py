# -*- coding: utf-8 -*-
"""Couverture de campagne, livre feuilletable et transitions de voyage (3.2, lot 9, chantier couverture-livre ; vrai
serveur : run.py --real).
Captures : avant (version 3.1, à lancer sur main avec COUV_PHASE=avant) et après, téléphone 390 px et PC 1366 px, une
famille claire (Registre) et une sombre (Forge)."""
import os
from lib import test, new_page, settle, go, shot, PASSWORD

PHASE = os.environ.get('COUV_PHASE', 'apres')

ART_JS = """async ([kind, name, vis]) => {
  const c = document.createElement('canvas'); c.width = 1280; c.height = 800; const g = c.getContext('2d');
  if (kind === 'region') {
    const bg = g.createLinearGradient(0, 0, 1280, 800); bg.addColorStop(0, '#c9b48a'); bg.addColorStop(1, '#8f7a52'); g.fillStyle = bg; g.fillRect(0, 0, 1280, 800);
    g.fillStyle = '#4f6b3a'; for (const [x, y, r] of [[300, 260, 160], [520, 520, 210], [980, 300, 190], [860, 640, 120]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
    g.strokeStyle = '#2f5d7c'; g.lineWidth = 14; g.beginPath(); g.moveTo(0, 420); g.bezierCurveTo(400, 300, 700, 700, 1280, 520); g.stroke();
  } else {
    g.fillStyle = '#b0302a'; g.fillRect(0, 0, 1280, 800); g.fillStyle = '#fff'; g.font = 'bold 120px sans-serif'; g.fillText('SECRET', 300, 450);
  }
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const fd = new FormData(); fd.append('file', blob, name + '.png'); fd.append('name', name); fd.append('visibility', vis || 'group');
  const cid = location.hash.split('/')[2];
  const r = await fetch('/api/campaigns/' + cid + '/assets', { method: 'POST', credentials: 'same-origin', headers: { 'X-Grimoire': '1' }, body: fd });
  return (await r.json()).id;
}"""


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def open_as(b, user, w=390, h=844, lang='fr', reduced=True, scheme='light'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang, reduced=reduced, scheme=scheme)
    p.wait_for_selector('form[data-form="login"]')
    p.fill('#f-username', user); p.fill('#f-password', PASSWORD)
    p.click('form[data-form="login"] button[type="submit"]')
    p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=10000)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    settle(p, 600)
    return ctx, p


def cid_of(p):
    return p.evaluate("location.hash.split('/')[2]")


def in_days(n):
    import datetime
    return (datetime.date.today() + datetime.timedelta(days=n)).isoformat()


def prepare(b):
    """Le MJ (noah) planifie la prochaine soirée, publie une carte de région et garde une carte secrète."""
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    cid = cid_of(pN)
    B = f'/api/campaigns/{cid}'
    api(pN, 'POST', f'{B}/entries', {'type': 'session', 'title': 'Session 3 — Le gué de Hamlin', 'visibility': 'group', 'data': {'status': 'planned', 'date': in_days(6), 'time': '20:30'}})
    img = pN.evaluate(ART_JS, ['region', 'cote-des-epees', 'group'])
    api(pN, 'POST', f'{B}/entries', {'type': 'map', 'title': 'Côte des Épées', 'visibility': 'group', 'data': {'image': img, 'level': 'region'}})
    secret = pN.evaluate(ART_JS, ['secret', 'repaire-secret', 'gm'])
    r = api(pN, 'POST', f'{B}/entries', {'type': 'map', 'title': 'Repaire secret', 'visibility': 'gm', 'data': {'image': secret, 'level': 'region'}})
    cN.close()
    return {'cid': cid, 'map': img, 'secret': secret, 'secretMap': (r['body'] or {}).get('id')}


def snap(p, name):
    return shot(p, f'couv_{PHASE}_{name}')


@test('couverture : captures avant/après (390 et 1366, Registre et Forge, connexion, accueil, livre, hall)', real=True)
def t_captures(b):
    prepare(b)
    # connexion (avant d'ouvrir une session)
    for w, h in ((390, 844), (1366, 900)):
        ctx, p = new_page(b, w=w, h=h, real=True, lang='fr')
        p.wait_for_selector('form[data-form="login"]'); settle(p, 400)
        snap(p, f'connexion_{w}')
        ctx.close()
    for theme in ('registre', 'forge'):
        for w, h in ((390, 844), (1366, 900)):
            ctx, p = open_as(b, 'remy', w=w, h=h, lang='fr')
            p.evaluate('(t) => window.__GDG.prefs.setUserPrefs({ theme: t })', theme); settle(p, 600)
            cid = cid_of(p)
            go(p, f'#/c/{cid}'); p.wait_for_selector('.view-dashboard', timeout=10000); settle(p, 1200)
            snap(p, f'accueil_{theme}_{w}')
            go(p, f'#/c/{cid}/livre'); p.wait_for_selector('.view-livre .ou-book, .view-livre .lv-livre', timeout=12000); settle(p, 900)
            snap(p, f'livre_{theme}_{w}')
            if w == 1366:
                go(p, '#/campaigns'); settle(p, 900)
                snap(p, f'hall_{theme}_{w}')
            ctx.close()
