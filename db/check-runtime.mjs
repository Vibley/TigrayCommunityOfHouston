import pg from 'pg';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {localRuntime} from './local-runtime.mjs';
import {seedPages} from '../pages.mjs';

const url=new URL(process.env.DATABASE_URL);
assert(['127.0.0.1','localhost'].includes(url.hostname) && !url.search);
const control=new pg.Client({connectionString:url.href});
const name='security_test_'+randomUUID().replaceAll('-','');
await control.connect();
await control.query('CREATE DATABASE '+name);
url.pathname='/'+name;
let pool,role;
try {
  const db=new pg.Client({connectionString:url.href});
  await db.connect();
  try { await db.query(await readFile(new URL('./schema.sql',import.meta.url),'utf8')); }
  finally { await db.end(); }
  pool=await localRuntime(url.href);
  role=(await pool.query('SELECT current_user')).rows[0].current_user;
  await seedPages(pool);
  await pool.query("INSERT INTO local_activity(action,request_id) VALUES ('test',gen_random_uuid())");
  await pool.query("INSERT INTO administrators(email,password_hash) VALUES ('test@example.org','dummy')");
  for (const sql of ['DELETE FROM local_activity','UPDATE local_activity SET actor=NULL','TRUNCATE local_activity',
    'DELETE FROM contact_messages','CREATE TABLE public.unsafe(id int)'])
    await assert.rejects(pool.query(sql),{code:'42501'});
  assert.equal((await pool.query('SELECT * FROM local_activity')).rowCount,1);
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`INSERT INTO local_activity(occurred_at,action,status,request_id,member_changes)
      SELECT now()-interval '360 hours'+offset_ms*interval '1 millisecond','test',200,gen_random_uuid(),'[]'
      FROM unnest(ARRAY[-1,0,1]) AS offset_ms`);
    const prune=async()=>Number((await client.query('SELECT public.prune_local_activity() AS n')).rows[0].n);
    assert.equal(await prune(),1);
    assert.equal(await prune(),0);
    assert.equal((await client.query('SELECT * FROM local_activity')).rowCount,3);
    assert.equal((await client.query('SELECT * FROM administrators')).rowCount,1);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
  console.log('Restricted runtime and 15-day audit retention checks passed');
} finally {
  await pool?.end();
  await control.query('DROP DATABASE '+name);
  if (/^tch_local_[0-9a-f]{16}$/.test(role)) await control.query('DROP ROLE '+role);
  await control.end();
}
