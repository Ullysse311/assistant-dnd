/* 4.0 (table-joueurs-2) : campaign_index, ce qui existe déjà dans la campagne en peu de mots (pour éviter les doublons
   avant de créer des pages après une session) : fiches par type (titre, identifiant, privée ou non), quêtes ouvertes,
   dernière session, personnages (dont ceux « hors Grimoire »), tenue de la campagne. Lecture seule, avec les droits du
   membre (services/apres-session.js index : entryReadableSql, jamais le privé d'un autre). Aucun appel à une IA. */
import { z } from 'zod';
import * as apres from '../services/apres-session.js';
import { TYPES_CONNUS } from '../../shared/apres-session.js';

export const TITLES_IX = { campaign_index: { fr: 'Index de la campagne', en: 'Campaign index' } };

const DESC = {
  fr: {
    campaign_index: 'Ce qui existe déjà dans la campagne, en bref : titres et ids des PNJ, lieux, factions, objets, quêtes, créatures, indices que tu vois, quêtes ouvertes, dernière session, personnages (dont hors Grimoire). À lire avant de créer des pages après une session, pour ne rien doubler. Lecture seule.',
    ci_types: 'Types à lister (défaut : tous)', ci_max: 'Fiches par type (150 par défaut)',
  },
  en: {
    campaign_index: 'What already exists in the campaign, in short: titles and ids of the NPCs, places, factions, items, quests, creatures, clues you can see, open quests, last session, characters (including off-Grimoire ones). Read it before creating pages after a session, so nothing is duplicated. Read-only.',
    ci_types: 'Types to list (default: all)', ci_max: 'Entries per type (default 150)',
  },
};

const o = (forme = {}) => z.looseObject(forme);
const S = z.string(), N = z.number(), B = z.boolean();
export const SORTIES_IX = {
  campaign_index: o({
    campaign: o({ id: S, name: S, playersRun: B, gmOutside: S.nullable() }),
    entries: z.record(z.string(), z.array(o({ id: S, title: S, visibility: S }))),
    totals: z.record(z.string(), N),
    openQuests: z.array(o({ id: S, title: S, status: S })),
    lastSession: o({ id: S, title: S, status: S.nullable(), date: S }).nullable(),
    characters: z.array(o({ id: S, name: S })),
  }),
};

const NOMS = {
  fr: { npc: 'PNJ', place: 'Lieux', faction: 'Factions', item: 'Objets', quest: 'Quêtes', creature: 'Créatures', clue: 'Indices' },
  en: { npc: 'NPCs', place: 'Places', faction: 'Factions', item: 'Items', quest: 'Quests', creature: 'Creatures', clue: 'Clues' },
};

/** Enregistre campaign_index (mêmes aides que registerV4). */
export function registerIndex(K) {
  const { ctx, lang, F, tool, ok, actorIn, campaignArg, RO } = K;
  const D = DESC[lang];
  const L = (fr, en) => (lang === 'en' ? en : fr);
  const mi = F.memberInline;
  tool('campaign_index', { hints: RO, description: D.campaign_index,
    input: {
      types: z.array(z.enum(/** @type {[string, ...string[]]} */ ([...TYPES_CONNUS]))).max(7).optional().describe(D.ci_types),
      max: z.number().int().min(1).max(500).default(150).describe(D.ci_max),
      campaign: campaignArg,
    } },
  async ({ types, max, campaign }) => {
    const actor = actorIn(campaign);
    const x = apres.index(ctx, actor, { types, max });
    const c = x.campaign;
    const priv = L(' (privée)', ' (private)');
    const lines = [`# ${L('Index', 'Index')} — ${c.name}`,
      c.playersRun ? L(`Campagne tenue par les joueurs${c.gmOutside ? ` ; MJ hors Grimoire : ${mi(c.gmOutside)}` : ''}.`, `Players-run campaign${c.gmOutside ? `; GM outside the Grimoire: ${mi(c.gmOutside)}` : ''}.`) : L('Campagne avec un MJ sur le Grimoire.', 'Campaign with a GM on the Grimoire.')];
    const ls = x.lastSession;
    lines.push(ls ? L(`Dernière session : ${ls.title} \`${ls.id}\` (${ls.date}${ls.status === 'live' ? ', en cours' : ls.endedAt ? ', terminée' : ''}${ls.journal ? ', journal écrit' : ', journal vide'}).`, `Last session: ${ls.title} \`${ls.id}\` (${ls.date}${ls.status === 'live' ? ', live' : ls.endedAt ? ', ended' : ''}${ls.journal ? ', journal written' : ', empty journal'}).`) : L('Aucune session.', 'No session yet.'));
    if (x.openQuests.length) lines.push(`${L('Quêtes ouvertes : ', 'Open quests: ')}${x.openQuests.map((q) => `${q.title} \`${q.id}\``).join(' · ')}`);
    if (x.characters.length) {
      lines.push(`${L('Personnages', 'Characters')}${L(' : ', ': ')}${x.characters.map((p) => `${p.name} \`${p.id}\`${p.hors ? ` (${L('hors Grimoire', 'off-Grimoire')}${p.joueur ? `, ${mi(p.joueur)}` : ''})` : p.ownerName ? ` (${p.ownerName})` : ''}`).join(' · ')}`);
    }
    for (const [ty, items] of Object.entries(x.entries)) {
      const tot = x.totals[ty] ?? items.length;
      lines.push('', `## ${NOMS[lang][ty] || ty} (${tot}${tot > items.length ? L(`, ${items.length} montrées`, `, ${items.length} shown`) : ''})`);
      lines.push(items.length ? items.map((e) => `${e.title} \`${e.id}\`${e.visibility !== 'group' ? priv : ''}${ty === 'quest' && e.status && e.status !== 'open' ? ` [${e.status}]` : ''}`).join(' · ') : L('—', '—'));
    }
    lines.push('', L('Avant de créer une page, cherche son nom ici (sans accents ni casse) ; une page commune existante se complète avec update_entry. Lie une page dans un texte avec [[entry:<id>|Nom]].',
      'Before creating a page, look for its name here (ignoring accents and case); an existing shared page is completed with update_entry. Link a page in a text with [[entry:<id>|Name]].'));
    return ok(lines.join('\n'), x);
  });
}
