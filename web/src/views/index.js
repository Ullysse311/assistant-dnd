// Généré par scripts/build.mjs : ne pas modifier à la main.
// Chaque fichier de src/views/ (ou dossier avec index.js) exporte par défaut sa définition.
// 38 vue(s) chargée(s) à la demande (export const lazy = { … } : voir scripts/paquets.mjs).
const m0 = { ...{ id: 'aide', scope: 'campaign', title: 'nav.aide', icon: 'question', nav: true, order: 95 }, load: () => import('./aide.js') };
const m1 = { ...{ id: 'ambiance', title: 'amb.title', navTitle: 'amb.nav', icon: 'volume', nav: true, order: 61, roles: ['gm'], space: 'mj', spaceAfter: 'ecran-mj' }, load: () => import('./ambiance.js') };
const m2 = { ...{ id: 'armoiries', title: 'nav.armoiries', icon: 'mjArms', nav: true, order: 76 }, load: () => import('./armoiries.js') };
const m3 = { ...{ id: 'atelier', scope: 'any', title: 'atelier.title', icon: 'brush', nav: false }, load: () => import('./atelier.js') };
const m4 = { ...{ id: 'bilan', scope: 'campaign', title: 'nav.bilan', icon: 'rcLaurel', nav: true, order: 43, space: 'compagnie', spaceAfter: 'citations' }, load: () => import('./bilan.js') };
const m5 = { ...{ id: 'boite', title: 'nav.boite', icon: 'mjInbox', nav: true, order: 30, roles: ['gm', 'player'] }, load: () => import('./boite.js') };
const m6 = { ...{ id: 'butin', title: 'nav.butin', icon: 'coin', nav: true, order: 26 }, load: () => import('./butin.js') };
const m7 = { ...{ id: 'carnet', scope: 'campaign', title: 'espace.nav.carnet', navTitle: 'espace.nav.carnet', icon: 'feather', nav: true, order: 12, roles: ['gm', 'player'] }, load: () => import('./carnet.js') };
const m8 = { ...{ id: 'carte', title: 'nav.carte', icon: 'map', nav: true, order: 34 }, load: () => import('./carte.js') };
const m9 = { ...{ id: 'chronique', scope: 'campaign', title: 'chr.title', icon: 'hourglass', nav: false }, load: () => import('./chronique.js') };
const m10 = { ...{ id: 'collections', scope: 'campaign', title: 'espace.nav.collections', navTitle: 'espace.nav.collections', icon: 'boot', nav: false, order: 14, roles: ['gm', 'player'] }, load: () => import('./collections.js') };
const m11 = { ...{ id: 'combat', scope: 'campaign', title: 'nav.combat', icon: 'sword', nav: true, order: 12 }, load: () => import('./combat.js') };
const m12 = { ...{ id: 'compagnie', title: 'fd.space.compagnie', icon: 'spBook', nav: false, hub: true, space: 'compagnie' }, load: () => import('./compagnie.js') };
const m13 = { ...{ id: 'corbeille', scope: 'campaign', title: 'trash.title', icon: 'trash', nav: false, roles: ['gm', 'player'] }, load: () => import('./corbeille.js') };
import m14 from './courriel.js';
const m15 = { ...{ id: 'debutant', scope: 'campaign', title: 'hp.db.title', icon: 'question', nav: false, roles: ['gm', 'player'] }, load: () => import('./debutant.js') };
import m16 from './desinscription.js';
const m17 = { ...{ id: 'documents', title: 'nav.documents', icon: 'mjLetter', nav: true, order: 35 }, load: () => import('./documents.js') };
const m18 = { ...{ id: 'e', title: 'nav.wiki', icon: 'book', nav: false }, load: () => import('./e.js') };
const m19 = { ...{ id: 'ecran-mj', title: 'nav.ecran-mj', icon: 'mjScreen', nav: true, order: 8, roles: ['gm'] }, load: () => import('./ecran-mj.js') };
const m20 = { ...{ id: 'generateurs', title: 'nav.generateurs', icon: 'mjWand', nav: true, order: 64, roles: ['gm'] }, load: () => import('./generateurs.js') };
const m21 = { ...{ id: 'heros', scope: 'campaign', title: 'hp.card.title', icon: 'star', nav: false }, load: () => import('./heros.js') };
const m22 = { ...{ id: 'imprimer', scope: 'campaign', title: 'pr.title', icon: 'printer', nav: false, roles: ['gm', 'player'] }, load: () => import('./imprimer.js') };
const m23 = { ...{ id: 'intermedes', scope: 'campaign', title: 'dt.title', navTitle: 'dt.nav', icon: 'hammer', nav: true, order: 33, roles: ['gm', 'player'], space: 'marches', spaceAfter: 'expeditions' }, load: () => import('./intermedes.js') };
import m24 from './invite.js';
const m25 = { ...{ id: 'livre', scope: 'campaign', title: 'nav.livre', icon: 'printer', nav: false }, load: () => import('./livre.js') };
import m26 from './login.js';
const m27 = { ...{ id: 'mj', title: 'fd.space.mj', icon: 'spScreen', nav: false, hub: true, space: 'mj', roles: ['gm'] }, load: () => import('./mj.js') };
const m28 = { ...{ id: 'moi', scope: 'campaign', title: 'espace.nav.moi', navTitle: 'espace.nav.moi', icon: 'user', nav: true, order: 10, roles: ['gm', 'player'] }, load: () => import('./moi.js') };
import m29 from './oubli.js';
const m30 = { ...{ id: 'pantheon', title: 'nav.pantheon', icon: 'mjTomb', nav: true, order: 72 }, load: () => import('./pantheon.js') };
const m31 = { ...{ id: 'preparation', title: 'nav.preparation', icon: 'scroll', nav: true, order: 60, roles: ['gm'] }, load: () => import('./preparation.js') };
const m32 = { ...{ id: 'quetes', title: 'nav.quetes', icon: 'quest', nav: true, order: 22 }, load: () => import('./quetes.js') };
const m33 = { ...{ id: 'relations', title: 'nav.relations', icon: 'wkGraph', nav: true, order: 44 }, load: () => import('./relations.js') };
const m34 = { ...{ id: 'rencontres', title: 'nav.rencontres', icon: 'mjSwords', nav: true, order: 62, roles: ['gm'] }, load: () => import('./rencontres.js') };
import m35 from './reset.js';
const m36 = { ...{ id: 'scenes', scope: 'campaign', title: 'nav.scenes', icon: 'mjChecklist', nav: true, order: 61, roles: ['gm'], space: 'mj', spaceAfter: 'preparation' }, load: () => import('./scenes.js') };
const m37 = { ...{ id: 'settings', scope: 'any', title: 'nav.settings', icon: 'gear', nav: true, order: 90, pinned: true }, load: () => import('./settings.js') };
const m38 = { ...{ id: 'sorts', scope: 'campaign', title: 'g2.nav.sorts', navTitle: 'g2.nav.sorts', icon: 'wand', nav: true, order: 12, roles: ['gm', 'player'], space: 'perso', spaceAfter: 'fiche' }, load: () => import('./sorts.js') };
const m39 = { ...{ id: 'suivants', scope: 'campaign', title: 'fl.title', navTitle: 'fl.nav', icon: 'users', nav: true, order: 28, space: 'compagnie', spaceAfter: 'butin' }, load: () => import('./suivants.js') };
const m40 = { ...{ id: 'tableau', scope: 'campaign', title: 'hp.tb.title', icon: 'dice', nav: false, roles: ['gm', 'player'] }, load: () => import('./tableau.js') };
const m41 = { ...{ id: 'tv', scope: 'global', auth: false, layout: 'bare', title: 'soir.tv.title' }, load: () => import('./tv.js') };
const m42 = { ...{ id: 'vitrine', scope: 'campaign', title: 'hp.vit.title', icon: 'star', nav: false }, load: () => import('./vitrine.js') };
const m43 = { ...{ id: 'wiki', title: 'nav.wiki', icon: 'wkBase', nav: true, order: 20 }, load: () => import('./wiki.js') };

export default [m0, m1, m2, m3, m4, m5, m6, m7, m8, m9, m10, m11, m12, m13, m14, m15, m16, m17, m18, m19, m20, m21, m22, m23, m24, m25, m26, m27, m28, m29, m30, m31, m32, m33, m34, m35, m36, m37, m38, m39, m40, m41, m42, m43];
