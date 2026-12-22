import writeExcelFile from 'write-excel-file/node';

const columns=[
  {header:'Full Name',width:32,value:r=>[r.first_name,r.middle_name,r.last_name].filter(Boolean).join(' ')},
  {header:'Phone Number',width:22,value:r=>r.cell || r.home_phone || ''},
  {header:'Email',width:35,value:r=>r.email || ''},
  {header:'Address',width:52,value:r=>[r.street_address,r.city,[r.state,r.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')},
  {header:'Membership Date',width:22,value:r=>r.joined || ''},
  {header:'Membership Status',width:24,value:r=>r.status},
  {header:'Marital Status',width:20,value:r=>r.marital_status || ''},
  {header:'Current-year dues (USD)',width:28,value:r=>r.balance},
  {header:'Balance source',width:20,value:r=>r.dues_override!=null?'Adjusted':r.balance==null?'Unavailable':'Default'}
];

export function memberWorkbook(members) {
  const data=[columns.map(({header})=>({value:header,fontWeight:'bold'}))];
  for (const member of members) data.push(columns.map(({value})=>{
    const cell=value(member);
    if (cell==null) return null;
    return typeof cell==='number'?{type:Number,value:cell,format:'"$"#,##0.00'}:{type:String,value:cell};
  }));
  return writeExcelFile(data,{columns:columns.map(({width})=>({width})),sheet:'Members'}).toBuffer();
}

export async function exportDirectory(req,res,pool,directoryRows) {
  const {scope,confirmed,count,ids}=req.body ?? {};
  if (confirmed!==true || !['all','filtered'].includes(scope) ||
      !Number.isSafeInteger(count) || count<1 ||
      (scope==='filtered' && (!Array.isArray(ids) || ids.length!==count ||
        ids.some(id=>typeof id!=='string' || !/^\d+$/.test(id))))) {
    return res.status(400).json({message:'Choose members and confirm the privacy reminder.'});
  }
  const selected=scope==='filtered'?new Set(ids):null;
  const directory=await directoryRows();
  const members=selected?directory.filter(row=>selected.has(String(row.id))):directory;
  if (members.length!==count)
    return res.status(409).json({message:'The directory changed. Refresh and review your selection.'});
  const workbook=await memberWorkbook(members);
  const date=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Chicago'});
  // Record only the scope and actual count. Do not release the file if logging fails.
  try {
    await pool.query('INSERT INTO local_activity(actor,action,status,request_id) VALUES ($1,$2,200,$3)',
      [req.admin.email,'POST /members.xlsx/'+scope+'/'+members.length,crypto.randomUUID()]);
  } catch {
    return res.status(503).json({message:'Security activity is unavailable. No file was released. Try again later.'});
  }
  res.set('Cache-Control','private, no-store').attachment('TigrayCommunityMembers-'+date+'.xlsx').send(workbook);
}
