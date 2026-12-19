// Additive migration for the existing hosted project. No local records are copied.
export const tables=`
CREATE TABLE local_activity (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor text, action text NOT NULL, status integer,
  request_id uuid NOT NULL, member_changes jsonb
);
CREATE INDEX local_activity_time ON local_activity(occurred_at);
CREATE TABLE dashboard_sessions (
  digest text PRIMARY KEY,
  staff_id uuid NOT NULL REFERENCES site_administrators(id) ON DELETE CASCADE,
  idle_until timestamptz NOT NULL DEFAULT now()+interval '15 minutes',
  expires_at timestamptz NOT NULL DEFAULT now()+interval '1 hour'
);
CREATE INDEX dashboard_sessions_staff ON dashboard_sessions(staff_id);
`;
export const secure=`
ALTER TABLE local_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE dashboard_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON local_activity,dashboard_sessions FROM PUBLIC,anon,authenticated,service_role,tch_app;
REVOKE ALL ON SEQUENCE local_activity_id_seq FROM PUBLIC,anon,authenticated,service_role,tch_app;
GRANT SELECT,INSERT ON local_activity TO tch_app;
GRANT SELECT,INSERT,UPDATE(idle_until),DELETE ON dashboard_sessions TO tch_app;
CREATE POLICY audit_read ON local_activity FOR SELECT TO tch_app USING (occurred_at>=now()-interval '360 hours');
CREATE POLICY audit_write ON local_activity FOR INSERT TO tch_app WITH CHECK (true);
CREATE POLICY dashboard_access ON dashboard_sessions TO tch_app USING (true) WITH CHECK (true);
`;
export const schedule=`
CREATE EXTENSION IF NOT EXISTS pg_cron;
SELECT cron.schedule('tch-audit-retention','17 * * * *', $job$
  DELETE FROM public.local_activity WHERE occurred_at < now()-interval '360 hours';
  DELETE FROM public.dashboard_sessions WHERE least(idle_until,expires_at)<=now();
$job$);
`;
