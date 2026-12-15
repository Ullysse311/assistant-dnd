/* Réglages (équipe Outils) : une page en sections, avec une navigation interne (puces sur téléphone, colonne sur PC).
   Profil · Apparence · Confidentialité et partage · Notifications · Connecteur Claude · IA dans l'appli · Données ·
   Campagne (MJ) · Administration (administrateur) · À propos. Chaque choix s'applique et s'enregistre tout de suite ;
   les clés et le webhook ne sont jamais réaffichés (seulement « …1234 »). Lien direct : #/c/<cid>/settings/<section>. */
import { fieldHtml } from '../core/dom.js';
import { langSeg } from './_shared.js';
import { apparenceBloc } from './_apparence-reglages.js'; // 4.0 (socle-v4)
import { hiddenSet, visibleSpaces } from '../core/spaces.js';
import { viewLabel } from '../core/shell.js';
import { ambient } from '../core/theme.js';
import { setMe, setUserPrefs } from '../core/prefs.js';
import { etatVoix, iconeEtatVoix, installerVoix, surEtatVoix } from '../core/voix.js'; // 3.2 (lot 10, UX14)
import { signOut, views, app } from '../core/app.js';
import { chargerRetours } from '../core/actions.js'; // 4.3 (rail) : retours de la table, chargés au geste depuis le socle
import { play } from '../core/sound.js';
import { setVibrate, buzz } from '../core/motion.js'; // 3.0 (VP6) : vibrations
import { enableTilt } from '../core/motion-lumiere.js'; // 3.0 (VP17) : lumière qui suit l'inclinaison
import { immersionReglages } from './_immersion-reglages.js'; // 4.0 (immersion-scenes) : mouvements des scènes et documents
import { teinteVoulue, setTeinteVoulue, FONDS, fondReglage, setFondReglage, fondLent } from '../core/lumiere.js'; // 3.1 (lot 6, VP12 + VP19)
import { REGLAGES_VIE, vieReglage, setVieReglage, vieLente } from '../core/vie-cartes.js'; // 4.0 (immersion-cartes)
import { DEFAULT as CAL_DEFAULT, describe as calDescribe, weekday as calWeekday, addDays, fromMonthDay } from '../../../shared/calendar.js';
import { copyBtn, skel, loadError, deviceName, mdPrep, b64ToU8, gameDateText, canDictate, richMd } from './_outils.js';
import { PROGRESSIONS, progressionOf } from './_marches-logic.js';
import { SRD_STATS_MODES, srdStatsMode } from './_wikilib.js';
import { backupsPanel, bytesText } from './_admin-backups.js';
import { majPanel } from './_admin-maj.js';
import { restoreSection } from './_admin-restauration.js';
import { privacyPanel } from './_admin-donnees.js';
import { identityPanel, vitrineBlock } from './_admin-identite.js';
import { alertsPanel, errorsPanel, supervisionPanels, supervisionForms } from './_admin-surveillance.js'; // 3.2 (lot 8) : supervision et usage
import { RULESET_IDS, rulesetId, rulesetName, RULESETS, isClassic } from '../../../shared/rulesets.js';
import { maisonPanel, maisonActions } from './_maison.js';
import { hiddenActions } from './_masquer.js';
import { desSection, desActions } from './_des-reglages.js';
import { securiteSection } from './_securite.js';
import { campagneVie, consentBlock, adminCampaignsPanel, adminCreatorsPanel, adminImportPanel } from './_campagnes.js'; // 2.6 (A13 + A8)
import { viewOn, offViewIds, moduleOn } from '../core/modules.js';
import { modulesSection, modulesActions, modulesForms } from './_modules.js';
import { peutOrganiser, modeJoueurs, tenueSection, tenueForms } from './_table-joueurs.js'; // 4.0 (table-joueurs)
import { mfaSection, mfaForms, adminMfaPanel } from './_double-auth.js'; // 2.7 (A4) : double authentification et clés d'accès
import { jetonsSection, jetonsForms, adminJetonsPanel } from './_jetons-api.js'; // 3.1 (lot 7, BK6) : jetons d'API personnels
import { mailAddressBlock, mailPrefsBlock, inviteMailForm, mailTestBlock, adminEmailFact, mailForms } from './_courriels.js'; // 2.7 (A6)
import { notifTopicsBlock } from './_notifs-reglages.js'; // 3.2 (lot 10, UX8) : un canal par type de notification
import { annoncesAdminPanel, annoncesCampaignPanel, annoncesForms } from './_annonces.js'; // 2.7 (A7)
import { tesDonnees, deleteBlock, aiMine, aiCampaign, adminDashboard, adminAiPanel, adminDeleteButton, adminDeleteBlock, compteForms } from './_compte.js'; // 2.8 (A9 + A10 + A12)
import { adminCan, hasAdminSection, delegueBanner, rolesPanel, demandesPanel, moderationPanel } from './_admin-roles.js'; // 3.2 (lot 8, AD4 + AD7)
import { usdText } from '../../../shared/aicost.js';
import { musiqueSection, musiqueVisible } from './_musique-compte.js'; // 4.0 (musique) : compte Spotify lié
import './_invitation-qr.js'; // 2.8 (A11) : « Montrer le QR code » d'une invitation (action iq-show)
/** 3.0 (VP6) : l'appareil sait-il vibrer ? (Android ; ni iPhone ni PC) */
const canVibrate = () => typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

const ROLES = ['player', 'gm', 'guest'];
const ROLES_ALL = ROLES;
const PUSH_KINDS = ['your_turn', 'roll_request', 'gift', 'downtime', 'revealed', 'gm_answer', 'comment', 'mention', 'session', 'expedition'];
const COLORS = [['red', '#b5473a'], ['amber', '#b8731f'], ['gold', '#9c8424'], ['green', '#3f7f35'], ['teal', '#257a70'], ['blue', '#3565a8'], ['violet', '#6a4fb0'], ['rose', '#a8467e'], ['slate', '#5f6672']];
const DAYS = [1, 3, 7, 14, 30, 90];
const MAX_IMPORT = 2 * 1024 * 1024;

/** Sections, dans l'ordre ; when(ctx) : visible ou non. */
const SECTIONS = [
  { id: 'profil', icon: 'user' },
  { id: 'connexion', icon: 'fingerprint' }, // connexion et sécurité : double authentification, clés d'accès (2.7, A4)
  { id: 'apparence', icon: 'brush' },
  { id: 'des', icon: 'dice' },
  { id: 'confidentialite', icon: 'lock' },
  { id: 'notifications', icon: 'bell' },
  { id: 'securite', icon: 'shield', when: (ctx) => !!ctx.cid && ctx.role !== 'guest' }, // sécurité de la table (2.3)
  { id: 'claude', icon: 'spark' },
  { id: 'api', icon: 'apiCode' }, // jetons d'API personnels pour les scripts du groupe (3.1, lot 7, BK6)
  { id: 'musique', icon: 'volume', when: musiqueVisible }, // 4.0 (musique) : compte Spotify lié
  { id: 'ia', icon: 'sparkle' },
  { id: 'donnees', icon: 'database' },
  // 4.0 (table-joueurs) : aussi l'organisateur d'une campagne tenue par les joueurs
  { id: 'campagne', icon: 'castle', when: peutOrganiser },
  { id: 'modules', icon: 'sliders', when: peutOrganiser }, // modules et vocabulaire (2.6, A14)
  { id: 'admin', icon: 'key', when: (ctx) => hasAdminSection(ctx) }, // 3.2 (AD4) : administrateur complet ou rôle délégué
  { id: 'apropos', icon: 'book' },
];
const visibleSections = (ctx) => SECTIONS.filter((s) => !s.when || s.when(ctx));

/** Fuseaux horaires proposés pour la campagne (rappels d'expédition, export agenda) : ceux du navigateur. */
let ZONES = null;
function timeZones(current) {
  if (!ZONES) {
    let all = [];
    try { all = Intl.supportedValuesOf('timeZone'); } catch { /* navigateur ancien */ }
    ZONES = [...new Set(['Europe/Paris', ...all])].filter((z) => /^[A-Za-z_]+(?:\/[A-Za-z_+-]+){0,2}$/.test(z)).map((z) => [z, z.replace(/_/g, ' ')]);
  }
  return current && !ZONES.some(([z]) => z === current) ? [[current, current], ...ZONES] : ZONES;
}

// ------------------------------------------------------------ aides d'affichage
const seg = (ctx, key, options, value, labelKey) => `<span class="seg" role="radiogroup" aria-label="${ctx.th(labelKey)}">${options.map(([v, l]) => `<label><input type="radio" name="${key}" value="${v}" data-a="set-pref" data-k="${key}"${v === value ? ' checked' : ''}><span>${ctx.th(l)}</span></label>`).join('')}</span>`;
const radios = (ctx, name, options, value, label, action = '', cls = '') => `<span class="seg${cls ? ' ' + cls : ''}" role="radiogroup" aria-label="${ctx.esc(label)}">${options.map(([v, l]) => `<label><input type="radio" name="${name}" value="${ctx.esc(v)}"${action ? ` data-a="${action}"` : ''}${String(v) === String(value) ? ' checked' : ''}><span>${ctx.esc(l)}</span></label>`).join('')}</span>`;
const check = (ctx, key, on, label, hint = '') => `<label class="check"><input type="checkbox" data-a="set-pref" data-k="${key}"${on ? ' checked' : ''}><span>${ctx.esc(label)}${hint ? `<small>${ctx.esc(hint)}</small>` : ''}</span></label>`;
/** Choix de la version de règles (création de campagne, réglages du MJ) : une case par version, avec son résumé. */
const rulesetPicker = (ctx, name, value, action = '') => `<div class="stack tight set-rules" role="radiogroup" aria-label="${ctx.th('rules.choose')}">${RULESET_IDS.map((id) => `<label class="check set-rule" data-key="rs-${id}"><input type="radio" name="${name}" value="${id}"${action ? ` data-a="${action}"` : ''}${id === value ? ' checked' : ''}><span>${ctx.esc(rulesetName(id, ctx.lang))}<small>${ctx.esc(RULESETS[id].summary[ctx.lang === 'en' ? 'en' : 'fr'])}</small></span></label>`).join('')}</div>`;
const sub = (title, body, key) => `<div class="sec" data-key="${key}"><h3>${title}</h3>${body}</div>`;
const needCampaign = (ctx) => `<p class="hint">${ctx.th('outils.set.needCampaign')} <a href="#/campaigns">${ctx.th('nav.campaigns')}</a></p>`;
const when = (ctx, d) => (d ? ctx.fmtDate(d, 'medium') : '—');

function section(ctx, s, body, extra = '') {
  return `<section class="card ou-sec" id="ou-s-${s.id}" aria-labelledby="ou-h-${s.id}" data-key="s-${s.id}" data-sec="${s.id}">
    <div class="card-h"><h2 id="ou-h-${s.id}" tabindex="-1">${ctx.icon(s.icon)}${ctx.th('outils.s.' + s.id)}</h2>${extra}</div>${body}</section>`;
}

// ------------------------------------------------------------ Profil
function profil(ctx) {
  const { th, esc, icon, t } = ctx;
  const me = ctx.me || {};
  const color = ctx.prefs.color || '';
  const sessions = ctx.use('/api/me/sessions');
  let devs;
  if (sessions.loading) devs = skel(2);
  else if (sessions.error) devs = loadError(sessions.error, '/api/me/sessions');
  else {
    const items = sessions.data?.items || [];
    devs = items.length ? `<ul class="list ou-devices">${items.map((x, i) => `<li data-key="dev-${esc(x.ref)}"><span class="grow">${icon('device')} <span class="t">${esc(deviceName(x.ua))}</span>${i === 0 ? ` <span class="pill line">${th('outils.devices.latest')}</span>` : ''}<br><span class="s">${th('outils.devices.since', { date: when(ctx, x.createdAt) })} · ${th('outils.devices.until', { date: when(ctx, x.expiresAt) })}</span></span>
      <button type="button" class="btn sm ghost danger" data-a="ou-session-del" data-ref="${esc(x.ref)}">${icon('logout')}<span>${th('outils.devices.signOut')}<span class="sr"> ${esc(deviceName(x.ua))}</span></span></button></li>`).join('')}</ul>`
      : `<p class="muted">${th('outils.devices.none')}</p>`;
  }
  return `<div class="sec" data-key="p-form"><form class="form" data-form="profile" data-key="f-profile">
      ${fieldHtml({ id: 'displayName', label: t('invite.displayName'), value: me.displayName || '', required: true, maxlength: 60, autocomplete: 'nickname', hint: t('invite.displayNameHint') })}
      <div class="field"><span class="hint">${th('auth.username')}</span><b>${esc(me.username || '')}</b></div>
      <div class="row full"><button type="submit" class="btn primary">${icon('check')}<span>${th('ui.save')}</span></button>
      <button type="button" class="btn ghost danger" data-a="settings-logout">${icon('logout')}<span>${th('auth.logout')}</span></button></div>
    </form></div>
    ${sub(th('outils.color'), `<p class="hint">${th('outils.colorHint')}</p><div class="ou-swatches" role="radiogroup" aria-label="${th('outils.color')}">${COLORS.map(([n, hex]) => `<label class="ou-sw" style="--sw:${hex}"><input type="radio" name="ou-color" value="${hex}" data-a="ou-color"${color === hex ? ' checked' : ''}><span aria-hidden="true"></span><span class="sr">${th('outils.color.' + n)}</span></label>`).join('')}</div>`, 'p-color')}
    ${sub(th('settings.lang'), `${langSeg()}<p class="hint">${th('outils.langHint')}</p>`, 'p-lang')}
    ${mailAddressBlock(ctx)}
    ${sub(th('outils.pw.title'), `<form class="form" data-form="ou-password" data-key="f-pw" novalidate>
      ${fieldHtml({ id: 'pwCurrent', label: t('outils.pw.current'), type: 'password', autocomplete: 'current-password', required: true })}
      ${fieldHtml({ id: 'pwNext', label: t('outils.pw.next'), type: 'password', autocomplete: 'new-password', minlength: 8, required: true, hint: t('invite.passwordHint') })}
      ${fieldHtml({ id: 'pwConfirm', label: t('outils.pw.confirm'), type: 'password', autocomplete: 'new-password', minlength: 8, required: true })}
      <div class="form-err" role="alert">${esc(ctx.ui.pwError || '')}</div>
      <p class="hint full">${th('outils.pw.hint')}</p>
      <div class="row full"><button type="submit" class="btn">${icon('key')}<span>${th('outils.pw.change')}</span></button></div></form>`, 'p-pw')}
    ${sub(th('outils.devices'), `<p class="hint">${th('outils.devices.hint')}</p>${devs}`, 'p-dev')}
    ${ctx.cid && views.has('accueil') ? `<div class="sec" data-key="p-welcome"><a class="btn ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'accueil' }))}">${icon('home')}<span>${th('outils.welcomeAgain')}</span></a></div>` : ''}`;
}

// ------------------------------------------------------------ Apparence
// 2.0 (chantier A) : les écrans sont rangés par espace ; décocher retire un écran de son espace (prefs.hiddenTabs).
// L'ancien réglage 1.x (prefs.tabs : écrans visibles) est relu tant que hiddenTabs n'existe pas.
function tabsBlock(ctx) {
  const hidden = hiddenSet(ctx.prefs);
  const spaces = visibleSpaces({ views: Array.from(views.values()), role: ctx.role, prefs: {}, off: offViewIds() });
  return `<p class="hint">${ctx.th('fd.set.tabsHint')}</p>${spaces.map((s) => `<fieldset class="field" data-key="tsp-${s.id}"><legend>${ctx.icon(s.icon)} ${ctx.th('fd.space.' + s.id)}</legend>
    <ul class="tabsel">${s.tabs.flatMap((tab) => tab.views).map((v) => {
      const name = viewLabel(v);
      return `<li data-key="tab-${ctx.esc(v.id)}"><label class="check"><input type="checkbox" data-a="tab-toggle" data-id="${ctx.esc(v.id)}"${v.pinned || !hidden.has(v.id) ? ' checked' : ''}${v.pinned ? ' disabled' : ''}><span>${ctx.icon(v.icon || 'grid')} ${ctx.esc(name)}${v.pinned ? `<small>${ctx.th('settings.tabsPinned')}</small>` : ''}</span></label></li>`;
    }).join('')}</ul></fieldset>`).join('')}`;
}
function apparence(ctx) {
  const { th, icon, t } = ctx;
  const p = ctx.prefs;
  const ch = ctx.character;
  const chTheme = ch?.theme ? t('theme.' + ch.theme) : '';
  // 4.0 (socle-v4) : apparence, jour ou nuit, couleur des actions, matière, densité, contraste (views/_apparence-reglages.js) ;
  // l'ancien choix parmi les thèmes est traduit (shared/apparences.js) et n'est plus proposé
  return `${apparenceBloc(ctx, sub)}
    ${sub(th('settings.theme.follow'), `<label class="check"><input type="checkbox" data-a="set-pref" data-k="themeFollowsCharacter"${p.themeFollowsCharacter ? ' checked' : ''}><span>${th('settings.theme.follow')}<small>${ch ? (chTheme ? th('settings.theme.followHint', { name: ch.name, theme: chTheme }) : th('settings.theme.followNone', { name: ch.name })) : th('settings.theme.followNoChar')}</small></span></label>
      <p class="hint" data-key="atelier"><a href="#/atelier">${icon('brush')} ${th('atelier.lien')}</a> ${th('atelier.lien.desc')}</p>`, 'a-theme')}
    ${sub(th('settings.textSize'), seg(ctx, 'textSize', [['s', 'settings.text.s'], ['m', 'settings.text.m'], ['l', 'settings.text.l'], ['xl', 'settings.text.xl']], p.textSize, 'settings.textSize'), 'a-text')}
    ${sub(th('a11y.set.title'), `${check(ctx, 'bigTargets', p.bigTargets, t('a11y.set.big'), t('a11y.set.bigHint'))}${check(ctx, 'colorblind', p.colorblind, t('a11y.set.cb'), t('a11y.set.cbHint'))}<p class="hint">${th('a11y.set.hint')}</p>`, 'a-a11y')}
    ${sub(th('pouce.title'), `${check(ctx, 'oneHand', p.oneHand, t('pouce.on'), t('pouce.hint'))}<p class="hint">${th('pouce.side')}</p>${seg(ctx, 'oneHandSide', [['right', 'pouce.side.right'], ['left', 'pouce.side.left']], p.oneHandSide === 'left' ? 'left' : 'right', 'pouce.side')}`, 'a-onehand')}
    ${sub(th('hp.db.title'), `${check(ctx, 'beginner', p.beginner, t('hp.db.on'), t('hp.db.hint'))}`, 'a-beginner')}
    ${ctx.lang === 'fr' ? sub(th('settings.terms'), `${seg(ctx, 'termsStyle', [['bilingual', 'settings.terms.bilingual'], ['french', 'settings.terms.french'], ['english', 'settings.terms.english']], p.termsStyle || 'bilingual', 'settings.terms')}<p class="hint">${th('settings.termsHint')} <span class="ou-example" data-key="terms-ex">${ctx.term('Cunning Action', 'Ruse')}</span></p>`, 'a-terms') : ''}
    ${sub(th('q1.units'), `${seg(ctx, 'units', [['auto', 'q1.units.auto'], ['ft', 'q1.units.ft'], ['m', 'q1.units.m']], ['ft', 'm'].includes(p.units) ? p.units : 'auto', 'q1.units')}<p class="hint">${th('q1.unitsHint')} <span class="ou-example" data-key="units-ex">${ctx.esc(ctx.dist(30))}</span></p>`, 'a-units')}
    ${sub(th('settings.sounds'), `<div class="row">${check(ctx, 'sounds', p.sounds, t('settings.soundsOn'))}<button type="button" class="btn sm" data-a="sound-test"${p.sounds ? '' : ' disabled'}>${icon('volume')}<span>${th('settings.soundTest')}</span></button></div><p class="hint">${th('mvt.soundsHint')}</p>`, 'a-sounds')}
    ${sub(th('mvt.vibrate'), `<label class="check"><input type="checkbox" data-a="mvt-vibrate"${p.gestureVibrate ? ' checked' : ''}${canVibrate() ? '' : ' disabled'}><span>${th('mvt.vibrateOn')}<small>${th(canVibrate() ? 'mvt.vibrateHint' : 'mvt.vibrateNone')}</small></span></label>`, 'a-vibrate')}
    ${sub(th('mvt.light'), `<label class="check"><input type="checkbox" data-a="mvt-tilt"${p.tiltLight ? ' checked' : ''}><span>${th('mvt.tiltOn')}<small>${th(ctx.ui.tiltError || 'mvt.tiltHint')}</small></span></label>`, 'a-light')}
    ${sub(th('outils.dictation'), `${check(ctx, 'dictation', p.dictation, t('outils.dictationOn'), canDictate() ? t('outils.dictationHint') : t('outils.dictationNone'))}`, 'a-dict')}
    ${sub(th('voix.set.title'), `<label class="check"><input type="checkbox" data-a="voix-pref"${p.voiceCommands === true ? ' checked' : ''}><span>${th('voix.set.on')}<small>${th('voix.set.hint')}</small></span></label>${voixEtat(ctx, etatVoix())}`, 'a-voix')}
    ${sub(th('fd.set.motion'), `${seg(ctx, 'motion', [['normal', 'fd.set.motion.normal'], ['reduced', 'fd.set.motion.reduced'], ['none', 'fd.set.motion.none']], ['normal', 'reduced', 'none'].includes(p.motion) ? p.motion : 'normal', 'fd.set.motion')}<p class="hint">${th('fd.set.motionHint')} ${th('mvt.motionHint')}</p>`, 'a-motion')}
    ${immersionReglages(ctx, sub)}
    ${sub(th('fd.set.ambient'), `<label class="check"><input type="checkbox" data-a="ambient-toggle"${ambient() ? ' checked' : ''}><span>${th('fd.set.ambientOn')}<small>${th('fd.menu.nightHint')}</small></span></label>`, 'a-ambient')}
    ${sub(th('monde.set.light'), `<label class="check"><input type="checkbox" data-a="lm-teinte"${teinteVoulue() ? ' checked' : ''}><span>${th('monde.set.lightOn')}<small>${th('monde.set.lightHint')}</small></span></label>`, 'a-monde')}
    ${sub(th('monde.set.fond'), `${radios(ctx, 'lm-fond', FONDS.map((v) => [v, t('monde.set.fond.' + v)]), fondReglage(), t('monde.set.fond'), 'lm-fond')}<p class="hint">${th('monde.set.fondHint')}${fondLent() && fondReglage() === 'auto' ? ` ${th('monde.set.fondSlow')}` : ''}</p>`, 'a-fond')}
    ${sub(th('vie.set.title'), `${radios(ctx, 'vie-reglage', REGLAGES_VIE.map((v) => [v, t('vie.set.' + v)]), vieReglage(), t('vie.set.title'), 'vie-reglage')}<p class="hint">${th('vie.set.hint')}${vieLente() && vieReglage() === 'auto' ? ` ${th('vie.set.slow')}` : ''}</p>`, 'a-vie')}
    ${ctx.cid ? sub(th('settings.tabs'), tabsBlock(ctx), 'a-tabs') : ''}`;
}

/** 3.2 (lot 10, UX14) : reconnaissance vocale sur cet appareil (raison quand c'est indisponible, installation sur un geste). */
function voixEtat(ctx, e) {
  const { th, icon } = ctx;
  const btn = e === 'downloadable' ? `<button type="button" class="btn block voix-inst" data-a="voix-installer">${icon('plus')}<span class="grow"><b>${th('voix.installer')}</b> <small>${th('voix.installerNote')}</small></span></button>` : '';
  return `<div class="voix-bloc" data-key="voix-etat"><p class="hint voix-etat" data-etat="${e}">${icon(iconeEtatVoix(e))} <span>${th('voix.etat.' + e)}</span></p>${btn}</div>`;
}

// ------------------------------------------------------------ Confidentialité et partage
function confidentialite(ctx) {
  const { th, esc, t } = ctx;
  const p = ctx.prefs;
  let chars = '';
  if (!ctx.cid) chars = needCampaign(ctx);
  else if (ctx.role === 'guest') chars = `<p class="muted">${th('outils.share.guest')}</p>`;
  else {
    const q = ctx.use(ctx.path('/characters'));
    if (q.loading) chars = skel(2);
    else if (q.error) chars = loadError(q.error, ctx.path('/characters'));
    else {
      const mine = (q.data?.items || []).filter((c) => c.mine);
      chars = mine.length ? `<ul class="list ou-share">${mine.map((c) => `<li data-key="sh-${esc(c.id)}"><span class="t grow">${esc(c.name)}</span>
          <span class="ou-share-f"><label for="ou-sg-${esc(c.id)}">${th('outils.share.group')}</label><select id="ou-sg-${esc(c.id)}" data-a="ou-share" data-id="${esc(c.id)}" data-k="shareGroup">${['full', 'status', 'name'].map((v) => `<option value="${v}"${(c.shareGroup || 'status') === v ? ' selected' : ''}>${th('outils.share.g.' + v)}</option>`).join('')}</select></span>
          <span class="ou-share-f"><label for="ou-sm-${esc(c.id)}">${th('outils.share.gm')}</label><select id="ou-sm-${esc(c.id)}" data-a="ou-share" data-id="${esc(c.id)}" data-k="shareGm">${['full', 'status'].map((v) => `<option value="${v}"${(c.shareGm || 'full') === v ? ' selected' : ''}>${th('outils.share.m.' + v)}</option>`).join('')}</select></span></li>`).join('')}</ul>`
        : `<p class="muted">${th('outils.share.none')}</p>`;
    }
  }
  return `${sub(th('settings.notes'), `${seg(ctx, 'defaultVisibility', [['private', 'vis.private'], ['gm', 'liens.vis.gm'], ['group', 'vis.group']], ['gm', 'group'].includes(p.defaultVisibility) ? p.defaultVisibility : 'private', 'settings.notes')}<p class="hint">${th('outils.visHint')}</p>`, 'c-vis')}
    ${sub(th('outils.share.title'), `<p class="hint">${th('outils.share.hint')}</p>${chars}`, 'c-chars')}
    ${sub(th('outils.dice.title'), check(ctx, 'diceStats', p.diceStats === true, t('outils.dice.on'), t('outils.dice.hint')), 'c-dice')}
    ${sub(th('outils.rp.title'), check(ctx, 'aiRpLines', p.aiRpLines === true, t('outils.rp.on'), t('outils.rp.hint')), 'c-rp')}
    ${sub(th('sv.optout.title'), check(ctx, 'usageOptOut', p.usageOptOut === true, t('sv.optout.on'), t(ctx.features?.usage === false ? 'sv.optout.serverOff' : 'sv.optout.hint')), 'c-usage')}
    ${consentBlock(ctx)}
    ${tesDonnees(ctx)}
    ${deleteBlock(ctx)}`;
}

// ------------------------------------------------------------ Notifications
const pushSupported = (ctx) => typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined' && 'PushManager' in window && 'Notification' in window && !!ctx.features?.push && !!ctx.features?.vapidPublicKey;
async function swReg() {
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) throw new Error('sw');
  return reg;
}
function checkPush(ctx) {
  if (ctx.ui.pushChecking || ctx.ui.push) return;
  ctx.ui.pushChecking = true;
  (async () => {
    let state = 'off';
    try {
      if (Notification.permission === 'denied') state = 'denied';
      else { const reg = await swReg(); state = (await reg.pushManager.getSubscription()) ? 'on' : 'off'; }
    } catch (e) { state = 'nosw'; }
    ctx.set({ push: state, pushChecking: false });
  })();
}
function notifications(ctx) {
  const { th, icon, t } = ctx;
  const kinds = ctx.prefs.pushKinds || {};
  let device = '';
  if (pushSupported(ctx)) {
    checkPush(ctx);
    const st = ctx.ui.push || 'checking';
    const btn = st === 'on'
      ? `<button type="button" class="btn" data-a="ou-push-off">${icon('x')}<span>${th('outils.push.disable')}</span></button>`
      : st === 'off' ? `<button type="button" class="btn primary" data-a="ou-push-on"${ctx.ui.pushBusy ? ' disabled aria-busy="true"' : ''}>${icon('bell')}<span>${th('outils.push.enable')}</span></button>` : '';
    device = sub(th('outils.push.device'), `<p class="hint">${th('outils.push.hint')}</p><p data-key="push-st"><span class="pill${st === 'on' ? ' ok' : st === 'denied' ? ' bad' : ''}">${th('outils.push.state.' + st)}</span></p>${btn}`, 'n-dev');
  }
  // carte X (2.3, pour qui mène une table) ; alertes d'administration (2.2.1)
  // 4.2.1 : campagne tenue par les joueurs : la carte X prévient toute la table
  const xTable = ctx.role === 'player' && modeJoueurs(ctx);
  const pushKinds = [...PUSH_KINDS, ...(ctx.role === 'gm' || xTable ? ['safety_x'] : []), ...(ctx.me?.isAdmin ? ['admin_alert', 'app_feedback'] : [])];
  // 3.2 (UX8) : d'abord le canal de chaque type (appli, courriel, coupé), puis ce qui sonne aussi sur l'appareil
  return `${notifTopicsBlock(ctx)}${sub(th('nc.push.kinds'), `<p class="hint">${th('nc.push.kindsHint')}</p><div class="ou-checks">${pushKinds.map((k) => `<label class="check"><input type="checkbox" data-a="ou-pushkind" data-kind="${k}"${kinds[k] === false ? '' : ' checked'}><span>${th(k === 'safety_x' && xTable ? 'outils.notif.k.safety_xTable' : 'outils.notif.k.' + k)}</span></label>`).join('')}</div>`, 'n-kinds')}
    ${device}
    ${sub(th('outils.notif.sound'), check(ctx, 'notifSound', ctx.prefs.notifSound === true, t('outils.notif.soundOn'), ctx.prefs.sounds ? '' : t('outils.notif.soundNeedsSounds')), 'n-sound')}
    ${mailPrefsBlock(ctx)}`;
}

// ------------------------------------------------------------ Connecteur Claude
export function connectorSteps(ctx, url) {
  const { th, esc, t } = ctx;
  const cmd = `claude mcp add --transport http --scope user grimoire ${url}`;
  return `<ol class="ou-steps" data-key="steps-web">
      <li>${th('outils.cn.web.1')}</li><li>${th('outils.cn.web.2')}</li>
      <li>${th('outils.cn.web.3', { name: t('app.name') })}</li><li>${th('outils.cn.web.4')}</li>
      <li>${th('outils.cn.web.5')}</li><li>${th('outils.cn.web.6')}</li><li>${th('outils.cn.web.7')}</li></ol>
    <div class="banner" data-key="cn-team">${ctx.icon('users')}<span><b>${th('outils.cn.team.title')}</b> ${th('outils.cn.team')}</span></div>
    <h4 class="ou-h4">${th('outils.cn.mobile.title')}</h4><p>${th('outils.cn.mobile')}</p>
    <h4 class="ou-h4">${th('outils.cn.use.title')}</h4><p>${th('outils.cn.use', { name: t('app.name') })}</p>
    <h4 class="ou-h4">${th('outils.cn.code.title')}</h4>
    <div class="ou-copybox" data-key="cn-cmd"><code id="ou-cmd" class="grow">${esc(cmd)}</code>${copyBtn(cmd)}</div>
    <p class="hint">${th('outils.cn.code.hint')}</p>`;
}
/** D'où vient l'application (champ `via` du serveur) : Claude (web, Desktop, mobile), Claude Code, ou l'hôte de retour. */
const appVia = (ctx, c) => (c.via === 'claude' ? ctx.t('outils.cn.via.claude') : c.via === 'claude-code' ? ctx.t('outils.cn.via.code') : c.host || '');
function appItem(ctx, c) {
  const { th, esc, icon } = ctx;
  const name = c.name || c.clientId;
  const via = appVia(ctx, c);
  return `<li data-key="app-${esc(c.clientId)}"><span class="grow"><span class="t">${esc(name)}</span> <span class="pill${c.active ? ' ok' : ' line'}">${th(c.active ? 'outils.cn.active' : 'outils.cn.inactive')}</span><br>
        <span class="s">${via ? `<span class="ou-via"${c.host ? ` title="${esc(c.host)}"` : ''}>${th('outils.cn.via', { app: via })}</span> · ` : ''}${th('outils.cn.linked', { date: when(ctx, c.createdAt) })}${c.lastUsedAt ? ' · ' + th('outils.cn.lastUsed', { when: ctx.fmtRel(c.lastUsedAt) }) : ''}</span></span>
        ${c.active ? `<button type="button" class="btn sm ghost danger" data-a="ou-revoke" data-id="${esc(c.clientId)}" data-name="${esc(name)}">${icon('x')}<span>${th('outils.cn.revoke')}<span class="sr"> ${esc(name)}</span></span></button>` : ''}</li>`;
}
function claudeSection(ctx) {
  const { th, esc, icon } = ctx;
  const q = ctx.use('/api/me/connector');
  const url = q.data?.mcpUrl || `${String(ctx.features?.baseUrl || location.origin).replace(/\/+$/, '')}/mcp`;
  let apps;
  if (q.loading) apps = skel(2);
  else if (q.error) apps = loadError(q.error, '/api/me/connector');
  else {
    const list = q.data?.clients || [];
    // applications sans jeton actif depuis plus de 24 h : repliées (chaque reconnexion depuis Claude en crée une)
    const older = q.data?.older || [];
    apps = (list.length ? `<ul class="list ou-apps">${list.map((c) => appItem(ctx, c)).join('')}</ul>` : `<p class="muted ou-empty-apps">${th('outils.cn.none')}</p>`)
      + (older.length ? `<details class="ou-details" data-key="cn-older"><summary>${th('outils.cn.older', { n: older.length })}</summary><p class="hint">${th('outils.cn.olderHint')}</p><ul class="list ou-apps">${older.map((c) => appItem(ctx, c)).join('')}</ul></details>` : '');
  }
  const guide = ctx.ui.guide ? guideBlock(ctx, 'connecteur') : `<button type="button" class="btn ghost" data-a="ou-guide">${icon('book')}<span>${th('outils.cn.guide')}</span></button>`;
  return `<p>${th('outils.cn.intro')}</p>
    <p class="hint">${th('outils.cn.rights')}</p>
    <div class="ou-url" data-key="cn-url"><span class="ou-label">${th('outils.cn.url')}</span><div class="ou-copybox"><code id="ou-mcp-url" class="grow">${esc(url)}</code>${copyBtn(url)}</div></div>
    ${sub(th('outils.cn.howto'), connectorSteps(ctx, url), 'cn-howto')}
    ${sub(th('outils.cn.apps'), `<p class="hint">${th('outils.cn.appsHint')}</p>${apps}`, 'cn-apps')}
    <div class="sec" data-key="cn-guide">${guide}</div>`;
}
/** Guide servi par le serveur (GET /api/docs/:name), chargé à la demande. */
export function guideBlock(ctx, name) {
  const { th } = ctx;
  const q = ctx.use(`/api/docs/${name}?lang=${ctx.lang}`);
  if (q.loading) return skel(4);
  if (q.error) return `<p class="muted">${th(q.error.status === 404 ? 'outils.guide.missing' : 'outils.loadError')}</p>`;
  if (q.data?.lang && q.data.lang !== ctx.lang) return `<p class="muted">${th('outils.guide.otherLang')}</p>`;
  return `<div class="prose ou-guide" data-key="guide-${name}">${richMd(ctx, mdPrep(q.data?.markdown || ''))}</div>`;
}

// ------------------------------------------------------------ IA dans l'appli
function ia(ctx) {
  const { th, esc, icon, t } = ctx;
  let status = '';
  if (ctx.cid) {
    const st = ctx.use(ctx.path('/ai'));
    if (st.loading) status = skel(1);
    else if (st.error) status = loadError(st.error, ctx.path('/ai'));
    else {
      const d = st.data || {};
      status = `<p data-key="ai-st"><span class="pill${d.available ? ' ok' : ' line'}">${th(d.available ? 'outils.ia.on' : 'outils.ia.off')}</span>${d.available && d.source ? ` <span class="small muted">${th('outils.ia.source.' + d.source)}</span>` : ''}${d.off ? ` <span class="small muted" data-key="ai-off">${th(modeJoueurs(ctx) ? 'tj2.iaOff' : 'mod.iaOff')}</span>` : ''}</p>`;
    }
  }
  const s = ctx.use('/api/me/secrets');
  let key;
  if (s.loading) key = skel(1);
  else if (s.error) key = loadError(s.error, '/api/me/secrets');
  else {
    const a = s.data?.anthropic || {};
    key = `<p data-key="key-st">${a.set ? `${icon('key')} ${th('outils.key.set', { hint: a.hint || '' })} <span class="small muted">${th('outils.key.updated', { date: when(ctx, a.updatedAt) })}</span>` : th('outils.key.none')}</p>
      <form class="form" data-form="ou-key" data-key="f-key" novalidate>
        ${fieldHtml({ id: 'ouKey', label: t(a.set ? 'outils.key.replace' : 'outils.key.add'), type: 'password', placeholder: 'sk-ant-…', autocomplete: 'off', hint: t('outils.key.hint') })}
        <div class="form-err" role="alert">${esc(ctx.ui.keyError || '')}</div>
        <div class="row full"><button type="submit" class="btn primary">${icon('check')}<span>${th('outils.key.save')}</span></button>
        ${a.set ? `<button type="button" class="btn ghost danger" data-a="ou-key-del">${icon('trash')}<span>${th('outils.key.remove')}</span></button>` : ''}</div></form>`;
  }
  return `<p>${th('outils.ia.intro')}</p>${status}
    ${sub(th('outils.key.title'), key, 'ia-key')}
    ${sub(th('outils.ia.cost.title'), `<p>${th('outils.ia.cost')}</p><p class="hint">${th('outils.ia.connectorFree')}</p>`, 'ia-cost')}
    ${aiMine(ctx)}
    ${aiCampaign(ctx)}`;
}

// ------------------------------------------------------------ Données
/** Nom comparable : casse, accents, apostrophes (’ ') et espaces ignorés (« Mass Baf’ » = « Mass Baf' »). */
const nameKey = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’'`´]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
/** Mon personnage (non mort) du même nom qu'un personnage à importer, avec son niveau ; null sinon (QA J-20). */
function sameNameChar(ctx, name) {
  const mine = (ctx.store.get(ctx.path('/characters'))?.items || []).filter((c) => c.mine && c.status !== 'dead');
  const c = mine.find((x) => nameKey(x.name) === nameKey(name));
  if (!c) return null;
  const level = (c.sheet?.classes || []).reduce((t, e) => t + (Number(e.level) || 0), 0) || c.sheet?.level || null;
  return { id: c.id, name: c.name, level };
}
function donnees(ctx) {
  const { th, esc, icon, t } = ctx;
  if (!ctx.cid) return needCampaign(ctx);
  if (ctx.role !== 'guest' && ctx.ui.imp?.preview) ctx.use(ctx.path('/characters')); // J-20 : homonyme à signaler
  const scope = ctx.ui.scope === 'readable' ? 'readable' : 'mine';
  const link = (format, ic, label) => `<a class="btn" data-key="ex-${format}" href="${esc(ctx.path(`/export?format=${format}&scope=${scope}`))}" download data-export="${format}">${icon(ic)}<span>${th(label)}</span></a>`;
  const imp = ctx.ui.imp || {};
  let importBody;
  if (ctx.role === 'guest') importBody = `<p class="muted">${th('outils.imp.guest')}</p>`;
  else if (imp.result) {
    const r = imp.result;
    importBody = `<div class="banner ok" role="status" data-key="imp-done">${icon('check')}<div><b>${th('outils.imp.done')}</b>
      <ul class="ou-ul">${r.character ? `<li>${r.character.skipped ? th('outils.imp.charSkipped') : th('outils.imp.charCreated', { name: r.character.name || '' })}</li>` : ''}
      ${r.retired ? `<li data-key="imp-retired">${th('q1.imp.retired', { name: r.retired })}</li>` : ''}<li>${th('outils.imp.created', { n: r.created || 0 })}</li>${r.skipped ? `<li>${th('outils.imp.skipped', { n: r.skipped })}</li>` : ''}${r.linked ? `<li>${th('outils.imp.linked', { n: r.linked })}</li>` : ''}${r.images ? `<li>${th('adm.imp.images', { n: r.images })}</li>` : ''}</ul>
      <p>${th('outils.imp.private')}</p>
      ${r.character && !r.character.skipped && r.theme && !ctx.prefs.themeFollowsCharacter ? `<div class="row" data-key="imp-theme"><button type="button" class="btn sm" data-a="adm-follow-theme">${icon('brush')}<span>${th('adm.imp.followTheme')}</span></button><span class="hint grow">${th('adm.imp.theme', { theme: t('theme.' + r.theme) })} · ${th('adm.imp.followThemeHint')}</span></div>` : ''}</div></div>
      <button type="button" class="btn ghost" data-a="ou-imp-reset">${icon('upload')}<span>${th('outils.imp.again')}</span></button>`;
  } else if (imp.preview) {
    const p = imp.preview;
    const rows = [['character', p.character ? 1 : 0], ['places', p.journal?.places], ['quests', p.journal?.quests], ['clues', p.journal?.clues], ['npcs', p.journal?.npcs], ['questions', p.journal?.questions], ['party', p.party], ['bestiary', p.bestiary], ['sessions', p.sessions], ['registry', p.registry], ['inventory', p.inventory]].filter(([, n]) => n);
    // 2.0 : résumés de session, carnet des boulangeries, pains donnés, illustrations du bestiaire
    const more = [['summaries', p.summaries], ['bakeries', p.bakeries], ['gifts', p.gifts], ['images', p.bestiaryImages]].filter(([, n]) => n);
    // J-20 : un personnage du même nom existe déjà (apostrophes et casse ignorées) : on le dit avant d'importer
    const dup = p.character ? sameNameChar(ctx, p.character) : null;
    importBody = `<div class="card inner" data-key="imp-prev"><p><b>${esc(imp.fileName || '')}</b>${p.app ? `<br><span class="small muted">${th('adm.imp.from', { app: p.app })}</span>` : ''}</p>
      ${p.character ? `<p>${th('outils.imp.char', { name: p.character })}${p.theme ? `<br><span class="small">${th('adm.imp.theme', { theme: t('theme.' + p.theme) })}</span>` : ''}</p>` : ''}
      <ul class="ou-ul">${rows.filter(([k]) => k !== 'character').map(([k, n]) => `<li>${th('outils.imp.k.' + k, { n })}</li>`).join('')}${more.map(([k, n]) => `<li>${th('adm.imp.k.' + k, { n })}</li>`).join('')}${p.reserve ? `<li>${th('adm.imp.reserve', p.reserve)}</li>` : ''}${p.reserve?.merged?.length ? `<li data-key="imp-merged">${th('q1.imp.merged', { items: p.reserve.merged.join(', ') })}</li>` : ''}</ul>
      ${p.character ? `<label class="check"><input type="checkbox" id="ou-imp-char" checked><span>${th('outils.imp.withChar')}</span></label>` : ''}
      ${dup ? `<div class="banner warn q1-imp-dup" role="status" data-key="imp-dup">${icon('g1Alert')}<div><p>${th('q1.imp.dup', { name: dup.name, level: dup.level || '?' })}</p>
        <label class="check"><input type="checkbox" id="ou-imp-retire"><span>${th('q1.imp.retire', { name: dup.name })}<small>${th('q1.imp.retireHint')}</small></span></label></div></div>` : ''}
      <p class="hint">${th('outils.imp.private')}</p>
      <div class="row"><button type="button" class="btn primary" data-a="ou-imp-go"${imp.busy ? ' disabled aria-busy="true"' : ''}>${icon('upload')}<span>${th(imp.busy ? 'outils.imp.busy' : 'outils.imp.confirm')}</span></button>
      <button type="button" class="btn ghost" data-a="ou-imp-reset">${th('ui.cancel')}</button></div></div>`;
  } else {
    importBody = `<p class="hint">${th('adm.imp.hint')}</p>
      ${imp.error ? `<div class="banner bad" role="alert" data-key="imp-err">${icon('x')}<span>${esc(imp.error)}</span></div>` : ''}
      <label class="btn ou-file" data-key="imp-pick">${icon('upload')}<span>${th(imp.busy ? 'outils.imp.reading' : 'outils.imp.pick')}</span><input type="file" class="sr" accept=".json,application/json" data-a="ou-imp-file" aria-label="${th('outils.imp.pick')}"></label>`;
  }
  return `${sub(th('outils.ex.title'), `<p class="hint">${th('outils.ex.hint')}</p>
      ${radios(ctx, 'ou-scope', [['mine', t('outils.ex.mine')], ['readable', t('outils.ex.readable')]], scope, t('outils.ex.scope'), 'ou-scope', 'ou-seg-stack')}
      <div class="row ou-exports">${link('json', 'download', 'outils.ex.json')}${link('md', 'book', 'outils.ex.md')}${link('ics', 'calendar', 'outils.ex.ics')}</div>`, 'd-ex')}
    ${sub(th('adm.imp.title'), importBody, 'd-imp')}
    ${views.has('livre') && viewOn('livre') ? sub(th('outils.book.title'), `<p class="hint">${th('outils.book.hint')}</p><a class="btn" href="${esc(ctx.href({ cid: ctx.cid, view: 'livre' }))}">${icon('printer')}<span>${th('outils.book.open')}</span></a>`, 'd-book') : ''}`;
}

// ------------------------------------------------------------ Campagne (MJ)
function calOf(ctx) {
  const c = ctx.campaign?.settings?.calendar;
  if (c && Array.isArray(c.months) && c.months.length) return c;
  // calendrier par défaut, nommé dans la langue de l'interface
  return { ...CAL_DEFAULT, name: ctx.t('outils.cal.defaultName'), weekdays: CAL_DEFAULT.weekdays.map((_, i) => ctx.t('outils.cal.dayN', { n: i + 1 })), months: CAL_DEFAULT.months.map((m, i) => ({ name: ctx.t('outils.cal.monthN', { n: i + 1 }), days: m.days })) };
}
function campagne(ctx) {
  const { th, esc, icon, t } = ctx;
  const c = ctx.campaign || {};
  const st = c.settings || {};
  // 4.0 (table-joueurs) : campagne tenue par les joueurs : personne n'y devient MJ (sauf par la bascule) ; l'organisateur
  // n'a pas les outils du MJ (contenu maison, annonces, clés, vitrine)
  const pj = modeJoueurs(ctx);
  const gm = ctx.role === 'gm';
  const ROLES = pj ? ROLES_ALL.filter((r) => r !== 'gm') : ROLES_ALL;
  const titheP = Math.round(((st.tithe ?? 0.1) * 100) * 10) / 10;
  // membres
  const mq = ctx.use(ctx.path('/members'));
  let members;
  if (mq.loading) members = skel(3);
  else if (mq.error) members = loadError(mq.error, ctx.path('/members'));
  else {
    members = `<ul class="list ou-members">${(mq.data?.items || []).map((m) => `<li data-key="m-${esc(m.id)}"><span class="grow"><span class="t">${esc(m.displayName)}</span> <span class="s">@${esc(m.username)}${m.id === ctx.me?.id ? ' · ' + th('outils.camp.you') : ''}</span><br><span class="s">${m.lastSeenAt ? th('outils.camp.seen', { when: ctx.fmtRel(m.lastSeenAt) }) : ''}</span></span>
      <label class="sr" for="ou-role-${esc(m.id)}">${th('outils.camp.roleOf', { name: m.displayName })}</label>
      <select id="ou-role-${esc(m.id)}" class="ou-role" data-a="ou-role" data-uid="${esc(m.id)}" data-cur="${esc(m.role)}">${ROLES.map((r) => `<option value="${r}"${m.role === r ? ' selected' : ''}>${th('role.' + r)}</option>`).join('')}</select>
      ${m.id !== ctx.me?.id ? `<button type="button" class="iconbtn sm" data-a="ou-member-del" data-uid="${esc(m.id)}" data-name="${esc(m.displayName)}" aria-label="${th('outils.camp.remove', { name: m.displayName })}" title="${th('outils.camp.remove', { name: m.displayName })}">${icon('trash')}</button>` : ''}</li>`).join('')}</ul>`;
  }
  // invitations : un nouveau membre (invitation utilisée) arrive par le temps réel sur /members ; la liste des
  // invitations est alors rechargée (QA B-06), sans attendre un nouveau chargement de la page
  const mcount = mq.data ? (mq.data.items || []).length : null;
  if (mcount != null) {
    if (ctx.ui.memberCount != null && ctx.ui.memberCount !== mcount) setTimeout(() => ctx.store.invalidate(ctx.path('/invites'), { exact: true }), 0);
    ctx.ui.memberCount = mcount;
  }
  const iq = ctx.use(ctx.path('/invites'));
  let invites;
  if (iq.loading) invites = skel(2);
  else if (iq.error) invites = loadError(iq.error, ctx.path('/invites'));
  else {
    const now = Date.now();
    const list = iq.data?.items || [];
    invites = list.length ? `<ul class="list ou-invites">${list.map((i) => {
      const expired = !i.usedAt && Date.parse(i.expiresAt) < now;
      const state = i.usedAt ? th('outils.inv.used', { name: i.usedBy || '?', date: when(ctx, i.usedAt) }) : expired ? th('outils.inv.expired') : th('outils.inv.expires', { date: when(ctx, i.expiresAt) });
      return `<li data-key="i-${esc(i.ref)}"><span class="grow"><span class="pill">${th('role.' + i.role)}</span> ${i.note ? `<span class="t">${esc(i.note)}</span>` : ''}<br><span class="s">${state}</span></span>
        ${!i.usedAt && !expired ? `<button type="button" class="btn sm ghost danger" data-a="ou-inv-del" data-ref="${esc(i.ref)}">${icon('x')}<span>${th('outils.inv.revoke')}</span></button>` : ''}</li>`;
    }).join('')}</ul>` : `<p class="muted">${th('outils.inv.none')}</p>`;
  }
  // le lien qui vient d'être créé n'est plus montré une fois utilisé (ou révoqué) : la liste dit par qui
  const freshRow = ctx.ui.newInvite && iq.data ? (iq.data.items || []).find((i) => i.ref === ctx.ui.newInvite.ref) : null;
  const fresh = ctx.ui.newInvite && (!ctx.ui.newInvite.ref || !iq.data || (freshRow && !freshRow.usedAt)) ? ctx.ui.newInvite : null;
  const inviteForm = `<form class="form" data-form="ou-invite" data-key="f-inv" novalidate>
      <fieldset class="field full"><legend>${th('outils.inv.role')}</legend>${radios(ctx, 'invRole', ROLES.map((r) => [r, t('role.' + r)]), ctx.ui.invRole || 'player', t('outils.inv.role'))}</fieldset>
      ${fieldHtml({ id: 'invDays', label: t('outils.inv.days'), type: 'select', value: '14', options: DAYS.map((d) => [String(d), t('outils.days', { n: d })]) })}
      ${fieldHtml({ id: 'invNote', label: t('outils.inv.note'), maxlength: 200, placeholder: t('outils.inv.notePh') })}
      <div class="row full"><button type="submit" class="btn primary">${icon('plus')}<span>${th('outils.inv.create')}</span></button></div></form>
    ${fresh ? `<div class="banner ok ou-newlink" data-key="inv-new" role="status">${icon('link')}<div class="grow"><b>${th('outils.inv.ready', { role: t('role.' + fresh.role) })}</b><div class="ou-copybox"><code id="ou-inv-url" class="grow">${esc(fresh.url)}</code>${copyBtn(fresh.url)}</div><p class="hint">${th('outils.inv.once', { date: when(ctx, fresh.expiresAt) })}</p>${fresh.token ? `<p><button type="button" class="btn" data-a="iq-show">${icon('plQr')}<span>${th('iq.show')}</span></button></p>` : ''}${inviteMailForm(ctx, fresh)}</div></div>` : ''}`;
  // secrets de campagne
  const sq = gm ? ctx.use(ctx.path('/secrets')) : { data: {} }; // 4.0 (table-joueurs) : clés de la campagne au MJ seul
  let secrets;
  if (sq.loading) secrets = skel(2);
  else if (sq.error) secrets = loadError(sq.error, ctx.path('/secrets'));
  else {
    const one = (kind, ic, type, ph) => {
      const d = sq.data?.[kind] || {};
      return `<form class="form ou-secret" data-form="ou-csecret" data-kind="${kind}" data-key="cs-${kind}" novalidate>
        <p class="full"><b>${icon(ic)} ${th('outils.cs.' + kind)}</b><br><span class="small">${d.set ? th('outils.key.set', { hint: d.hint || '' }) + ' · ' + th('outils.key.updated', { date: when(ctx, d.updatedAt) }) : th('outils.cs.none')}</span></p>
        ${fieldHtml({ id: 'cs-' + kind, label: t(d.set ? 'outils.cs.replace' : 'outils.cs.add'), type, placeholder: ph, autocomplete: 'off' })}
        <div class="row full"><button type="submit" class="btn">${icon('check')}<span>${th('ui.save')}</span></button>
        ${d.set ? `<button type="button" class="btn ghost danger" data-a="ou-csecret-del" data-kind="${kind}">${icon('trash')}<span>${th('outils.key.remove')}</span></button>` : ''}</div></form>`;
    };
    // Slack et Claude dans l'appli éteints par le MJ (2.6, A14) : leur secret n'est plus proposé (il reste enregistré)
    const offNote = ['slack', 'discord', 'claude'].filter((m) => !moduleOn(m)).map((m) => t('mod.' + m)).join(', ');
    secrets = `<p class="hint">${th('outils.cs.hint')}</p>${moduleOn('slack') ? one('slack_webhook', 'chat', 'url', 'https://hooks.slack.com/services/…') : ''}${moduleOn('discord') ? one('discord_webhook', 'send', 'url', 'https://discord.com/api/webhooks/…') : ''}${moduleOn('claude') ? one('anthropic', 'key', 'password', 'sk-ant-…') : ''}
      ${offNote ? `<p class="hint" data-key="cs-off">${icon('eyeoff')} ${th('mod.secretsOff', { list: offNote })} <a href="${esc(ctx.href({ cid: ctx.cid, view: 'settings', id: 'modules' }))}">${th('outils.s.modules')}</a></p>` : ''}`;
  }
  // calendrier et date en jeu
  const cal = ctx.ui.calDraft || calOf(ctx);
  const gd = st.gameDate && st.gameDate.year ? st.gameDate : null;
  const cur = gd ? calDescribe(gd, cal) : null;
  const B = 'data-bind="calEdit"';
  const calForm = `<form class="stack tight" data-form="ou-cal" data-key="f-cal" novalidate>
      <div class="form"><div class="field"><label for="ou-cal-name">${th('outils.cal.name')}</label><input id="ou-cal-name" name="calName" value="${esc(cal.name || '')}" maxlength="80" ${B}></div>
        <div class="field"><label for="ou-cal-era">${th('outils.cal.era')}</label><input id="ou-cal-era" name="calEra" value="${esc(cal.era || '')}" maxlength="40" placeholder="${th('outils.cal.eraPh')}" ${B}></div></div>
      <div class="field"><label for="ou-cal-wd">${th('outils.cal.weekdays')}</label><textarea id="ou-cal-wd" name="calWeekdays" rows="3" aria-describedby="ou-cal-wd-h" ${B}>${esc((cal.weekdays || []).join('\n'))}</textarea><div class="hint" id="ou-cal-wd-h">${th('outils.cal.weekdaysHint')}</div></div>
      <fieldset class="field"><legend>${th('outils.cal.months')}</legend><div class="ou-calrows">${(cal.months || []).map((m, i) => `<div class="ou-calrow" data-key="cm-${i}">
          <label class="sr" for="ou-cm-n-${i}">${th('outils.cal.monthName', { n: i + 1 })}</label><input id="ou-cm-n-${i}" name="mName" value="${esc(m.name)}" maxlength="40" ${B}>
          <label class="sr" for="ou-cm-d-${i}">${th('outils.cal.monthDays', { n: i + 1 })}</label><input id="ou-cm-d-${i}" name="mDays" type="number" min="1" max="100" inputmode="numeric" value="${Number(m.days) || 30}" ${B}>
          <button type="button" class="iconbtn sm" data-a="ou-cal-del" data-what="month" data-i="${i}" aria-label="${th('outils.cal.removeMonth', { name: m.name })}"${cal.months.length <= 1 ? ' disabled' : ''}>${icon('trash')}</button></div>`).join('')}</div>
        <button type="button" class="btn sm ghost" data-a="ou-cal-add" data-what="month">${icon('plus')}<span>${th('outils.cal.addMonth')}</span></button></fieldset>
      <fieldset class="field"><legend>${th('outils.cal.festivals')}</legend><div class="ou-calrows">${(cal.festivals || []).map((f, i) => `<div class="ou-calrow fest" data-key="cf-${i}">
          <label class="sr" for="ou-cf-n-${i}">${th('outils.cal.festName', { n: i + 1 })}</label><input id="ou-cf-n-${i}" name="fName" value="${esc(f.name)}" maxlength="40" ${B}>
          <label class="sr" for="ou-cf-a-${i}">${th('outils.cal.festAfter')}</label><select id="ou-cf-a-${i}" name="fAfter" ${B}>${(cal.months || []).map((m, j) => `<option value="${j}"${Number(f.afterMonth) === j ? ' selected' : ''}>${th('outils.cal.after', { name: m.name })}</option>`).join('')}</select>
          <label class="sr" for="ou-cf-d-${i}">${th('outils.cal.festDays')}</label><input id="ou-cf-d-${i}" name="fDays" type="number" min="1" max="30" inputmode="numeric" value="${Number(f.days) || 1}" ${B}>
          <button type="button" class="iconbtn sm" data-a="ou-cal-del" data-what="festival" data-i="${i}" aria-label="${th('outils.cal.removeFest', { name: f.name })}">${icon('trash')}</button></div>`).join('') || `<p class="hint">${th('outils.cal.noFest')}</p>`}</div>
        <button type="button" class="btn sm ghost" data-a="ou-cal-add" data-what="festival">${icon('plus')}<span>${th('outils.cal.addFest')}</span></button></fieldset>
      <div class="row"><button type="submit" class="btn primary">${icon('check')}<span>${th('outils.cal.save')}</span></button>${ctx.ui.calDraft ? `<button type="button" class="btn ghost" data-a="ou-cal-cancel">${th('ui.cancel')}</button>` : ''}</div></form>`;
  const dateForm = `<p data-key="gd-cur">${gd ? `${icon('calendar')} <b>${esc(gameDateText(gd, cal, calDescribe, calWeekday))}</b>` : th('outils.gd.none')}</p>
    ${gd ? `<div class="row"><button type="button" class="btn sm" data-a="ou-gd-add" data-n="-1">${icon('minus')}<span>${th('outils.gd.minus')}</span></button><button type="button" class="btn sm" data-a="ou-gd-add" data-n="1">${icon('plus')}<span>${th('outils.gd.plus')}</span></button><button type="button" class="btn sm" data-a="ou-gd-add" data-n="7">${icon('plus')}<span>${th('outils.gd.week', { n: (cal.weekdays || []).length || 7 })}</span></button></div>` : ''}
    <form class="form" data-form="ou-gd" data-key="f-gd" novalidate>
      ${fieldHtml({ id: 'gdDay', label: t('outils.gd.day'), type: 'number', min: 1, max: 100, value: cur?.day || 1, keep: false })}
      ${fieldHtml({ id: 'gdMonth', label: t('outils.gd.month'), type: 'select', value: String(cur?.month ?? 0), options: (cal.months || []).map((m, i) => [String(i), m.name]), keep: false })}
      ${fieldHtml({ id: 'gdYear', label: t('outils.gd.year'), type: 'number', min: -99999, max: 99999, value: gd?.year ?? 1, keep: false })}
      <div class="row full"><button type="submit" class="btn">${icon('check')}<span>${th('outils.gd.set')}</span></button></div></form>`;

  const vie = campagneVie(ctx); // 2.6 (A13 + A8) : place et IA, cycle de vie (archivée : bandeau en tête)
  return `${vie.top}${tenueSection(ctx)}<form class="form" data-form="ou-camp" data-key="f-camp" novalidate>
      ${fieldHtml({ id: 'campName', label: t('outils.camp.name'), value: c.name || '', required: true, maxlength: 120 })}
      ${fieldHtml({ id: 'campGuild', label: t('outils.camp.guild'), value: st.guildName || '', maxlength: 60 })}
      <fieldset class="field"><legend>${th('outils.camp.lang')}</legend>${radios(ctx, 'campLang', [['fr', t('lang.fr')], ['en', t('lang.en')]], st.lang === 'fr' ? 'fr' : 'en', t('outils.camp.lang'))}<span class="hint">${th('outils.camp.langHint')}</span></fieldset>
      ${moduleOn('dime') ? fieldHtml({ id: 'campTithe', label: t('outils.camp.tithe'), type: 'number', min: 0, max: 50, step: 1, value: titheP, hint: t('outils.camp.titheHint') }) : ''}
      ${fieldHtml({ id: 'campTz', label: t('sante.tz'), type: 'select', value: st.timezone || 'Europe/Paris', options: timeZones(st.timezone), hint: t('sante.tzHint') })}
      <div class="row full"><button type="submit" class="btn primary">${icon('check')}<span>${th('ui.save')}</span></button></div></form>
    ${sub(th('marches.set.title'), jeu(ctx), 'k-jeu')}
    ${gm ? sub(th('hb.title'), maisonPanel(ctx), 'k-maison') : ''}
    ${sub(th('outils.camp.members'), `<p class="hint">${th('outils.camp.membersHint')}</p>${members}`, 'k-members')}
    ${sub(th('outils.inv.title'), `${inviteForm}<h4 class="ou-h4">${th('outils.inv.list')}</h4>${invites}`, 'k-inv')}
    ${gm ? annoncesCampaignPanel(ctx) : ''}
    ${gm ? sub(th('outils.cs.title'), secrets, 'k-secrets') : ''}
    ${sub(th('outils.gd.title'), dateForm, 'k-date')}
    ${sub(th('outils.cal.title'), `<p class="hint">${th('outils.cal.hint')}</p>${calForm}`, 'k-cal')}
    ${(() => { const b = gm ? vitrineBlock(ctx) : ''; return b ? sub(th('adr.id.gmTitle'), b, 'k-vitrine') : ''; })()}
    ${vie.subs}`;
}

// fiches par version de règles et réglage des dons (GET …/classic?only=sheets, sans le catalogue de la version)
const classicKey = (ctx) => ctx.path('/classic?only=sheets');

// ------------------------------------------------------------ Campagne : réglages de jeu (2.0, chantier H)
// Progression « XP ou jalons » (settings.progression, lu par l'interface des joueurs : barre d'XP ou non) et
// statistiques SRD des monstres pour les joueurs (settings.srdStats, même réglage que dans les Règles, chantier E).
function jeu(ctx) {
  const { th } = ctx;
  const st = ctx.campaign?.settings || {};
  const prog = progressionOf(st);
  const srd = srdStatsMode(st);
  const seg = (name, value, opts, action) => `<div class="seg" role="radiogroup" aria-label="${th(name === 'mhProg' ? 'marches.set.progression' : 'reg.srd.modeTitle')}">${opts.map(([v, label]) => `<label><input type="radio" name="${name}" value="${v}" data-a="${action}"${v === value ? ' checked' : ''}><span>${label}</span></label>`).join('')}</div>`;
  const rs = rulesetId(st.ruleset);
  // 2.10 (T4) : fiches de la campagne par version de règles (chacune garde la sienne) et dons des versions de 2014
  const counts = ctx.use(classicKey(ctx)).data?.sheets || {};
  const sheets = Object.entries(counts).filter(([, n]) => n > 0);
  const sheetsLine = sheets.length ? `<p class="hint" data-key="mh-rules-sheets">${th('cl.set.sheets', { list: sheets.map(([k, n]) => ctx.t('cl.set.count', { name: rulesetName(k, ctx.lang), n })).join(', ') })}</p>` : '';
  const feats = isClassic(rs) ? `<fieldset class="field mh-set" data-key="mh-cfeats"><legend>${th('cl.set.feats')}</legend><label class="check"><input type="checkbox" data-a="mh-set-cfeats"${st.classicFeats === true ? ' checked' : ''}><span>${th('cl.set.featsLabel')}<small>${th('cl.set.featsHint')}</small></span></label></fieldset>` : '';
  return `<fieldset class="field mh-set" data-key="mh-rules"><legend>${th('rules.title')}</legend>${rulesetPicker(ctx, 'mhRules', rs, 'mh-set-rules')}<p class="hint">${th('rules.changeHint')}</p>${sheetsLine}</fieldset>${feats}
    <fieldset class="field mh-set" data-key="mh-prog"><legend>${th('marches.set.progression')}</legend>${seg('mhProg', prog, PROGRESSIONS.map((p) => [p, th('marches.set.prog.' + p)]), 'mh-set-prog')}<p class="hint">${th('marches.set.progHint.' + prog)}</p></fieldset>
    <fieldset class="field mh-set" data-key="mh-srd"><legend>${th('reg.srd.modeTitle')}</legend>${seg('mhSrd', srd, SRD_STATS_MODES.map((m) => [m, th('reg.srd.mode.' + m)]), 'mh-set-srd')}<p class="hint">${th('reg.srd.modeHint.' + srd)}</p></fieldset>`;
}

// ------------------------------------------------------------ Administration
// Comptes (2.0, chantier C) : liste cherchable, puis pour chaque compte (dépliant) ses campagnes et rôles, sa dernière
// activité, ses connexions Claude et les actions d'administration. Toute action est confirmée ici ET exigée par le
// serveur (confirm: true), et laisse une ligne au journal d'administration affiché plus bas.
const USERS = '/api/admin/users';
const PENDING = '/api/admin/invites';
const auditKey = (ctx) => `/api/admin/audit?limit=${Math.min(200, Number(ctx.ui.admAuditLimit) || 30)}`;
const fold = (x) => String(x || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function adminUserRow(ctx, u, { activeAdmins = 2 } = {}) {
  const { th, esc, icon } = ctx;
  const me = u.id === ctx.me?.id;
  // dernier administrateur actif : ni retrait des droits ni blocage (le serveur refuse aussi) ; dit pourquoi (QA MJ-25)
  const lastAdmin = u.isAdmin && !u.disabled && activeAdmins <= 1;
  const name = u.displayName || u.username;
  const pills = [u.isAdmin ? `<span class="pill">${icon('key')}${th('adm.u.admin')}</span>` : '', u.disabled ? `<span class="pill bad">${icon('lock')}${th('adm.u.blocked')}</span>` : '', u.resetPendingUntil ? `<span class="pill warn">${th('adm.u.resetPending')}</span>` : ''].join('');
  const camps = u.campaigns.length ? u.campaigns.map((c) => `${esc(c.name)} · ${th('role.' + c.role)}`).join(' — ') : th('adm.u.noCampaign');
  const seen = u.lastActiveAt ? th('adm.u.seen', { when: ctx.fmtRel(u.lastActiveAt) }) : th('adm.u.never');
  const claude = u.claude?.apps ? th('adm.u.claude', { n: u.claude.apps }) : th('adm.u.claudeNone');
  const reset = ctx.ui.admReset && ctx.ui.admReset.uid === u.id ? ctx.ui.admReset : null;
  const facts = [th('adm.u.created', { date: when(ctx, u.createdAt) }), esc(adminEmailFact(ctx, u)), th('adm.u.devices', { n: u.sessions || 0 }), u.claude?.lastUsedAt ? th('adm.u.claudeLast', { when: ctx.fmtRel(u.claude.lastUsedAt) }) : '', u.resetPendingUntil ? th('adm.u.resetUntil', { date: when(ctx, u.resetPendingUntil) }) : ''].filter(Boolean);
  const btn = (a, ic, label, extra = '', off = false) => `<button type="button" class="btn sm${extra}" data-a="${a}" data-uid="${esc(u.id)}" data-name="${esc(name)}"${off ? ` disabled aria-describedby="adm-last-${esc(u.id)}"` : ''}>${icon(ic)}<span>${th(label)}</span></button>`;
  const actions = [
    btn('adm-reset', 'key', 'adm.act.reset'),
    u.resetPendingUntil ? btn('adm-reset-revoke', 'x', 'adm.act.resetRevoke', ' ghost') : '',
    btn('adm-signout', 'logout', 'adm.act.signout', ' ghost'),
    me ? '' : u.disabled ? btn('adm-unblock', 'check', 'adm.act.unblock') : btn('adm-block', 'lock', 'adm.act.block', ' ghost danger', lastAdmin),
    u.isAdmin ? btn('adm-unadmin', 'x', 'adm.act.revokeAdmin', ' ghost danger', lastAdmin) : u.disabled ? '' : btn('adm-admin', 'key', 'adm.act.grant', ' ghost'),
    adminDeleteButton(ctx, u), // 2.8 (A10)
  ].join('');
  const memberships = u.campaigns.length ? `<ul class="list adm-camps">${u.campaigns.map((c) => `<li data-key="m-${esc(c.id)}"><span class="grow t">${esc(c.name)}</span>
      <label class="sr" for="adm-r-${esc(u.id)}-${esc(c.id)}">${th('adm.u.roleIn', { name, campaign: c.name })}</label>
      <select id="adm-r-${esc(u.id)}-${esc(c.id)}" data-a="adm-role" data-uid="${esc(u.id)}" data-cid="${esc(c.id)}" data-cur="${esc(c.role)}" data-name="${esc(name)}" data-camp="${esc(c.name)}">${ROLES.map((r) => `<option value="${r}"${c.role === r ? ' selected' : ''}>${th('role.' + r)}</option>`).join('')}</select>
      <button type="button" class="iconbtn sm" data-a="adm-remove" data-uid="${esc(u.id)}" data-cid="${esc(c.id)}" data-name="${esc(name)}" data-camp="${esc(c.name)}" aria-label="${th('adm.u.removeFrom', { name, campaign: c.name })}" title="${th('adm.u.removeFrom', { name, campaign: c.name })}">${icon('trash')}</button></li>`).join('')}</ul>`
    : `<p class="muted">${th('adm.u.noCampaign')}</p>`;
  return `<li data-key="u-${esc(u.id)}" class="adm-user${u.disabled ? ' off' : ''}"><details data-key="ud-${esc(u.id)}"${reset || ctx.ui.cptAdmDel === u.id ? ' open' : ''}>
    <summary><span class="grow"><span class="t">${esc(name)}</span> <span class="s">@${esc(u.username)}${me ? ` · ${th('adm.u.you')}` : ''}</span> ${pills}<br>
      <span class="s">${camps}</span><br><span class="s">${seen} · ${claude}</span></span></summary>
    <div class="adm-u-b">
      <p class="small muted">${facts.join(' · ')}</p>
      ${reset ? `<div class="banner ok" role="status" data-key="adm-reset-${esc(u.id)}">${icon('link')}<div class="grow"><b>${th('adm.act.resetReady', { name })}</b>
        <div class="ou-copybox"><code class="grow">${esc(reset.url)}</code>${copyBtn(reset.url)}</div>
        <p class="hint">${th('adm.act.resetOnce', { date: when(ctx, reset.expiresAt), name })}</p>
        <button type="button" class="btn sm ghost" data-a="adm-reset-hide">${th('adm.act.resetHide')}</button></div></div>` : ''}
      <h4 class="ou-h4">${th('adm.u.actions')}</h4><div class="row adm-acts">${actions}</div>${lastAdmin ? `<p class="hint small" id="adm-last-${esc(u.id)}">${icon('lock')} ${th('adm.u.lastAdmin')}</p>` : ''}
      ${adminDeleteBlock(ctx, u)}
      <h4 class="ou-h4">${th('adm.u.campaigns')}</h4>${memberships}
    </div></details></li>`;
}

function adminUsers(ctx) {
  const { th, esc, t } = ctx;
  // relues au plus toutes les 20 s pendant qu'on reste sur la page (connexions, invitations utilisées)
  const q = ctx.use(USERS, { ttl: 20000 });
  if (q.loading) return skel(3);
  if (q.error) return loadError(q.error, USERS);
  const all = q.data?.items || [];
  const needle = fold(ctx.ui.admQ);
  const list = needle ? all.filter((u) => [u.displayName, u.username, u.email, ...u.campaigns.map((c) => c.name)].some((x) => fold(x).includes(needle))) : all;
  const admins = all.filter((u) => u.isAdmin && !u.disabled).length, blocked = all.filter((u) => u.disabled).length;
  return `<p class="hint">${th('adm.users.hint')}</p>
    <div class="field adm-search"><label for="adm-q">${th('adm.users.search')}</label><input id="adm-q" type="search" data-bind="admQ" value="${esc(ctx.ui.admQ || '')}" placeholder="${esc(t('adm.users.searchPh'))}" autocomplete="off" data-keep="1"></div>
    <p class="small muted" role="status" data-key="adm-count">${th('adm.users.count', { n: list.length })} · ${th('adm.users.admins', { n: admins })}${blocked ? ` · ${th('adm.users.blockedN', { n: blocked })}` : ''}</p>
    ${list.length ? `<ul class="list adm-users">${list.map((u) => adminUserRow(ctx, u, { activeAdmins: admins })).join('')}</ul>` : `<p class="muted">${th('adm.users.none')}</p>`}`;
}

function adminPending(ctx) {
  const { th, esc, icon } = ctx;
  const q = ctx.use(PENDING, { ttl: 20000 });
  if (q.loading) return skel(2);
  if (q.error) return loadError(q.error, PENDING);
  const list = q.data?.items || [];
  if (!list.length) return `<p class="hint">${th('adm.pending.hint')}</p><p class="muted">${th('adm.pending.none')}</p>`;
  return `<p class="hint">${th('adm.pending.hint')}</p><ul class="list adm-pending">${list.map((i) => {
    const what = i.campaignId ? `${i.campaignName || '?'} · ${ctx.t('role.' + i.role)}` : ctx.t('adm.pending.account');
    return `<li data-key="p-${esc(i.ref)}"><span class="grow"><span class="t">${esc(what)}</span>${i.makeAdmin ? ` <span class="pill">${th('adm.pending.admin')}</span>` : ''}${i.note ? `<br><span class="s">${esc(i.note)}</span>` : ''}
      <br><span class="s">${i.createdByName ? th('adm.pending.by', { name: i.createdByName }) : th('adm.pending.cli')} · ${th('adm.pending.until', { date: when(ctx, i.expiresAt) })}</span></span>
      <button type="button" class="btn sm ghost danger" data-a="adm-inv-revoke" data-ref="${esc(i.ref)}" aria-label="${th('adm.pending.revokeOf', { what })}">${icon('x')}<span>${th('adm.pending.revoke')}</span></button></li>`;
  }).join('')}</ul>`;
}

function auditLine(ctx, a) {
  const { t } = ctx;
  const who = (n, u) => (n ? `${n}${u ? ` (@${u})` : ''}` : t('adm.log.someone'));
  const vars = {
    actor: a.cli ? t('adm.log.cli') : who(a.actorName, a.actorUsername), target: who(a.targetName, a.targetUsername), campaign: a.campaignName ? `« ${a.campaignName} »` : '?',
    from: a.detail?.from ? t('role.' + a.detail.from) : '?', to: a.detail?.to ? t('role.' + a.detail.to) : '?',
    what: a.campaignName ? `${a.campaignName}${a.detail?.role ? ` · ${t('role.' + a.detail.role)}` : ''}${a.detail?.makeAdmin ? ` · ${t('adm.pending.admin')}` : ''}` : `${t('adm.log.account')}${a.detail?.makeAdmin ? ` · ${t('adm.pending.admin')}` : ''}`, action: a.action,
    // sauvegardes (QA MJ-25)
    file: a.detail?.name || '?', size: a.detail?.bytes != null ? bytesText(a.detail.bytes, ctx.lang) : '?',
    // campagnes (2.6, A13 + A8) : limite d'un MJ autonome, comptes créés à l'import, modèle d'un clone
    n: a.detail?.maxCampaigns ?? a.detail?.accounts ?? '?', source: a.detail?.sourceName ? (ctx.lang === 'en' ? `“${a.detail.sourceName}”` : `« ${a.detail.sourceName} »`) : '?',
    // double authentification (2.7, A4) : obligation pour les administrateurs et pour les MJ
    // IA (2.8, A9) : prix estimé d'un modèle (dollars par million de jetons, entrée / sortie)
    model: a.detail?.model || '?', price: a.detail?.after ? `${usdText(a.detail.after.input, ctx.lang)} / ${usdText(a.detail.after.output, ctx.lang)}` : '?',
    // jetons d'API (3.1, lot 7, BK6) : nom du jeton révoqué, jetons permis ou coupés
    token: a.detail?.name || '?', onoff: a.action === 'api_tokens_policy' ? t(a.detail?.enabled ? 'apiv1.adm.logOn' : 'apiv1.adm.logOff') : '',
    mfa: a.action === 'mfa_policy' ? t('mfa.adm.logPolicy', { admins: t(a.detail?.admins ? 'mfa.adm.yes' : 'mfa.adm.no'), gms: t(a.detail?.gms ? 'mfa.adm.yes' : 'mfa.adm.no') }) : '',
  };
  if (ctx.lang === 'en') vars.campaign = a.campaignName ? `“${a.campaignName}”` : '?';
  const key = `adm.log.${a.action}`;
  const s = t(key, vars);
  return s === key ? t('adm.log.other', vars) : s;
}
function adminAudit(ctx) {
  const { th, esc, icon } = ctx;
  const key = auditKey(ctx);
  const q = ctx.use(key, { ttl: 20000 });
  if (q.loading) return skel(3);
  if (q.error) return loadError(q.error, key);
  const items = q.data?.items || [];
  if (!items.length) return `<p class="hint">${th('adm.audit.hint')}</p><p class="muted">${th('adm.audit.none')}</p>`;
  return `<p class="hint">${th('adm.audit.hint')}</p><ul class="list adm-audit">${items.map((a) => `<li data-key="a-${esc(a.id)}"><span class="grow"><span class="t">${esc(auditLine(ctx, a))}</span><br><span class="s"><time datetime="${esc(a.createdAt)}">${esc(ctx.fmtDate(a.createdAt, 'medium'))} · ${esc(ctx.fmtRel(a.createdAt))}</time></span></span></li>`).join('')}</ul>
    ${q.data?.next && (Number(ctx.ui.admAuditLimit) || 30) < 200 ? `<div class="row"><button type="button" class="btn sm ghost" data-a="adm-audit-more">${icon('down')}<span>${th('adm.audit.more')}</span></button></div>` : ''}`;
}

function admin(ctx) {
  const { th, esc, icon, t } = ctx;
  const inv = ctx.ui.adminInvite;
  const made = ctx.ui.newCampaign;
  const users = ctx.store.get(USERS)?.items || [];
  const gms = users.filter((u) => !u.disabled && u.id !== ctx.me?.id);
  // 3.2 (lot 8, AD4) : chaque panneau n'apparaît que pour la portée qui le permet (le serveur vérifie aussi chaque route)
  const can = (p) => adminCan(ctx, p);
  const full = !!ctx.me?.isAdmin;
  return `<p class="hint">${th('outils.adm.intro')}</p>${delegueBanner(ctx)}
    ${can('surveillance') ? sub(th('cpt.dash.title'), adminDashboard(ctx), 'ad-dash') : ''}
    ${can('comptes') ? sub(th('adm.users.title'), adminUsers(ctx), 'ad-users') : ''}
    ${can('comptes') || can('moderation') ? sub(th('adm.pending.title'), adminPending(ctx), 'ad-pending') : ''}
    ${can('comptes') ? sub(th('outils.adm.invite'), `<form class="form" data-form="ou-adm-invite" data-key="f-adm" novalidate>
        ${full ? `<label class="check full"><input type="checkbox" name="makeAdmin" id="ou-adm-admin"><span>${th('outils.adm.makeAdmin')}<small>${th('outils.adm.makeAdminHint')}</small></span></label>` : ''}
        ${fieldHtml({ id: 'admDays', label: t('outils.inv.days'), type: 'select', value: '7', options: DAYS.map((d) => [String(d), t('outils.days', { n: d })]) })}
        <div class="row full"><button type="submit" class="btn primary">${icon('plus')}<span>${th('outils.adm.create')}</span></button></div></form>
      ${inv ? `<div class="banner ok" data-key="adm-new" role="status">${icon('link')}<div class="grow"><b>${th(inv.admin ? 'outils.adm.readyAdmin' : 'outils.adm.ready')}</b><div class="ou-copybox"><code id="ou-adm-url" class="grow">${esc(inv.url)}</code>${copyBtn(inv.url)}</div><p class="hint">${th('outils.inv.once', { date: when(ctx, inv.expiresAt) })}</p></div></div>` : ''}`, 'ad-inv') : ''}
    ${can('campagnes') ? sub(th('outils.adm.campaign'), `<form class="form" data-form="ou-adm-camp" data-key="f-admc" novalidate>
        ${fieldHtml({ id: 'admCampName', label: t('outils.camp.name'), required: true, maxlength: 120 })}
        ${fieldHtml({ id: 'admCampGm', label: t('adm.camp.gm'), type: 'select', value: '', options: [['', t('adm.camp.gmMe', { name: ctx.me?.displayName || '' })], ...gms.map((u) => [u.id, `${u.displayName} (@${u.username})`])] })}
        <fieldset class="field"><legend>${th('outils.camp.lang')}</legend>${radios(ctx, 'admCampLang', [['fr', t('lang.fr')], ['en', t('lang.en')]], ctx.lang, t('outils.camp.lang'))}</fieldset>
        <fieldset class="field full"><legend>${th('rules.choose')}</legend>${rulesetPicker(ctx, 'admCampRules', 'srd52')}<p class="hint">${th('rules.chooseHint')}</p></fieldset>
        <div class="row full"><button type="submit" class="btn primary">${icon('castle')}<span>${th('outils.adm.createCamp')}</span></button></div></form>
      ${made ? `<div class="banner ok" data-key="adm-camp" role="status">${icon('check')}<span class="grow">${made.gmName ? th('adm.camp.madeFor', { name: made.name, gm: made.gmName }) : th('outils.adm.campMade', { name: made.name })}</span>${made.mine ? `<a class="btn sm" href="${esc(ctx.href({ cid: made.id }))}">${th('outils.adm.open')}</a>` : ''}</div>` : ''}`, 'ad-camp') : ''}
    ${can('campagnes') ? sub(th('adr.req.title'), demandesPanel(ctx), 'ad-requests') : ''}
    ${can('campagnes') ? sub(th('cv.adm.camps.title'), adminCampaignsPanel(ctx), 'ad-camps') : can('moderation') ? sub(th('adr.mod.title'), moderationPanel(ctx), 'ad-moderation') : ''}
    ${can('campagnes') ? sub(th('cpt.adm.ai.title'), adminAiPanel(ctx), 'ad-ai') : ''}
    ${can('campagnes') ? sub(th('cv.adm.creators.title'), adminCreatorsPanel(ctx), 'ad-creators') : ''}
    ${can('sauvegardes') ? sub(th('cv.imp.title'), adminImportPanel(ctx), 'ad-cimport') : ''}
    ${can('comptes') ? sub(th('mfa.adm.title'), adminMfaPanel(ctx), 'ad-mfa') : ''}
    ${can('comptes') ? sub(th('apiv1.adm.title'), adminJetonsPanel(ctx), 'ad-api') : ''}
    ${can('campagnes') ? annoncesAdminPanel(ctx) : ''}
    ${full ? sub(th('adr.title'), rolesPanel(ctx), 'ad-roles') : ''}
    ${full ? sub(th('adr.pv.title'), privacyPanel(ctx), 'ad-privacy') : ''}
    ${full ? sub(th('adr.id.title'), identityPanel(ctx), 'ad-identity') : ''}
    ${can('surveillance') ? sub(th('adm.audit.title'), adminAudit(ctx), 'ad-audit') : ''}
    ${can('sauvegardes') ? sub(th('adm.bk.title'), backupsPanel(ctx), 'ad-backups') : ''}
    ${can('sauvegardes') ? sub(th('adr.rs.section'), restoreSection(ctx), 'ad-restore') : ''}
    ${full ? sub(th('maj.title'), majPanel(ctx), 'ad-maj') : ''}
    ${can('surveillance') ? sub(th('sante.title'), health(ctx) + mailTestBlock(ctx), 'ad-health') : ''}
    ${can('surveillance') ? sub(th('alert.title'), alertsPanel(ctx), 'ad-alerts') : ''}
    ${can('surveillance') ? sub(th('errlog.title'), errorsPanel(ctx), 'ad-errors') : ''}
    ${full ? sub(th('retours.adm.title'), retoursAdmin(ctx), 'ad-retours') : ''}
    ${supervisionPanels(ctx, sub, { auditLine, can, full })}`;
}

// 4.3 (rail) : Retours de la table (administrateur complet), chargés au geste : l'écran des Réglages est près de son plafond
let retoursMod = null;
let retoursAttente = null;
function retoursAdmin(ctx) {
  if (retoursMod) return retoursMod.retoursPanel(ctx);
  retoursAttente ||= chargerRetours().then((m) => { retoursMod = m; app.render(); }).catch(() => { retoursAttente = null; });
  return skel(2);
}

/** Santé du serveur : bilan à la demande (GET /api/admin/health, textes déjà dans la langue du compte). */
function health(ctx) {
  const { th, esc, icon } = ctx;
  const h = ctx.ui.health;
  const btn = `<button type="button" class="btn${h?.report ? '' : ' primary'}" data-a="ou-health"${h?.busy ? ' disabled aria-busy="true"' : ''}>${icon('refresh')}<span>${th(h?.busy ? 'sante.checking' : h?.report ? 'sante.recheck' : 'sante.check')}</span></button>`;
  if (!h?.report) return `<p class="hint">${th('sante.hint')}</p><div class="row">${btn}</div>${h?.error ? `<p class="banner bad" role="alert">${esc(h.error)}</p>` : ''}`;
  const r = h.report;
  const cls = { ok: 'ok', warn: 'warn', error: 'bad' };
  const ico = { ok: 'check', warn: 'question', error: 'x' };
  const summary = r.errors ? th('sante.sumErr', { n: r.errors }) : r.warnings ? th('sante.sumWarn', { n: r.warnings }) : th('sante.sumOk');
  // problèmes d'abord, puis points à regarder, puis le reste (ordre du serveur conservé dans chaque groupe)
  const order = { error: 0, warn: 1, ok: 2 };
  const items = r.checks.map((c, i) => ({ c, i })).sort((a, b) => order[a.c.level] - order[b.c.level] || a.i - b.i).map(({ c }) => c);
  return `<p class="hint">${th('sante.hint')}</p>
    <div class="row"><span class="pill ${r.errors ? 'bad' : r.warnings ? 'warn' : 'ok'}" role="status">${summary}</span><span class="small muted grow">${th('sante.at', { when: ctx.fmtDate(r.checkedAt, 'time') })}</span>${btn}</div>
    <ul class="list ou-health">${items.map((c) => `<li data-key="h-${esc(c.id)}" data-level="${esc(c.level)}"><span class="pill ${cls[c.level]}" title="${th('sante.level.' + c.level)}">${icon(ico[c.level])}<span class="sr">${th('sante.level.' + c.level)}</span></span>
      <span class="grow"><span class="t">${esc(c.text)}</span>${c.fix ? `<br><span class="s"><b>${th('sante.fix')}</b> ${esc(c.fix)}</span>` : ''}</span></li>`).join('')}</ul>`;
}

// ------------------------------------------------------------ À propos
function apropos(ctx) {
  const { th, icon, esc } = ctx;
  return `<p>${th('settings.aboutText')}</p>
    <p class="small muted">${th('settings.srd')}</p>
    <p class="small muted">${th('settings.version', { v: ctx.features?.version || '—' })}</p>
    <p class="small muted">${th('premium.credits')}</p>
    <div class="row">${ctx.cid && views.has('aide') ? `<a class="btn" href="${esc(ctx.href({ cid: ctx.cid, view: 'aide' }))}">${icon('question')}<span>${th('nav.aide')}</span></a>` : ''}
    <a class="btn" href="#/campaigns">${icon('castle')}<span>${th('nav.switchCampaign')}</span></a></div>`;
}

const RENDER = { profil, connexion: mfaSection, apparence, des: desSection, confidentialite, notifications, securite: securiteSection, claude: claudeSection, api: jetonsSection, musique: musiqueSection, ia, donnees, campagne, modules: modulesSection, admin, apropos };

/** Navigation interne : la puce de la section visible est mise en avant pendant le défilement. */
let spying = false;
function installSpy() {
  if (spying) return;
  spying = true;
  let raf = 0;
  window.addEventListener('scroll', () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const secs = Array.from(document.querySelectorAll('.view-settings .ou-sec'));
      if (!secs.length) return;
      // 4.0 premium : une section amenée en haut s'arrête sous la marge de défilement de la page (coquille : bandeau des PV,
      // scroll-padding-top) plus la sienne (scroll-margin-top) ; un seuil fixe de 140 px désignait encore la précédente
      const marge = (el) => parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
      const seuil = (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0) + marge(secs[0]) + 48;
      let cur = secs[0];
      for (const el of secs) if (el.getBoundingClientRect().top < Math.max(140, seuil)) cur = el;
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) cur = secs[secs.length - 1];
      const id = cur.dataset.sec;
      const ui = app.ctx().ui;
      if (ui.sec === id) return;
      ui.sec = id;
      for (const b of document.querySelectorAll('.ou-subnav .ou-navi')) { if (b.dataset.id === id) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); }
      const on = document.querySelector(`.ou-subnav .ou-navi[data-id="${id}"]`);
      const bar = on?.closest('ul');
      if (on && bar && bar.scrollWidth > bar.clientWidth) bar.scrollTo({ left: on.offsetLeft - 12, behavior: 'auto' });
    });
  }, { passive: true });
}

/** Fait défiler jusqu'à une section (lien direct ou navigation interne). */
function scrollToSection(id, focus = false) {
  const el = document.getElementById('ou-s-' + id);
  if (!el) return;
  el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  if (focus) document.getElementById('ou-h-' + id)?.focus({ preventScroll: true });
}

// ------------------------------------------------------------ calendrier : lecture du formulaire
function readCal(form, ctx) {
  const base = ctx.ui.calDraft || calOf(ctx);
  const names = Array.from(form.querySelectorAll('[name="mName"]')).map((x) => x.value.trim());
  const days = Array.from(form.querySelectorAll('[name="mDays"]')).map((x) => Math.min(100, Math.max(1, parseInt(x.value, 10) || 30)));
  const fn = Array.from(form.querySelectorAll('[name="fName"]')).map((x) => x.value.trim());
  const fa = Array.from(form.querySelectorAll('[name="fAfter"]')).map((x) => Number(x.value) || 0);
  const fd = Array.from(form.querySelectorAll('[name="fDays"]')).map((x) => Math.min(30, Math.max(1, parseInt(x.value, 10) || 1)));
  return {
    name: form.querySelector('[name="calName"]')?.value.trim() || base.name || '',
    era: form.querySelector('[name="calEra"]')?.value.trim() || '',
    weekdays: String(form.querySelector('[name="calWeekdays"]')?.value || '').split(/\n|,/).map((x) => x.trim()).filter(Boolean).slice(0, 20),
    months: names.map((n, i) => ({ name: n || ctx.t('outils.cal.monthN', { n: i + 1 }), days: days[i] })),
    festivals: fn.map((n, i) => ({ name: n || ctx.t('outils.cal.festN', { n: i + 1 }), afterMonth: fa[i], days: fd[i] })),
  };
}
/** Écriture d'administration : confirm: true (exigé par le serveur), puis listes et journal relus. */
async function admPost(ctx, url, body = {}) {
  const res = await ctx.api.post(url, { ...body, confirm: true }, { queue: false });
  ctx.store.invalidate(USERS, { exact: true });
  ctx.store.invalidate(PENDING, { exact: true });
  ctx.store.invalidate('/api/admin/audit');
  return res;
}
const admUrl = (uid, what) => `${USERS}/${encodeURIComponent(uid)}/${what}`;

async function saveSettings(ctx, patch, okKey = 'ui.saved') {
  const res = await ctx.api.patch(ctx.path(''), { settings: patch }, { queue: false });
  ctx.store.set(ctx.path(''), { ...(ctx.campaign || {}), ...res });
  ctx.store.invalidate('/api/campaigns', { exact: true });
  ctx.toast(ctx.t(okKey), { type: 'ok' });
  return res;
}

// 3.2 (lot 10, UX14) : l'état de la reconnaissance sur l'appareil (vérifiée, installée) se redessine aussitôt
surEtatVoix(() => app.render());

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'settings', scope: 'any', title: 'nav.settings', icon: 'gear', nav: true, order: 90, pinned: true };
export default {
  ...lazy,
  onEnter(ctx) {
    installSpy();
    // invitations utilisées entre-temps (autre appareil, page restée ouverte) : relues à chaque arrivée sur la page
    if (peutOrganiser(ctx)) ctx.store.invalidate(ctx.path('/invites'), { exact: true });
    if (ctx.me?.isAdmin) { ctx.store.invalidate('/api/admin/users', { exact: true }); ctx.store.invalidate('/api/admin/invites', { exact: true }); }
    if (!ctx.route.id) return;
    const id = ctx.route.id;
    // 4.2 : fenêtre mesurée à l'horloge monotone (performance.now) : l'heure du système peut sauter (ou être figée)
    ctx.ui.goto = id; ctx.ui.gotoUntil = performance.now() + 1500; ctx.ui.sec = id;
    setTimeout(() => scrollToSection(id), 60);
    // « Créer une campagne » (écran des campagnes) : droit au champ du nom
    if (id === 'admin' && ctx.route.params?.get('new') === 'campaign') {
      setTimeout(() => { const f = document.getElementById('f-admCampName'); if (f) { f.scrollIntoView({ block: 'center' }); f.focus({ preventScroll: true }); } ctx.ui.goto = null; }, 400);
    }
  },
  binds: {
    /** Brouillon du calendrier tenu à jour à chaque frappe (un nouveau rendu ne perd rien). */
    calEdit: (val, ctx, el) => { const f = el.closest('form'); if (f) ctx.ui.calDraft = readCal(f, ctx); },
  },
  render(ctx) {
    const { th } = ctx;
    const secs = visibleSections(ctx);
    // lien direct #/…/settings/<section> : on y va (plusieurs fois pendant le chargement, la page grandit)
    if (ctx.route.id && ctx.ui.gotoHash !== ctx.route.hash) { ctx.ui.gotoHash = ctx.route.hash; ctx.ui.goto = ctx.route.id; ctx.ui.gotoUntil = performance.now() + 1500; }
    if (ctx.ui.goto && performance.now() < (ctx.ui.gotoUntil || 0)) { const id = ctx.ui.goto; setTimeout(() => scrollToSection(id), 40); } else ctx.ui.goto = null;
    const cur = ctx.ui.sec || ctx.route.id || secs[0].id;
    const nav = `<nav class="ou-subnav" aria-label="${th('outils.set.nav')}" data-key="subnav"><ul>${secs.map((s) => `<li data-key="n-${s.id}"><button type="button" class="ou-navi" data-a="ou-sec" data-id="${s.id}"${s.id === cur ? ' aria-current="true"' : ''}>${ctx.icon(s.icon)}<span>${th('outils.s.' + s.id)}</span></button></li>`).join('')}</ul></nav>`;
    return `<header class="view-h" data-key="head"><div><h1>${th('nav.settings')}</h1><p>${th('settings.intro')}</p></div></header>
      <div class="ou-set" data-key="set">${nav}<div class="ou-set-b" data-key="body">${secs.map((s) => section(ctx, s, RENDER[s.id](ctx))).join('')}</div></div>`;
  },
  actions: {
    ...maisonActions,
    ...hiddenActions,
    ...desActions,
    ...modulesActions,
    'ou-sec': (el, ctx) => { ctx.ui.sec = el.dataset.id; ctx.ui.goto = null; ctx.render(); scrollToSection(el.dataset.id, true); },
    'settings-logout': () => signOut(),
    'sound-test': () => { play('dice'); setTimeout(() => play('paper'), 420); setTimeout(() => play('quill'), 760); setTimeout(() => play('seal'), 1100); },
    // 3.0 (VP6) : vibrations par personne (coupées par défaut) ; une courte vibration confirme l'activation
    'mvt-vibrate': (el) => { setUserPrefs({ gestureVibrate: el.checked }); if (el.checked) { setVibrate(true); buzz('seal'); } },
    // 3.0 (VP17) : la lumière suit l'inclinaison ; sur iPhone, la permission n'est demandée que sur ce geste
    'mvt-tilt': async (el, ctx) => {
      const want = el.checked;
      const ok = await enableTilt(want);
      if (want && !ok) { el.checked = false; ctx.ui.tiltError = typeof window.DeviceOrientationEvent === 'undefined' ? 'mvt.tiltNone' : 'mvt.tiltDenied'; setUserPrefs({ tiltLight: false }); return; }
      ctx.ui.tiltError = '';
      setUserPrefs({ tiltLight: want });
    },
    // 3.1 (lot 6, VP12 + VP19) : réglages de l'appareil, gardés dans ce navigateur
    'lm-teinte': (el) => setTeinteVoulue(el.checked),
    'lm-fond': (el, ctx) => { setFondReglage(el.value); ctx.render(); },
    'vie-reglage': (el, ctx) => { setVieReglage(el.value); ctx.render(); },
    'ou-color': (el) => setUserPrefs({ color: el.value }),
    // 3.2 (lot 10, UX14) : commandes vocales, coupées par défaut ; l'avertissement passe avant l'activation
    'voix-pref': async (el, ctx) => {
      if (!el.checked) { setUserPrefs({ voiceCommands: false }); return; }
      el.checked = false;
      const ok = await ctx.confirm(ctx.t('voix.avert.text'), { title: ctx.t('voix.avert.title'), ok: ctx.t('voix.avert.ok'), careful: true });
      if (ok) setUserPrefs({ voiceCommands: true }); else ctx.render();
    },
    'voix-installer': () => installerVoix(), // geste explicite : le navigateur télécharge la reconnaissance
    'tab-toggle': (el, ctx) => {
      const hidden = hiddenSet(ctx.prefs);
      if (el.checked) hidden.delete(el.dataset.id); else hidden.add(el.dataset.id);
      setUserPrefs({ hiddenTabs: [...hidden] });
    },
    // appareils
    'ou-session-del': async (el, ctx) => {
      if (!(await ctx.confirm(ctx.t('outils.devices.confirm'), { danger: true, ok: ctx.t('outils.devices.signOut') }))) return;
      await ctx.api.del(`/api/me/sessions/${encodeURIComponent(el.dataset.ref)}`, { queue: false });
      ctx.store.invalidate('/api/me/sessions', { exact: true });
      ctx.toast(ctx.t('outils.devices.done'), { type: 'ok' });
    },
    // partage des personnages
    'ou-share': async (el, ctx) => {
      const key = ctx.path('/characters');
      const prev = ctx.store.get(key);
      const patch = { [el.dataset.k]: el.value };
      ctx.store.patch(key, (d) => d && ({ ...d, items: d.items.map((x) => (x.id === el.dataset.id ? { ...x, ...patch } : x)) }));
      try {
        const res = await ctx.api.patch(ctx.path(`/characters/${el.dataset.id}`), patch, { label: 'character' });
        if (res?.queued) ctx.toast(ctx.t('sync.queuedToast'), { type: 'warn' });
        else { if (res?.id) ctx.store.patch(key, (d) => d && ({ ...d, items: d.items.map((x) => (x.id === res.id ? { ...x, ...res } : x)) })); ctx.toast(ctx.t('outils.share.saved'), { type: 'ok' }); }
      } catch (e) { if (prev) ctx.store.set(key, prev); throw e; }
    },
    // notifications
    'ou-pushkind': (el, ctx) => setUserPrefs({ pushKinds: { ...(ctx.prefs.pushKinds || {}), [el.dataset.kind]: el.checked } }),
    'ou-push-on': async (el, ctx) => {
      ctx.set({ pushBusy: true });
      try {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') { ctx.set({ push: 'denied', pushBusy: false }); return; }
        const reg = await swReg();
        const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(ctx.features.vapidPublicKey) });
        await ctx.api.post('/api/push/subscribe', s.toJSON(), { queue: false });
        setUserPrefs({ push: true });
        ctx.set({ push: 'on', pushBusy: false });
        ctx.toast(ctx.t('outils.push.enabled'), { type: 'ok' });
      } catch (e) { ctx.set({ pushBusy: false }); ctx.toast(ctx.t('outils.push.failed'), { type: 'error' }); }
    },
    'ou-push-off': async (el, ctx) => {
      try {
        const reg = await swReg();
        const s = await reg.pushManager.getSubscription();
        if (s) { await ctx.api.post('/api/push/unsubscribe', { endpoint: s.endpoint }, { queue: false }).catch(() => {}); await s.unsubscribe(); }
      } catch (e) { /* plus d'abonnement */ }
      ctx.set({ push: 'off' });
      ctx.toast(ctx.t('outils.push.disabled'));
    },
    // connecteur
    'ou-revoke': async (el, ctx) => {
      if (!(await ctx.confirm(ctx.t('outils.cn.revokeQ', { name: el.dataset.name }), { danger: true, ok: ctx.t('outils.cn.revoke') }))) return;
      await ctx.api.del(`/api/me/connector/${encodeURIComponent(el.dataset.id)}`, { queue: false });
      ctx.store.invalidate('/api/me/connector', { exact: true });
      ctx.toast(ctx.t('outils.cn.revoked', { name: el.dataset.name }), { type: 'ok' });
    },
    'ou-guide': (el, ctx) => ctx.set({ guide: true }),
    'ou-health': async (el, ctx) => {
      ctx.set({ health: { ...(ctx.ui.health || {}), busy: true, error: null } });
      try {
        const report = await ctx.api.get('/api/admin/health');
        ctx.set({ health: { report, busy: false } });
      } catch (e) {
        ctx.set({ health: { ...(ctx.ui.health || {}), busy: false, error: e.message || String(e) } });
      }
    },
    // clé Anthropic
    'ou-key-del': async (el, ctx) => {
      if (!(await ctx.confirm(ctx.t('outils.key.removeQ'), { danger: true, ok: ctx.t('outils.key.remove') }))) return;
      await ctx.api.del('/api/me/secrets/anthropic', { queue: false });
      ctx.store.set('/api/me/secrets', { anthropic: { kind: 'anthropic', set: false } });
      if (ctx.cid) ctx.store.invalidate(ctx.path('/ai'), { exact: true });
      ctx.toast(ctx.t('outils.key.removed'), { type: 'ok' });
    },
    // administration des comptes (chaque geste confirmé, puis exigé confirmé par le serveur)
    'adm-reset': async (el, ctx) => {
      const name = el.dataset.name;
      if (!(await ctx.confirm(ctx.t('adm.act.resetQ', { name }), { careful: true, ok: ctx.t('adm.act.resetOk') }))) return;
      const res = await admPost(ctx, admUrl(el.dataset.uid, 'reset-link'));
      // le lien n'est montré qu'ici, une seule fois (jamais relu depuis le serveur)
      ctx.set({ admReset: { uid: el.dataset.uid, url: res.url, expiresAt: res.expiresAt } });
      ctx.announce(ctx.t('adm.act.resetReady', { name }));
    },
    'adm-reset-hide': (el, ctx) => ctx.set({ admReset: null }),
    'adm-reset-revoke': async (el, ctx) => {
      if (!(await ctx.confirm(ctx.t('adm.act.resetRevokeQ', { name: el.dataset.name }), { danger: true, ok: ctx.t('adm.act.resetRevoke') }))) return;
      await admPost(ctx, admUrl(el.dataset.uid, 'reset-link/revoke'));
      if (ctx.ui.admReset?.uid === el.dataset.uid) ctx.ui.admReset = null;
      ctx.toast(ctx.t('ui.saved'), { type: 'ok' });
    },
    'adm-signout': async (el, ctx) => {
      const self = el.dataset.uid === ctx.me?.id;
      if (!(await ctx.confirm(ctx.t(self ? 'adm.act.signoutSelfQ' : 'adm.act.signoutQ', { name: el.dataset.name }), { danger: true, ok: ctx.t('adm.act.signout') }))) return;
      await admPost(ctx, admUrl(el.dataset.uid, 'signout'));
      if (self) ctx.store.invalidate('/api/me/sessions', { exact: true });
      ctx.toast(ctx.t('ui.saved'), { type: 'ok' });
    },
    'adm-block': async (el, ctx) => {
      if (!(await ctx.confirm(ctx.t('adm.act.blockQ', { name: el.dataset.name }), { danger: true, ok: ctx.t('adm.act.block') }))) return;
      await admPost(ctx, admUrl(el.dataset.uid, 'disable'));
      ctx.toast(ctx.t('ui.saved'), { type: 'ok' });
    },
    'adm-unblock': async (el, ctx) => {
      if (!(await ctx.confirm(ctx.t('adm.act.unblockQ', { name: el.dataset.name }), { careful: true, ok: ctx.t('adm.act.unblock') }))) return;
      await admPost(ctx, admUrl(el.dataset.uid, 'enable'));
      ctx.toast(ctx.t('ui.saved'), { type: 'ok' });
    },
    'adm-admin': async (el, ctx) => {
      if (!(await ctx.confirm(ctx.t('adm.act.grantQ', { name: el.dataset.name }), { careful: true, ok: ctx.t('adm.act.grant') }))) return;
      await admPost(ctx, admUrl(el.dataset.uid, 'admin'), { isAdmin: true });
      ctx.toast(ctx.t('ui.saved'), { type: 'ok' });
    },
    'adm-unadmin': async (el, ctx) => {
      const self = el.dataset.uid === ctx.me?.id;
      let confirmUsername;
      if (self) {
        // confirmation forte : son propre identifiant retapé
        const user = ctx.me?.username || '';
        const v = await ctx.form({ title: ctx.t('adm.act.selfAdminTitle'), intro: ctx.esc(ctx.t('adm.act.selfAdminIntro', { user })), ok: ctx.t('adm.act.revokeAdmin'),
          fields: [{ id: 'confirmUsername', label: ctx.t('adm.act.selfAdminField'), required: true, autocomplete: 'off', keep: false }],
          validate: (x) => (String(x.confirmUsername || '').trim().toLowerCase() === user.toLowerCase() ? '' : ctx.t('adm.act.selfAdminMismatch')) });
        if (!v) return;
        confirmUsername = v.confirmUsername;
      } else if (!(await ctx.confirm(ctx.t('adm.act.revokeAdminQ', { name: el.dataset.name }), { danger: true, ok: ctx.t('adm.act.revokeAdmin') }))) return;
      await admPost(ctx, admUrl(el.dataset.uid, 'admin'), { isAdmin: false, confirmUsername });
      if (self) { location.reload(); return; }
      ctx.toast(ctx.t('ui.saved'), { type: 'ok' });
    },
    'adm-role': async (el, ctx) => {
      const prev = el.dataset.cur;
      const q = ctx.t('adm.act.roleQ', { name: el.dataset.name, from: ctx.t('role.' + prev), to: ctx.t('role.' + el.value), campaign: el.dataset.camp });
      if (!(await ctx.confirm(q, { careful: true }))) { el.value = prev; return; }
      try {
        await admPost(ctx, `/api/admin/campaigns/${encodeURIComponent(el.dataset.cid)}/members/${encodeURIComponent(el.dataset.uid)}/role`, { role: el.value });
        if (ctx.cid === el.dataset.cid) ctx.store.invalidate(ctx.path('/members'), { exact: true });
        ctx.toast(ctx.t('outils.camp.roleSaved'), { type: 'ok' });
      } catch (e) { el.value = prev; throw e; }
    },
    'adm-remove': async (el, ctx) => {
      if (!(await ctx.confirm(ctx.t('adm.act.removeQ', { name: el.dataset.name, campaign: el.dataset.camp }), { danger: true, ok: ctx.t('adm.act.remove') }))) return;
      await admPost(ctx, `/api/admin/campaigns/${encodeURIComponent(el.dataset.cid)}/members/${encodeURIComponent(el.dataset.uid)}/remove`);
      if (ctx.cid === el.dataset.cid) ctx.store.invalidate(ctx.path('/members'), { exact: true });
      if (el.dataset.uid === ctx.me?.id) ctx.store.invalidate('/api/campaigns', { exact: true });
      ctx.toast(ctx.t('outils.camp.removed', { name: el.dataset.name }), { type: 'ok' });
    },
    'adm-inv-revoke': async (el, ctx) => {
      if (!(await ctx.confirm(ctx.t('adm.pending.revokeQ'), { danger: true, ok: ctx.t('adm.pending.revoke') }))) return;
      await admPost(ctx, `${PENDING}/${encodeURIComponent(el.dataset.ref)}/revoke`);
      if (ctx.cid) ctx.store.invalidate(ctx.path('/invites'), { exact: true });
      ctx.toast(ctx.t('adm.pending.done'), { type: 'ok' });
    },
    'adm-audit-more': (el, ctx) => ctx.set({ admAuditLimit: Math.min(200, (Number(ctx.ui.admAuditLimit) || 30) + 50) }),
    'adm-follow-theme': (el, ctx) => { setUserPrefs({ themeFollowsCharacter: true }); ctx.toast(ctx.t('adm.imp.followed'), { type: 'ok' }); ctx.render(); },
    // données
    'ou-scope': (el, ctx) => ctx.set({ scope: el.value }),
    'ou-imp-file': async (el, ctx) => {
      const f = el.files?.[0];
      el.value = '';
      if (!f) return;
      if (f.size > MAX_IMPORT) { ctx.set({ imp: { error: ctx.t('outils.imp.tooBig') } }); return; }
      ctx.set({ imp: { busy: true } });
      let backup;
      try { backup = JSON.parse(await f.text()); } catch (e) { ctx.set({ imp: { error: ctx.t('outils.imp.notJson') } }); return; }
      if (!backup || typeof backup.app !== 'string' || !/\bHQ\s*$/i.test(backup.app.trim())) { ctx.set({ imp: { error: ctx.t('adm.imp.notHq') } }); return; }
      try {
        const preview = await ctx.api.post(ctx.path('/import/hq/preview'), backup, { queue: false });
        ctx.set({ imp: { preview, backup, fileName: f.name } });
      } catch (e) { ctx.set({ imp: { error: e.message } }); }
    },
    'ou-imp-go': async (el, ctx) => {
      const imp = ctx.ui.imp || {};
      if (!imp.backup) return;
      const withChar = document.getElementById('ou-imp-char')?.checked !== false;
      // J-20 : « mettre l'ancien à la retraite » (statut Retiré : rien n'est effacé, il se réactive dans ses réglages)
      const retire = withChar && document.getElementById('ou-imp-retire')?.checked ? sameNameChar(ctx, imp.preview?.character) : null;
      ctx.set({ imp: { ...imp, busy: true } });
      try {
        const result = await ctx.api.post(ctx.path('/import/hq'), { backup: imp.backup, character: withChar }, { queue: false });
        if (retire && result.character?.id && !result.character.skipped && result.character.id !== retire.id) {
          await ctx.api.patch(ctx.path(`/characters/${retire.id}`), { status: 'retired' }, { queue: false });
          if (ctx.character?.id === retire.id || !ctx.character) ctx.setCampaignPrefs({ activeCharacter: result.character.id });
          result.retired = retire.name;
        }
        ctx.set({ imp: { result } });
        ctx.store.invalidate(ctx.path('/entries'));
        ctx.store.invalidate(ctx.path('/characters'));
        ctx.play('ok');
      } catch (e) { ctx.set({ imp: { ...imp, busy: false } }); throw e; }
    },
    'ou-imp-reset': (el, ctx) => ctx.set({ imp: null }),
    // campagne
    'ou-role': async (el, ctx) => {
      const prev = el.dataset.cur;
      try {
        await ctx.api.patch(ctx.path(`/members/${el.dataset.uid}`), { role: el.value }, { queue: false });
        ctx.store.invalidate(ctx.path('/members'), { exact: true });
        ctx.toast(ctx.t('outils.camp.roleSaved'), { type: 'ok' });
      } catch (e) { el.value = prev; throw e; }
    },
    'ou-member-del': async (el, ctx) => {
      if (!(await ctx.confirm(ctx.t('outils.camp.removeQ', { name: el.dataset.name }), { danger: true, ok: ctx.t('outils.camp.removeOk') }))) return;
      await ctx.api.del(ctx.path(`/members/${el.dataset.uid}`), { queue: false });
      ctx.store.invalidate(ctx.path('/members'), { exact: true });
      ctx.toast(ctx.t('outils.camp.removed', { name: el.dataset.name }), { type: 'ok' });
    },
    'ou-inv-del': async (el, ctx) => {
      if (!(await ctx.confirm(ctx.t('outils.inv.revokeQ'), { danger: true, ok: ctx.t('outils.inv.revoke') }))) return;
      await ctx.api.del(ctx.path(`/invites/${encodeURIComponent(el.dataset.ref)}`), { queue: false });
      ctx.store.invalidate(ctx.path('/invites'), { exact: true });
      ctx.toast(ctx.t('outils.inv.revoked'), { type: 'ok' });
    },
    'ou-csecret-del': async (el, ctx) => {
      const kind = el.dataset.kind;
      if (!(await ctx.confirm(ctx.t('outils.cs.removeQ', { what: ctx.t('outils.cs.' + kind) }), { danger: true, ok: ctx.t('outils.key.remove') }))) return;
      await ctx.api.del(ctx.path(`/secrets/${kind}`), { queue: false });
      ctx.store.invalidate(ctx.path('/secrets'), { exact: true });
      ctx.store.invalidate(ctx.path('/ai'), { exact: true });
      ctx.store.invalidate(ctx.path('/discord'), { exact: true });
      ctx.toast(ctx.t('outils.key.removed'), { type: 'ok' });
    },
    'ou-cal-add': (el, ctx) => {
      const form = el.closest('form');
      const cal = readCal(form, ctx);
      if (el.dataset.what === 'month') cal.months.push({ name: ctx.t('outils.cal.monthN', { n: cal.months.length + 1 }), days: 30 });
      else cal.festivals.push({ name: ctx.t('outils.cal.festN', { n: cal.festivals.length + 1 }), afterMonth: Math.max(0, cal.months.length - 1), days: 1 });
      ctx.set({ calDraft: cal });
    },
    'ou-cal-del': (el, ctx) => {
      const form = el.closest('form');
      const cal = readCal(form, ctx);
      const i = Number(el.dataset.i);
      if (el.dataset.what === 'month') { if (cal.months.length > 1) { cal.months.splice(i, 1); cal.festivals = cal.festivals.map((f) => ({ ...f, afterMonth: Math.min(f.afterMonth, cal.months.length - 1) })); } }
      else cal.festivals.splice(i, 1);
      ctx.set({ calDraft: cal });
    },
    'ou-cal-cancel': (el, ctx) => ctx.set({ calDraft: null }),
    // réglages de jeu de la campagne (chantier H)
    'mh-set-prog': async (el, ctx) => {
      if (!PROGRESSIONS.includes(el.value) || progressionOf(ctx.campaign?.settings) === el.value) return;
      await saveSettings(ctx, { progression: el.value }, 'marches.set.progSaved');
    },
    'mh-set-rules': async (el, ctx) => {
      const cur = rulesetId(ctx.campaign?.settings?.ruleset);
      if (!RULESET_IDS.includes(el.value) || cur === el.value) return;
      // 2.10 (T4) : les fiches existantes gardent leur version ; le MJ voit combien sont dans une autre que la nouvelle
      const counts = (await ctx.store.fetch(classicKey(ctx), { force: true }).catch(() => null))?.sheets || {};
      const kept = Object.entries(counts).filter(([k, n]) => n > 0 && k !== el.value);
      const q = ctx.t('rules.changeQ', { name: rulesetName(el.value, ctx.lang) }) + (kept.length ? ` ${ctx.t('cl.set.changeSheets', { list: kept.map(([k, n]) => ctx.t('cl.set.count', { name: rulesetName(k, ctx.lang), n })).join(', ') })}` : '');
      if (!(await ctx.confirm(q, { ok: ctx.t('rules.changeOk') }))) {
        const back = document.querySelector(`input[name="mhRules"][value="${cur}"]`);
        if (back) back.checked = true;
        return;
      }
      await saveSettings(ctx, { ruleset: el.value }, 'rules.saved');
      ctx.store.invalidate(ctx.path('/classic'));
    },
    'mh-set-cfeats': async (el, ctx) => {
      await saveSettings(ctx, { classicFeats: !!el.checked }, 'cl.set.featsSaved');
      ctx.store.invalidate(ctx.path('/classic'));
    },
    'mh-set-srd': async (el, ctx) => {
      if (!SRD_STATS_MODES.includes(el.value) || srdStatsMode(ctx.campaign?.settings) === el.value) return;
      await saveSettings(ctx, { srdStats: el.value }, 'marches.set.srdSaved');
    },
    'ou-gd-add': async (el, ctx) => {
      const cal = calOf(ctx);
      const gd = ctx.campaign?.settings?.gameDate;
      if (!gd) return;
      const next = addDays(gd, Number(el.dataset.n) || 0, cal);
      await saveSettings(ctx, { gameDate: next }, 'outils.gd.saved');
    },
  },
  forms: {
    ...modulesForms,
    ...tenueForms, // 4.0 (table-joueurs) : MJ hors Grimoire
    ...mfaForms,
    ...jetonsForms,
    ...mailForms,
    ...annoncesForms,
    ...compteForms,
    ...supervisionForms,
    async profile(form, ctx, v) {
      const displayName = String(v.displayName || '').trim();
      if (!displayName) { ctx.toast(ctx.t('ui.required', { label: ctx.t('invite.displayName') }), { type: 'warn' }); return; }
      const res = await ctx.api.patch('/api/me', { displayName }, { label: 'profile' });
      if (res.user) setMe(res.user); else setMe({ ...ctx.me, displayName });
      ctx.toast(res.queued ? ctx.t('sync.queuedToast') : ctx.t('ui.saved'), { type: res.queued ? 'warn' : 'ok' });
    },
    async 'ou-password'(form, ctx, v) {
      const err = (k) => { ctx.set({ pwError: ctx.t(k) }); };
      if (!v.pwCurrent || !v.pwNext) return err('outils.pw.fill');
      if (String(v.pwNext).length < 8) return err('invite.passwordHint');
      if (v.pwNext !== v.pwConfirm) return err('outils.pw.mismatch');
      try {
        await ctx.api.post('/api/me/password', { current: v.pwCurrent, next: v.pwNext }, { queue: false });
      } catch (e) { ctx.set({ pwError: e.message }); return; }
      form.reset();
      ctx.set({ pwError: '' });
      ctx.store.invalidate('/api/me/sessions', { exact: true });
      ctx.store.invalidate('/api/me/connector', { exact: true });
      ctx.toast(ctx.t('outils.pw.done'), { type: 'ok' });
    },
    async 'ou-key'(form, ctx, v) {
      const value = String(v.ouKey || '').trim();
      if (!/^sk-ant-[A-Za-z0-9_-]{10,}$/.test(value)) { ctx.set({ keyError: ctx.t('outils.key.invalid') }); return; }
      let res;
      try { res = await ctx.api.put('/api/me/secrets/anthropic', { value }, { queue: false }); } catch (e) { ctx.set({ keyError: e.message }); return; }
      form.reset();
      ctx.ui.keyError = '';
      ctx.store.set('/api/me/secrets', { anthropic: res });
      if (ctx.cid) ctx.store.invalidate(ctx.path('/ai'), { exact: true });
      ctx.toast(ctx.t('outils.key.saved', { hint: res.hint || '' }), { type: 'ok' });
    },
    async 'ou-camp'(form, ctx, v) {
      const name = String(v.campName || '').trim();
      if (!name) { ctx.toast(ctx.t('ui.required', { label: ctx.t('outils.camp.name') }), { type: 'warn' }); return; }
      const timezone = timeZones().some(([z]) => z === v.campTz) ? v.campTz : 'Europe/Paris';
      const settings = { lang: v.campLang === 'fr' ? 'fr' : 'en', guildName: String(v.campGuild || '').trim(), timezone };
      // dîme éteinte (2.6, A14) : champ absent, le taux enregistré n'est pas touché
      if (v.campTithe !== undefined) settings.tithe = Math.min(50, Math.max(0, Number(v.campTithe) || 0)) / 100;
      const res = await ctx.api.patch(ctx.path(''), { name, settings }, { queue: false });
      ctx.store.set(ctx.path(''), { ...(ctx.campaign || {}), ...res });
      ctx.store.invalidate('/api/campaigns', { exact: true });
      ctx.toast(ctx.t('ui.saved'), { type: 'ok' });
    },
    async 'ou-invite'(form, ctx, v) {
      const role = ROLES.includes(v.invRole) ? v.invRole : 'player';
      const res = await ctx.api.post(ctx.path('/invites'), { role, days: Number(v.invDays) || 14, note: String(v.invNote || '').trim() }, { queue: false });
      form.reset();
      ctx.store.invalidate(ctx.path('/invites'), { exact: true });
      ctx.set({ newInvite: res, invRole: role });
      ctx.announce(ctx.t('outils.inv.ready', { role: ctx.t('role.' + role) }));
    },
    async 'ou-csecret'(form, ctx, v) {
      const kind = form.dataset.kind;
      const value = String(v['cs-' + kind] || '').trim();
      if (!value) { ctx.toast(ctx.t('outils.cs.empty'), { type: 'warn' }); return; }
      await ctx.api.put(ctx.path(`/secrets/${kind}`), { value }, { queue: false });
      form.reset();
      ctx.store.invalidate(ctx.path('/secrets'), { exact: true });
      ctx.store.invalidate(ctx.path('/ai'), { exact: true });
      ctx.store.invalidate(ctx.path('/discord'), { exact: true }); // 3.2 (BK9) : le bouton « Annoncer sur Discord » apparaît
      ctx.toast(ctx.t('ui.saved'), { type: 'ok' });
    },
    async 'ou-cal'(form, ctx) {
      const cal = readCal(form, ctx);
      if (!cal.weekdays.length) cal.weekdays = calOf(ctx).weekdays;
      await saveSettings(ctx, { calendar: cal }, 'outils.cal.saved');
      ctx.set({ calDraft: null });
    },
    async 'ou-gd'(form, ctx, v) {
      const cal = calOf(ctx);
      const date = fromMonthDay(Math.trunc(Number(v.gdYear) || 1), Number(v.gdMonth) || 0, Math.trunc(Number(v.gdDay) || 1), cal);
      await saveSettings(ctx, { gameDate: date }, 'outils.gd.saved');
    },
    async 'ou-adm-invite'(form, ctx, v) {
      const makeAdmin = v.makeAdmin === 'on';
      if (makeAdmin && !(await ctx.confirm(ctx.t('adm.inv.adminQ'), { careful: true, ok: ctx.t('outils.adm.create') }))) return;
      const res = await ctx.api.post('/api/admin/invites', { makeAdmin, days: Number(v.admDays) || 7, confirm: makeAdmin || undefined }, { queue: false });
      form.reset();
      ctx.store.invalidate(PENDING, { exact: true });
      ctx.store.invalidate('/api/admin/audit');
      ctx.set({ adminInvite: { ...res, admin: makeAdmin } });
    },
    async 'ou-adm-camp'(form, ctx, v) {
      const name = String(v.admCampName || '').trim();
      if (!name) { ctx.toast(ctx.t('ui.required', { label: ctx.t('outils.camp.name') }), { type: 'warn' }); return; }
      const gmUser = v.admCampGm ? (ctx.store.get(USERS)?.items || []).find((u) => u.id === v.admCampGm) : null;
      const gmName = gmUser ? gmUser.displayName : ctx.me?.displayName || '';
      if (!(await ctx.confirm(ctx.t('adm.camp.createQ', { name, gm: gmName }), { careful: true, ok: ctx.t('outils.adm.createCamp') }))) return;
      const res = await admPost(ctx, '/api/admin/campaigns', { name, gmUserId: gmUser?.id || null, settings: { lang: v.admCampLang === 'en' ? 'en' : 'fr', tithe: 0.1, ruleset: rulesetId(v.admCampRules) } });
      form.reset();
      ctx.store.invalidate('/api/campaigns', { exact: true });
      ctx.set({ newCampaign: { ...res, mine: !gmUser, gmName: gmUser ? gmName : null } });
      ctx.toast(gmUser ? ctx.t('adm.camp.madeFor', { name: res.name, gm: gmName }) : ctx.t('outils.adm.campMade', { name: res.name }), { type: 'ok' });
    },
  },
};
