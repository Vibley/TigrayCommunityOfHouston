ALTER TABLE defter_sync.directory ADD COLUMN IF NOT EXISTS problem text;
ALTER TABLE defter_sync.directory ADD COLUMN IF NOT EXISTS attempted_at timestamptz;
CREATE TABLE IF NOT EXISTS defter_sync.runs (
  finished timestamptz NOT NULL DEFAULT clock_timestamp(),
  kind text NOT NULL,
  sent integer NOT NULL,
  failed integer NOT NULL
);
CREATE INDEX IF NOT EXISTS sync_finished ON defter_sync.runs(finished DESC);
DO $$
BEGIN
 IF current_database() <> 'tigray_community' AND to_regrole('tch_app') IS NOT NULL THEN
   GRANT USAGE ON SCHEMA defter_sync TO tch_app;
   GRANT SELECT,UPDATE,INSERT ON defter_sync.directory TO tch_app;
   GRANT SELECT,INSERT,DELETE ON defter_sync.runs TO tch_app;
 END IF;
END $$;
