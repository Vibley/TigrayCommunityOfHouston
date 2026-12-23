import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {communityClient,compare} from './defter-local.mjs';

test('matching requires unique agreement and flags household collisions',()=>{
  const a={id:1,full_name:'Test User',phone_number:'7135550123',email:'test@example.org'};
  const b={...a,id:2,full_name:'Other User',email:null};
  const target={...a,full_name:' TEST  user ',phone_number:'+1 713-555-0123'};
  assert.equal(compare([a],[target])[0].status,'suggested');
  assert.equal(compare([a],[b])[0].status,'review');
  assert.equal(compare([a],[target,target])[0].status,'ambiguous');
  assert.equal(compare([a],[])[0].status,'unmatched');
  assert.deepEqual(compare([a,b],[]).map(x=>x.status),['ambiguous','ambiguous']);
});

test('queue coalesces edits and survives removal without storing personal fields',async()=>{
  const db=communityClient();
  await db.connect();
  try {
    await db.query('BEGIN');
    await db.query(await readFile(new URL('./defter-queue.sql',import.meta.url),'utf8'));
    await db.query(`CREATE TEMP TABLE fixture AS SELECT * FROM public.membership_applications WITH NO DATA;
      CREATE TRIGGER capture AFTER INSERT OR UPDATE OR DELETE ON fixture
      FOR EACH ROW EXECUTE FUNCTION defter_sync.capture_member();`);
    const state=async()=> (await db.query('SELECT revision,operation FROM defter_sync.directory WHERE source_id=-77')).rows;
    await db.query("INSERT INTO fixture(id,status) VALUES(-77,'Pending')");
    assert.deepEqual(await state(),[]);
    await db.query("UPDATE fixture SET status='Active'; UPDATE fixture SET note='private'");
    assert.deepEqual(await state(),[{revision:'1',operation:'upsert'}]);
    await db.query("UPDATE fixture SET email='test@example.org'; UPDATE fixture SET status='Inactive'");
    assert.deepEqual(await state(),[{revision:'3',operation:'upsert'}]);
    await db.query("DELETE FROM fixture");
    assert.deepEqual(await state(),[{revision:'4',operation:'deactivate'}]);
  } finally {
    await db.query('ROLLBACK');
    await db.end();
  }
});

import {defterClient,houstonId} from './defter-local.mjs';
import {deliver} from './defter-sync.mjs';
import {payload} from './defter-service.mjs';
test('short domestic numbers are never assigned an international dialing code',()=>{
  assert.equal(payload({status:'Active',phone:'713555019'}).phone_number,null);
  assert.equal(payload({status:'Active',phone:'7135550199'}).phone_number,'+17135550199');
});
import {randomUUID} from 'node:crypto';

test('local delivery retries, edits and soft deletion preserve the same record',async()=>{
  const db=defterClient();
  await db.connect();
  try {
    await db.query('BEGIN');
    const org=await houstonId(db);
    await db.query("SELECT set_config('app.organization_id',$1,true)",[org]);
    const row={defter_id:randomUUID(),revision:'1',status:'Active',full_name:'Local Fixture',address:'',
      phone:'7135550199',dues_by_year:{},operation:'upsert'};
    const state=async()=> (await db.query(
      'SELECT full_name,active,consent,notes FROM public.organization_members WHERE organization_id=$1 AND id=$2',
      [org,row.defter_id])).rows;
    await deliver(db,org,row);
    await deliver(db,org,row);
    assert.equal((await db.query('SELECT member_source FROM public.organization_members WHERE organization_id=$1 AND id=$2',[org,row.defter_id])).rows[0].member_source,'community');
    assert.deepEqual(await state(),[{full_name:'Local Fixture',active:true,consent:false,notes:''}]);
    await db.query("UPDATE public.organization_members SET notes='keep' WHERE organization_id=$1 AND id=$2",[org,row.defter_id]);
    await assert.rejects(deliver(db,org,{...row,defter_id:randomUUID()}),/rejected/);
    await deliver(db,org,{...row,revision:'2',full_name:'Edited Fixture'});
    await deliver(db,org,{...row,revision:'3',operation:'deactivate'});
    await deliver(db,org,row);
    assert.deepEqual(await state(),[{full_name:'Edited Fixture',active:false,consent:false,notes:'keep'}]);
  } finally {
    await db.query('ROLLBACK');
    await db.end();
  }
});
