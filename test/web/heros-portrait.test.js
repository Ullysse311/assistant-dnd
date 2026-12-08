// 3.1 (lot 5, heros-prestige) : chaque écran qui dessine un portrait par views/_heros-portrait.js demande aussi le vrai
// portrait de VP3 (core/portrait.js, chantier fiche-sac-sorts) par chargerPortrait : sinon il garde les initiales du
// remplaçant minimal une fois les deux chantiers fusionnés (relevé sur la stèle du Panthéon, essai de fusion du 8/12).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const VUES = path.resolve(import.meta.dirname, '../../web/src/views');

test('tout écran qui dessine un portrait du chantier charge le portrait de VP3 (chargerPortrait)', () => {
  const ecrans = fs.readdirSync(VUES).filter((f) => f.endsWith('.js') && f !== '_heros-portrait.js');
  const avec = ecrans.filter((f) => /from '\.\/_heros-portrait\.js'/.test(fs.readFileSync(path.join(VUES, f), 'utf8'))
    && /\b(portraitVitrine|portrait)\(/.test(fs.readFileSync(path.join(VUES, f), 'utf8')));
  assert.ok(avec.length >= 4, `écrans trouvés : ${avec.join(', ')}`);
  for (const f of avec) {
    assert.match(fs.readFileSync(path.join(VUES, f), 'utf8'), /chargerPortrait\(/, `${f} : chargerPortrait manquant`);
  }
});
