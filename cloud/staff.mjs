import {parsePermissions} from '../admin-access.mjs';

const fields='id,email,role,active,system_admin,permissions,xmin::text AS version';
const reject=(res,message,status=400)=>res.status(status).json({message});

export function staffRoutes(admin,env,db,request,protectedIds) {
  async function userRequest(method,path,body) {
    return request(env.SUPABASE_URL+'/auth/v1/admin/users'+path,{
      method,redirect:'error',signal:AbortSignal.timeout(10000),
      headers:{apikey:env.SUPABASE_SECRET_KEY,'Content-Type':'application/json'},
      body:body && JSON.stringify(body)
    });
  }

  admin.get('/list/accounts',async(req,res)=>{
    res.json((await db.query('SELECT '+fields+' FROM site_administrators ORDER BY system_admin DESC,email')).rows);
  });
  admin.post('/accounts',async(req,res)=>{
    const {password,role}=req.body;
    const email=String(req.body.email || '').trim().toLowerCase();
    if (!['owner','editor','membership'].includes(role) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        typeof password!=='string' || password.length<15 || password.length>256)
      return reject(res,'Enter a valid email, role and password of 15 to 256 characters.');
    const permissions=parsePermissions(req.body.permissions,role);
    const created=await userRequest('POST','',{email,password,email_confirm:true});
    if (!created.ok) return reject(res,'Could not create the staff login. Check for a duplicate email or a weak password.');
    const user=await created.json();
    if (!user.id || user.email?.toLowerCase()!==email || protectedIds.includes(user.id))
      return reject(res,'Could not confirm the new staff login.',502);
    try {
      await db.query('INSERT INTO site_administrators(id,email,role,permissions) VALUES ($1,$2,$3,$4)',
        [user.id,email,role,permissions]);
    } catch (error) {
      // Only undo a newly created login if the insert definitely did not commit.
      const existing=await db.query('SELECT id FROM site_administrators WHERE id=$1',[user.id]);
      if (!existing.rowCount) {
        const undone=await userRequest('DELETE','/'+encodeURIComponent(user.id));
        if (!undone.ok) return reject(res,'Staff access was not granted. Check the new login in Supabase.',502);
        throw error;
      }
    }
    res.json({ok:true});
  });
  admin.post('/accounts/:id',async(req,res)=>{
    const {role,active,permissions,version}=req.body;
    if (!['owner','editor','membership'].includes(role) || !['true','false'].includes(active))
      return reject(res,'Choose a role and account status.');
    const result=await db.query(`UPDATE site_administrators SET role=$3,active=$4,permissions=$5,changed_at=clock_timestamp()
      WHERE id=$1 AND id<>$2 AND NOT system_admin AND xmin::text=$6`,
      [req.params.id,req.admin.id,role,active,parsePermissions(permissions,role),version]);
    if (!result.rowCount) return reject(res,'Account is protected or changed. Refresh the list.',409);
    res.json({ok:true});
  });
  admin.post('/remove/accounts/:id',async(req,res)=>{
    const {rows:[target]}=await db.query(`SELECT id FROM site_administrators
      WHERE id=$1 AND id<>$2 AND NOT system_admin`,[req.params.id,req.admin.id]);
    if (!target || protectedIds.includes(target.id)) return reject(res,'Protected or missing account.',403);
    // The foreign key removes this staff record with the Auth user.
    const result=await userRequest('DELETE','/'+target.id);
    if (!result.ok) return reject(res,'Supabase could not delete this login. Refresh and try again.',502);
    res.json({ok:true});
  });
}
