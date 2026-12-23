import pg from 'pg';

export function defterClient(){
  return new pg.Client({
    host:'127.0.0.1',port:54322,user:'postgres',database:'postgres',
    password:process.env.DEFTER_LOCAL_PASSWORD||'postgres',connectionTimeoutMillis:3000
  });
}

export async function houstonId(db){
  const {rows}=await db.query(
    "SELECT id FROM organization_foundation.organizations WHERE slug='htc' AND name LIKE 'Houston Tigray Community%'");
  if(rows.length!==1) throw Error('Expected exactly one local Houston Tigray Community workspace.');
  return rows[0].id;
}

export function communityClient(){
  const url=new URL(process.env.DATABASE_URL);
  if(url.hostname!=='127.0.0.1'||url.port!=='55434'||url.pathname!=='/tigray_community'||url.search)
    throw Error('Expected the local community database on port 55434.');
  return new pg.Client({connectionString:url.href,connectionTimeoutMillis:3000});
}

const name=value=>value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
const phone=value=>(value||'').replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');
const keys=row=>[name(row.full_name),phone(row.phone_number),(row.email||'').trim().toLowerCase()];

// Recommendations only. Even strong matches require confirmation before linking.
export function compare(source,target){
  const members=source.map(keys);
  const destination=target.map(keys);
  const overlaps=(a,b)=>a.some((v,i)=>v && v===b[i]);
  return members.map((member,index)=>{
    const candidates=destination.filter(other=>overlaps(member,other));
    const shared=members.some((other,i)=>i!==index && overlaps(member,other));
    const status=shared||candidates.length>1?'ambiguous':
      !candidates.length?'unmatched':
      member.every((v,i)=>v && v===candidates[0][i])?'suggested':'review';
    return {sourceId:source[index].id,status,candidates:candidates.length};
  });
}
