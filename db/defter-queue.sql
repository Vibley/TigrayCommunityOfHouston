-- Run inside a transaction. Changes are queued without network calls.
CREATE SCHEMA IF NOT EXISTS defter_sync;
REVOKE ALL ON SCHEMA defter_sync FROM PUBLIC;
-- Keep the latest revision even after delivery. A deletion must survive removal
-- of its source row, so there is deliberately no cascading foreign key.
CREATE TABLE IF NOT EXISTS defter_sync.directory (
  source_id bigint PRIMARY KEY,
  defter_id uuid UNIQUE,
  revision bigint NOT NULL DEFAULT 1,
  delivered_revision bigint NOT NULL DEFAULT 0,
  operation text NOT NULL CHECK (operation IN ('upsert','deactivate')),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (delivered_revision BETWEEN 0 AND revision)
);

CREATE OR REPLACE FUNCTION defter_sync.capture_member() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  was_member boolean := TG_OP <> 'INSERT' AND OLD.status IN ('Active','Inactive');
  is_member boolean := TG_OP <> 'DELETE' AND NEW.status IN ('Active','Inactive');
BEGIN
  IF NOT was_member AND NOT is_member THEN RETURN NULL; END IF;
  IF TG_OP='UPDATE' AND
    ROW(OLD.status,OLD.first_name,OLD.middle_name,OLD.last_name,OLD.cell,OLD.home_phone,
        OLD.email,OLD.street_address,OLD.city,OLD.state,OLD.zip,OLD.member_since,OLD.marital_status,OLD.dues_by_year)
    IS NOT DISTINCT FROM
    ROW(NEW.status,NEW.first_name,NEW.middle_name,NEW.last_name,NEW.cell,NEW.home_phone,
        NEW.email,NEW.street_address,NEW.city,NEW.state,NEW.zip,NEW.member_since,NEW.marital_status,NEW.dues_by_year)
  THEN RETURN NULL; END IF;
  INSERT INTO defter_sync.directory AS d(source_id,operation)
  VALUES (CASE WHEN is_member THEN NEW.id ELSE OLD.id END,
          CASE WHEN is_member THEN 'upsert' ELSE 'deactivate' END)
  ON CONFLICT (source_id) DO UPDATE SET revision=d.revision+1,
    operation=excluded.operation,changed_at=excluded.changed_at;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION defter_sync.capture_member() FROM PUBLIC;
CREATE OR REPLACE TRIGGER defter_queue AFTER INSERT OR UPDATE OR DELETE
ON public.membership_applications FOR EACH ROW EXECUTE FUNCTION defter_sync.capture_member();
