-- Corrections de l'audit de sécurité : instantané des lecteurs (révisions, commentaires), auteur d'un masquage
ALTER TABLE entry_revisions ADD COLUMN acl TEXT;
ALTER TABLE comments ADD COLUMN vis TEXT;
ALTER TABLE comments ADD COLUMN acl TEXT;
ALTER TABLE entries ADD COLUMN deleted_by TEXT;
