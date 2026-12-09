/* Rétrospective « La saison » (3.2, lot 9, VP14) : logique pure de l'écran (aucun DOM à l'import), testée sous Node
   (test/web/souvenirs.test.js). Le serveur (services/saison.js) a déjà calculé les agrégats avec les droits du lecteur ;
   ici on en tire le récit : une suite de cartes dans un ordre fixe, sans carte vide, chacune avec sa carte souvenir
   (VP15 : genre et champs de la liste fermée de core/souvenirs/logique.js). */

/** Durée de la transition entre deux cartes du récit (geste < 0,6 s ; 0 si les animations sont réduites ou coupées). */
export function dureeTransition(motion) { return motion === 'normal' ? 420 : 0; }

/** Carte voisine dans le récit (bornée) : sens +1 ou -1. */
export function carteVoisine(i, sens, n) { return Math.max(0, Math.min(Math.max(0, n - 1), (Number(i) || 0) + (sens < 0 ? -1 : 1))); }

/** Années proposées (la plus récente d'abord), sans doublon. */
export function anneesDe(s) { return [...new Set((s?.years || []).map(Number).filter(Number.isInteger))].sort((a, b) => b - a); }

/**
 * Cartes du récit : [{ id, kicker, title, big, sub, lines: [texte], souvenir: { kind, data } | null }].
 * t(clé, vars) ; fmtNum(n) ; fmtSpan(minutes) ; dist(milles, km) → texte.
 */
export function cartesSaison(s, { t, fmtNum = String, fmtSpan = (m) => `${m} min`, dist = (mi, km) => `${km} km` } = {}) {
  if (!s) return [];
  const camp = s.campaign?.name || '';
  const out = [];
  const year = s.year || null;
  const base = { campaign: camp, year, date: year ? String(year) : '' };
  const nb = s.sessions?.count || 0;
  const travel = s.travel ? dist(s.travel.miles, s.travel.km) : '';
  out.push({ id: 'cover', kicker: year ? t('ss.cover.kickerYear', { year }) : t('ss.cover.kicker'), title: camp, big: fmtNum(nb), sub: t('ss.card.season.sessions', { n: nb }), lines: [t('ss.cover.line')],
    souvenir: { kind: 'season', data: { ...base, sessions: nb, nat20: s.dice?.nat20 || 0, quests: s.quests?.done || 0, npc: s.npc?.title || '', travel } } });
  if (!nb) return out;
  const lignesS = [];
  if (s.sessions.minutes) lignesS.push(t('ss.sessions.time', { t: fmtSpan(s.sessions.minutes) }));
  if (s.sessions.first) lignesS.push(t('ss.sessions.first', { title: s.sessions.first.title }));
  if (s.sessions.last && s.sessions.last.id !== s.sessions.first?.id) lignesS.push(t('ss.sessions.last', { title: s.sessions.last.title }));
  out.push({ id: 'sessions', kicker: t('ss.sessions.kicker'), title: t('ss.sessions.title'), big: fmtNum(nb), sub: t('ss.card.season.sessions', { n: nb }), lines: lignesS, souvenir: null });
  if (s.dice?.d20) {
    const lines = [...(s.dice.nat1 ? [t('ss.dice.nat1', { n: s.dice.nat1 })] : []), t('ss.dice.rolls', { n: s.dice.rolls || 0 })];
    for (const c of (s.crits || []).filter((x) => x.nat20).slice(0, 4)) lines.push(t('ss.dice.who', { name: c.name, n: c.nat20 }));
    out.push({ id: 'dice', kicker: t('ss.dice.kicker'), title: t('ss.dice.title'), big: fmtNum(s.dice.nat20 || 0), sub: t('ss.dice.nat20', { n: s.dice.nat20 || 0 }), lines, souvenir: null });
  }
  if (s.cursed) out.push({ id: 'cursed', kicker: t('ss.cursed.kicker'), title: s.cursed.name, big: fmtNum(s.cursed.avg), sub: t('ss.cursed.sub'), lines: [t('ss.cursed.line', { n: s.cursed.nat1, d20: s.cursed.d20 })], souvenir: null });
  if (s.npc) out.push({ id: 'npc', kicker: t('ss.npc.kicker'), title: s.npc.title, big: fmtNum(s.npc.count), sub: t('ss.npc.sub', { n: s.npc.count }), lines: [], souvenir: null, href: s.npc.id });
  if (s.travel) out.push({ id: 'travel', kicker: t('ss.travel.kicker'), title: t('ss.travel.title'), big: travel, sub: t('ss.travel.sub', { n: s.travel.cells }), lines: [], souvenir: null });
  if (s.quests?.done) out.push({ id: 'quests', kicker: t('ss.quests.kicker'), title: t('ss.quests.title'), big: fmtNum(s.quests.done), sub: t('ss.card.season.quests', { n: s.quests.done }), lines: (s.quests.list || []).slice(0, 5).map((q) => q.title), souvenir: null });
  if (s.combats?.defeated || s.loot?.gold) {
    const lines = [];
    if (s.loot?.gold) lines.push(t('ss.fights.gold', { n: fmtNum(s.loot.gold) }));
    if (s.xp) lines.push(t('ss.fights.xp', { n: fmtNum(s.xp) }));
    if (s.combats?.falls) lines.push(t('ss.fights.falls', { n: s.combats.falls }));
    out.push({ id: 'fights', kicker: t('ss.fights.kicker'), title: t('ss.fights.title'), big: fmtNum(s.combats?.defeated || 0), sub: t('ss.fights.defeated', { n: s.combats?.defeated || 0 }), lines, souvenir: null });
  }
  for (const p of s.players || []) {
    const chars = (p.characters || []).map((c) => (c.level ? t('ss.player.char', { name: c.name, n: c.level }) : c.name)).join(' · ');
    const lines = [t('ss.card.player.sessions', { n: p.sessions || 0 })];
    if (p.dice?.nat20) lines.push(t('ss.card.season.nat20', { n: p.dice.nat20 }));
    if (p.quests) lines.push(t('ss.card.season.quests', { n: p.quests }));
    if (p.xp) lines.push(t('ss.card.player.xp', { n: fmtNum(p.xp) }));
    out.push({ id: `p-${p.userId}`, kicker: t(p.me ? 'ss.player.kickerMe' : 'ss.player.kicker'), title: p.name, big: '', sub: chars, lines, me: !!p.me,
      souvenir: { kind: 'player', data: { ...base, name: p.name, characters: chars, sessions: p.sessions || 0, nat20: p.dice?.nat20 || 0, quests: p.quests || 0, xp: p.xp || 0 } } });
  }
  out.push({ id: 'end', kicker: t('ss.end.kicker'), title: t('ss.end.title'), big: '', sub: t('ss.end.sub'), lines: [], souvenir: null });
  return out;
}
