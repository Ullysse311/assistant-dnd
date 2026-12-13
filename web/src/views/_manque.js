/* 4.1 (contenu manquant à la création) : « Il me manque une option ».
   Pendant la création guidée (espèce, historique, sorts, don de Polyvalent) et la montée de niveau (sous-classe, don),
   un joueur dont l'option vient d'un livre que la campagne n'a pas la crée pour son personnage, pas à pas :
   1. ce qui manque (genre déjà choisi selon l'étape, nom facultatif) et l'avertissement d'usage privé ;
   2. deux chemins : « Je la saisis moi-même » (formulaire simple du contenu maison, _maison.js editForm) ou « Mon Claude
      prépare le fichier » (texte à copier pour son Claude, fichier rendu déposé ou collé, aperçu fiche par fiche) ;
   3. enregistrement par le serveur (POST …/homebrew ou …/homebrew/import, services/homebrew.js : genres permis, fiche
      publiée d'office, MJ prévenu), puis l'étape se redessine avec la nouvelle option.
   Logique pure (texte pour Claude, lecture du fichier) : _manque-logic.js. */
import { t, th, termText } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { icon } from '../core/icons.js';
import { toast, announce, copy } from '../core/dom.js';
import { api } from '../core/api.js';
import * as store from '../core/store.js';
import { flowSheet, seg } from './_perso-ui.js';
// _maison.js (formulaire du contenu maison, atelier d'import, bibliothèque) se charge au geste : la création et la
// montée de niveau (aussi tirées par l'écran des sorts) n'en portent pas le poids.
const editForm = async (...a) => (await import('./_maison.js')).editForm(...a);
import { MISSING_KINDS, promptFor, readClaudeFile, importBody, summaryOf } from './_manque-logic.js';

/** La campagne laisse-t-elle ses joueurs créer ce qui leur manque ? (réglage settings.maisonJoueurs ; MJ : toujours) */
export const missingAllowed = (ctx) => !!ctx.path && (ctx.role === 'gm' || (ctx.role === 'player' && ctx.campaign?.settings?.maisonJoueurs !== false));

/** Encart « Il te manque une option ? » d'une étape (bouton data-sa="missing", genre dans data-kind). */
export function missingBox(ctx, kind, { cls = '' } = {}) {
  if (!missingAllowed(ctx) || !MISSING_KINDS.includes(kind)) return '';
  return `<aside class="mq-box" data-key="mq-${kind}"><p>${icon('question')}<span>${th('mq.box.' + kind)}</span></p>
    <button type="button" class="btn sm" data-sa="missing" data-kind="${esc(kind)}"${cls ? ` data-cls="${esc(cls)}"` : ''}>${icon('plus')}<span>${th('mq.box.btn')}</span></button></aside>`;
}

const KEY = (ctx) => ctx.path('/homebrew');
const refresh = (ctx) => { store.invalidate(KEY(ctx)); store.invalidate(ctx.path('/reference')); };

/**
 * Feuille pas à pas. Résout la première fiche créée { id, kind, ref, n, fr } (null si le joueur abandonne).
 * @param {any} ctx
 * @param {{ kind: string, cls?: string }} o
 */
export function openMissing(ctx, { kind, cls = '' }) {
  return new Promise((resolve) => {
    let done = null;
    const st = { kind: MISSING_KINDS.includes(kind) ? kind : 'sort', cls, name: '', step: 'what', text: '', read: null, error: '', busy: false };
    const kindName = (k) => t('mq.kind.' + k);
    const stepNo = () => ({ what: 1, how: 2, claude: 3, check: 4 }[st.step] || 1);
    const head = () => `<p class="mq-steps small muted" data-key="mq-n">${esc(t('mq.stepOf', { n: stepNo(), max: 4 }))}</p>`;
    const notice = `<p class="banner warn small mq-notice" data-key="mq-notice">${icon('lock')}<span>${th('mq.notice')}</span></p>`;
    const foot = (back, next = '') => `<div class="row between esp-wiz-f">${back ? `<button type="button" class="btn ghost" data-sa="go" data-to="${back}">${icon('chevl')}<span>${th('g2.back')}</span></button>` : '<span></span>'}${next}</div>`;
    const render = () => {
      if (st.step === 'what') {
        return `${head()}<h3 class="g2-steph" tabindex="-1" data-key="mq-h1">${th('mq.what.title')}</h3>${notice}
          <p class="hint">${th('mq.what.hint')}</p>
          <div class="field full"><span class="label">${th('mq.what.kind')}</span>${seg('mq-kind', MISSING_KINDS.map((k) => [k, kindName(k)]), st.kind, t('mq.what.kind'), { sc: 'kind' })}</div>
          <div class="field"><label for="mq-name">${th('mq.what.name')}</label><input id="mq-name" maxlength="120" value="${esc(st.name)}" data-si="name" data-keep="1" placeholder="${th('mq.what.namePh')}" data-autofocus></div>
          ${foot('', `<button type="button" class="btn primary" data-sa="go" data-to="how">${icon('chev')}<span>${th('g2.next')}</span></button>`)}`;
      }
      if (st.step === 'how') {
        const opt = (to, ic, title, sub) => `<button type="button" class="card mq-way" data-sa="go" data-to="${to}" data-key="mq-way-${to}">${icon(ic)}<span><b>${th(title)}</b><small>${th(sub)}</small></span></button>`;
        return `${head()}<h3 class="g2-steph" tabindex="-1" data-key="mq-h2">${th('mq.how.title.' + st.kind)}</h3>
          <div class="stack mq-ways">${opt('hand', 'edit', 'mq.how.hand', 'mq.how.handSub')}${opt('claude', 'spark', 'mq.how.claude', 'mq.how.claudeSub')}</div>
          ${foot('what')}`;
      }
      if (st.step === 'claude') {
        const prompt = promptFor(t, st.kind, { cls: st.cls, name: st.name.trim() });
        return `${head()}<h3 class="g2-steph" tabindex="-1" data-key="mq-h3">${th('mq.cl.title')}</h3>
          <ol class="mq-howto" data-key="mq-howto">
            <li><b>${th('mq.cl.s1')}</b><div class="row wrap"><button type="button" class="btn primary sm" data-sa="copy">${icon('copy')}<span>${th('mq.cl.copy')}</span></button></div>
              <details class="g2-det" data-key="mq-prompt"><summary>${th('mq.cl.see')}</summary><label class="sr" for="mq-prompt">${th('mq.cl.see')}</label><textarea id="mq-prompt" rows="10" readonly spellcheck="false">${esc(prompt)}</textarea></details></li>
            <li><b>${th('mq.cl.s2')}</b><p class="hint">${th('mq.cl.s2hint')}</p></li>
            <li><b>${th('mq.cl.s3')}</b><p class="hint">${th('mq.cl.s3hint')}</p>
              <div class="field"><label for="mq-file">${th('mq.cl.file')}</label><input id="mq-file" type="file" accept=".json,application/json,text/plain" data-sc="file"></div>
              <div class="field full"><label for="mq-text">${th('mq.cl.paste')}</label><textarea id="mq-text" rows="6" spellcheck="false" data-si="text" data-keep="1" placeholder="${th('mq.cl.pastePh')}">${esc(st.text)}</textarea></div></li>
          </ol>
          ${st.error ? `<p class="form-err" role="alert">${esc(st.error)}</p>` : ''}
          ${foot('how', `<button type="button" class="btn primary" data-sa="read">${icon('chev')}<span>${th('mq.cl.read')}</span></button>`)}`;
      }
      // aperçu des fiches lues dans le fichier
      const r = st.read || { items: [], problems: [] };
      const body = importBody(r);
      const cards = r.items.map((it, i) => {
        const pb = r.problems.filter((p) => p.i === i).map((p) => p.code);
        const [key, vars] = summaryOf(it);
        const d = it.data || {};
        const status = pb.some((c) => c !== 'placeholder') ? `<span class="pill bad">${th('mq.ck.skip')}</span>` : pb.length ? `<span class="pill warn">${th('mq.ck.check')}</span>` : `<span class="pill ok">${th('mq.ck.ok')}</span>`;
        return `<li class="card mq-card" data-key="mq-c-${i}"><div class="row between wrap"><span><b>${esc(termText(d.n || '?', d.fr || d.n || '?'))}</b> <small class="muted">${esc(MISSING_KINDS.includes(it.kind) ? kindName(it.kind) : it.kind || '?')}</small></span>${status}</div>
          <p class="small">${esc(t(key, vars))}</p>${pb.map((c) => `<p class="hint">${th('mq.pb.' + c)}</p>`).join('')}
          ${MISSING_KINDS.includes(it.kind) ? `<button type="button" class="btn sm ghost" data-sa="fix" data-i="${i}">${icon('edit')}<span>${th('mq.ck.fix')}</span></button>` : ''}</li>`;
      }).join('');
      return `${head()}<h3 class="g2-steph" tabindex="-1" data-key="mq-h4">${th('mq.ck.title')}</h3>
        <p class="hint" role="status" data-key="mq-sum">${th('mq.ck.sum', { n: r.items.length, ok: body.items.length })}</p>
        <ol class="stack mq-list" data-key="mq-list">${cards}</ol>${notice}
        ${st.error ? `<p class="form-err" role="alert">${esc(st.error)}</p>` : ''}
        ${foot('claude', `<button type="button" class="btn primary" data-sa="save"${body.items.length && !st.busy ? '' : ' disabled'}>${icon('check')}<span>${th('mq.ck.save', { n: body.items.length })}</span></button>`)}`;
    };
    const finish = (s2, first) => { done = first; refresh(ctx); s2.close(first); };
    const byHand = async (s2) => {
      const r = await editForm(ctx, st.kind, null, { prefill: st.name.trim() ? { kind: st.kind, lang: ctx.lang === 'en' ? 'en' : 'fr', data: { n: st.name.trim(), ...(st.cls && st.kind === 'sousclasse' ? { cls: st.cls } : {}), ...(st.cls && st.kind === 'sort' ? { cls: [st.cls] } : {}) }, found: [], missing: [], unknown: [] } : null, player: ctx.role !== 'gm', guide: true });
      if (!r) { st.step = 'how'; s2.redraw(); return; }
      try {
        const x = await api.post(ctx.path('/homebrew'), { kind: st.kind, data: r.data, published: true }, { queue: false });
        toast(t('mq.saved', { name: termText(x.data.n, x.data.fr || x.data.n) }), { type: 'ok' });
        finish(s2, { id: x.id, kind: x.kind, ref: x.ref, n: x.data.n, fr: x.data.fr || '' });
      } catch (e) { st.error = e.message; st.step = 'how'; s2.redraw(); }
    };
    const readNow = (s2) => {
      try {
        st.read = readClaudeFile(st.text);
        st.error = ''; st.step = 'check';
        announce(t('mq.ck.sum', { n: st.read.items.length, ok: importBody(st.read).items.length }));
      } catch (e) { st.error = t('mq.err.' + (e.code || 'json')); }
      s2.redraw();
    };
    const sh = flowSheet({
      title: `${icon('plus')} ${th('mq.title')}`, wide: true, cls: 'mq-sheet', render,
      onClose: () => resolve(done),
      handlers: {
        kind: (el, s2) => { st.kind = el.value; s2.redraw(); },
        name: (el) => { st.name = el.value; },
        text: (el) => { st.text = el.value; },
        go: (b, s2) => {
          st.error = '';
          if (b.dataset.to === 'hand') { byHand(s2); return; }
          st.step = b.dataset.to; s2.redraw();
          setTimeout(() => s2.el.querySelector('.g2-steph')?.focus({ preventScroll: true }), 30);
        },
        copy: () => { copy(promptFor(t, st.kind, { cls: st.cls, name: st.name.trim() })); },
        file: (el, s2) => {
          const f = el.files?.[0];
          if (!f) return;
          if (f.size > 1_000_000) { st.error = t('mq.err.big'); s2.redraw(); return; }
          const fr = new FileReader();
          fr.onload = () => { st.text = String(fr.result || ''); readNow(s2); };
          fr.readAsText(f);
        },
        read: (b, s2) => { st.text = s2.el.querySelector('#mq-text')?.value || st.text; readNow(s2); },
        fix: async (b, s2) => {
          const it = st.read?.items[Number(b.dataset.i)];
          if (!it) return;
          const r = await editForm(ctx, it.kind, null, { prefill: { kind: it.kind, lang: ctx.lang === 'en' ? 'en' : 'fr', data: it.data, found: [], missing: [], unknown: [] }, player: ctx.role !== 'gm', guide: true });
          if (!r) return;
          it.data = r.data;
          st.read = readClaudeFile(JSON.stringify({ items: st.read.items }));
          s2.redraw();
        },
        save: async (b, s2) => {
          const body = importBody(st.read || { items: [], problems: [] });
          if (!body.items.length) return;
          st.busy = true; st.error = ''; s2.redraw();
          try {
            const res = await api.post(ctx.path('/homebrew/import'), body, { queue: false });
            const first = (res.items || []).find((x) => x.kind === st.kind) || (res.items || [])[0] || null;
            toast(t('mq.savedN', { n: res.created }), { type: 'ok' });
            finish(s2, first);
          } catch (e) { st.busy = false; st.error = e.message; s2.redraw(); }
        },
      },
    });
    return sh;
  });
}
