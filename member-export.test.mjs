import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {readSheet} from 'read-excel-file/node';
import {registerAdmin} from './admin.mjs';
import {canAccess,presets} from './admin-access.mjs';

test('only a system administrator can confirm and audit a directory export',async t=>{
  const app=express();
  const records=['One','Two'].map((first_name,i)=>({first_name,id:i+1,status:'Active'}));
  const audit=[];
  let fail=false,admin;
  const pool={async query(sql,args){
    if (sql.includes('FROM membership_applications')) return {rows:records};
    assert.match(sql,/INSERT INTO local_activity/);
    if (fail) throw Error('Unavailable');
    audit.push(args);
  }};
  registerAdmin(app,pool,{admin(req,res,next){req.admin=admin;next()}});
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await new Promise(resolve=>server.once('listening',resolve));
  const url='http://127.0.0.1:'+server.address().port+'/admin/members.xlsx';
  const all={scope:'all',confirmed:true,count:2};
  const send=body=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await send(all)).status,401);
  for(const role of ['membership','editor','owner']){
    admin={role,system_admin:false};
    assert.equal((await send(all)).status,403);
  }
  assert.equal(canAccess(presets.membership,'/members.xlsx','GET'),false);
  admin={role:'owner',system_admin:true,email:'admin@example.test'};
  assert.equal((await fetch(url)).ok,false);
  assert.equal((await send({...all,confirmed:false})).status,400);
  assert.equal((await send({...all,count:3})).status,409);
  assert.equal(audit.length,0);
  const filtered=await send({scope:'filtered',ids:['2'],confirmed:true,count:1});
  assert.equal(filtered.status,200);
  const sheet=await readSheet(Buffer.from(await filtered.arrayBuffer()));
  assert.equal(sheet.length,2);
  assert.ok(!sheet[0].includes('Dues year'));
  assert.match(filtered.headers.get('content-disposition'),/TigrayCommunityMembers-\d{4}-\d{2}-\d{2}\.xlsx/);
  assert.equal(sheet[1][sheet[0].indexOf('Current-year dues (USD)')],120);
  assert.equal(sheet[1][0],'Two');
  assert.deepEqual(audit[0].slice(0,2),[admin.email,'POST /members.xlsx/filtered/1']);
  assert.equal((await send(all)).status,200);
  assert.equal(audit[1][1],'POST /members.xlsx/all/2');
  fail=true;
  assert.equal((await send(all)).status,503);
});
