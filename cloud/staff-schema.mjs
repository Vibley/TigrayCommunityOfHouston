// Independent of the content import. Never copy local passwords or MFA data.
export const staffSchema=`
CREATE TABLE site_administrators (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  role text NOT NULL CHECK (role IN ('owner','membership','editor')),
  permissions text[],
  active boolean NOT NULL DEFAULT true,
  system_admin boolean NOT NULL DEFAULT false,
  changed_at timestamptz,
  CHECK (NOT system_admin OR (role='owner' AND active AND permissions IS NULL))
);
ALTER TABLE site_administrators ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON site_administrators FROM PUBLIC, anon, authenticated, tch_app;
GRANT SELECT, INSERT (id,email,role,permissions), UPDATE (active,role,permissions,changed_at)
  ON site_administrators TO tch_app;
CREATE POLICY staff_read ON site_administrators FOR SELECT TO tch_app USING (true);
CREATE POLICY staff_create ON site_administrators FOR INSERT TO tch_app WITH CHECK (NOT system_admin);
CREATE POLICY staff_update ON site_administrators FOR UPDATE TO tch_app
  USING (NOT system_admin) WITH CHECK (NOT system_admin);
`;

export async function installStaff(db,ids) {
  await db.query(staffSchema);
  const result=await db.query(`INSERT INTO site_administrators(id,email,role,system_admin)
    SELECT id,lower(email),'owner',true FROM auth.users
    WHERE id=ANY($1::uuid[]) AND email_confirmed_at IS NOT NULL RETURNING id`,[ids]);
  if (!ids.length || result.rowCount!==ids.length) throw Error('Verify the configured system administrators.');
}
