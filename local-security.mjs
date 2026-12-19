import {createHmac,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';

export const vault=resolve(import.meta.dirname,'.local-security');
export function localKey(name,create=true) {
  mkdirSync(vault,{recursive:true,mode:0o700});
  const path=resolve(vault,name+'.key');
  if (!create) return readFileSync(path);
  try { writeFileSync(path,randomBytes(32),{flag:'wx',mode:0o600}); }
  catch(e) { if(e.code!=='EEXIST') throw e; }
  return readFileSync(path);
}
export function seal(data,key,context) {
  const iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(context));
  const body=Buffer.concat([cipher.update(data),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),body]);
}
export function open(data,key,context) {
  const cipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12));
  cipher.setAAD(Buffer.from(context));
  cipher.setAuthTag(data.subarray(12,28));
  return Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]);
}
export function base32(bytes) {
  const bits=[...bytes].map(b=>b.toString(2).padStart(8,'0')).join('');
  return bits.match(/.{5}/g).map(group=>'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[parseInt(group,2)]).join('');
}
export function totp(secret,step=Math.floor(Date.now()/30000)) {
  const counter=Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest=createHmac('sha1',secret).update(counter).digest();
  return String((digest.readUInt32BE(digest[19]&15)&0x7fffffff)%1000000).padStart(6,'0');
}
export async function migrateLocal(db) {
  await db.query(`CREATE TABLE IF NOT EXISTS local_activity (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    actor text, action text NOT NULL, status integer,
    request_id uuid NOT NULL
  );
  ALTER TABLE local_activity ADD COLUMN IF NOT EXISTS member_changes jsonb;
  CREATE INDEX IF NOT EXISTS local_activity_time ON local_activity(occurred_at)`);
  await db.query(`ALTER TABLE administrators
    ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'owner' CHECK(role IN ('owner','membership','editor')),
    ADD COLUMN IF NOT EXISTS factor bytea,
    ADD COLUMN IF NOT EXISTS last_step bigint NOT NULL DEFAULT -1,
    ADD COLUMN IF NOT EXISTS session_version bigint NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS permissions text[],
    ADD COLUMN IF NOT EXISTS system_admin boolean NOT NULL DEFAULT false
      CHECK (NOT system_admin OR (active AND role='owner'));
    UPDATE administrators SET permissions=array_remove(permissions,'pages') || ARRAY['pages.view','pages.edit']
      WHERE 'pages'=ANY(permissions);
    UPDATE administrators SET system_admin=true, role='owner', active=true
      WHERE email='tigraycommunityhouston@gmail.com' AND NOT system_admin;
    CREATE OR REPLACE RULE protect_system_admin AS ON DELETE TO administrators
      WHERE OLD.system_admin DO INSTEAD NOTHING`);
}
