import {setTimeout as sleep} from 'node:timers/promises';
import {withSource,synchronize,payload} from './defter-service.mjs';

export async function deliver(db,org,row){
  const item=payload(row);
  const result=await db.query(`SELECT public.receive_htc_directory($1::jsonb) results
    WHERE $2::uuid=(SELECT id FROM organization_foundation.organizations WHERE slug='htc')`,[JSON.stringify([item]),org]);
  if(result.rows[0]?.results[0]?.status!=='ok')throw Error('Delivery rejected');
}

if(import.meta.main){
  const watch=process.argv.includes('--watch');
  do {
    try {
      const result=await withSource(null,db=>synchronize(db,watch?'automatic':'manual'));
      if(!watch||result.sent||result.failed) console.log(result);
      if(!watch&&result.failed)process.exitCode=1;
    }catch(error){
      console.error('Local sync stopped',error.code||error.message);
      if(!watch)process.exitCode=1;
    }
    if(watch)await sleep(15000);
  }while(watch);
}
