/* 2.8 (J8) : connecteur Claude, sondage éclair à la table. La logique est celle de l'appli (services/polls.js,
   shared/polls.js) : mêmes droits (un invité ne pose ni ne vote, fermer et retirer : l'auteur ou le MJ), même durée,
   même vote secret (aucun nom ne sort, pour personne).
   - get_poll : le sondage du moment (ouvert, sinon fermé il y a moins de deux minutes) ou un sondage précis ; avec
     all : tous les sondages de la session.
   - ask_poll : pose un sondage pendant la session en cours (partagé avec la table : demander d'abord).
   - vote_poll : vote, ou change son vote, par numéro ou texte de la réponse.
   - close_poll : ferme un sondage avant l'heure (auteur ou MJ).
   3.2 (lot 9, JO10) : sondage entre deux soirées. ask_poll avec ends_at (date de fin, de 10 minutes à 30 jours) le pose à
   tout moment, sans session ; get_poll montre aussi les sondages entre deux soirées ouverts ou tout juste clos ;
   vote_poll et close_poll sans identifiant visent le sondage ouvert de la session, sinon le seul ouvert entre deux
   sessions. */
import { z } from 'zod';
import * as polls from '../services/polls.js';
import { DURATIONS, DEFAULT_DURATION, POLL_LIMITS, remainingS, BETWEEN } from '../../shared/polls.js';

export const TITLES_PO = {
  get_poll: { fr: 'Sondage de la session', en: 'Session poll' },
  ask_poll: { fr: 'Poser un sondage à la table', en: 'Ask the table a poll' },
  vote_poll: { fr: 'Voter à un sondage', en: 'Vote in a poll' },
  close_poll: { fr: 'Fermer un sondage', en: 'Close a poll' },
};
const DESC = {
  en: {
    get_poll: 'The quick poll of the session in progress (open, else closed less than two minutes ago), a given poll, or all of them, and the between-sessions polls (open or closed lately): answers with counts, your vote, time left. A secret vote never shows names, not even to the GM. Read-only.',
    gp_id: 'Poll id (optional: the current one)', gp_all: 'Every poll of the session',
    ask_poll: 'Ask the table a quick poll during the session in progress (question, 2 to 6 answers, duration, secret vote by default or show of hands; one open at a time), or between sessions with ends_at (closes at that date). Not guests. Shared with the table: ask the user first.',
    ap_question: 'The question', ap_options: '2 to 6 answers', ap_duration: 'Seconds: 30, 60 (default), 120; 0: closed by hand', ap_secret: 'Secret vote (default true); false: names visible',
    ap_ends: 'Between sessions: end date and time (ISO 8601), 10 minutes to 30 days ahead; no session needed',
    vote_poll: 'Vote (or change your vote) in the open poll, by answer number or text. Not guests. Ask the user first which answer.',
    vp_id: 'Poll id (optional: the open one)', vp_choice: 'Answer number (1 = first) or text',
    close_poll: 'Close a poll before its end (its author or the GM). The result stays in the session log.',
    cp_id: 'Poll id (optional: the open one)',
  },
  fr: {
    get_poll: 'Le sondage éclair de la session en cours (ouvert, sinon fermé depuis moins de deux minutes), un sondage précis, ou tous, et les sondages entre deux sessions (ouverts ou clos depuis peu) : réponses avec leur compte, ton vote, temps restant. Un vote secret ne montre jamais de nom, même au MJ. Lecture seule.',
    gp_id: 'Identifiant d’un sondage (facultatif : celui du moment)', gp_all: 'Tous les sondages de la session',
    ask_poll: 'Pose un sondage à la table pendant la session en cours (question, 2 à 6 réponses, durée, vote secret par défaut ou à main levée ; un seul ouvert à la fois), ou entre deux sessions avec ends_at (clos à cette date). Pas un invité. Partagé avec la table : demande d’abord à l’utilisateur.',
    ap_question: 'La question', ap_options: 'De 2 à 6 réponses', ap_duration: 'Secondes : 30, 60 (par défaut), 120 ; 0 : fermé à la main', ap_secret: 'Vote secret (vrai par défaut) ; faux : noms visibles',
    ap_ends: 'Entre deux sessions : date et heure de fin (ISO 8601), de 10 minutes à 30 jours ; aucune session nécessaire',
    vote_poll: 'Vote (ou change ton vote) au sondage ouvert, par numéro ou texte de la réponse. Pas un invité. Demande d’abord à l’utilisateur quelle réponse.',
    vp_id: 'Identifiant du sondage (facultatif : l’ouvert)', vp_choice: 'Numéro de la réponse (1 = la première) ou son texte',
    close_poll: 'Ferme un sondage avant la fin (son auteur ou le MJ). Le résultat reste dans le fil de la session.',
    cp_id: 'Identifiant du sondage (facultatif : l’ouvert)',
  },
};
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Enregistre les outils du sondage éclair (mêmes aides que registerV3). */
export function registerPolls(K) {
  const { ctx, lang, F, tool, ok, localError, actorIn, campaignArg, RO, ADD, EDIT } = K;
  const memberInline = F.memberInline;
  const D = DESC[lang];
  const L = (fr, en) => (lang === 'en' ? en : fr);
  const C = L(' : ', ': ');

  /** Texte d'un sondage (question et réponses : écrites par un membre, balisées comme données). */
  function pollText(p) {
    const left = p.open ? remainingS(p.endsAt, Date.parse(p.now)) : null;
    const state = p.open ? (p.between ? L(`ouvert jusqu’au ${p.endsAt}`, `open until ${p.endsAt}`) : left == null ? L('ouvert, fermé à la main', 'open, closed by hand') : L(`ouvert, encore ${left} s`, `open, ${left} s left`)) : (p.withdrawn ? L('retiré', 'removed') : L('fermé', 'closed'));
    const kind = p.between ? ` · ${L('entre deux sessions', 'between sessions')}` : '';
    const out = [`## ${memberInline(p.question)} — ${state}${kind} · ${p.secret ? L('vote secret', 'secret vote') : L('à main levée', 'show of hands')} · id \`${p.id}\``,
      `- ${L('Posé par', 'Asked by')}${C}${memberInline(p.by?.name || '?')} · ${L('votes', 'votes')}${C}${p.total}${p.mine ? ` · ${L('ton vote', 'your vote')}${C}${p.mine}` : ''}`];
    for (const o of p.options) {
      const win = !p.open && p.total && p.winners.includes(o.n) ? ` ${L('(en tête)', '(top)')}` : '';
      out.push(`${o.n}. ${memberInline(o.label)}${C}${o.count} (${o.pct} %)${win}${o.voters?.length ? ` — ${o.voters.map((n) => memberInline(n)).join(', ')}` : ''}`);
    }
    return out.join('\n');
  }
  const slim = (p) => ({ id: p.id, question: p.question, open: p.open, secret: p.secret, between: !!p.between, endsAt: p.endsAt, closedAt: p.closedAt, total: p.total, mine: p.mine ?? null, winners: p.winners,
    options: p.options.map((o) => ({ n: o.n, label: o.label, count: o.count, pct: o.pct, ...(o.voters ? { voters: o.voters } : {}) })) });
  /** Sondage visé : celui donné, sinon l'ouvert de la session en cours, sinon le seul ouvert entre deux sessions. */
  function target(actor, id) {
    if (id) return polls.get(ctx, actor, id);
    const cur = polls.current(ctx, actor).poll;
    if (cur && cur.open) return cur;
    const between = polls.listBetween(ctx, actor).filter((p) => p.open);
    if (between.length === 1) return between[0];
    if (between.length > 1) throw localError(400, 'bad_request', L(`Plusieurs sondages ouverts entre deux sessions : donne poll_id (${between.map((p) => p.id).join(', ')}).`, `Several polls open between sessions: give poll_id (${between.map((p) => p.id).join(', ')}).`));
    throw localError(404, 'not_found', L('Aucun sondage ouvert dans la session en cours ni entre deux sessions (get_poll pour voir les derniers).', 'No open poll in the session in progress nor between sessions (get_poll shows the latest ones).'));
  }

  tool('get_poll', { hints: RO, description: D.get_poll,
    input: { poll_id: z.string().min(1).max(64).optional().describe(D.gp_id), all: z.boolean().default(false).describe(D.gp_all), campaign: campaignArg } },
  async ({ poll_id, all, campaign }) => {
    const actor = actorIn(campaign);
    const between = poll_id ? [] : polls.listBetween(ctx, actor);
    const betweenText = between.length ? ['', `# ${L('Entre deux sessions', 'Between sessions')} (${between.length})`, '', ...between.map(pollText).join('\n\n').split('\n')] : [];
    if (all && !poll_id) {
      const items = polls.list(ctx, actor);
      const out = [`# ${L('Sondages de la session', 'Session polls')} (${items.length})`, '', ...items.map(pollText).join('\n\n').split('\n')];
      if (!items.length) out.push(L('Aucun sondage dans la session en cours (ou aucune session en cours).', 'No poll in the session in progress (or no session in progress).'));
      return ok([...out, ...betweenText].join('\n').trimEnd(), { polls: [...items, ...between].map(slim) });
    }
    const p = poll_id ? polls.get(ctx, actor, poll_id) : polls.current(ctx, actor).poll;
    if (!p && between.length) return ok(betweenText.join('\n').trim(), { poll: slim(between[0]), polls: between.map(slim) });
    if (!p) return ok(L('Aucun sondage en cours ni tout juste fermé. ask_poll en pose un pendant la session, ou entre deux sessions avec ends_at.', 'No poll open or just closed. ask_poll asks one during the session, or between sessions with ends_at.'), { poll: null });
    return ok([pollText(p), ...betweenText].join('\n'), { poll: slim(p), ...(between.length ? { polls: between.map(slim) } : {}) });
  });

  tool('ask_poll', { hints: ADD, description: D.ask_poll,
    input: {
      question: z.string().min(1).max(POLL_LIMITS.question).describe(D.ap_question),
      options: z.array(z.string().min(1).max(POLL_LIMITS.option)).min(POLL_LIMITS.minOptions).max(POLL_LIMITS.maxOptions).describe(D.ap_options),
      duration: z.number().int().refine((n) => DURATIONS.includes(n)).default(DEFAULT_DURATION).describe(D.ap_duration),
      secret: z.boolean().default(true).describe(D.ap_secret),
      ends_at: z.string().min(10).max(40).optional().describe(D.ap_ends),
      campaign: campaignArg,
    } },
  async ({ question, options, duration, secret, ends_at, campaign }) => {
    const actor = actorIn(campaign);
    const p = polls.create(ctx, actor, { question, options, duration, secret, ...(ends_at ? { endsAt: ends_at } : {}) });
    const next = p.between
      ? L(`Montré sur l’accueil et annoncé dans les notifications ; clos le ${p.endsAt} (au plus ${BETWEEN.maxOpen} ouverts à la fois).`, `Shown on the home screen and announced in the notifications; closes on ${p.endsAt} (at most ${BETWEEN.maxOpen} open at a time).`)
      : L('Montré sur les téléphones et l’écran de table ; vote_poll pour voter, get_poll pour suivre.', 'Shown on the phones and the table screen; vote_poll to vote, get_poll to follow.');
    return ok(`${pollText(p)}\n\n${next}`, { poll: slim(p) });
  });

  tool('vote_poll', { hints: { ...EDIT, destructiveHint: false, idempotentHint: true }, description: D.vote_poll,
    input: { poll_id: z.string().min(1).max(64).optional().describe(D.vp_id), choice: z.union([z.number().int().min(1).max(POLL_LIMITS.maxOptions), z.string().min(1).max(POLL_LIMITS.option)]).describe(D.vp_choice), campaign: campaignArg } },
  async ({ poll_id, choice, campaign }) => {
    const actor = actorIn(campaign);
    const p0 = target(actor, poll_id);
    let n = typeof choice === 'number' ? choice : /^\d+$/.test(String(choice).trim()) ? Number(String(choice).trim()) : null;
    if (n == null) {
      const hit = p0.options.filter((o) => norm(o.label) === norm(choice));
      const part = hit.length ? hit : p0.options.filter((o) => norm(o.label).includes(norm(choice)));
      if (part.length !== 1) throw localError(400, 'bad_request', L(`Réponse « ${choice} » introuvable ou ambiguë : donne son numéro (1 à ${p0.options.length}).`, `Answer "${choice}" not found or ambiguous: give its number (1 to ${p0.options.length}).`));
      n = part[0].n;
    }
    const p = polls.vote(ctx, actor, p0.id, n);
    return ok(`${L('Vote enregistré', 'Vote recorded')}${C}${n}.\n\n${pollText(p)}`, { poll: slim(p) });
  });

  tool('close_poll', { hints: { ...EDIT, destructiveHint: false, idempotentHint: true }, description: D.close_poll,
    input: { poll_id: z.string().min(1).max(64).optional().describe(D.cp_id), campaign: campaignArg } },
  async ({ poll_id, campaign }) => {
    const actor = actorIn(campaign);
    const p = polls.close(ctx, actor, target(actor, poll_id).id);
    return ok(`${L('Sondage fermé.', 'Poll closed.')}\n\n${pollText(p)}`, { poll: slim(p) });
  });
}
