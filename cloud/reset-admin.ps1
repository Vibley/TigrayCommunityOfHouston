$ErrorActionPreference = 'Stop'
Push-Location (Split-Path $PSScriptRoot -Parent)
try {
  $program = @'
import {readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
const env=parseEnv(readFileSync('.env.hosted','utf8'));
const id=env.ADMIN_USER_IDS;
if (!/^[a-f0-9-]{36}$/.test(id) || env.SUPABASE_URL!=='https://mmvbhbpnnbrccpirrjlp.supabase.co')
  throw Error('Review the configured administrator and project.');
const url=env.SUPABASE_URL+'/auth/v1/admin/users/'+id;
const headers={apikey:env.SUPABASE_SECRET_KEY,'Content-Type':'application/json'};
async function user(options={}) {
  const response=await fetch(url,{headers,redirect:'error',...options});
  if (!response.ok) throw Error('Supabase returned HTTP '+response.status);
  const account=await response.json();
  if (account.id!==id || !account.email_confirmed_at) throw Error('Unexpected administrator');
  return account;
}
const account=await user();
if (process.argv[1]==='check') console.log(account.email);
else if (process.argv[1]==='reset' && account.email===process.argv[2]) {
  const password=readFileSync(0,'utf8').replace(/\r?\n$/,'');
  if (password.length<15 || password.length>256) throw Error('Choose 15 to 256 characters.');
  await user({method:'PUT',body:JSON.stringify({password})});
  console.log('Password updated. Sign in at https://tigraycommunityhouston.org/admin');
} else throw Error('Account changed. No update attempted.');
'@
  $email = node --use-system-ca --input-type=module -e $program check
  if ($LASTEXITCODE -ne 0 -or !$email) { throw 'Administrator check failed.' }
  if ($args -contains '-CheckOnly') { Write-Host 'Administrator verified.'; return }
  Write-Host "This will change the website password for $email. Press Ctrl+C to cancel."
  $first = Read-Host 'New password (15 to 256 characters)' -AsSecureString
  $second = Read-Host 'Repeat new password' -AsSecureString
  $password = [Net.NetworkCredential]::new('', $first).Password
  if ($password -cne [Net.NetworkCredential]::new('', $second).Password) { throw 'Passwords differ. No change made.' }
  $OutputEncoding = [Text.UTF8Encoding]::new($false)
  $password | node --use-system-ca --input-type=module -e $program reset $email
  if ($LASTEXITCODE -ne 0) { throw 'Password update could not be confirmed.' }
} finally {
  $password = $null
  Pop-Location
}
