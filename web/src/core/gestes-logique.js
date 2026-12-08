/* Gestes tactiles (3.0, lot 3, UX5 ; chantier gestes-panneaux) : logique pure, sans DOM, testée sous Node
   (test/web/gestes.test.js). Le module du navigateur (core/gestes.js) lui passe les événements de pointeur ou de toucher,
   simplifiés en { type: 'down'|'move'|'up'|'cancel'|'timer', x, y, t }, et applique ce qu'elle décide.

   - creerReconnaisseur(o) : glisser une ligne (gauche, droite), appui long, et abandon dès que le geste ressemble à un
     défilement (le défilement natif garde toujours la main) ;
   - resister(dx, max) : élastique au-delà de la course utile ;
   - tirage(dy) : tirer pour actualiser (course affichée, seuil) ;
   - ongletVoisin(n, i, sens) : glisser entre onglets ;
   - itemsMenu(liste) : entrées du menu contextuel (sans doublon, bornées).
   Seuils et durées : SEUILS (à côté des jetons --mvt-* de styles/mouvement.css : une course de 240 ms au plus). */

export const SEUILS = Object.freeze({
  pente: 10, // px : en deçà, rien n'est décidé (un doigt tremble)
  appuiLong: 500, // ms : appui long (480 ms pour l'aperçu des règles, views/_peek.js, qui garde la priorité sur ses cibles)
  ratio: 1.4, // un glisser est horizontal si |dx| > ratio × |dy| au moment de décider
  glisserMin: 72, // px : course minimale pour valider un glisser de ligne…
  glisserPart: 0.35, // … ou cette part de la largeur de la ligne (la plus petite des deux)
  vitesse: 0.45, // px/ms : un glisser rapide valide même plus court…
  vitesseMin: 32, // … s'il a parcouru au moins ceci
  course: 140, // px : au-delà, résistance élastique
  tirer: 64, // px affichés : seuil de « tirer pour actualiser »
  tirerMax: 120, // px affichés au plus
  onglets: 80, // px : course minimale pour changer d'onglet (ou 25 % de la largeur)
  bord: 24, // px : un glisser commencé au bord de l'écran appartient au système (retour arrière)
  menuMax: 12, // entrées au plus dans un menu contextuel
});

const sign = (n) => (n < 0 ? -1 : 1);
/** Élastique : linéaire jusqu'à max, puis de plus en plus dur (jamais plus de max × 1,5). */
export function resister(d, max = SEUILS.course) {
  const a = Math.abs(Number(d) || 0);
  if (a <= max) return Number(d) || 0;
  const over = a - max;
  return sign(d) * (max + (max * 0.5 * over) / (over + max));
}

/** Seuil de validation d'un glisser de ligne (px) selon sa largeur. */
export const seuilGlisser = (largeur) => Math.min(SEUILS.glisserMin, Math.max(40, (Number(largeur) || 0) * SEUILS.glisserPart)) || SEUILS.glisserMin;

/**
 * Reconnaissance d'un geste sur un élément. o : { gauche, droite (sens permis pour le glisser), appuiLong (bool),
 * largeur (px, pour le seuil), seuil (px, remplace le calcul) }. feed(ev) rend une décision ou null :
 *   { action: 'armer', delai }       à l'appui : lancer la minuterie de l'appui long (appuiLong permis)
 *   { action: 'appui-long' }         la minuterie est passée sans mouvement
 *   { action: 'debut', sens }        le glisser commence ('gauche' | 'droite')
 *   { action: 'suivre', dx, pret, franchi }  pendant le glisser : décalage à afficher, seuil atteint, seuil franchi à l'instant
 *   { action: 'valider', sens, vitesse }     doigt levé au-delà du seuil (ou glisser rapide)
 *   { action: 'retour', vitesse }    doigt levé en deçà, ou geste interrompu : la ligne revient
 *   { action: 'abandon' }            ce n'est pas pour nous (défilement, autre doigt) : ne rien faire
 *   { action: 'avaler' }             fin d'un appui long : le clic qui suit est absorbé
 *   { action: 'tap' }                simple toucher (rien à faire : le clic suit)
 */
export function creerReconnaisseur(o = {}) {
  const permis = { gauche: !!o.gauche, droite: !!o.droite };
  const seuil = Number(o.seuil) || seuilGlisser(o.largeur);
  let etat = 'repos';
  let x0 = 0, y0 = 0, t0 = 0, dx = 0, pret = false;
  let sens = null;
  let pistes = []; // derniers points (vitesse)
  const vitesseActuelle = () => {
    if (pistes.length < 2) return 0;
    const a = pistes[0], b = pistes[pistes.length - 1];
    const dt = Math.max(1, b.t - a.t);
    return (b.x - a.x) / dt;
  };
  const noter = (x, t) => { pistes.push({ x, t }); while (pistes.length > 2 && t - pistes[0].t > 100) pistes.shift(); };
  return {
    get etat() { return etat; },
    get dx() { return dx; },
    feed(ev) {
      const { type } = ev || {};
      if (type === 'down') {
        etat = 'attente'; x0 = ev.x; y0 = ev.y; t0 = ev.t || 0; dx = 0; pret = false; sens = null; pistes = [{ x: ev.x, t: t0 }];
        return o.appuiLong ? { action: 'armer', delai: SEUILS.appuiLong } : null;
      }
      if (type === 'timer') {
        if (etat !== 'attente' || !o.appuiLong) return null;
        etat = 'long';
        return { action: 'appui-long' };
      }
      if (type === 'move') {
        const mx = ev.x - x0, my = ev.y - y0;
        if (etat === 'attente') {
          if (Math.hypot(mx, my) <= SEUILS.pente) { noter(ev.x, ev.t || 0); return null; }
          const s = mx < 0 ? 'gauche' : 'droite';
          if (Math.abs(mx) > SEUILS.ratio * Math.abs(my) && permis[s]) {
            etat = 'glisse'; sens = s; noter(ev.x, ev.t || 0);
            return { action: 'debut', sens };
          }
          etat = 'defile';
          return { action: 'abandon' };
        }
        if (etat === 'glisse') {
          noter(ev.x, ev.t || 0);
          // le doigt revient de l'autre côté : la ligne s'arrête à zéro si ce sens n'a pas de geste
          let d = mx;
          if (d < 0 && !permis.gauche) d = 0;
          if (d > 0 && !permis.droite) d = 0;
          if (d !== 0) sens = d < 0 ? 'gauche' : 'droite';
          dx = resister(d);
          const now = Math.abs(d) >= seuil;
          const franchi = now && !pret;
          pret = now;
          return { action: 'suivre', dx, pret, franchi, sens };
        }
        return null;
      }
      if (type === 'up') {
        const was = etat;
        etat = 'fini';
        if (was === 'glisse') {
          noter(ev.x ?? x0 + dx, ev.t || 0);
          const v = vitesseActuelle();
          const d = (ev.x ?? x0 + dx) - x0;
          const rapide = Math.abs(v) >= SEUILS.vitesse && Math.abs(d) >= SEUILS.vitesseMin && sign(v) === sign(d);
          const s = d < 0 ? 'gauche' : 'droite';
          if (d !== 0 && permis[s] && (Math.abs(d) >= seuil || rapide)) return { action: 'valider', sens: s, vitesse: v };
          return { action: 'retour', vitesse: v };
        }
        if (was === 'long') return { action: 'avaler' };
        if (was === 'attente') return { action: 'tap' };
        return null;
      }
      if (type === 'cancel') {
        const was = etat;
        etat = 'fini';
        if (was === 'glisse') return { action: 'retour', vitesse: 0 };
        if (was === 'long') return { action: 'avaler' };
        return { action: 'abandon' };
      }
      return null;
    },
  };
}

/**
 * Tirer pour actualiser : course affichée (élastique, tirerMax au plus) pour un doigt descendu de dy px, et seuil atteint.
 * { y, pret, part } (part : 0 → 1 jusqu'au seuil, pour dessiner l'indicateur).
 */
export function tirage(dy, { seuil = SEUILS.tirer, max = SEUILS.tirerMax } = {}) {
  const d = Math.max(0, Number(dy) || 0);
  const y = max * (1 - Math.exp(-d / (max * 1.2)));
  return { y: Math.round(y * 10) / 10, pret: y >= seuil, part: Math.min(1, y / seuil) };
}

/**
 * Onglet voisin après un glisser horizontal : le doigt part vers la gauche → l'onglet suivant ; vers la droite → le
 * précédent. n : nombre d'onglets, i : rang de l'onglet courant. Rend le rang visé, ou null (bord, ou pas d'onglet courant).
 */
export function ongletVoisin(n, i, sens) {
  if (!(n > 1) || !(i >= 0) || i >= n) return null;
  const j = sens === 'gauche' ? i + 1 : sens === 'droite' ? i - 1 : i;
  return j >= 0 && j < n && j !== i ? j : null;
}
/** Seuil (px) d'un glisser entre onglets selon la largeur de l'écran. */
export const seuilOnglets = (largeur) => Math.max(SEUILS.onglets, Math.round((Number(largeur) || 0) * 0.25));
/** Le geste commence-t-il au bord de l'écran (réservé au système : retour arrière) ? */
export const auBord = (x, largeur) => x < SEUILS.bord || x > (Number(largeur) || 0) - SEUILS.bord;

/**
 * Entrées d'un menu contextuel, dans l'ordre : sans libellé vide, sans doublon de libellé (la première gagne), bornées
 * (SEUILS.menuMax ; les entrées « toujours » — ouvrir à côté, annuler — gardent leur place à la fin).
 * Une entrée : { label, icon?, danger?, toujours?, groupe?, ... } (le reste est porté tel quel).
 */
export function itemsMenu(liste, max = SEUILS.menuMax) {
  const seen = new Set();
  const out = [];
  for (const it of liste || []) {
    const label = String(it?.label || '').replace(/\s+/g, ' ').trim();
    if (!label) continue;
    const k = label.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ ...it, label });
  }
  const fixes = out.filter((x) => x.toujours);
  const autres = out.filter((x) => !x.toujours).slice(0, Math.max(0, max - fixes.length));
  return [...autres, ...fixes];
}

/** Attributs d'une ligne glissable (pour les vues) : g = vers la gauche, d = vers la droite ; chaque côté :
 *  { a (action de la vue, comme data-a), lib (libellé), ic (icône de core/icons.js), ton ('bad'|'ok'|'brand') }.
 *  esc : fonction d'échappement de la vue. Un bouton [data-a="<a>"] de la ligne, s'il existe, est cliqué (ses données et
 *  son état désactivé comptent) ; sinon l'action reçoit la ligne elle-même. */
export function glisseAttrs(esc, { g = null, d = null } = {}) {
  const side = (k, s) => (s && s.a ? ` data-glisse-${k}="${esc(s.a)}"${s.lib ? ` data-glisse-${k}-lib="${esc(s.lib)}"` : ''}${s.ic ? ` data-glisse-${k}-ic="${esc(s.ic)}"` : ''}${s.ton ? ` data-glisse-${k}-ton="${esc(s.ton)}"` : ''}` : '');
  return side('g', g) + side('d', d);
}
