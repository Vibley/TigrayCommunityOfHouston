import {communityClient,compare,defterClient,houstonId} from './defter-local.mjs';

const community=communityClient();
const defter=defterClient();
try {
  for(const db of [community,defter]){
    await db.connect();
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  }
  const org=await houstonId(defter);
  const {rows:source}=await community.query(`
    SELECT id,d.defter_id,concat_ws(' ',first_name,middle_name,last_name) full_name,
           coalesce(nullif(cell,''),home_phone) phone_number,email
    FROM public.membership_applications LEFT JOIN defter_sync.directory d ON d.source_id=id
    WHERE status IN ('Active','Inactive') ORDER BY id`);
  const {rows:target}=await defter.query(`
    SELECT m.id,m.full_name,m.phone_number,m.email,
      (SELECT count(*)::int FROM public.payment_records r
        WHERE (r.organization_id,r.member_id)=(m.organization_id,m.id)) AS records,
      (SELECT count(*)::int FROM public.erp_payments p
        WHERE (p.organization_id,p.member_id)=(m.organization_id,m.id)) AS payments,
      (SELECT count(*)::int FROM public.erp_pledge_members p
        WHERE (p.organization_id,p.member_id)=(m.organization_id,m.id)) AS pledges
    FROM public.organization_members m WHERE m.organization_id=$1`,[org]);
  console.log('Local read-only comparison', {community:source.length,htc:target.length});
  const linkedIds=new Set(target.map(m=>m.id));
  console.table(compare(source,target).map((result,i)=>linkedIds.has(source[i].defter_id)
    ? {...result,status:'linked',candidates:1} : result));
  if(process.argv.includes('--check-reset')){
    const linked=target.filter(m=>m.records||m.payments||m.pledges);
    const total=key=>linked.reduce((sum,row)=>sum+row[key],0);
    console.log({linkedMembers:linked.length,unlinkedMembers:target.length-linked.length,
      paymentRecords:total('records'),erpPayments:total('payments'),pledgeLinks:total('pledges')});
    if(linked.length){
      console.error('Reset blocked: deleting members would affect financial history.');
      process.exitCode=2;
    }
  }
} finally {
  await Promise.all([community.end(),defter.end()]);
}
