// 4.0 (finitions-c) : encre des états pleins (--on-solid), variables du portrait généré posées sur le portrait.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { apparencesActives, rolesDe, COUPLES, controler, accentsDe } from '../../shared/apparences.js';
import { mesurer } from '../../shared/couleurs.js';

const DOSSIER = new URL('../../web/src/styles/apparences/', import.meta.url);
const css = (f) => fs.readFileSync(new URL(f, DOSSIER), 'utf8');
const feuilles = fs.readdirSync(DOSSIER).filter((f) => f.endsWith('.css'));
/** Règles d'une feuille : [sélecteur, corps] (commentaires ôtés, @media aplatis). */
const regles = (texte) => {
  const t = texte.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(t))) out.push([m[1].trim(), m[2]]);
  return out;
};

test('--on-solid : l\'encre des états pleins (--bad, --ok, --warn) est choisie pour eux et contrôlée, jour et nuit, dans chaque apparence', () => {
  for (const f of ['--danger', '--succes', '--avert']) assert.ok(COUPLES.some(([t, fond]) => t === '--sur-etat' && fond === f), `couple --sur-etat / ${f} au contrôle`);
  for (const app of apparencesActives()) {
    assert.deepEqual(controler(app.id), [], app.id);
    for (const mode of /** @type {const} */ (['jour', 'nuit'])) {
      for (const ac of accentsDe(app.id)) {
        const r = rolesDe(app.id, mode, ac.id);
        for (const f of ['--danger', '--succes', '--avert']) {
          // premium-socle : seuil du contrat premium (critique.md, WCAG 2 : 4,5:1)
          const x = mesurer(r['--sur-etat'], r[f], 'lecture');
          assert.ok(x.ok, `${app.id} ${mode} ${ac.id} : --sur-etat sur ${f} (${x.wcag}:1, Lc ${x.lc})`);
        }
      }
    }
  }
  // le pont : --on-solid lit --sur-etat, et aucune apparence ne le pose autrement (premium-socle : le pont vit dans la couche
  // de correspondance ; l'assertion « le défaut corrigé existait bien », qui mesurait l'ancienne palette de L'Enseigne, est retirée)
  const n = rolesDe('enseigne', 'nuit');
  assert.equal(n['--on-solid'], n['--sur-etat']);
  assert.match(css('correspondance.css'), /--bad: var\(--danger\);/);
  assert.match(css('correspondance.css'), /--on-solid: var\(--sur-etat\);/);
  for (const f of feuilles) {
    for (const [sel, corps] of regles(css(f))) {
      const m = /--on-solid:\s*([^;]+);/.exec(corps);
      if (m) assert.equal(m[1].trim(), 'var(--sur-etat)', `${f} ${sel} : --on-solid = var(--sur-etat)`);
    }
  }
  // les fonds de l'action portent l'encre de l'action, pas celle des états
  for (const f of ['sorts-cartes.css', 'sac-visuel.css', 'chronique.css']) {
    const t = fs.readFileSync(new URL(`../../web/src/styles/${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(t, /background: var\(--brand\); color: var\(--on-solid/, f);
  }
});

test('portrait généré : ses variables (qui lisent --pt-teinte) se posent sur .pt-genere, jamais sur la page', () => {
  const VAR = /--portrait-(forme|fond|encre|trait|police|graisse|ornement|ornement-couleur|ornement-opacite|emb-couleur)\s*:/;
  let vus = 0;
  for (const f of feuilles) {
    for (const [sel, corps] of regles(css(f))) {
      if (!VAR.test(corps)) continue;
      vus++;
      for (const s of sel.split(/,(?![^(]*\))/)) assert.match(s.trim(), /\.pt-genere$/, `${f} : « ${s.trim()} » pose des variables du portrait hors du portrait`);
    }
  }
  // premium-composants (charte 4.0) : le portrait n'est plus costumé par apparence (plaque de bois, cachet, médaillon…) ;
  // seules restent les valeurs par défaut et la plaque de nuit, communes aux cinq apparences
  // (test adapté : il demandait une règle de portrait par apparence, soit au moins 6)
  assert.ok(vus >= 1, 'valeurs par défaut du portrait');
  // et --pt-teinte n'est posée que sur le portrait
  for (const f of feuilles) for (const [sel, corps] of regles(css(f))) if (/--pt-teinte\s*:/.test(corps)) assert.match(sel, /\.pt-genere/, `${f} ${sel}`);
});
