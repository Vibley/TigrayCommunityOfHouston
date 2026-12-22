import {randomUUID} from 'node:crypto';
export function auditRequests(api,pool,hosted=false) {
  // Only retain selected outcomes. Member changes commit with the write.
  api.use(async (req,res,next)=>{
    const path=req.path.toLowerCase().replace(/\/$/,'');
    if (path==='/session') return next();
    const allowed=/^\/(login|verify|setup|members\.xlsx|activity(\/\d+)?|save|accounts(\/[a-f0-9-]+)?|members\/(new|\d+)|view\/(members|messages|applications)\/\d+|list\/(accounts|members|applications|messages|news|events)|remove\/(accounts|members|news|events)\/[a-f0-9-]+|content\/(home|about|celebrations|resources)|page-images|videos\/(news|events|pages))$/;
    const action=req.method+' '+(allowed.test(path)?path:'other');
    const id=randomUUID();
    const signIn=action==='POST /login' || action==='POST /verify';
    const staffChange=/^POST \/(setup$|(?:remove\/)?accounts(?:\/|$))/.test(action);
    req.auditMember=async(db,details,status)=>{
      details=details.filter(item=>item.changes.length && !['Edited application','Declined application','Dismissed duplicate','Resolved application'].includes(item.kind));
      if (!details.length) return;
      await db.query('INSERT INTO local_activity(actor,action,status,request_id,member_changes) VALUES ($1,$2,$3,$4,$5)',
        [req.admin.email,action,status,id,JSON.stringify(details)]);
    };
    const record=status=>pool.query('INSERT INTO local_activity(actor,action,status,request_id) VALUES ($1,$2,$3,$4)',
      [res.locals.actor || req.admin?.email || null,action,status,id]);
    const shouldRecord=status=>{
      if (status===429) return false;
      if (status===401 || status===403) return true;
      // Hosted sign-in completes at MFA verification.
      if (signIn) return status>=400 || !hosted || action==='POST /verify';
      return status>=200 && status<300 && staffChange;
    };
    const complete=()=>record(res.statusCode).catch(()=>console.error('Could not record activity outcome'));
    if (hosted) {
      const end=res.end;
      res.end=function(...args) {
        res.end=end;
        if (!shouldRecord(res.statusCode)) return end.apply(res,args);
        complete().finally(()=>end.apply(res,args));
        return res;
      };
    } else res.once('finish',()=>{ if (shouldRecord(res.statusCode)) complete(); });
    next();
  });
}
export async function alertCount(req,pool) {
    const alerts=req.admin?.role==='owner' ? (await pool.query(`SELECT count(*)::int AS total FROM local_activity
      WHERE occurred_at>now()-interval '15 minutes' AND status>=400 AND status<>429 AND
      (action IN ('POST /login','POST /verify') OR status IN (401,403))`)).rows[0].total : 0;
  return alerts;
}
export function activityRoutes(api,pool,hosted=false) {
  const deny=res=>res.status(403).json({message:'Your permissions do not allow this action.'});
  api.post('/view/:section/:id',(req,res)=>{
    if (!req.admin) return res.sendStatus(401);
    const {section,id}=req.params;
    if (!['members','applications','messages'].includes(section) || !/^\d{1,19}$/.test(id)) return res.sendStatus(400);
    if (req.admin.role!=='owner' && !req.access.includes(section)) return deny(res);
    res.json({ok:true});
  });
  api.get('/activity/:id',async(req,res)=>{
    if (req.admin?.role!=='owner') return deny(res);
    if (!/^\d{1,18}$/.test(req.params.id)) return res.sendStatus(404);
    const {rows}=await pool.query(`SELECT member_changes FROM local_activity WHERE id=$1 AND member_changes IS NOT NULL AND occurred_at >= CURRENT_TIMESTAMP - INTERVAL '360 hours'`,[req.params.id]);
    if (!rows.length) return res.sendStatus(404);
    res.json(rows[0].member_changes);
  });
  api.get('/activity',async(req,res)=>{
    if (req.admin?.role!=='owner') return deny(res);
    const categories={
      changes:"status BETWEEN 200 AND 299 AND action ~ '^POST /(remove/)?members/' AND is_change",
      staff:"status BETWEEN 200 AND 299 AND action ~ '^POST /(remove/)?accounts(/|$)|^POST /setup$'",
      sessions:hosted?"(action='POST /verify' OR (action='POST /login' AND status>=400))":"action IN ('POST /login','POST /verify')",
      alerts:"status IN (401,403) AND action NOT IN ('POST /login','POST /verify')"
    };
    const filters={all:["(status=200 AND action LIKE 'POST /members.xlsx/%')",...Object.values(categories).map(condition=>'('+condition+')')].join(' OR '),...categories};
    const {tab='all',search='',result='',page='1',from='',until=''}=req.query;
    const validTime=value=>typeof value==='string' && (!value ||
      (value.length===24 && Number.isFinite(Date.parse(value)) && new Date(value).toISOString()===value));
    if (!validTime(from) || !validTime(until) || (from && until && from>=until))
      return res.status(400).json({message:'Choose a valid date range.'});
    if (typeof tab!=='string' || !Object.hasOwn(filters,tab) || typeof search!=='string' || search.length>120 ||
        !['','ok','failed'].includes(result) || typeof page!=='string' || !/^[1-9]\d{0,6}$/.test(page)) return res.sendStatus(400);
    // One authenticated read for all first pages. Never include field snapshots.
    const batch=req.query.batch==='1' && page==='1';
    const groups=batch?Object.keys(filters):[tab];
    const queries=groups.map(key=>`(SELECT '${key}' AS category,id,occurred_at,actor,action,status,outcome,kind,member,count(*) OVER() AS total
      FROM matching WHERE ${filters[key]} ORDER BY id DESC LIMIT 20 OFFSET $3)`);
    const {rows}=await pool.query(`WITH matching AS (SELECT id,occurred_at,actor,action,status,outcome,
      member_changes->0->>'kind' AS kind,member_changes->0->>'name' AS member,
      (member_changes IS NULL OR (member_changes->0->>'kind' NOT IN
        ('Edited application','Declined application','Dismissed duplicate','Resolved application')
        AND jsonb_array_length(member_changes->0->'changes')>0)) AS is_change FROM local_activity
      CROSS JOIN LATERAL (SELECT CASE
        WHEN status < 400 THEN 'Successful'
        WHEN status >= 400 AND action IN ('POST /login','POST /verify') THEN 'Sign-in failed'
        WHEN status = 400 THEN 'Invalid request'
        WHEN status = 401 THEN 'Sign-in required'
        WHEN status = 403 THEN 'Access denied'
        WHEN status = 404 THEN 'Not found'
        WHEN status = 409 THEN 'Conflicting changes'
        WHEN status = 413 THEN 'Upload too large'
        WHEN status >= 500 THEN 'Server error'
        ELSE 'Request failed' END AS outcome) AS labels
      WHERE occurred_at >= CURRENT_TIMESTAMP - INTERVAL '360 hours' AND status<>429
        AND ($1='' OR (status>=400)=($1='failed'))
        AND ($2='' OR strpos(lower(concat_ws(' ',coalesce(actor,'Unverified'),action,status,outcome,member_changes->0->>'name',member_changes->0->>'kind')),lower($2))>0)
        AND ($4::timestamptz IS NULL OR occurred_at >= $4)
        AND ($5::timestamptz IS NULL OR occurred_at < $5)
      ) SELECT * FROM (${queries.join(' UNION ALL ')}) AS grouped ORDER BY id DESC`,[result,search.trim(),(Number(page)-1)*20,from||null,until||null]);
    const pages=Object.fromEntries(groups.map(key=>[key,{entries:[],total:0}]));
    for (const {category,total,...entry} of rows) {
      pages[category].entries.push(entry);
      pages[category].total=Number(total);
    }
    res.json(batch?{pages}:pages[tab]);
  });
}
