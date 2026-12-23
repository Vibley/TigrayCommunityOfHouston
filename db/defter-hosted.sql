-- Run after the queue and status migrations in the community database.
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
CREATE TABLE IF NOT EXISTS defter_sync.settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  enabled boolean NOT NULL DEFAULT false
);
INSERT INTO defter_sync.settings DEFAULT VALUES ON CONFLICT DO NOTHING;
GRANT SELECT ON defter_sync.settings TO tch_app;

CREATE OR REPLACE FUNCTION defter_sync.credential(purpose text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT decrypted_secret FROM vault.decrypted_secrets
 WHERE name=CASE purpose WHEN 'sync' THEN 'htc_defter_sync' WHEN 'cron' THEN 'htc_defter_cron' END
 AND EXISTS(SELECT FROM defter_sync.settings WHERE enabled)
$$;
REVOKE ALL ON FUNCTION defter_sync.credential(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION defter_sync.credential(text) TO tch_app;

CREATE OR REPLACE FUNCTION defter_sync.tick() RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE token text;
BEGIN
 token:=defter_sync.credential('cron');
 IF token IS NOT NULL AND EXISTS(SELECT FROM defter_sync.directory WHERE revision>delivered_revision) THEN
  PERFORM net.http_get(url:='https://tigraycommunityhouston.org/internal/defter-sync',
    headers:=jsonb_build_object('Authorization','Bearer '||token),timeout_milliseconds:=30000);
 END IF;
END $$;
REVOKE ALL ON FUNCTION defter_sync.tick() FROM PUBLIC;
SELECT cron.schedule('htc-defter-directory','*/5 * * * *','SELECT defter_sync.tick()');
