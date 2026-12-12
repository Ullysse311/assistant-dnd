/* Icônes (24×24, trait) et emblèmes de thème (48×48). Les tracés d'icônes viennent de Tobin HQ ;
   les emblèmes reprennent la planche Claude Design (composant « Emblèmes »), plus le blason de la guilde. */

export const P = {
  // cadeau : dessin repris des collections, qui le remplaçaient au chargement (chargées à la demande depuis la 2.7)
  gift: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-1.5-3-5-3.5-5-1.2C7 7 9.5 7 12 7zM12 7c1.5-3 5-3.5 5-1.2C17 7 14.5 7 12 7z',
  heart: 'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z',
  shield: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z',
  bag: 'M6 8h12v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2zM9 8V6a3 3 0 0 1 6 0v2M9 13h6',
  book: 'M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3M9 7h6',
  scroll: 'M8 4h10a2 2 0 0 1 2 2v11H8zM8 4a2 2 0 0 0-2 2v12a2 2 0 0 0 4 0v-1h10v1a2 2 0 0 1-2 2H8M11 8h6M11 12h6',
  dice: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8.5 8.5h.01M15.5 15.5h.01M15.5 8.5h.01M8.5 15.5h.01M12 12h.01',
  chat: 'M4 5h16v11H9l-5 4z',
  spark: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18',
  'chevron-down': 'M6 9l6 6 6-6', 'chevron-right': 'M9 6l6 6-6 6',
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', check: 'M5 12l5 5L20 7', x: 'M6 6l12 12M18 6 6 18',
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3', // 3.0 (UX6) : rétablir
  search: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM20 20l-4.8-4.8',
  sword: 'M20 4l-9.5 9.5M20 4v5M20 4h-5M7 13l4 4M5.5 18.5l3-3M4 20l1.5-1.5',
  map: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 12 0v1M16 3.5a4 4 0 0 1 0 7.5M18 14a6 6 0 0 1 4 6v1',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-4 4-6 8-6s7 2 8 6',
  calendar: 'M4 6h16v15H4zM4 10h16M8 3v4M16 3v4',
  sliders: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.5 2.9 1-6.1L3.2 9.5l6.1-.9z',
  flame: 'M12 3c1 4 5 5.5 5 10.5a5 5 0 0 1-10 0c0-3 1.8-4.2 2.2-6.4 1 1 1.8 2.1 1.8 3.4 0-3 .5-5.3 1-7.5z',
  coin: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  copy: 'M9 9h11v11H9zM5 15V4h11', send: 'M4 12l16-8-6 16-2.5-6.5z',
  more: 'M5 12h.01M12 12h.01M19 12h.01', grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  question: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1 1-1.1 1.8M12 16.5h.01',
  pin: 'M12 21s-6-6-6-11a6 6 0 0 1 12 0c0 5-6 11-6 11zM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  // punaise (aperçu épinglé, views/_peek.js)
  thumbtack: 'M9 4h6M10 4v5l-3 4h10l-3-4V4M12 13v7',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  eyeoff: 'M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3 3.5M6.5 7.6C3.9 9.3 2 12 2 12s4 6 10 6c1.7 0 3.2-.4 4.5-1.1M9.9 9.9a3 3 0 0 0 4.2 4.2',
  right: 'M5 12h14M13 6l6 6-6 6', chev: 'M9 6l6 6-6 6', chevl: 'M15 6l-6 6 6 6', chevd: 'M6 9l6 6 6-6', chevu: 'M6 15l6-6 6 6',
  up: 'M12 19V5M6 11l6-6 6 6', down: 'M12 5v14M6 13l6 6 6-6',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3', unlock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 7.5-2',
  wifioff: 'M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5-2.7M12 20h.01M19 13a10 10 0 0 0-3.5-2.3M2 9.5a15 15 0 0 1 4.6-3M22 9.5A15 15 0 0 0 11 5.1',
  brush: 'M14 4l6 6-8 8H8l-1-3zM7 15c-2 0-3 2-3 5 3 0 5-1 5-3',
  home: 'M4 11l8-7 8 7v9H4zM10 20v-6h4v6',
  note: 'M5 4h14v16H5zM9 8h6M9 12h6M9 16h4',
  feather: 'M20 4C12 4 7 9 6 17l-2 3M6 17h7M9 13h7M12 9h6',
  bolt: 'M13 3 5 13h6l-1 8 8-10h-6z', moon: 'M20 14A8 8 0 0 1 10 4a8 8 0 1 0 10 10z',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  layout: 'M4 4h16v16H4zM4 10h16M10 10v10',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9z',
  type: 'M4 7V5h16v2M12 5v14M9 19h6',
  volume: 'M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11',
  mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3M9 21h6', // 3.2 (JO9) : note vocale
  castle: 'M4 21V9l2-1V5h3v2h2V5h2v2h2V5h3v3l2 1v12zM10 21v-4a2 2 0 0 1 4 0v4',
  key: 'M14 4a6 6 0 1 1-4.5 10L4 19.5V22H1v-3l7-7A6 6 0 0 1 14 4zM16 8h.01',
  refresh: 'M20 11a8 8 0 0 0-14.6-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.6 4.5L20 16M20 20v-4h-4',
  quest: 'M5 3h10l4 4v14H5zM15 3v4h4M9 12l2 2 4-4',
  hourglass: 'M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9',
  hammer: 'M10 5l3-3 9 9-3 3zM14.5 9.5L4 20', // 2.4 (J1) : intermèdes
  // 2.0 : les cinq espaces (dessins originaux, trait de 2 px), le menu de l'en-tête et l'ambiance de nuit
  spCandle: 'M12 2.8c1.7 1.9 2.5 3.3 2.5 4.6a2.5 2.5 0 0 1-5 0c0-1.3.8-2.7 2.5-4.6zM12 10v1.5M9 11.5h6V21H9zM6 21h12',
  spQuill: 'M12 2.8c3.9 0 6.6 4.1 6.6 9.2S15.9 21.2 12 21.2 5.4 17.1 5.4 12 8.1 2.8 12 2.8zM12 7.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8zM8.4 17.4c.8-1.9 2-2.8 3.6-2.8s2.8.9 3.6 2.8',
  spBook: 'M3 5.6c3-1.1 6-.9 9 1 3-1.9 6-2.1 9-1V19c-3-1.1-6-.9-9 1-3-1.9-6-2.1-9-1zM12 6.6V20',
  spCompass: 'M12 2.6l8.2 4.7v9.4L12 21.4l-8.2-4.7V7.3zM12 6.8l2 5.2-2 5.2-2-5.2z',
  // écran du MJ vu de face (trois volets) et l'œil du MJ qui regarde par-dessus : distinct de la carte pliée (QA MJ-17)
  spScreen: 'M2.5 12h19v8.5h-19zM8.8 12v8.5M15.2 12v8.5M4.5 7.2C7 3.6 17 3.6 19.5 7.2 17 10.8 7 10.8 4.5 7.2zM12 5.6a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2z',
  spMore: 'M6 12h.01M12 12h.01M18 12h.01M4 5h16M4 19h16',
  menu: 'M4 7h16M4 12h16M4 17h16',
  night: 'M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10zM16 3.5v2M15 4.5h2M20 8v1.6M19.2 8.8h1.6',
  tour: 'M4 5h11l5 5v9H4zM15 5v5h5M8 13h8M8 16.5h5',
  hudSlot: 'M12 3.5l6.5 8.5-6.5 8.5L5.5 12zM12 8.5l2.7 3.5-2.7 3.5L9.3 12z',
  hudConc: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM12 12h.01',
  // les 15 états du SRD (forme distincte, toujours avec le mot à côté)
  condBlinded: 'M3 12c2.7-3.8 5.7-5.7 9-5.7s6.3 1.9 9 5.7M3 12c2.7 3.8 5.7 5.7 9 5.7M4 4l16 16',
  condCharmed: 'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10zM19.5 2.5v3M18 4h3',
  condDeafened: 'M7.5 9a4.5 4.5 0 1 1 9 0c0 3.2-3.2 3.8-3.2 6.8a2.6 2.6 0 0 1-5.2 0M4 4l16 16',
  condExhaustion: 'M3 8h15v8H3zM21 10.5v3M6 11v2',
  condFrightened: 'M12 3.5a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM9 9.5v1.2M15 9.5v1.2M8 15.5l2-1.5 2 1.5 2-1.5 2 1.5',
  condGrappled: 'M7 11V6.5a1.5 1.5 0 0 1 3 0V10M10 10V5a1.5 1.5 0 0 1 3 0v5M13 10V6a1.5 1.5 0 0 1 3 0v5M16 11V8.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-1a6 6 0 0 1-5-3l-2-4a1.5 1.5 0 0 1 2.5-1.5L7 14',
  condIncapacitated: 'M8.5 3h7L21 8.5v7L15.5 21h-7L3 15.5v-7zM8.5 12h7',
  condInvisible: 'M12 4h.01M9.3 5.6h.01M14.7 5.6h.01M9.3 8.6h.01M14.7 8.6h.01M12 10.2h.01M6.5 20h.01M8.6 16.6h.01M12 15h.01M15.4 16.6h.01M17.5 20h.01',
  condParalyzed: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM13 6.5l-4 6h4l-2 5',
  condPetrified: 'M4 18.5l3-8 5-4.5 5 3 3 9.5zM7 10.5l5 2 5-3.5M12 12.5v6',
  condPoisoned: 'M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11zM10 14h.01M14 14h.01M10 17.5h4',
  condProne: 'M3 18.5h18M6.5 13.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM9.5 15h10l-3-3.5h-5',
  condRestrained: 'M9.5 14.5l5-5M8 11l-2 2a3.5 3.5 0 0 0 5 5l2-2M16 13l2-2a3.5 3.5 0 0 0-5-5l-2 2',
  condStunned: 'M12 13a1.6 1.6 0 1 0 1.6 1.6 3.4 3.4 0 1 0-3.4-3.4 5.3 5.3 0 1 0 5.3 5.3M5 4.5l.8 1.8 1.8.8-1.8.8L5 9.7l-.8-1.8-1.8-.8 1.8-.8zM19 3l.6 1.4 1.4.6-1.4.6L19 7l-.6-1.4-1.4-.6 1.4-.6z',
  condUnconscious: 'M4 7h5l-5 6h5M12 11h4l-4 5h4M18 4h3l-3 3.6h3',
  // 2.7 (A6 + A7) : courriels, message à tous
  mail: 'M3.5 6h17v12h-17zM3.5 6.5l8.5 6.5 8.5-6.5',
  megaphone: 'M3.5 10v4h3l8 4.5v-13l-8 4.5zM18 9a3.5 3.5 0 0 1 0 6M6.5 14l1.5 5.5h2.5L9.5 14',
};
/** Icône d'un état du SRD (id du moteur : blinded, charmed… ; « exhaustion » compris), sinon une icône neutre. */
export const conditionIcon = (id) => {
  const k = 'cond' + String(id || '').charAt(0).toUpperCase() + String(id || '').slice(1).toLowerCase();
  return P[k] ? k : 'flame';
};

/** Icône SVG (décorative, aria-hidden). */
export const icon = (n, cls = '') => `<svg class="ic${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${P[n] || P.more}"/></svg>`;
/** 4.0 premium (premium-socle) : icône d'outil Lucide (licence ISC, trait de 1,75), tirée du sprite web/icons/lucide.svg
 *  (scripts/icones.mjs, liste LUCIDE) ; teintée par currentColor. Les écrans passent aux icônes Lucide avec les chantiers
 *  « composants » et « coquille ». */
export const lucide = (n, cls = '') => `<svg class="ic ic-l${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="/icons/lucide.svg#i-${n}"/></svg>`;

/* Emblèmes (48×48, trait) : couleur héritée (currentColor). */
const E = {
  blason: '<path d="M24 4l16 6v12c0 10-7 17-16 22C15 39 8 32 8 22V10z"/><path d="M16 17c3-1.5 5.5-1.5 8 .5v13c-2.5-2-5-2-8-.5zM32 17c-3-1.5-5.5-1.5-8 .5v13c2.5-2 5-2 8-.5z"/><path d="M24 7.5l1 2.2 2.3.3-1.7 1.6.4 2.3-2-1.1-2 1.1.4-2.3-1.7-1.6 2.3-.3z"/>',
  livre: '<path d="M6 12c6-3 12-3 18 1v26c-6-4-12-4-18-1z"/><path d="M42 12c-6-3-12-3-18 1v26c6-4 12-4 18-1z"/><path d="M31 13v11l3-2 3 2V12"/><path d="M10 19h9M10 25h9M10 31h7"/>',
  boussole: '<circle cx="24" cy="24" r="17"/><path d="M24 5l4 15-4 4-4-4z"/><path d="M24 43l-4-15 4-4 4 4z"/><path d="M5 24l15-4 4 4-4 4z"/><path d="M43 24l-15 4-4-4 4-4z"/><path d="M12 12l6 6M36 36l-6-6M36 12l-6 6M12 36l6-6"/>',
  enclume: '<path d="M5 20h25c2 5 6 7 12 7v4H31c-1 2-2 4-2 6h3v4H14v-4h3c0-3-2-6-6-8-4-2-6-5-6-9z"/><path d="M35 6l2 5M42 9l-4 3M44 16h-5"/>',
  lune: '<path d="M29 7a17 17 0 1 0 12 27A14 14 0 0 1 29 7z"/><path d="M38 6l1.4 3.6L43 11l-3.6 1.4L38 16l-1.4-3.6L33 11l3.6-1.4z"/><path d="M12 8l.9 2.1 2.1.9-2.1.9L12 14l-.9-2.1L9 11l2.1-.9z"/>',
  chope: '<path d="M9 15h21v23a4 4 0 0 1-4 4H13a4 4 0 0 1-4-4z"/><path d="M30 19h4a5 5 0 0 1 5 5v5a5 5 0 0 1-5 5h-4"/><path d="M9 15c0-4 3-6 6-5 1-3 6-4 8-1 3-1 7 1 7 6"/><path d="M16 21v15M23 21v15"/>',
  botte: '<path d="M30 5H18v21c0 3-2 5-5 6l-5 2c-3 1-4 3-4 6v2h30c2 0 4-2 4-4V8c0-2-2-3-4-3z"/><path d="M18 13h12M18 19h12"/><path d="M4 42h30"/><path d="M24 30l2 2M28 27l2 2"/>',
  coffre: '<path d="M6 21c0-8 8-13 18-13s18 5 18 13v19H6z"/><path d="M6 25h36"/><path d="M9 25l3 5 3-5 3 5 3-5 3 5 3-5 3 5 3-5 3 5 3-5"/><circle cx="17" cy="16" r="2"/><circle cx="31" cy="16" r="2"/><path d="M20 36h8"/>',
  crochets: '<path d="M6 42l20-20"/><path d="M26 22l3-1 1 3-3 1"/><path d="M12 44l18-18 3 1"/><path d="M31 5h9v13l3 5c2 4-1 8-5 8h-5c-3 0-4-3-2-5l3-3V5z"/><path d="M31 10h9"/>',
  baguette: '<path d="M7 37L35 9a4 4 0 0 1 6 6L13 43a4 4 0 0 1-6-6z"/><path d="M16 30l3 3M22 24l3 3M28 18l3 3"/><circle cx="12" cy="12" r="6"/><path d="M9 12h6"/>',
  lampe: '<path d="M7 31c4 6 24 6 30 0"/><path d="M7 31c0-6 7-10 16-10s14 4 14 10"/><path d="M37 27c3-1 6-4 6-7"/><path d="M23 21v-4"/><path d="M17 41h12"/><path d="M23 37v4"/><path d="M14 13c3-6 13-7 16-1-4-2-8-1-9 2"/><path d="M8 8c3-2 6-1 7 1"/>',
  totem: '<path d="M3 42l11-17 6 8"/><path d="M45 42L34 24l-6 9"/><path d="M19 9h10v33H19z"/><path d="M15 15h18"/><circle cx="22" cy="21" r="1"/><circle cx="26" cy="21" r="1"/><path d="M21 27h6M19 33h10"/><path d="M3 42h42"/>',
  oeil: '<path d="M4 24c6-9 13-13 20-13s14 4 20 13c-6 9-13 13-20 13S10 33 4 24z"/><circle cx="24" cy="24" r="6"/><path d="M24 22v4"/><path d="M8 8l6 5M40 8l-6 5"/>',
  spirale: '<path d="M24 22c0-3 4-3 4 0 0 5-8 5-8 0 0-8 12-8 12 0 0 11-16 11-16 0 0-14 20-14 20 0"/><path d="M9 41c4-2 6-6 6-10"/><path d="M39 41c-4-2-6-6-6-10"/><path d="M24 45c0-3 1-5 3-7"/>',
  fleur: '<circle cx="20" cy="15" r="6"/><circle cx="29" cy="22" r="6"/><circle cx="26" cy="33" r="6"/><circle cx="14" cy="33" r="6"/><circle cx="11" cy="22" r="6"/><circle cx="20" cy="25" r="3.5"/><path d="M40 4l1.6 4.4L46 10l-4.4 1.6L40 16l-1.6-4.4L34 10l4.4-1.6z"/>',
  // créations originales pour John (feuille dont la nervure est une corne torsadée) et l'antre du MJ (bougie)
  feuille: '<path d="M24 44C14 38 9 29 11 18c1-6 6-11 13-14 7 3 12 8 13 14 2 11-3 20-13 26z"/><path d="M24 41V10"/><path d="M20.5 33.5l7-2.5M20.5 26.5l7-2.5M20.5 19.5l7-2.5"/><path d="M40 4l1.2 3 3 1.2-3 1.2L40 12.4l-1.2-3-3-1.2 3-1.2z"/>',
  // 3.0 : création originale pour Ren (épi de blé coiffé d'une flamme, entre deux cornes)
  epi: '<path d="M24 44V17"/><path d="M24 39c-5 0-8-3-8-7 4 0 8 3 8 7zM24 39c5 0 8-3 8-7-4 0-8 3-8 7z"/><path d="M24 31c-5 0-8-3-8-7 4 0 8 3 8 7zM24 31c5 0 8-3 8-7-4 0-8 3-8 7z"/><path d="M24 23c-4 0-6-3-6-6 3 0 6 2 6 6zM24 23c4 0 6-3 6-6-3 0-6 2-6 6z"/><path d="M24 4c3 3 4.5 5.5 4.5 7.5a4.5 4.5 0 0 1-9 0c0-2 1.5-4.5 4.5-7.5z"/><path d="M11 22c-4 6-3 14 4 20M37 22c4 6 3 14-4 20"/>',
  // 2.0 : sceau de la guilde (livre ouvert, rose des vents, deux plumes croisées), un seul tracé, lisible à 24 px
  sceau: '<circle cx="24" cy="24" r="21"/><path d="M21 28L10.5 13.5M27 28l10.5-14.5"/><path d="M10.5 13.5c1 3.3 3.3 5.4 6.8 6.4M37.5 13.5c-1 3.3-3.3 5.4-6.8 6.4"/><path d="M24 9.5l1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5z"/><path d="M12 29c4.2-1.8 8.2-1.6 12 1 3.8-2.6 7.8-2.8 12-1v6.5c-4.2-1.8-8.2-1.6-12 1-3.8-2.6-7.8-2.8-12-1z"/><path d="M24 30v6.5"/>',
  bougie: '<path d="M24 5c3.5 4 5 6.5 5 9a5 5 0 0 1-10 0c0-2.5 1.5-5 5-9z"/><path d="M24 19v4"/><path d="M17 23h14v17H17z"/><path d="M17 27c2.5 0 2.5 4 5 4s1.5-4 4-4 2 3 5 3"/><path d="M11 40h26l-2 4H13z"/><path d="M12 11l-3-2M36 11l3-2M10 18H7M38 18h3"/>',
};
export const MOTIFS = Object.keys(E);

/** Emblème seul (SVG). */
export const motif = (name, cls = '') => `<svg class="${cls}" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${E[name] || E.blason}</svg>`;
/** Emblème dans sa pastille ronde (fond --emblem-bg, trait --motif-color). */
export const emblem = (name, size = '') => `<span class="emblem${size ? ' ' + size : ''}" aria-hidden="true">${motif(name)}</span>`;
