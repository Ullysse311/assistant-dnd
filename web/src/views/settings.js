/* Réglages : profil, langue, thème (aperçu des 18 thèmes), affichage (taille du texte, densité), sons,
   visibilité par défaut des notes, onglets visibles. Chaque choix s'applique et s'enregistre tout de suite. */
import { fieldHtml } from '../core/dom.js';
import { themePicker, langSeg } from './_shared.js';
import { navViews } from '../core/shell.js';
import { setMe, setUserPrefs } from '../core/prefs.js';
import { signOut } from '../core/app.js';
import { play } from '../core/sound.js';

const seg = (ctx, key, options, value, labelKey) => `<span class="seg" role="radiogroup" aria-label="${ctx.th(labelKey)}">${options.map(([v, l]) => `<label><input type="radio" name="${key}" value="${v}" data-a="set-pref" data-k="${key}"${v === value ? ' checked' : ''}><span>${ctx.th(l)}</span></label>`).join('')}</span>`;

function tabsSection(ctx) {
  const all = navViews(ctx);
  const pref = Array.isArray(ctx.prefs.tabs) && ctx.prefs.tabs.length ? ctx.prefs.tabs : null;
  const visible = pref ? pref.filter((id) => all.some((v) => v.id === id)) : all.map((v) => v.id);
  const ordered = [...visible.map((id) => all.find((v) => v.id === id)), ...all.filter((v) => !visible.includes(v.id))];
  return `<section class="card" aria-labelledby="s-tabs" data-key="s-tabs"><div class="card-h"><h2 id="s-tabs">${ctx.icon('grid')}${ctx.th('settings.tabs')}</h2></div>
    <p class="hint">${ctx.th('settings.tabsHint')}</p>
    <ul class="tabsel">${ordered.map((v, i) => {
      const on = visible.includes(v.id);
      const name = ctx.t(v.navTitle || v.title);
      return `<li data-key="tab-${ctx.esc(v.id)}"><label class="check"><input type="checkbox" data-a="tab-toggle" data-id="${ctx.esc(v.id)}"${on ? ' checked' : ''}${v.pinned ? ' disabled' : ''}><span>${ctx.icon(v.icon || 'grid')} ${ctx.esc(name)}${v.pinned ? `<small>${ctx.th('settings.tabsPinned')}</small>` : ''}</span></label>
        <button type="button" class="iconbtn sm" data-a="tab-move" data-id="${ctx.esc(v.id)}" data-d="-1" aria-label="${ctx.th('dash.moveUp', { title: name })}"${!on || i === 0 ? ' disabled' : ''}>${ctx.icon('up')}</button>
        <button type="button" class="iconbtn sm" data-a="tab-move" data-id="${ctx.esc(v.id)}" data-d="1" aria-label="${ctx.th('dash.moveDown', { title: name })}"${!on || i >= visible.length - 1 ? ' disabled' : ''}>${ctx.icon('down')}</button></li>`;
    }).join('')}</ul></section>`;
}

export default {
  id: 'settings', scope: 'any', title: 'nav.settings', icon: 'gear', nav: true, order: 90, pinned: true,
  render(ctx) {
    const { th, esc, icon, t } = ctx;
    const p = ctx.prefs;
    const me = ctx.me || {};
    const ch = ctx.character;
    const chTheme = ch?.theme ? t('theme.' + ch.theme) : '';
    return `<header class="view-h" data-key="head"><div><h1>${th('nav.settings')}</h1><p>${th('settings.intro')}</p></div></header>
    <div class="settings">
      <section class="card" aria-labelledby="s-profile" data-key="s-profile"><div class="card-h"><h2 id="s-profile">${icon('user')}${th('settings.profile')}</h2></div>
        <form class="form" data-form="profile">
          ${fieldHtml({ id: 'displayName', label: t('invite.displayName'), value: me.displayName || '', required: true, maxlength: 60, autocomplete: 'nickname' })}
          <div class="field"><span class="hint">${th('auth.username')}</span><b>${esc(me.username || '')}</b></div>
          <div class="row full"><button type="submit" class="btn primary">${icon('check')}<span>${th('ui.save')}</span></button>
          <button type="button" class="btn ghost danger" data-a="settings-logout">${icon('logout')}<span>${th('auth.logout')}</span></button></div>
        </form></section>

      <section class="card" aria-labelledby="s-display" data-key="s-display"><div class="card-h"><h2 id="s-display">${icon('type')}${th('settings.display')}</h2></div>
        <div class="sec"><h3>${th('settings.lang')}</h3>${langSeg()}</div>
        ${ctx.lang === 'fr' ? `<div class="sec"><h3>${th('settings.terms')}</h3>${seg(ctx, 'termsStyle', [['bilingual', 'settings.terms.bilingual'], ['french', 'settings.terms.french'], ['english', 'settings.terms.english']], p.termsStyle || 'bilingual', 'settings.terms')}<p class="hint">${th('settings.termsHint')} ${ctx.term('Cunning Action', 'Action rusée')}</p></div>` : ''}
        <div class="sec"><h3>${th('settings.textSize')}</h3>${seg(ctx, 'textSize', [['s', 'settings.text.s'], ['m', 'settings.text.m'], ['l', 'settings.text.l'], ['xl', 'settings.text.xl']], p.textSize, 'settings.textSize')}</div>
        <div class="sec"><h3>${th('settings.density')}</h3>${seg(ctx, 'density', [['comfy', 'settings.density.comfy'], ['compact', 'settings.density.compact']], p.density === 'compact' ? 'compact' : 'comfy', 'settings.density')}<p class="hint">${th('settings.densityHint')}</p></div>
        <div class="sec"><h3>${th('settings.sounds')}</h3><div class="row"><label class="check"><input type="checkbox" data-a="set-pref" data-k="sounds"${p.sounds ? ' checked' : ''}><span>${th('settings.soundsOn')}</span></label>
          <button type="button" class="btn sm" data-a="sound-test"${p.sounds ? '' : ' disabled'}>${icon('volume')}<span>${th('settings.soundTest')}</span></button></div></div>
        <div class="sec"><h3>${th('settings.notes')}</h3>${seg(ctx, 'defaultVisibility', [['private', 'vis.private'], ['group', 'vis.group']], p.defaultVisibility === 'group' ? 'group' : 'private', 'settings.notes')}<p class="hint">${th('settings.notesHint')}</p></div>
      </section>

      <section class="card span2" aria-labelledby="s-theme" data-key="s-theme"><div class="card-h"><h2 id="s-theme">${icon('brush')}${th('settings.theme')}</h2><span class="pill">${th('settings.theme.current', { name: t('theme.' + ctx.theme) })}</span></div>
        <label class="check"><input type="checkbox" data-a="set-pref" data-k="themeFollowsCharacter"${p.themeFollowsCharacter ? ' checked' : ''}><span>${th('settings.theme.follow')}<small>${ch ? (chTheme ? th('settings.theme.followHint', { name: ch.name, theme: chTheme }) : th('settings.theme.followNone', { name: ch.name })) : th('settings.theme.followNoChar')}</small></span></label>
        ${themePicker({ value: p.theme || 'auto' })}
      </section>

      ${ctx.cid ? tabsSection(ctx) : ''}

      <section class="card" aria-labelledby="s-about" data-key="s-about"><div class="card-h"><h2 id="s-about">${icon('book')}${th('settings.about')}</h2></div>
        <p>${th('settings.aboutText')}</p>
        <p class="small muted">${th('settings.srd')}</p>
        <p class="small muted">${th('settings.version', { v: ctx.features?.version || '—' })}</p>
        <a class="btn" href="#/campaigns">${icon('castle')}<span>${th('nav.switchCampaign')}</span></a>
      </section>
    </div>`;
  },
  actions: {
    'settings-logout': () => signOut(),
    'sound-test': () => play('dice'),
    'tab-toggle': (el, ctx) => {
      const all = navViews(ctx).map((v) => v.id);
      const cur = Array.isArray(ctx.prefs.tabs) && ctx.prefs.tabs.length ? ctx.prefs.tabs.filter((id) => all.includes(id)) : all;
      const next = el.checked ? [...cur.filter((x) => x !== el.dataset.id), el.dataset.id] : cur.filter((x) => x !== el.dataset.id);
      setUserPrefs({ tabs: next });
    },
    'tab-move': (el, ctx) => {
      const all = navViews(ctx).map((v) => v.id);
      const cur = Array.isArray(ctx.prefs.tabs) && ctx.prefs.tabs.length ? ctx.prefs.tabs.filter((id) => all.includes(id)) : all.slice();
      const i = cur.indexOf(el.dataset.id), j = i + Number(el.dataset.d);
      if (i < 0 || j < 0 || j >= cur.length) return;
      [cur[i], cur[j]] = [cur[j], cur[i]];
      setUserPrefs({ tabs: cur });
      ctx.announce(ctx.t('dash.moved', { pos: j + 1, n: cur.length }));
    },
  },
  forms: {
    async profile(form, ctx, v) {
      const displayName = String(v.displayName || '').trim();
      if (!displayName) { ctx.toast(ctx.t('ui.required', { label: ctx.t('invite.displayName') }), { type: 'warn' }); return; }
      const res = await ctx.api.patch('/api/me', { displayName }, { label: 'profile' });
      if (res.user) setMe(res.user); else setMe({ ...ctx.me, displayName });
      ctx.toast(res.queued ? ctx.t('sync.queuedToast') : ctx.t('ui.saved'), { type: res.queued ? 'warn' : 'ok' });
    },
  },
};
