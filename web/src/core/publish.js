/* Une seule confirmation « Publier au groupe » pour toute l'appli (QA, idée 14) : même texte partout (carnet, fil de la
   soirée, base commune), posée une seule fois par compte. Les drapeaux 1.x (espaceGroupOk, soireeGroupOk, et le
   drapeau local de la base commune) comptent comme « déjà vue ». */
import { t } from './i18n.js';
import { confirm } from './dom.js';
import { userPrefs, setUserPrefs, getMe } from './prefs.js';
import { ls } from './util.js';

/** La personne a-t-elle déjà confirmé une publication au groupe ? */
export function groupPublishSeen() {
  const p = userPrefs();
  return !!(p.groupOk || p.espaceGroupOk || p.soireeGroupOk || ls.get(`gdg.wiki.groupOk.${getMe()?.id || 'anon'}`, false));
}
/** Confirmation avant la toute première publication au groupe. o.title : titre de l'élément publié (facultatif). */
export async function confirmGroupPublish({ title = '' } = {}) {
  if (groupPublishSeen()) return true;
  const ok = await confirm(title ? t('fd.publish.textTitle', { title }) : t('fd.publish.text'), { title: t('fd.publish.title'), ok: t('fd.publish.ok'), careful: true });
  if (ok) setUserPrefs({ groupOk: true });
  return ok;
}
