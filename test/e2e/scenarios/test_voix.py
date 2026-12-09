# -*- coding: utf-8 -*-
"""Commandes vocales de la palette (3.2, lot 10, UX14 ; chantier accessibilite-premiers-pas ; vrai serveur : run.py --real).
Une FAUSSE reconnaissance vocale (posée avant le chargement de la page) simule les réponses du navigateur à
SpeechRecognition.available({ langs, processLocally: true }) : « available », « downloadable », « unavailable », un
navigateur sans reconnaissance sur l'appareil, et pas d'API du tout. Rien n'est dit au vrai micro, rien ne sort.
1. FR, téléphone : coupées par défaut (aucune question au navigateur, pas de micro dans la palette) ; avertissement à
   l'activation (Annuler garde coupé) ; « available » : la phrase « Lance deux d six plus trois » devient « lance 2d6+3 »,
   MONTRÉE dans la palette, et rien n'est lancé avant Entrée (processLocally = true au démarrage) ; « downloadable » :
   bouton « Installer la reconnaissance sur cet appareil », install() seulement sur ce geste ; « unavailable », ancien
   navigateur, API absente : micro grisé avec la raison, jamais d'écoute (aucun repli en ligne).
2. EN, PC, thème sombre : « roll one d twenty plus five » → « roll 1d20+5 » montré, Échap n'exécute rien ; « go to the
   map » → Entrée mène à la carte."""
import re
from lib import test, new_page, settle, go, shot, no_overflow, set_prefs, PASSWORD

FAUX = r"""(() => {
  const etat = localStorage.getItem('e2e.voix') || 'available';
  window.__voix = { etat, dit: '', journal: { available: [], install: [], start: [] } };
  if (etat === 'absent') { window.SpeechRecognition = undefined; window.webkitSpeechRecognition = undefined; return; }
  if (etat === 'ancien') {
    class EnLigne { start() { window.__voix.journal.start.push({ local: null, lang: this.lang }); } stop() {} }
    window.SpeechRecognition = EnLigne; window.webkitSpeechRecognition = EnLigne; return;
  }
  class FausseReco {
    static async available(o) { window.__voix.journal.available.push(o); return window.__voix.etat; }
    static async install(o) { window.__voix.journal.install.push(o); await new Promise((ok) => setTimeout(ok, 200)); window.__voix.etat = 'available'; return true; }
    constructor() { this._local = false; }
    get processLocally() { return this._local; }
    set processLocally(v) { this._local = v === true; }
    start() {
      window.__voix.journal.start.push({ local: this._local, lang: this.lang });
      setTimeout(() => { this.onresult && this.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: window.__voix.dit }], { isFinal: true })] }); this.onend && this.onend(); }, 300);
    }
    stop() { this.onend && this.onend(); }
    abort() { this.onend && this.onend(); }
  }
  window.SpeechRecognition = FausseReco; window.webkitSpeechRecognition = FausseReco;
})();"""


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def connecter(b, user, w=390, h=844, lang='fr', touch=True, scheme='light', etat='available'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang, touch=touch, scheme=scheme)
    ctx.add_init_script(FAUX)
    p.evaluate("(e) => localStorage.setItem('e2e.voix', e)", etat)
    p.reload()
    p.wait_for_selector('form[data-form="login"]')
    p.fill('#f-username', user); p.fill('#f-password', PASSWORD)
    p.click('form[data-form="login"] button[type="submit"]')
    p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=10000)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    settle(p, 500)
    clean(p)
    return ctx, p, p.evaluate("location.hash.split('/')[2]")


def etat_voix(p, etat, cid):
    """Autre réponse du navigateur : la page est rechargée (l'état de la reconnaissance est gardé pour la page)."""
    p.evaluate("(e) => localStorage.setItem('e2e.voix', e)", etat)
    p.reload()
    p.wait_for_selector('body.ready', timeout=20000)
    go(p, f'#/c/{cid}/des')
    settle(p, 600)


def palette(p):
    p.keyboard.press('Control+k')
    p.wait_for_selector('dialog.sheet[open] #pal-q', timeout=5000)
    settle(p, 300)


def fermer(p):
    p.keyboard.press('Escape')
    p.wait_for_selector('dialog.sheet[open] #pal-q', state='detached', timeout=5000)
    settle(p, 200)


def journal(p):
    return p.evaluate('window.__voix.journal')


@test('voix : commandes vocales coupées par défaut, avertissement, reconnaissance sur l’appareil seulement (available, downloadable, unavailable), phrase montrée puis confirmée (FR, téléphone)', real=True)
def t_voix_fr(b):
    ctx, p, cid = connecter(b, 'remy')
    try:
        set_prefs(p, voiceCommands=False)
        go(p, f'#/c/{cid}/des'); settle(p, 600)
        # coupées par défaut : pas de micro, et le navigateur n'est même pas interrogé
        palette(p)
        assert p.locator('.pal-mic').count() == 0 and p.locator('#pal-voix').count() == 0
        fermer(p)
        assert journal(p) == {'available': [], 'install': [], 'start': []}, journal(p)
        # réglage : avertissement à l'activation ; « Annuler » garde coupé
        go(p, f'#/c/{cid}/settings/apparence')
        p.wait_for_selector('[data-key="a-voix"]', timeout=10000)
        sec = p.locator('[data-key="a-voix"]')
        assert not sec.locator('input[data-a="voix-pref"]').is_checked()
        p.wait_for_selector('[data-key="a-voix"] .voix-etat[data-etat="available"]', timeout=5000)
        assert 'Reconnaissance vocale sur cet appareil : prête.' in sec.inner_text()
        sec.locator('label:has(input[data-a="voix-pref"])').click()
        p.wait_for_selector('dialog.sheet[open] [data-ok]', timeout=5000); settle(p, 200)
        avert = p.locator('dialog.sheet[open]').last.inner_text()
        assert 'Activer les commandes vocales ?' in avert and 'service de ton navigateur' in avert and 'sur cet appareil' in avert and 'confirmes' in avert, avert
        shot(p, 'voix-avertissement-fr-390')
        p.locator('dialog.sheet[open]').last.locator('button.btn[data-close]').click(); settle(p, 500)
        assert not sec.locator('input[data-a="voix-pref"]').is_checked()
        assert api(p, 'GET', '/api/me')['body']['user']['prefs'].get('voiceCommands') is not True
        sec.locator('label:has(input[data-a="voix-pref"])').click()
        p.wait_for_selector('dialog.sheet[open] [data-ok]', timeout=5000); settle(p, 200)
        p.locator('dialog.sheet[open]').last.locator('[data-ok]').click(); settle(p, 900)
        assert p.locator('[data-key="a-voix"] input[data-a="voix-pref"]').is_checked()
        assert api(p, 'GET', '/api/me')['body']['user']['prefs'].get('voiceCommands') is True
        no_overflow(p, 'réglages voix 390')
        shot(p, 'voix-reglages-fr-390')
        # « available » : la phrase devient une commande MONTRÉE ; rien n'est lancé avant Entrée
        go(p, f'#/c/{cid}/des'); settle(p, 600)
        palette(p)
        mic = p.locator('.pal-mic')
        assert mic.count() == 1 and mic.is_enabled() and mic.get_attribute('aria-label') == 'Dire une commande'
        p.evaluate("window.__voix.dit = 'Lance deux d six plus trois.'")
        toasts0 = p.inner_text('#toasts')
        mic.click()
        p.wait_for_function("document.querySelector('#pal-q').value === 'lance 2d6+3'", timeout=5000)
        settle(p, 400)
        assert journal(p)['start'] == [{'local': True, 'lang': 'fr-FR'}], journal(p)
        dit = p.inner_text('#pal-voix-dit')
        assert 'Entendu : « lance 2d6+3 »' in dit and 'confirmer' in dit, dit
        assert '2d6+3' in p.inner_text('#pal-o-0')
        assert p.locator('dialog.sheet[open] #pal-q').count() == 1, 'la palette reste ouverte : rien n’est parti'
        assert not re.search(r'2d6\+3.*→\s*\d+', p.inner_text('#toasts')) and p.inner_text('#toasts') == toasts0
        shot(p, 'voix-entendu-fr-390')
        p.locator('#pal-q').press('Enter')
        p.wait_for_function("/2d6\\+3.*→\\s*\\d+/.test(document.querySelector('#toasts').innerText)", timeout=8000)
        # « downloadable » : installation seulement sur le geste
        etat_voix(p, 'downloadable', cid)
        palette(p)
        p.wait_for_selector('#pal-voix .voix-etat[data-etat="downloadable"]', timeout=5000)
        assert p.locator('.pal-mic').is_disabled()
        assert 'Installer la reconnaissance sur cet appareil' in p.inner_text('#pal-voix')
        assert journal(p)['install'] == [], 'rien d’installé sans geste'
        shot(p, 'voix-installer-fr-390')
        p.click('#pal-voix [data-voix="installer"]')
        p.wait_for_selector('#pal-voix .voix-etat[data-etat="downloading"], #pal-voix .voix-etat[data-etat="available"]', timeout=5000)
        p.wait_for_function("!document.querySelector('.pal-mic').disabled", timeout=5000)
        assert journal(p)['install'] == [{'langs': ['fr-FR'], 'processLocally': True}], journal(p)
        fermer(p)
        # « unavailable », navigateur sans reconnaissance sur l'appareil, pas d'API : grisé avec la raison, aucune écoute
        for etat, raison in (('unavailable', 'n’existe pas pour cette langue'), ('ancien', 'ne sait pas reconnaître la voix sur l’appareil'), ('absent', 'ne propose pas la reconnaissance vocale')):
            etat_voix(p, etat, cid)
            palette(p)
            p.wait_for_selector(f'#pal-voix .voix-etat[data-etat="{etat}"]', timeout=5000)
            assert p.locator('.pal-mic').is_disabled(), etat
            assert raison in p.inner_text('#pal-voix'), (etat, p.inner_text('#pal-voix'))
            assert 'indisponible' in p.locator('.pal-mic').get_attribute('aria-label')
            p.locator('.pal-mic').click(force=True); settle(p, 400)
            assert journal(p)['start'] == [], (etat, journal(p))
            if etat == 'unavailable':
                shot(p, 'voix-indisponible-fr-390')
            fermer(p)
        clean(p)
        assert not p.errors, p.errors
    finally:
        set_prefs(p, voiceCommands=False)
        p.evaluate("localStorage.removeItem('e2e.voix')")
        settle(p, 500)
        ctx.close()


@test('voix : commande dite en anglais (nombres en lettres) montrée puis confirmée, Échap n’exécute rien (EN, PC, thème sombre)', real=True)
def t_voix_en(b):
    ctx, p, cid = connecter(b, 'noah', w=1366, h=900, lang='en', touch=False, scheme='dark')
    theme0 = p.evaluate('window.__GDG.prefs.userPrefs().theme')
    try:
        set_prefs(p, voiceCommands=True, theme='forge')
        go(p, f'#/c/{cid}/des'); settle(p, 600)
        palette(p)
        p.wait_for_function("document.querySelector('.pal-mic') && !document.querySelector('.pal-mic').disabled", timeout=5000)
        assert p.locator('.pal-mic').get_attribute('aria-label') == 'Speak a command'
        p.evaluate("window.__voix.dit = 'Roll one d twenty plus five'")
        toasts0 = p.inner_text('#toasts')
        p.click('.pal-mic')
        p.wait_for_function("document.querySelector('#pal-q').value === 'roll 1d20+5'", timeout=5000)
        settle(p, 300)
        assert journal(p)['start'] == [{'local': True, 'lang': 'en-GB'}], journal(p)
        assert 'Heard: “roll 1d20+5”' in p.inner_text('#pal-voix-dit')
        assert '1d20+5' in p.inner_text('#pal-o-0')
        shot(p, 'voix-heard-en-1366-forge')
        fermer(p)
        settle(p, 500)
        assert p.inner_text('#toasts') == toasts0, 'Échap : rien n’est lancé'
        # « go to the map » : Entrée mène à la carte
        palette(p)
        p.evaluate("window.__voix.dit = 'go to the map'")
        p.click('.pal-mic')
        p.wait_for_function("document.querySelector('#pal-q').value === 'go to the map'", timeout=5000)
        settle(p, 300)
        p.locator('#pal-q').press('Enter')
        p.wait_for_function("location.hash.includes('/carte')", timeout=8000)
        clean(p)
        assert not p.errors, p.errors
    finally:
        set_prefs(p, voiceCommands=False, theme=theme0 or 'auto')
        p.evaluate("localStorage.removeItem('e2e.voix')")
        settle(p, 500)
        ctx.close()
