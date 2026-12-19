import pg from 'pg';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {localKey,migrateLocal} from '../local-security.mjs';

export async function localRuntime(connectionString) {
  const url=new URL(connectionString);
  if (!['localhost','127.0.0.1','[::1]'].includes(url.hostname) || url.search ||
      !['postgres:','postgresql:'].includes(url.protocol))
    throw Error('Local server requires a loopback PostgreSQL URL without overrides.');
  const secret=localKey('runtime').toString('hex');
  const role='tch_local_'+createHash('sha256').update(secret+url.pathname).digest('hex').slice(0,16);
  const setup=new pg.Client({connectionString,connectionTimeoutMillis:3000});
  await setup.connect();
  try {
    await setup.query('BEGIN');
    await setup.query("SELECT pg_advisory_xact_lock(hashtext('tch-local-setup'))");
    await migrateLocal(setup);
    await setup.query(await readFile(new URL('./local-videos.sql',import.meta.url),'utf8'));
    const existing=await setup.query('SELECT 1 FROM pg_roles WHERE rolname=$1',[role]);
    if (!existing.rowCount) {
      await setup.query("SET LOCAL password_encryption='scram-sha-256'");
      await setup.query(`CREATE ROLE ${role} LOGIN PASSWORD '${secret}'`);
    }
    await setup.query(`
      CREATE OR REPLACE FUNCTION public.prune_local_activity() RETURNS bigint
      LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $cleanup$
        WITH expired AS (
          DELETE FROM public.local_activity
          WHERE occurred_at < CURRENT_TIMESTAMP - INTERVAL '360 hours'
          RETURNING 1
        ) SELECT count(*) FROM expired;
      $cleanup$;
      REVOKE ALL ON FUNCTION public.prune_local_activity() FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION public.prune_local_activity() TO ${role};
      GRANT USAGE ON SCHEMA public TO ${role};
      GRANT SELECT, INSERT ON local_activity, contact_messages, local_videos, page_images TO ${role};
      GRANT SELECT, INSERT, UPDATE ON site_pages TO ${role};
      GRANT SELECT, INSERT, UPDATE, DELETE ON administrators, membership_applications, community_posts TO ${role};
    `);
    await setup.query('COMMIT');
  } finally { await setup.end(); }
  url.username=role;
  url.password=secret;
  const pool=new pg.Pool({connectionString:url.href,connectionTimeoutMillis:3000});
  try {
    const {rows}=await pool.query(`SELECT 1 FROM pg_roles WHERE rolname=current_user
      AND NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication)
      AND NOT EXISTS(SELECT FROM pg_auth_members WHERE member=pg_roles.oid)
      AND NOT has_table_privilege('local_activity','UPDATE,DELETE,TRUNCATE')
      AND NOT has_schema_privilege('public','CREATE')`);
    if (!rows.length) throw Error('Unsafe local runtime database privileges.');
    return pool;
  } catch(error) { await pool.end(); throw error; }
}
