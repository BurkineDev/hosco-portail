-- Stockage des fichiers en base (pilote « database ») : utile en démonstration lorsque le disque est éphémère.
-- Les contenus sont chiffrés par l'application (AES-256-GCM) avant insertion.
CREATE TABLE file_blobs (
  key         text PRIMARY KEY,
  data        bytea NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
