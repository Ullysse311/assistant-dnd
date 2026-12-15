/* Ambiance sonore (2.9, M11) : écran du MJ (espace « MJ », juste après l'écran du MJ).
   - Pupitre de diffusion (_ambiance.js) : écrans de table et leur son (activé, bloqué), ce qui joue, pause, arrêt en
     fondu, tout couper, volume général, bruitages de l'ambiance en cours, pré-écoute sur l'appareil du MJ.
   - Ambiances : lancer (fondu enchaîné si une autre joue), bruitages, modifier dans une feuille (nom ; pistes : fond ou
     bruitage, volume, boucle, fondus d'entrée et de sortie, ordre), supprimer.
   - Fichiers audio : envoi (le serveur reconnaît le type à la signature et borne taille et place), écoute sur l'appareil
     seulement, renommer, supprimer ; rappel des droits d'auteur et lien vers l'aide.
   Réservé au MJ (le serveur refuse tout autre compte) ; module « Ambiance sonore » (403 module_off s'il est éteint).
   4.3 (table-joueurs-complete) : aussi les organisateurs d'une campagne entre joueurs (geste `son`) : ils ne voient et
   n'ajoutent que les sons de la table (fichiers et ambiances publiés au groupe, services/ambiance.js). */
import { isGm, gmOnly, head, skel, errBox, emptyBox } from './_mj.js';
import { libKey, liveKey, consoleHtml, consoleActions, fxButtons, summary } from './_ambiance.js';
import { AMB, FADES, ROLES, AUDIO_TYPES, AUDIO_LABEL, trackDefaults } from '../../../shared/ambiance.js';
import { bytesText } from './_q2-logic.js';
import { esc } from '../core/util.js';
import { sheet } from '../core/dom.js';
import { commeMj } from './_table-joueurs.js'; // 4.3 (table-joueurs-complete) : les organisateurs mènent le son de la table

const ACCEPT = 'audio/*,.mp3,.ogg,.opus,.oga,.m4a,.aac,.wav,.flac';
const filesUrl = (ctx, id = '') => ctx.path(`/ambiance/files${id ? `/${encodeURIComponent(id)}` : ''}`);
const itemsUrl = (ctx, id = '') => ctx.path(`/ambiance/items${id ? `/${encodeURIComponent(id)}` : ''}`);
const refresh = (ctx) => ctx.store.invalidate(libKey(ctx), { exact: true });
const libOf = (ctx) => ctx.store.get(libKey(ctx)) || {};
const fileOf = (lib, id) => (lib?.files || []).find((f) => f.id === id) || null;
const itemOf = (ctx, id) => (libOf(ctx).items || []).find((a) => a.id === id) || null;
const extOf = (mime) => (AUDIO_TYPES[mime] || '').toUpperCase();
const maxMb = (ctx) => Number(libOf(ctx).limits?.maxMb) || 20;

/**
 * Envoie des fichiers audio un par un : taille vérifiée avant l'envoi (le serveur revérifie tout : type reconnu à la
 * signature, taille, place de la campagne). Renvoie les fichiers acceptés ({ id, name, mime, size }).
 */
async function uploadAll(ctx, list) {
  const max = maxMb(ctx);
  const done = [];
  for (const f of list) {
    if (f.size > max * 1024 * 1024) { ctx.toast(ctx.t('amb.file.tooBig', { name: f.name, max }), { type: 'error' }); continue; }
    ctx.announce(ctx.t('amb.file.uploading', { name: f.name }));
    const fd = new FormData();
    fd.append('name', f.name || '');
    fd.append('file', f);
    try { done.push(await ctx.api.post(filesUrl(ctx), fd, { queue: false, label: 'asset' })); } catch (x) { ctx.toast(ctx.t('amb.file.failed', { name: f.name, msg: x.message }), { type: 'error' }); }
  }
  if (done.length) {
    // la feuille d'édition ouverte voit tout de suite les nouveaux fichiers ; la liste complète est relue ensuite
    ctx.store.patch(libKey(ctx), (d) => (d ? { ...d, files: [...(d.files || []), ...done.filter((x) => !(d.files || []).some((f) => f.id === x.id))] } : d));
    refresh(ctx);
    ctx.toast(ctx.t('amb.file.uploaded', { n: done.length }), { type: 'ok' });
  }
  return done;
}

// ------------------------------------------------------------ éditeur d'ambiance (feuille)
let seq = 0;
const withKey = (x) => ({ ...x, _k: x.id || `n${++seq}` });
function editor(ctx, a) {
  const { th, icon } = ctx;
  // 3.0 (lot 4, MJ11) : trigger, ambiance qui part toute seule (ouverture de la soirée, début d'un combat)
  const st = { id: a?.id || null, version: a?.version ?? null, name: a?.name || '', trigger: a?.trigger || '', tracks: (a?.tracks || []).map(withKey), pick: '', role: 'bed', conflict: null, busy: false };
  const lib = () => libOf(ctx);
  const nameOf = (asset) => fileOf(lib(), asset)?.name || ctx.t('amb.file.missing');
  const gone = (x) => x.missing || !fileOf(lib(), x.asset);
  const fadeSel = (x, k) => {
    const v = Number(x[k]) || 0;
    const list = FADES.includes(v) ? FADES : [...FADES, v].sort((p, q) => p - q);
    return `<select id="amb-${k}-${esc(x._k)}" data-k="${k}" data-tk="${esc(x._k)}">${list.map((f) => `<option value="${f}"${f === v ? ' selected' : ''}>${f ? th('amb.t.sec', { n: ctx.fmtNum(f) }) : th('amb.t.noFade')}</option>`).join('')}</select>`;
  };
  const row = (x, i, n) => {
    const nm = nameOf(x.asset);
    const fx = x.role === 'fx';
    const k = esc(x._k);
    return `<li class="amb-track${gone(x) ? ' amb-track-miss' : ''}" data-key="tr-${k}">
      <div class="amb-track-h"><b class="grow amb-track-n">${gone(x) ? icon('x') : ''}${esc(nm)}</b>
        <button type="button" class="iconbtn sm" data-mv="-1" data-tk="${k}" aria-label="${th('amb.t.up', { name: nm })}"${i === 0 ? ' disabled' : ''}>${icon('up')}</button>
        <button type="button" class="iconbtn sm" data-mv="1" data-tk="${k}" aria-label="${th('amb.t.down', { name: nm })}"${i === n - 1 ? ' disabled' : ''}>${icon('down')}</button>
        <button type="button" class="iconbtn sm" data-rm="${k}" aria-label="${th('amb.t.del', { name: nm })}">${icon('trash')}</button></div>
      <span class="seg sm" role="radiogroup" aria-label="${th('amb.t.role', { name: nm })}">${ROLES.map((r) => `<label><input type="radio" name="role-${k}" value="${r}" data-k="role" data-tk="${k}"${x.role === r ? ' checked' : ''}><span>${th('amb.t.' + r)}</span></label>`).join('')}</span>
      <div class="amb-track-g">
        <div class="field amb-tvol"><label for="amb-vol-${k}">${th('amb.t.vol')} <output class="num" data-out="${k}">${Number(x.vol) || 0} %</output></label><input type="range" id="amb-vol-${k}" min="0" max="100" step="5" value="${Number(x.vol) || 0}" data-k="vol" data-tk="${k}" aria-valuetext="${Number(x.vol) || 0} %"></div>
        ${fx ? '' : `<label class="check amb-tloop"><input type="checkbox" data-k="loop" data-tk="${k}"${x.loop ? ' checked' : ''}><span>${th('amb.t.loop')}</span></label>
        <label class="check amb-tloop"><input type="checkbox" data-k="tension" data-tk="${k}"${x.tension ? ' checked' : ''}><span>${th('cin.amb.tension')}<small>${th('cin.amb.tensionHint')}</small></span></label>
        <div class="field"><label for="amb-fadeIn-${k}">${th('amb.t.fadeIn')}</label>${fadeSel(x, 'fadeIn')}</div>
        <div class="field"><label for="amb-fadeOut-${k}">${th('amb.t.fadeOut')}</label>${fadeSel(x, 'fadeOut')}</div>`}
      </div></li>`;
  };
  const body = () => {
    const files = lib().files || [];
    const full = st.tracks.length >= AMB.tracks;
    return `<form class="stack amb-edit" novalidate data-key="ambf">
      ${st.conflict ? `<div class="banner warn" role="alert" data-key="amb-conf"><span class="grow">${th('amb.conflict')}</span><button type="button" class="btn sm" data-reload>${icon('refresh')}<span>${th('amb.reload')}</span></button></div>` : ''}
      <div class="field"><label for="amb-name">${th('amb.f.name')} <span class="req" aria-hidden="true">*</span></label><input id="amb-name" name="name" maxlength="${AMB.name}" value="${esc(st.name)}" placeholder="${th('amb.f.namePh')}" autocomplete="off" required></div>
      <div class="field"><label for="amb-trigger">${th('cin.amb.trigger')}</label><select id="amb-trigger" name="trigger">${['', 'opening', 'combat'].map((v) => `<option value="${v}"${v === st.trigger ? ' selected' : ''}>${th('cin.amb.trigger.' + (v || 'none'))}</option>`).join('')}</select><p class="hint">${th('cin.amb.triggerHint')}</p></div>
      <h3 class="amb-sub">${th('amb.tracks')} <span class="pill line num">${st.tracks.length}/${AMB.tracks}</span></h3>
      <p class="hint">${th('amb.tracksHint')}</p>
      ${st.tracks.length ? `<ol class="amb-tracks" data-key="amb-tracks">${st.tracks.map((x, i) => row(x, i, st.tracks.length)).join('')}</ol>` : `<p class="muted small" data-key="amb-notrack">${th('amb.noTrack')}</p>`}
      <fieldset class="card inner amb-add" data-key="amb-add"${full ? ' disabled' : ''}><legend>${th('amb.t.add')}</legend>
        ${full ? `<p class="small muted">${th('amb.t.max', { n: AMB.tracks })}</p>` : ''}
        <div class="field"><label for="amb-pick">${th('amb.t.file')}</label><select id="amb-pick" name="pick"><option value="">${th('amb.t.pick')}</option>${files.map((f) => `<option value="${esc(f.id)}"${f.id === st.pick ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select></div>
        <div class="field"><span class="lbl" id="amb-addas">${th('amb.t.addAs')}</span><span class="seg sm" role="radiogroup" aria-labelledby="amb-addas">${ROLES.map((r) => `<label><input type="radio" name="addrole" value="${r}"${st.role === r ? ' checked' : ''}><span>${th('amb.t.' + r)}</span></label>`).join('')}</span></div>
        <div class="row wrap amb-addbtns"><button type="button" class="btn" data-add>${icon('plus')}<span>${th('amb.t.addBtn')}</span></button>
          <label class="btn ghost amb-upbtn"${st.busy ? ' aria-disabled="true"' : ''}>${icon('mjUpload')}<span>${th('amb.t.upload')}</span><input type="file" class="sr" accept="${ACCEPT}" multiple data-up aria-label="${th('amb.t.upload')}"${st.busy ? ' disabled' : ''}></label></div>
      </fieldset>
      <div class="form-err" role="alert"></div></form>`;
  };
  const s = sheet({
    title: `${icon('volume')} ${th(st.id ? 'amb.editTitle' : 'amb.newTitle')}`, wide: true, body: body(), cls: 'amb-sheet',
    foot: `${st.id ? `<button type="button" class="btn ghost danger" data-del>${icon('trash')}<span>${th('amb.del')}</span></button>` : ''}<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${icon('check')}<span>${th('ui.save')}</span></button>`,
  });
  const redraw = () => s.setBody(body());
  const err = (m) => { const e = s.el.querySelector('.form-err'); if (e) e.textContent = m; };
  const find = (k) => st.tracks.find((x) => x._k === k);
  const add = (asset, role) => {
    if (st.tracks.length >= AMB.tracks) { err(ctx.t('amb.t.max', { n: AMB.tracks })); return false; }
    st.tracks.push(withKey({ asset, role, ...trackDefaults(role) }));
    return true;
  };
  setTimeout(() => s.el.querySelector('#amb-name')?.focus(), 40);
  s.el.addEventListener('input', (ev) => {
    const el = ev.target;
    if (el.name === 'name') { st.name = el.value; return; }
    if (el.dataset.k === 'vol') {
      const x = find(el.dataset.tk);
      if (!x) return;
      x.vol = Number(el.value) || 0;
      el.setAttribute('aria-valuetext', `${x.vol} %`);
      const o = s.el.querySelector(`[data-out="${CSS.escape(el.dataset.tk)}"]`);
      if (o) o.textContent = `${x.vol} %`;
    }
  });
  s.el.addEventListener('change', async (ev) => {
    const el = ev.target;
    if (el.name === 'pick') { st.pick = el.value; return; }
    if (el.name === 'trigger') { st.trigger = ['opening', 'combat'].includes(el.value) ? el.value : ''; return; }
    if (el.name === 'addrole') { st.role = ROLES.includes(el.value) ? el.value : 'bed'; return; }
    if (el.hasAttribute('data-up')) {
      const list = [...(el.files || [])];
      el.value = '';
      if (!list.length) return;
      st.busy = true; redraw();
      try {
        const done = await uploadAll(ctx, list);
        for (const f of done) if (!add(f.id, st.role)) break;
      } finally { st.busy = false; redraw(); }
      return;
    }
    const x = el.dataset.tk ? find(el.dataset.tk) : null;
    if (!x) return;
    const k = el.dataset.k;
    if (k === 'role' && ROLES.includes(el.value)) {
      x.role = el.value;
      x.loop = trackDefaults(el.value).loop;
      redraw();
      s.el.querySelector(`input[name="role-${CSS.escape(x._k)}"]:checked`)?.focus();
    } else if (k === 'loop') x.loop = el.checked;
    else if (k === 'tension') { if (el.checked) x.tension = true; else delete x.tension; }
    else if (k === 'fadeIn' || k === 'fadeOut') x[k] = Number(el.value) || 0;
    else if (k === 'vol') x.vol = Number(el.value) || 0;
  });
  s.el.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.mv) {
      const i = st.tracks.findIndex((x) => x._k === b.dataset.tk);
      const j = i + Number(b.dataset.mv);
      if (i < 0 || j < 0 || j >= st.tracks.length) return;
      [st.tracks[i], st.tracks[j]] = [st.tracks[j], st.tracks[i]];
      redraw();
      const again = s.el.querySelector(`[data-mv="${b.dataset.mv}"][data-tk="${CSS.escape(b.dataset.tk)}"]`);
      (again && !again.disabled ? again : s.el.querySelector(`[data-rm="${CSS.escape(b.dataset.tk)}"]`))?.focus();
    } else if (b.dataset.rm) {
      st.tracks = st.tracks.filter((x) => x._k !== b.dataset.rm);
      redraw();
      s.el.querySelector('#amb-pick')?.focus();
    } else if (b.hasAttribute('data-add')) {
      if (!st.pick || !fileOf(lib(), st.pick)) { err(ctx.t('amb.t.chooseFile')); s.el.querySelector('#amb-pick')?.focus(); return; }
      if (add(st.pick, st.role)) {
        st.pick = '';
        redraw();
        const sel = s.el.querySelector('#amb-pick');
        if (sel) { sel.value = ''; sel.focus(); }
      }
    } else if (b.hasAttribute('data-reload')) {
      let cur = st.conflict;
      if (!cur?.id) { try { cur = await ctx.api.get(itemsUrl(ctx, st.id)); } catch (x) { err(x.message); return; } }
      Object.assign(st, { version: cur.version, name: cur.name, trigger: cur.trigger || '', tracks: (cur.tracks || []).map(withKey), conflict: null });
      redraw();
      const n = s.el.querySelector('#amb-name');
      if (n) n.value = st.name;
    }
  });
  const ok = s.el.querySelector('[data-ok]');
  ok.onclick = async () => {
    st.name = (s.el.querySelector('#amb-name')?.value ?? st.name).trim();
    if (!st.name) { err(ctx.t('ui.required', { label: ctx.t('amb.f.name') })); s.el.querySelector('#amb-name')?.focus(); return; }
    // une piste dont le fichier a été supprimé ne peut plus jouer : elle n'est pas renvoyée
    const tracks = st.tracks.filter((x) => !gone(x)).map(({ _k, missing: _m, ...x }) => x);
    ok.disabled = true;
    try {
      const r = st.id
        ? await ctx.api.patch(itemsUrl(ctx, st.id), { name: st.name, tracks, trigger: st.trigger || null, ifVersion: st.version }, { queue: false, label: 'ambiance' })
        : await ctx.api.post(itemsUrl(ctx), { name: st.name, tracks, ...(st.trigger ? { trigger: st.trigger } : {}) }, { queue: false, label: 'ambiance' });
      refresh(ctx);
      s.close(true);
      ctx.toast(ctx.t('amb.saved', { name: r.name || st.name }), { type: 'ok' });
    } catch (x) {
      ok.disabled = false;
      if (x.status === 409) { st.conflict = x.current || {}; redraw(); s.el.querySelector('[data-reload]')?.focus(); } else err(x.message);
    }
  };
  s.el.querySelector('[data-del]')?.addEventListener('click', async () => {
    if (!(await ctx.confirm(ctx.t('amb.delQ', { name: st.name || a?.name || '' }), { danger: true, ok: ctx.t('amb.del') }))) return;
    try {
      await ctx.api.del(itemsUrl(ctx, st.id), { label: 'ambiance' });
      refresh(ctx);
      ctx.store.invalidate(liveKey(ctx), { exact: true });
      s.close(true);
      ctx.toast(ctx.t('amb.deleted'), { type: 'ok' });
    } catch (x) { err(x.message); }
  });
}

// ------------------------------------------------------------ écran
function itemCard(ctx, lib, live, a) {
  const { th, icon } = ctx;
  const on = live.current?.id === a.id;
  const tracks = a.tracks || [];
  const miss = tracks.filter((x) => x.missing).length;
  const playable = tracks.some((x) => !x.missing);
  const label = on ? 'amb.replay' : live.current ? 'amb.crossfade' : 'amb.play';
  const id = esc(a.id);
  return `<li class="card amb-item${on ? ' on' : ''}" data-key="ai-${id}" aria-labelledby="ai-${id}">
    <div class="amb-item-h"><h3 id="ai-${id}">${esc(a.name)}</h3>${a.trigger ? `<span class="pill line">${th('cin.amb.trigger.' + a.trigger)}</span>` : ''}${on ? `<span class="pill brand amb-onair">${icon(live.paused ? 'pause' : 'volume')}<span>${th(live.paused ? 'amb.pause' : 'amb.onAir')}</span></span>` : ''}</div>
    <p class="small muted amb-sum">${esc(summary(a))}${miss ? ` · <span class="amb-miss">${th('amb.missing', { n: miss })}</span>` : ''}</p>
    ${fxButtons(ctx, lib, a)}
    <div class="row wrap amb-item-f"><button type="button" class="btn" data-a="amb-edit" data-id="${id}" aria-label="${th('amb.editSr', { name: a.name })}">${icon('edit')}<span>${th('amb.edit')}</span></button>
      <button type="button" class="btn primary" data-a="amb-play" data-id="${id}" aria-label="${th(label)} · ${esc(a.name)}"${playable ? '' : ' disabled'}>${icon('play')}<span>${th(label)}</span></button></div>
  </li>`;
}
function filesCard(ctx, lib) {
  const { th, icon } = ctx;
  const files = lib.files || [];
  const busy = !!ctx.ui.ambBusy;
  const help = ctx.href({ cid: ctx.cid, view: 'aide', id: 'mj', rest: ['ambiance'] });
  const list = files.length
    ? `<ul class="list amb-filelist" data-key="amb-filelist">${files.map((f) => {
      const id = esc(f.id);
      return `<li data-key="f-${id}"><span class="grow amb-fname"><span class="t">${esc(f.name)}</span><span class="s">${esc(bytesText(f.size, ctx.lang))}${extOf(f.mime) ? ` · ${extOf(f.mime)}` : ''}</span></span>
        <span class="amb-fbtns"><button type="button" class="iconbtn" data-a="amb-listen" data-id="${id}" aria-label="${th('amb.file.listenSr', { name: f.name })}">${icon('play')}</button><button type="button" class="iconbtn" data-a="amb-rename" data-id="${id}" aria-label="${th('amb.file.renameSr', { name: f.name })}">${icon('edit')}</button><button type="button" class="iconbtn" data-a="amb-fdel" data-id="${id}" aria-label="${th('amb.file.delSr', { name: f.name })}">${icon('trash')}</button></span></li>`;
    }).join('')}</ul>`
    : `<p class="muted" data-key="amb-nofile">${th('amb.file.none')}</p>`;
  return `<section class="card amb-card amb-files" aria-labelledby="amb-h-files" data-key="amb-files">
    <h2 id="amb-h-files">${icon('mjUpload')}<span>${th('amb.files')}</span></h2>
    <p class="small">${th('amb.file.formats', { formats: AUDIO_LABEL, max: maxMb(ctx) })} <span class="muted">${th('amb.file.usage', { size: bytesText(lib.audioBytes || 0, ctx.lang) })}</span></p>
    <p class="small amb-rights" data-key="amb-rights">${icon('lock')}<span>${th('amb.rights')} <a href="${esc(help)}">${th('amb.rightsLink')}</a></span></p>
    <label class="btn amb-upbtn" data-key="amb-up"${busy ? ' aria-disabled="true"' : ''}>${icon('mjUpload')}<span>${th(busy ? 'amb.file.uploading' : 'amb.file.upload', { name: busy ? String(ctx.ui.ambBusy) : '' })}</span><input type="file" class="sr" accept="${ACCEPT}" multiple data-a="amb-upload" aria-label="${th('amb.file.upload')}"${busy ? ' disabled' : ''}></label>
    ${list}</section>`;
}

// 2.9 (M11) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'ambiance', title: 'amb.title', navTitle: 'amb.nav', icon: 'volume', nav: true, order: 61, roles: ['gm'], space: 'mj', spaceAfter: 'ecran-mj' };
export default {
  ...lazy,
  render(ctx) {
    if (!ctx.campaign) return skel(3);
    if (!isGm(ctx) && !commeMj(ctx, 'son')) return gmOnly(ctx);
    const { th, icon } = ctx;
    const bq = ctx.use(libKey(ctx));
    const lq = ctx.use(liveKey(ctx));
    const tools = `<button type="button" class="btn primary" data-a="amb-new"${bq.data ? '' : ' disabled'}>${icon('plus')}<span>${th('amb.new')}</span></button>`;
    const top = head(ctx, 'amb.title', isGm(ctx) ? 'amb.intro' : 'tjc.amb.intro', tools, 'volume');
    if (bq.loading && !bq.data) return `${top}${skel(3)}`;
    if (bq.error && !bq.data) return `${top}${errBox(ctx, bq.error, 'amb-err')}`;
    const lib = bq.data || {};
    const live = lq.data || {};
    const items = lib.items || [];
    const list = items.length
      ? `<ul class="amb-items-l" data-key="amb-items-l">${items.map((a) => itemCard(ctx, lib, live, a)).join('')}</ul>`
      : emptyBox(ctx, (lib.files || []).length ? 'amb.empty' : 'amb.emptyNoFile', (lib.files || []).length ? `<button type="button" class="btn primary" data-a="amb-new">${icon('plus')}<span>${th('amb.new')}</span></button>` : '');
    return `${top}<div class="amb-page">
      <section class="card amb-card amb-live" aria-labelledby="amb-h-live" data-key="amb-live"><h2 id="amb-h-live">${icon('volume')}<span>${th('amb.console')}</span></h2>${consoleHtml(ctx)}</section>
      <section class="amb-card amb-items" aria-labelledby="amb-h-list" data-key="amb-items"><h2 id="amb-h-list">${th('amb.list')}${items.length ? ` <span class="pill line num">${items.length}</span>` : ''}</h2>${list}</section>
      ${filesCard(ctx, lib)}</div>`;
  },
  actions: {
    ...consoleActions,
    'amb-new': (el, ctx) => editor(ctx, null),
    'amb-edit': (el, ctx) => { const a = itemOf(ctx, el.dataset.id); if (a) editor(ctx, a); },
    'amb-upload': async (el, ctx) => {
      const list = [...(el.files || [])];
      el.value = '';
      if (!list.length) return;
      ctx.set({ ambBusy: list[0].name || '…' });
      try { await uploadAll(ctx, list); } finally { ctx.set({ ambBusy: '' }); }
    },
    'amb-listen': (el, ctx) => {
      const f = fileOf(libOf(ctx), el.dataset.id);
      if (!f) return;
      sheet({
        title: `${ctx.icon('volume')} ${esc(f.name)}`, cls: 'amb-sheet',
        body: `<div class="stack"><p class="hint">${ctx.th('amb.file.listenHint')}</p><audio class="amb-audio" controls preload="metadata" src="${esc(f.url)}"></audio><p class="small muted">${esc(bytesText(f.size, ctx.lang))}${extOf(f.mime) ? ` · ${extOf(f.mime)}` : ''}</p></div>`,
      });
    },
    'amb-rename': (el, ctx) => {
      const f = fileOf(libOf(ctx), el.dataset.id);
      if (!f) return;
      const s = sheet({
        title: `${ctx.icon('edit')} ${ctx.th('amb.file.rename')}`, cls: 'amb-sheet',
        body: `<form class="stack" novalidate><div class="field"><label for="amb-fname">${ctx.th('amb.file.name')}</label><input id="amb-fname" name="name" maxlength="${AMB.fileName}" value="${esc(f.name)}" autocomplete="off" required></div><div class="form-err" role="alert"></div></form>`,
        foot: `<button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.icon('check')}<span>${ctx.th('ui.save')}</span></button>`,
      });
      const input = s.el.querySelector('#amb-fname');
      setTimeout(() => { input?.focus(); input?.select(); }, 40);
      const ok = s.el.querySelector('[data-ok]');
      const go = async () => {
        const name = input.value.trim();
        const e = s.el.querySelector('.form-err');
        if (!name) { e.textContent = ctx.t('ui.required', { label: ctx.t('amb.file.name') }); input.focus(); return; }
        ok.disabled = true;
        try {
          await ctx.api.patch(filesUrl(ctx, f.id), { name }, { queue: false, label: 'asset' });
          refresh(ctx);
          s.close(true);
          ctx.toast(ctx.t('amb.file.renamed'), { type: 'ok' });
        } catch (x) { ok.disabled = false; e.textContent = x.message; }
      };
      ok.onclick = go;
      s.el.querySelector('form').addEventListener('submit', (ev) => { ev.preventDefault(); go(); });
    },
    'amb-fdel': async (el, ctx) => {
      const f = fileOf(libOf(ctx), el.dataset.id);
      if (!f || !(await ctx.confirm(ctx.t('amb.file.delQ', { name: f.name }), { danger: true, ok: ctx.t('mj.delete') }))) return;
      await ctx.api.del(filesUrl(ctx, f.id), { label: 'asset' });
      refresh(ctx);
      ctx.toast(ctx.t('amb.file.deleted'), { type: 'ok' });
    },
  },
};
