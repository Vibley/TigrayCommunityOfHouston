import test from 'node:test';
import assert from 'node:assert/strict';
import {readSheet} from 'read-excel-file/node';
import {columns,review} from './member-import.mjs';

const header=columns.map(c=>c[0]);
const member=['Test','','Person','7135550000','test@example.org','','Houston','TX','77001','married'];

test('downloadable template matches the import columns',async()=>{
  const sheet=await readSheet('public/TigrayCommunityMemberTemplate.xlsx');
  assert.deepEqual(sheet,[header.map((title,i)=>[0,2,3,6,7,8].includes(i)?title+' *':title)]);
  assert.equal(review([...sheet,member],[],['Married']).ready.length,1);
  assert.throws(()=>review([['Full Name']],[],[]),/template/);
});
test('review keeps valid rows and skips duplicates and invalid dates',()=>{
  const {ready,issues}=review([header,[...member,'Active','2025-02-29'],member,member],[],['Married']);
  assert.equal(ready.length,1);
  assert.equal(ready[0].member.status,'Active');
  assert.equal(ready[0].member.marital_status,'Married');
  assert.match(issues[0],/Row 2/);
  assert.match(issues[1],/Row 4/);
});
test('directory matches use email or name and normalized cell',()=>{
  for (const existing of [{email:'TEST@example.org'},{first_name:'Test',last_name:'Person',cell:'+1 (713) 555-0000'}])
    assert.equal(review([header,member],[existing],['Married']).ready.length,0);
});

test('current-year dues preserve zero, defaults, and previous templates',()=>{
  const row=[...member,'Active','','note'];
  const check=(value,headers=header)=>review([headers,[...row,value]],[],['Married']);
  assert.equal(check(0).ready[0].member.dues_override,'0');
  assert.equal(check(75.25).ready[0].member.dues_override,'75.25');
  assert.equal(check('').ready[0].member.dues_override,undefined);
  assert.equal(check(undefined,header.slice(0,-1)).ready[0].member.note,'note');
  assert.equal(check(-10).ready.length,0);
});
