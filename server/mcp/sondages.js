/* 2.8 (J8) : connecteur Claude, sondage éclair à la table. La logique est celle de l'appli (services/polls.js,
   shared/polls.js) : mêmes droits (un invité ne pose ni ne vote, fermer et retirer : l'auteur ou le MJ), même durée,
   même vote secret (aucun nom ne sort, pour personne).
   - get_poll : le sondage du moment (ouvert, sinon fermé il y a moins de deux minutes) ou un sondage précis ; avec
     all : tous les sondages de la soirée.
   - ask_poll : pose un sondage pendant la soirée en cours (partagé avec la table : demander d'abord).
   - vote_poll : vote, ou change son vote, par numéro ou texte de la réponse.
   - close_poll : ferme un sondage avant l'heure (auteur ou MJ). */
import { z } from 'zod';
import * as polls from '../services/polls.js';
import { DURATIONS, DEFAULT_DURATION, POLL_LIMITS, remainingS } from '../../shared/polls.js';

export const TITLES_PO = {
  get_poll: { fr: 'Sondage de la soirée', en: 'Game night poll' },
  ask_poll: { fr: 'Poser un sondage à la table', en: 'Ask the table a poll' },
  vote_poll: { fr: 'Voter à un sondage', en: 'Vote in a poll' },
  close_poll: { fr: 'Fermer un sondage', en: 'Close a poll' },
};
const DESC = {
  en: {
    get_poll: 'The quick poll of the live game night (“The bridge or the forest?”): the open one, else the one closed less than two minutes ago; or a given poll; with all: every poll of the game night. Question, answers with their counts and percentages, your own vote, time left, result. Secret vote: nobody’s name is ever shown, not even to the GM; show of hands: the names under each answer. Read-only.',
    gp_id: 'Id of a poll (optional: the current one)', gp_all: 'List every poll of the live game night',
    ask_poll: 'Ask the table a quick poll during the live game night, like “Poll” in Game night mode: a question, 2 to 6 answers, a duration (30, 60 or 120 seconds, or 0: closed by hand), a secret vote (default) or a show of hands. Shown on every phone and on the table screen at once; one open poll at a time. Guests cannot ask. It is shared with the table: ask the user first.',
    ap_question: 'The question (200 characters at most)', ap_options: 'The answers, 2 to 6 (80 characters each)', ap_duration: 'Seconds: 30, 60 (default) or 120; 0: closed by hand', ap_secret: 'Secret vote (default true); false: show of hands, names visible',
    vote_poll: 'Vote in the open poll (or change your vote: one vote per member, until the end), by answer number (1 to 6) or answer text. Guests cannot vote. Ask the user which answer first.',
    vp_id: 'Id of the poll (optional: the open one)', vp_choice: 'The answer: its number (1 = first) or its text',
    close_poll: 'Close a poll before its end (its author or the GM). The result stays in the game night feed.',
    cp_id: 'Id of the poll (optional: the open one)',
  },
  fr: {
    get_poll: 'Le sondage éclair de la soirée en cours (« Le pont ou la forêt ? ») : l’ouvert, sinon celui fermé il y a moins de deux minutes ; ou un sondage précis ; avec all : tous les sondages de la soirée. Question, réponses avec leur compte et leur pourcentage, ton vote, temps restant, résultat. Vote secret : aucun nom n’est jamais montré, même au MJ ; à main levée : les noms sous chaque réponse. Lecture seule.',
    gp_id: 'Identifiant d’un sondage (facultatif : celui du moment)', gp_all: 'Liste tous les sondages de la soirée en cours',
    ask_poll: 'Pose un sondage éclair à la table pendant la soirée en cours, comme « Sondage » en mode Soirée : une question, 2 à 6 réponses, une durée (30, 60 ou 120 secondes, ou 0 : fermé à la main), vote secret (par défaut) ou à main levée. Montré tout de suite sur chaque téléphone et sur l’écran de table ; un seul sondage ouvert à la fois. Un invité ne pose pas de sondage. C’est partagé avec la table : demande d’abord à l’utilisateur.',
    ap_question: 'La question (200 caractères au plus)', ap_options: 'Les réponses, de 2 à 6 (80 caractères chacune)', ap_duration: 'Secondes : 30, 60 (par défaut) ou 120 ; 0 : fermé à la main', ap_secret: 'Vote secret (vrai par défaut) ; faux : à main levée, noms visibles',
    vote_poll: 'Vote au sondage ouvert (ou change ton vote : un vote par membre, jusqu’à la fin), par numéro (1 à 6) ou texte de la réponse. Un invité ne vote pas. Demande d’abord à l’utilisateur quelle réponse.',
    vp_id: 'Identifiant du sondage (facultatif : l’ouvert)', vp_choice: 'La réponse : son numéro (1 = la première) ou son texte',
    close_poll: 'Ferme un sondage avant la fin (son auteur ou le MJ). Le résultat reste dans le fil de la soirée.',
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
    const state = p.open ? (left == null ? L('ouvert, fermé à la main', 'open, closed by hand') : L(`ouvert, encore ${left} s`, `open, ${left} s left`)) : (p.withdrawn ? L('retiré', 'removed') : L('fermé', 'closed'));
    const out = [`## ${memberInline(p.question)} — ${state} · ${p.secret ? L('vote secret', 'secret vote') : L('à main levée', 'show of hands')} · id \`${p.id}\``,
      `- ${L('Posé par', 'Asked by')}${C}${memberInline(p.by?.name || '?')} · ${L('votes', 'votes')}${C}${p.total}${p.mine ? ` · ${L('ton vote', 'your vote')}${C}${p.mine}` : ''}`];
    for (const o of p.options) {
      const win = !p.open && p.total && p.winners.includes(o.n) ? ` ${L('(en tête)', '(top)')}` : '';
      out.push(`${o.n}. ${memberInline(o.label)}${C}${o.count} (${o.pct} %)${win}${o.voters?.length ? ` — ${o.voters.map((n) => memberInline(n)).join(', ')}` : ''}`);
    }
    return out.join('\n');
  }
  const slim = (p) => ({ id: p.id, question: p.question, open: p.open, secret: p.secret, endsAt: p.endsAt, closedAt: p.closedAt, total: p.total, mine: p.mine ?? null, winners: p.winners,
    options: p.options.map((o) => ({ n: o.n, label: o.label, count: o.count, pct: o.pct, ...(o.voters ? { voters: o.voters } : {}) })) });
  /** Sondage visé : celui donné, sinon l'ouvert de la soirée en cours (erreur claire sinon). */
  function target(actor, id) {
    if (id) return polls.get(ctx, actor, id);
    const cur = polls.current(ctx, actor).poll;
    if (!cur || !cur.open) throw localError(404, 'not_found', L('Aucun sondage ouvert dans la soirée en cours (get_poll pour voir les derniers).', 'No open poll in the live game night (get_poll shows the latest ones).'));
    return cur;
  }

  tool('get_poll', { hints: RO, description: D.get_poll,
    input: { poll_id: z.string().min(1).max(64).optional().describe(D.gp_id), all: z.boolean().default(false).describe(D.gp_all), campaign: campaignArg } },
  async ({ poll_id, all, campaign }) => {
    const actor = actorIn(campaign);
    if (all && !poll_id) {
      const items = polls.list(ctx, actor);
      const out = [`# ${L('Sondages de la soirée', 'Game night polls')} (${items.length})`, '', ...items.map(pollText).join('\n\n').split('\n')];
      if (!items.length) out.push(L('Aucun sondage dans la soirée en cours (ou aucune soirée en cours).', 'No poll in the live game night (or no game night in progress).'));
      return ok(out.join('\n').trimEnd(), { polls: items.map(slim) });
    }
    const p = poll_id ? polls.get(ctx, actor, poll_id) : polls.current(ctx, actor).poll;
    if (!p) return ok(L('Aucun sondage en cours ni tout juste fermé. ask_poll en pose un pendant la soirée.', 'No poll open or just closed. ask_poll asks one during the game night.'), { poll: null });
    return ok(pollText(p), { poll: slim(p) });
  });

  tool('ask_poll', { hints: ADD, description: D.ask_poll,
    input: {
      question: z.string().min(1).max(POLL_LIMITS.question).describe(D.ap_question),
      options: z.array(z.string().min(1).max(POLL_LIMITS.option)).min(POLL_LIMITS.minOptions).max(POLL_LIMITS.maxOptions).describe(D.ap_options),
      duration: z.number().int().refine((n) => DURATIONS.includes(n)).default(DEFAULT_DURATION).describe(D.ap_duration),
      secret: z.boolean().default(true).describe(D.ap_secret),
      campaign: campaignArg,
    } },
  async ({ question, options, duration, secret, campaign }) => {
    const actor = actorIn(campaign);
    const p = polls.create(ctx, actor, { question, options, duration, secret });
    return ok(`${pollText(p)}\n\n${L('Montré sur les téléphones et l’écran de table ; vote_poll pour voter, get_poll pour suivre.', 'Shown on the phones and the table screen; vote_poll to vote, get_poll to follow.')}`, { poll: slim(p) });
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
