# -*- coding: utf-8 -*-
"""3.0, chantier qa9-vitesse (VP11 « vitesse perçue ») : l'écran visé par un lien se prépare au survol (souris), au doigt
posé ou au focus ; un écran à la demande qui tarde laisse le précédent affiché un court instant au lieu d'un squelette
éclair, puis le squelette s'il tarde vraiment ; le thème de l'appareil est posé par l'amorce avant que l'appli n'arrive
(un appareil en thème sombre ne voit pas le Registre clair) ; les images de la campagne s'affichent floues puis nettes
(empreinte calculée par le navigateur à l'envoi). PC 1366 en français, téléphone 390 tactile en anglais."""
import re
import time
from lib import test, new_page, login, settle, go, shot, assert_clean

JOURNAL = """() => {
  window.__vues = [];
  const note = () => {
    const v = document.querySelector('#view > .view');
    window.__vues.push({ t: performance.now(), vue: v ? v.dataset.view : null, attente: !!document.querySelector('#view .lazy-wait'),
                         occupe: document.getElementById('view').getAttribute('aria-busy') === 'true' });
  };
  new MutationObserver(note).observe(document.getElementById('view'), { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-busy'] });
  note();
}"""


def cid(p):
    return p.evaluate("location.hash.split('/')[2]")


def lien_a_la_demande(p, sel='#rail a[href^="#/c/"], #subnav a[href^="#/c/"], #tabs a[href^="#/c/"], #top a[href^="#/c/"]', sauf=()):
    """Un lien de navigation visible vers un écran à la demande pas encore chargé : (adresse, identifiant de l'écran)."""
    return p.evaluate("""([sel, sauf]) => {
      const vs = window.__GDG.app.views;
      for (const a of document.querySelectorAll(sel)) {
        const h = a.getAttribute('href'); const id = (h.split('/')[3] || 'dashboard').split('?')[0];
        const d = vs.get(id);
        if (d && d.lazy && !d.loaded && a.offsetParent && !sauf.includes(id)) return [h, id];
      }
      return null;
    }""", [sel, list(sauf)])


def ecrans_a_la_demande(p, n, sauf=()):
    """n écrans à la demande pas encore chargés, accessibles à ce compte dans cette campagne."""
    return p.evaluate("""([n, sauf]) => {
      const out = [];
      for (const [id, d] of window.__GDG.app.views) {
        if (d.lazy && !d.loaded && d.scope === 'campaign' && !sauf.includes(id) && (!d.roles || d.roles.includes('player'))) out.push(id);
      }
      return out.slice(0, n);
    }""", [n, list(sauf)])


def charges(p):
    return p.evaluate("""() => performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname)
      .filter((u) => u.startsWith('/dist/chunks/')).map((u) => u.slice('/dist/chunks/'.length))""")


@test('vitesse : prélecture au survol, écran précédent gardé un instant puis squelette, thème de l’appareil avant l’appli ; 1366 FR', real=True)
def t_prelecture(b):
    ctx, p = new_page(b, w=1366, h=900, real=True, query='?e2e=1&nosw')
    login(p, 'julien')
    p.wait_for_selector('#view .view-dashboard', timeout=15000)
    settle(p, 600)
    c = cid(p)
    # survol d'un lien vers un écran à la demande : son morceau arrive (et l'écran est prêt) avant le clic
    trouve = lien_a_la_demande(p)
    assert trouve, 'un lien de navigation vers un écran à la demande'
    h, vid = trouve
    assert not any(f.startswith(vid + '-') for f in charges(p)), (vid, charges(p))
    p.hover(f'a[href="{h}"]')
    p.wait_for_function("(id) => window.__GDG.app.views.get(id).loaded", arg=vid, timeout=10000)
    assert any(f.startswith(vid + '-') for f in charges(p)), (vid, charges(p))
    p.evaluate(JOURNAL)
    p.click(f'a[href="{h}"]')
    p.wait_for_function("(id) => !!document.querySelector('#view [data-view=\"' + id + '\"]')", arg=vid, timeout=10000)
    settle(p, 300)
    journal = p.evaluate('window.__vues')
    assert not any(j['attente'] for j in journal), ('aucun squelette après une prélecture', journal)
    shot(p, 'vitesse_prelecture_1366')

    # écran à la demande qui tarde un peu (250 ms) : l'écran précédent reste affiché (occupé), jamais de squelette
    go(p, f'#/c/{c}'); p.wait_for_selector('#view .view-dashboard', timeout=10000); settle(p, 400)
    court, long_ = ecrans_a_la_demande(p, 2, sauf=(vid, 'carte'))
    lent = {'court': 0.25, 'long': 1.6}

    def retarder(s):
        def h_(route):
            time.sleep(s)
            route.continue_()
        return h_
    ctx.route(re.compile(rf'.*/dist/chunks/{re.escape(court)}-[A-Z0-9]+\.js'), retarder(lent['court']))
    ctx.route(re.compile(rf'.*/dist/chunks/{re.escape(long_)}-[A-Z0-9]+\.js'), retarder(lent['long']))
    p.evaluate(JOURNAL)
    p.evaluate(f"location.hash = '#/c/{c}/{court}'")
    p.wait_for_function("(id) => !!document.querySelector('#view [data-view=\"' + id + '\"]')", arg=court, timeout=15000)
    journal = p.evaluate('window.__vues')
    assert not any(j['attente'] for j in journal), ('patience : pas de squelette éclair', journal)
    assert any(j['occupe'] and j['vue'] == 'dashboard' for j in journal), ('l’écran précédent reste, marqué occupé', journal)
    assert p.evaluate("document.getElementById('view').getAttribute('aria-busy')") is None
    # écran qui tarde vraiment (1,6 s) : le squelette vient après la patience, puis l'écran
    go(p, f'#/c/{c}'); p.wait_for_selector('#view .view-dashboard', timeout=10000); settle(p, 300)
    p.evaluate(JOURNAL)
    t0 = p.evaluate('performance.now()')
    p.evaluate(f"location.hash = '#/c/{c}/{long_}'")
    p.wait_for_function("(id) => !!document.querySelector('#view [data-view=\"' + id + '\"]') && !document.querySelector('#view .lazy-wait')", arg=long_, timeout=15000)
    journal = p.evaluate('window.__vues')
    premiers = [j for j in journal if j['attente']]
    assert premiers, ('squelette quand l’écran tarde', journal)
    assert premiers[0]['t'] - t0 >= 300, ('pas avant la patience', premiers[0]['t'] - t0)
    ctx.unroute(re.compile(rf'.*/dist/chunks/{re.escape(court)}-[A-Z0-9]+\.js'))
    ctx.unroute(re.compile(rf'.*/dist/chunks/{re.escape(long_)}-[A-Z0-9]+\.js'))
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e]
    assert_clean(p, 'prélecture 1366')
    ctx.close()

    # thème choisi (Forge, sombre), session ouverte : au rechargement, posé par l'amorce, feuille appliquée, avant que
    # l'appli ne démarre ; l'appli garde ensuite la même feuille
    ctx, p = new_page(b, w=1366, h=900, real=True, query='?e2e=1&nosw')
    login(p, 'julien')
    p.wait_for_selector('#view .view-dashboard', timeout=15000)
    p.evaluate("window.__GDG.prefs.setUserPrefs({ theme: 'forge' })")
    p.wait_for_function("document.documentElement.classList.contains('theme-forge')", timeout=10000)
    settle(p, 800)  # PATCH /api/me des préférences parti
    retard = re.compile(r'.*/dist/chunks/(?!amorce-|theme-)[\w.-]+\.js(\?.*)?$')

    def lent_js(route):
        time.sleep(1.2)
        route.continue_()
    ctx.route(retard, lent_js)
    cdp = ctx.new_cdp_session(p)  # sans le cache HTTP : le socle passe vraiment par le retard
    cdp.send('Network.enable')
    cdp.send('Network.setCacheDisabled', {'cacheDisabled': True})
    # journal des classes de <html> tenu par la page dès son début (le script de test se bloque pendant les retards)
    ctx.add_init_script("""window.__classes = [];
      new MutationObserver((ms) => { if (!ms.some((m) => m.target === document.documentElement)) return;
        const r = document.documentElement; window.__classes.push({ forge: r.classList.contains('theme-forge'),
        registre: r.classList.contains('theme-registre'), boot: !!window.__gdgBoot,
        feuille: !!Array.from(document.querySelectorAll('link[data-paquet]')).find((l) => /theme-forge/.test(l.dataset.paquet) && l.sheet) }); })
        .observe(document, { attributes: true, subtree: true, attributeFilter: ['class'] });""")
    p.goto(p.url.split('?')[0] + '?e2e=1&nosw&theme=1#/', wait_until='commit')
    p.wait_for_function("document.documentElement.classList.contains('theme-forge')", timeout=15000, polling=20)
    p.wait_for_selector('body.ready', timeout=20000)
    classes = p.evaluate('window.__classes')
    premier = next((c for c in classes if c['forge']), None)
    assert premier == {'forge': True, 'registre': False, 'boot': False, 'feuille': True}, classes
    ctx.unroute(retard)
    p.wait_for_selector('#view .view-dashboard', timeout=15000)
    assert p.evaluate("document.documentElement.classList.contains('theme-forge')")
    assert p.locator('link[data-paquet*="theme-forge"]').count() == 1, 'pas de seconde feuille : l’appli reprend celle de l’amorce'
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e]
    assert_clean(p, 'thème 1366')
    ctx.close()


@test('vitesse : image floue puis nette (empreinte calculée à l’envoi), prélecture au doigt posé ; 390 EN tactile', real=True)
def t_flou(b):
    ctx, p = new_page(b, w=390, h=844, real=True, lang='en', touch=True, query='?e2e=1&nosw')
    login(p, 'sarah')
    p.wait_for_selector('#view .view-dashboard', timeout=15000)
    settle(p, 500)
    c = cid(p)
    # doigt posé sur un lien de la barre d'onglets ou du menu : le morceau de l'écran part avant le clic
    trouve = lien_a_la_demande(p)
    if trouve:
        h, vid = trouve
        p.dispatch_event(f'a[href="{h}"]', 'touchstart')
        p.wait_for_function("(id) => window.__GDG.app.views.get(id).loaded", arg=vid, timeout=10000)
        assert p.evaluate("location.hash") != h, 'rien n’a navigué'
    # envoi d'une image par l'appli : moitié gauche rouge, moitié droite bleue → empreinte 4 × 3 gardée par le serveur
    a = p.evaluate("""async (cid) => {
      const cv = document.createElement('canvas'); cv.width = 64; cv.height = 48;
      const g = cv.getContext('2d'); g.fillStyle = '#ff0000'; g.fillRect(0, 0, 32, 48); g.fillStyle = '#0000ff'; g.fillRect(32, 0, 32, 48);
      const blob = await new Promise((ok) => cv.toBlob(ok, 'image/png'));
      const fd = new FormData(); fd.append('file', new File([blob], 'flou.png', { type: 'image/png' })); fd.append('visibility', 'private');
      return window.__GDG.api.post('/api/campaigns/' + cid + '/assets', fd, { queue: false });
    }""", c)
    svg = p.evaluate("(u) => fetch(u + '/flou').then((r) => r.text())", a['url'])
    assert 'fill="#ff0000"' in svg and 'fill="#0000ff"' in svg and 'viewBox="0 0 4 3"' in svg, svg
    # image lente à venir : le fond flou tout de suite, retiré une fois l'image nette arrivée
    img_re = re.compile(rf'.*{re.escape(a["url"])}$')

    def lente(route):
        time.sleep(1.2)
        route.continue_()
    ctx.route(img_re, lente)
    p.evaluate("""(u) => { const i = document.createElement('img'); i.id = 'img-flou'; i.alt = ''; i.width = 200; i.height = 150; i.src = u;
                          i.style.position = 'fixed'; i.style.top = '80px'; i.style.left = '20px'; document.body.appendChild(i); }""", a['url'])
    p.wait_for_function("() => /\\/flou/.test(document.getElementById('img-flou').style.backgroundImage)", timeout=5000)
    shot(p, 'vitesse_flou_390_en')
    p.wait_for_function("() => { const i = document.getElementById('img-flou'); return i.complete && i.naturalWidth > 0 && !i.style.backgroundImage; }", timeout=15000)
    ctx.unroute(img_re)
    # une image déjà là (venue du cache) n'a pas de fond flou
    p.evaluate("(u) => { const i = document.createElement('img'); i.id = 'img-2'; i.src = u; document.body.appendChild(i); }", a['url'])
    settle(p, 400)
    assert p.evaluate("document.getElementById('img-2').style.backgroundImage") in ('', None)
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e]
    assert_clean(p, 'flou 390')
    ctx.close()
