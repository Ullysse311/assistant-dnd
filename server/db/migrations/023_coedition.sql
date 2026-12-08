-- 3.1 (lot 6, BK8) : wiki écrit à plusieurs en direct. État du document partagé d'une entrée en cours d'édition
-- (structure de fusion sans conflit, shared/coedition.js) : gardé en base pour survivre à un redémarrage du serveur et
-- pour qu'un éditeur revenu en ligne reprenne ses modifications là où il les avait laissées. Le texte de l'entrée reste
-- dans entries.body (Markdown) : services/coedition.js l'y enregistre (tâche durable « coedition.enregistrer »), une
-- révision par séance d'écriture. Un document inactif est oublié par la tâche de nuit (l'entrée, elle, ne change pas).
-- Additive et idempotente.
CREATE TABLE IF NOT EXISTS coedit_docs (
  entry_id TEXT PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  gen TEXT NOT NULL,                   -- génération : un document oublié puis recréé en change (les éditeurs refusionnent)
  state TEXT NOT NULL,                 -- Doc.etat() en JSON : { v, clock, runs }
  version INTEGER NOT NULL,            -- version de l'entrée dont le corps est « base »
  base TEXT NOT NULL DEFAULT '',       -- corps de l'entrée à cette version (fusion d'une écriture venue d'ailleurs)
  dirty INTEGER NOT NULL DEFAULT 0,    -- 1 : texte du document pas encore enregistré dans l'entrée
  dirty_since TEXT,                    -- première modification non enregistrée (enregistrement au plus tard 15 s après)
  seance_at TEXT,                      -- début de la séance d'écriture (une seule révision par séance)
  authors TEXT NOT NULL DEFAULT '[]',  -- auteurs de la séance, du plus récent au plus ancien (identifiants)
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_coedit_docs_campaign ON coedit_docs(campaign_id);
CREATE INDEX IF NOT EXISTS idx_coedit_docs_updated ON coedit_docs(updated_at);
