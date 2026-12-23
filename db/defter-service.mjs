import {communityClient,defterClient} from './defter-local.mjs';

export async function withSource(pool,fn){
  const db=pool?await pool.connect():communityClient();
  try {
    if(!pool) await db.connect();
    return await fn(db);
  } finally { if(pool) db.release(); else await db.end(); }
}

export async function summary(db){
  const {rows:[counts]}=await db.query(`
    SELECT count(*) FILTER(WHERE revision=delivered_revision AND operation='upsert')::int synced,
      count(*) FILTER(WHERE revision>delivered_revision AND problem IS NULL)::int pending,
      count(*) FILTER(WHERE revision>delivered_revision AND problem IS NOT NULL)::int failed
    FROM defter_sync.directory`);
  const {rows:history}=await db.query('SELECT * FROM defter_sync.runs ORDER BY finished DESC LIMIT 10');
  const contact=`concat_ws(' ',m.first_name,nullif(m.middle_name,''),m.last_name) AS full_name,
    coalesce(nullif(m.cell,''),m.home_phone) AS phone,m.email`;
  const {rows:issues}=await db.query(`SELECT source_id,problem,${contact} FROM defter_sync.directory d
    LEFT JOIN public.membership_applications m ON m.id=d.source_id AND m.status IN ('Active','Inactive')
    WHERE revision>delivered_revision AND problem IS NOT NULL ORDER BY source_id LIMIT 20`);
  const {rows:shortPhones}=await db.query(`SELECT id,${contact} FROM public.membership_applications m
    WHERE status IN ('Active','Inactive') AND trim(coalesce(nullif(cell,''),home_phone)) NOT LIKE '+%'
    AND length(regexp_replace(coalesce(nullif(cell,''),home_phone),'[^0-9]','','g')) BETWEEN 1 AND 9
    ORDER BY id LIMIT 20`);
  return {...counts,history,issues,shortPhones};
}

export function payload(row){
  if(row.operation==='deactivate')return {id:row.defter_id,revision:row.revision,removed:true};
  if(!['Active','Inactive'].includes(row.status)) throw Error('Missing source');
  const digits=(row.phone||'').replace(/\D/g,'');
  const phone=digits&&(digits.length>=10||row.phone.trim().startsWith('+'))?'+'+(digits.length===10?'1':'')+digits:null;
  if(phone&&!/^\+[1-9]\d{7,14}$/.test(phone)) throw Error('Invalid phone');
  return {id:row.defter_id,revision:row.revision,removed:false,full_name:row.full_name,
    phone_number:phone,email:row.email||null,address:row.address,membership_date:row.joined,
    active:row.status==='Active',marital_status:row.marital||null,dues_by_year:row.dues_by_year};
}

async function send(items,hosted,db){
  if(hosted){
    const {rows:[{secret}]}=await db.query("SELECT defter_sync.credential('sync') secret");
    if(!secret||secret.length<32)throw Error('Integration disabled');
    const response=await fetch('https://defterna.com/api/integrations/community',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+secret},
      body:JSON.stringify({items})});
    if(!response.ok)throw Error('Defter unavailable');
    return (await response.json()).results;
  }
  const target=defterClient();
  try{
    await target.connect();
    return (await target.query('SELECT public.receive_htc_directory($1::jsonb) results',[JSON.stringify(items)])).rows[0].results;
  }finally{await target.end();}
}

export async function synchronize(db,kind,hosted=false){
  await db.query('BEGIN');
  try{
    if(!(await db.query('SELECT pg_try_advisory_xact_lock(55434,54322) acquired')).rows[0].acquired)
      throw Object.assign(Error('A sync is already running.'),{busy:true});
    await db.query(`INSERT INTO defter_sync.directory(source_id,operation)
      SELECT id,'upsert' FROM public.membership_applications WHERE status IN ('Active','Inactive')
      ON CONFLICT(source_id) DO NOTHING`);
    await db.query('UPDATE defter_sync.directory SET defter_id=gen_random_uuid() WHERE defter_id IS NULL');
    // Persist the ID before delivery, even if the remote reply is lost.
    await db.query('COMMIT');
    await db.query('BEGIN');
    if(!(await db.query('SELECT pg_try_advisory_xact_lock(55434,54322) acquired')).rows[0].acquired)
      throw Object.assign(Error('A sync is already running.'),{busy:true});
    const {rows}=await db.query(`SELECT d.*,m.status,m.member_since::text joined,
      concat_ws(' ',m.first_name,nullif(m.middle_name,''),m.last_name) full_name,
      coalesce(nullif(m.cell,''),m.home_phone) phone,m.email,
      concat_ws(', ',nullif(m.street_address,''),m.city,concat_ws(' ',m.state,m.zip)) address,
      replace(lower(m.marital_status),' ','_') marital,m.dues_by_year
      FROM defter_sync.directory d LEFT JOIN public.membership_applications m ON m.id=d.source_id
      WHERE d.defter_id IS NOT NULL AND d.revision>d.delivered_revision
      ORDER BY attempted_at NULLS FIRST,d.source_id LIMIT 100`);
    const items=[];
    for(const row of rows){
      try{items.push(payload(row));}catch{row.invalid=true;}
    }
    let results=[];
    if(items.length){
      try{results=await send(items,hosted,db);}catch{results=[];}
    }
    let sent=0;
    for(const row of rows){
      const status=Array.isArray(results)&&results.find(x=>x?.id===row.defter_id)?.status;
      const problem=row.invalid?'invalid':status==='ok'?null:['duplicate','invalid'].includes(status)?status:'unavailable';
      if(!problem)sent++;
      await db.query(`UPDATE defter_sync.directory SET attempted_at=clock_timestamp(),problem=$3,
        delivered_revision=CASE WHEN $3::text IS NULL THEN $2 ELSE delivered_revision END
        WHERE source_id=$1 AND revision=$2`,[row.source_id,row.revision,problem]);
    }
    if(rows.length||kind==='manual'){
      await db.query('INSERT INTO defter_sync.runs(kind,sent,failed) VALUES ($1,$2,$3)',[kind,sent,rows.length-sent]);
      await db.query("DELETE FROM defter_sync.runs WHERE finished<now()-interval '30 days'");
    }
    await db.query('COMMIT');
    return {sent,failed:rows.length-sent};
  }catch(error){await db.query('ROLLBACK');throw error;}
}
