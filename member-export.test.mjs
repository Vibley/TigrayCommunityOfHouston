import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {registerAdmin} from './admin.mjs';

test('the directory workbook endpoint is unavailable even to system administrators',async t=>{
  const app=express();
  registerAdmin(app,{}, {admin(req,res,next){
    req.admin={role:'owner',system_admin:true};
    next();
  }});
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await new Promise(resolve=>server.once('listening',resolve));
  const url='http://127.0.0.1:'+server.address().port+'/admin/members.xlsx';
  const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({scope:'all',confirmed:true,count:2})});
  assert.equal(response.status,404);
});
