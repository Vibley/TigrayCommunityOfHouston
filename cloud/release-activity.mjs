import pg from 'pg';
import assert from 'node:assert/strict';
import {databaseOptions} from './services.mjs';
import {tables,secure,schedule} from './activity-schema.mjs';

const options=databaseOptions(process.env,true);
const ref=new URL(process.env.SUPABASE_URL).hostname.split('.')[0];
assert.equal(new URL(options.connectionString).username,'postgres.'+ref);
const db=new pg.Client(options);
const apply=process.argv[2]==='--apply';
try {
  await db.connect();
  await db.query("BEGIN; SET LOCAL lock_timeout='4s'; SET LOCAL statement_timeout='30s'; SET LOCAL search_path=public,pg_catalog");
  await db.query(tables);
  await db.query(secure);
  const permissions=await db.query(`SELECT
    has_table_privilege('tch_app','local_activity','SELECT') AND
    has_table_privilege('tch_app','local_activity','INSERT') AND
    NOT has_table_privilege('tch_app','local_activity','DELETE,UPDATE,TRUNCATE') AND
    NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')
      AND (has_table_privilege(rolname,'local_activity','SELECT,INSERT,UPDATE,DELETE')
        OR has_table_privilege(rolname,'dashboard_sessions','SELECT,INSERT,UPDATE,DELETE'))) AS safe`);
  assert.equal(permissions.rows[0].safe,true);
  await db.query(schedule);
  const jobs=await db.query("SELECT schedule,active FROM cron.job WHERE jobname='tch-audit-retention'");
  assert.deepEqual(jobs.rows,[{schedule:'17 * * * *',active:true}]);
  await db.query(apply?'COMMIT':'ROLLBACK');
  console.log('Audit schema, privileges and hourly cleanup checked.',apply?'Committed.':'Dry run rolled back.');
} catch(err) {
  await db.query('ROLLBACK').catch(()=>{});
  console.error('Release failed',err.code,err.message.slice(0,160));
  process.exitCode=1;
} finally { await db.end(); }
