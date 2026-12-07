// Partage du butin (pur, client et serveur) : conversion en pièces de cuivre, dîme de la guilde, parts égales.
export const COIN_CP = { pp: 1000, gp: 100, ep: 50, sp: 10, cp: 1 };

/** Valeur totale en cuivre d'une bourse { pp, gp, ep, sp, cp } et d'objets [{ value (po), qty }]. */
export function totalCp({ coins = {}, items = [] } = {}) {
  let cp = 0;
  for (const [k, v] of Object.entries(coins)) cp += Math.round((Number(v) || 0) * (COIN_CP[k] || 0));
  for (const it of items) if (!it.keep) cp += Math.round((Number(it.value) || 0) * 100) * Math.max(0, Number(it.qty ?? 1) || 0);
  return cp;
}

/** Rend une somme en cuivre en pièces lisibles (po, pa, pc ; pas de pe ni de pp par défaut). */
export function cpToCoins(cp, { usePp = false } = {}) {
  let r = Math.max(0, Math.floor(cp));
  const out = {};
  if (usePp) { out.pp = Math.floor(r / 1000); r %= 1000; }
  out.gp = Math.floor(r / 100); r %= 100;
  out.sp = Math.floor(r / 10); r %= 10;
  out.cp = r;
  return out;
}
export function formatCoins(c, lang = 'fr') {
  const L = lang === 'en' ? { pp: 'pp', gp: 'gp', ep: 'ep', sp: 'sp', cp: 'cp' } : { pp: 'pp', gp: 'po', ep: 'pe', sp: 'pa', cp: 'pc' };
  const parts = ['pp', 'gp', 'ep', 'sp', 'cp'].filter((k) => c[k]).map((k) => `${c[k]} ${L[k]}`);
  return parts.length ? parts.join(' ') : `0 ${L.gp}`;
}

/**
 * Partage : la dîme (par défaut 10 %, arrondie au cuivre inférieur) va à la guilde, le reste en parts égales.
 * Le reliquat indivisible (quelques pièces de cuivre) va aussi à la guilde, pour ne léser personne.
 * Suivants (2.9, M12) : loot.followers = [{ id, name, kind: 'fixed', cp } | { id, name, kind: 'parts', parts }] (notés
 * par le serveur à la fin d'une sortie) : après la dîme, les sommes fixes d'abord (jamais plus que ce qui reste), puis
 * le reste en parts : une par membre, `parts` (½ = 0,5) par suivant.
 * @returns {{ totalCp: number, titheCp: number, shareCp: number, leftoverCp: number, shares: { id: string, cp: number }[], followers?: { id: string, name: string, cp: number }[] }}
 */
export function split(loot, memberIds, { tithe = 0.1 } = {}) {
  const ids = [...new Set(memberIds || [])];
  const total = totalCp(loot);
  const titheCp = Math.floor(total * Math.max(0, Math.min(1, Number(tithe) || 0)));
  let rest = total - titheCp;
  const fl = (Array.isArray(loot?.followers) ? loot.followers : []).filter((f) => f && f.id && (f.kind === 'fixed' || f.kind === 'parts'));
  const followers = [];
  for (const f of fl.filter((x) => x.kind === 'fixed')) {
    const cp = Math.min(rest, Math.max(0, Math.floor(Number(f.cp) || 0)));
    rest -= cp;
    followers.push({ id: f.id, name: String(f.name || ''), cp });
  }
  const parted = fl.filter((x) => x.kind === 'parts').map((f) => ({ f, parts: Math.max(0, Math.min(2, Number(f.parts) || 0)) }));
  const units = ids.length + parted.reduce((t, x) => t + x.parts, 0);
  const unitCp = units > 0 ? Math.floor(rest / units) : 0;
  let given = 0;
  for (const { f, parts } of parted) { const cp = Math.floor(unitCp * parts); given += cp; followers.push({ id: f.id, name: String(f.name || ''), cp }); }
  const shareCp = ids.length ? unitCp : 0;
  const leftoverCp = rest - shareCp * ids.length - given;
  /** @type {ReturnType<typeof split>} */
  const out = { totalCp: total, titheCp: titheCp + leftoverCp, shareCp, leftoverCp, shares: ids.map((id) => ({ id, cp: shareCp })) };
  if (fl.length) out.followers = followers;
  return out;
}

/** Soldes des dettes entre joueurs : [{from, to, cp, settled}] → { "a→b": cp } simplifié (compensation). */
export function balances(debts) {
  const net = new Map();
  for (const d of debts || []) {
    if (d.settled) continue;
    const cp = Math.round(Number(d.cp) || 0);
    net.set(d.from, (net.get(d.from) || 0) - cp);
    net.set(d.to, (net.get(d.to) || 0) + cp);
  }
  // règlement minimal : les débiteurs paient les créanciers dans l'ordre
  const debtors = [...net].filter(([, v]) => v < 0).map(([k, v]) => [k, -v]).sort((a, b) => b[1] - a[1]);
  const creditors = [...net].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const out = [];
  let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i][1], creditors[j][1]);
    if (pay > 0) out.push({ from: debtors[i][0], to: creditors[j][0], cp: pay });
    debtors[i][1] -= pay; creditors[j][1] -= pay;
    if (!debtors[i][1]) i++;
    if (!creditors[j][1]) j++;
  }
  return out;
}
