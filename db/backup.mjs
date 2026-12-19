import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile,readdir,unlink,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {vault,localKey,seal,open} from '../local-security.mjs';

const dir=resolve(vault,'backups');
const context='tch-local-postgres-v1';
function postgres(command,args,input) {
  return new Promise((accept,reject)=>{
    const child=spawn('docker',['--host','npipe:////./pipe/docker_engine','compose','exec','-T','postgres',command,'-U','tigray',...args],
      {windowsHide:true,cwd:resolve(import.meta.dirname,'..'),stdio:['pipe','pipe','inherit']});
    const output=[];
    child.stdout.on('data',chunk=>output.push(chunk));
    child.on('error',reject);
    child.on('close',code=>code===0?accept(Buffer.concat(output)):reject(Error(command+' failed')));
    child.stdin.on('error',reject);
    child.stdin.end(input);
  });
}
async function verify(file,key,retain=false) {
  const dump=open(await readFile(file),key,context);
  let restored=false;
  const name=(retain?'tch_recovered_':'tch_check_')+randomUUID().replaceAll('-','');
  await postgres('createdb',[name]);
  try {
    await postgres('pg_restore',['--exit-on-error','--no-owner','--no-acl','-d',name],dump);
    await postgres('psql',['-X','-v','ON_ERROR_STOP=1','-d',name,'-c',
      'SELECT count(*) FROM administrators; SELECT count(*) FROM membership_applications; SELECT count(*) FROM site_pages;']);
    restored=true;
    if(retain) console.log('Recovered into separate database',name);
  } finally {
    if(!retain || !restored) await postgres('dropdb',[name]);
  }
}
async function backup() {
  const url=new URL(process.env.DATABASE_URL);
  if(!['localhost','127.0.0.1'].includes(url.hostname)||url.port!=='55434'||url.pathname!=='/tigray_community')
    throw Error('Expected local Compose database');
  await mkdir(dir,{recursive:true,mode:0o700});
  const files=(await readdir(dir)).filter(f=>/^tch-\d{13}\.enc$/.test(f)).sort();
  const latest=files.at(-1);
  if(['daily','watch'].includes(process.argv[2]) && latest && Date.now()-Number(latest.slice(4,17))<86400000) return;
  const recovering=['verify','restore'].includes(process.argv[2]);
  if(recovering && !latest) throw Error('No local backup');
  const key=localKey('backup',!latest);
  if(recovering) {
    await verify(resolve(dir,latest),key,process.argv[2]==='restore');
    return;
  }
  const dump=await postgres('pg_dump',['-Fc','--exclude-table-data=public.local_activity','-d','tigray_community']);
  if(dump.subarray(0,5).toString()!=='PGDMP') throw Error('Invalid dump');
  const path=resolve(dir,'tch-'+Date.now()+'.enc');
  await writeFile(path+'.pending',seal(dump,key,context),{mode:0o600,flag:'wx'});
  await verify(path+'.pending',key);
  await rename(path+'.pending',path);
  console.log('Encrypted backup restored and verified:',path);
  for(const file of files.slice(0,-1)) {
    if(Number(file.slice(4,17))<Date.now()-30*86400000) await unlink(resolve(dir,file));
  }
}
if(process.argv[2]==='watch') {
  const {setTimeout:wait}=await import('node:timers/promises');
  for (;;) {
    try { await backup(); }
    catch(error) { console.error('Local backup failed',error.message); }
    await wait(3600000);
  }
} else await backup();
