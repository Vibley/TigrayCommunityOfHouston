import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {base32,seal,open,totp} from './local-security.mjs';

test('time-based authenticator matches RFC 6238 SHA-1 vectors truncated to six digits',()=>{
  const secret=Buffer.from('12345678901234567890');
  assert.equal(base32(secret),'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  for (const [time,code] of [[59,'287082'],[1111111109,'081804'],[1234567890,'005924']])
    assert.equal(totp(secret,Math.floor(time/30)),code);
});
test('backup and MFA ciphertext require the right key, context and authentication tag',()=>{
  const key=randomBytes(32);
  const data=randomBytes(1024*1024);
  const encrypted=seal(data,key,'test');
  assert.deepEqual(open(encrypted,key,'test'),data);
  assert.throws(()=>open(encrypted,randomBytes(32),'test'));
  assert.throws(()=>open(encrypted,key,'other'));
  encrypted[35]^=1;
  assert.throws(()=>open(encrypted,key,'test'));
});
