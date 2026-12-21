import {test} from 'node:test';
import assert from 'node:assert/strict';
import {directoryMember,duesYear} from './membership-dues.mjs';

test('additional marital statuses default to $120 unless staff set an amount',()=>{
  for(const marital_status of ['Divorced','Widowed','Separated','Prefer not to say',null,undefined,'','Not provided']){
    const member={marital_status,status:'Active'};
    assert.equal(directoryMember(member,'2026').balance,120);
    assert.equal(directoryMember({...member,dues_by_year:{2026:35}},'2026').balance,35);
  }
});

test('annual defaults do not accumulate or prorate',()=>{
  const member={status:'Active',joined:'2017-02-01',marital_status:'Single'};
  assert.equal(directoryMember(member,'2026').balance,120);
  assert.equal(directoryMember({...member,joined:'2026-12-01',marital_status:'Married'},'2026').balance,180);
  assert.equal(directoryMember({...member,status:'Inactive'},'2026').balance,null);
  assert.equal(directoryMember({...member,marital_status:null},'2026').balance,120);
});

test('a zero override expires at midnight in Houston',()=>{
  const member={status:'Active',marital_status:'Married',dues_by_year:{2026:0}};
  assert.equal(directoryMember(member,duesYear(new Date('2027-01-01T05:59Z'))).balance,0);
  assert.equal(directoryMember(member,duesYear(new Date('2027-01-01T06:00Z'))).balance,180);
});
