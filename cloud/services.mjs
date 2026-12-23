import {activityRoutes,auditRequests,alertCount} from '../activity.mjs';
import express from 'express';
import {canAccess,presets} from '../admin-access.mjs';
import {staffRoutes} from './staff.mjs';
import {createHash, randomUUID} from 'node:crypto';

const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const cookie='__Host-tch';
const flags={httpOnly:true,secure:true,sameSite:'strict',path:'/'};

export function databaseOptions(env, migration=false) {
  const url=new URL(migration ? env.MIGRATION_DATABASE_URL : env.SUPABASE_DATABASE_URL);
  if (!['postgresql:','postgres:'].includes(url.protocol) || url.search || url.hash ||
      !url.password || !url.hostname.endsWith('.pooler.supabase.com') ||
      url.port!==(migration?'5432':'6543')) throw Error('Expected a Supabase pooler URL without query parameters');
  if (!migration && url.username!=='tch_app.'+new URL(env.SUPABASE_URL).hostname.split('.')[0]) {
    throw Error('Use the dedicated runtime login for this project');
  }
  return {connectionString:url.href,ssl:{rejectUnauthorized:true,...(env.SUPABASE_DB_CA?{ca:env.SUPABASE_DB_CA.replaceAll('\\n','\n')}:{})},max:2,
    idleTimeoutMillis:10000,connectionTimeoutMillis:6000,allowExitOnIdle:true};
}

export function storage(env,request=fetch) {
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(env.SUPABASE_URL) ||
      !env.SUPABASE_SECRET_KEY?.startsWith('sb_secret_')) throw Error('Configure Supabase Storage');
  const base=env.SUPABASE_URL+'/storage/v1/object/';
  async function object(path,body) {
    const response=await request(base+path,{method:body?'POST':'GET',body,
      headers:{apikey:env.SUPABASE_SECRET_KEY,...(body?{'Content-Type':'image/webp'}:{})},
      redirect:'error',signal:AbortSignal.timeout(12000)});
    if (!response.ok) throw Error('Storage request failed: '+response.status);
    return response;
  }
  return {
    async write(bytes) {
      if (!bytes.length || bytes.length>4194304) throw Error('Processed image exceeds 4 MiB');
      const key=randomUUID();
      await object('community-photos/'+key+'.webp',bytes);
      return key;
    },
    async read(key) {
      if (!uuid.test(key)) throw Error('Invalid photo identifier');
      const res=await object('authenticated/community-photos/'+key+'.webp');
      return Buffer.from(await res.arrayBuffer());
    }
  };
}

export function cloudServices(env,db,request=fetch) {
  const photos=storage(env,request);
  const origins=(env.SITE_ORIGINS||'').split(',').map(s=>s.trim());
  const ids=(env.ADMIN_USER_IDS||'').split(',').map(s=>s.trim());
  if (!origins.every(s=>/^https:\/\/[a-z0-9.-]+$/.test(s)) ||
      !ids.every(id=>uuid.test(id)) || !env.SUPABASE_PUBLISHABLE_KEY?.startsWith('sb_publishable_')) {
    throw Error('Configure exact HTTPS origins, Supabase Auth user IDs and publishable key');
  }
  async function guard(req,res,next) {
    const origin='https://'+req.headers.host;
    if (!origins.includes(origin) || (req.method==='POST' && req.headers.origin!==origin))
      return res.status(403).json({message:'Use the configured site address.'});
    if (env.VERCEL_ENV!=='production') res.set('X-Robots-Tag','noindex, nofollow');
    if (req.method==='POST' && /^\/(contact|become-a-member|admin\/(login|verify|remove\/(members|accounts)\/[^/]+))\/?$/i.test(req.path)) {
      // Vercel supplies the client IP. Store only a per-window digest.
      const ip=(req.get('x-vercel-forwarded-for') || req.get('x-forwarded-for') || req.socket.remoteAddress).split(',')[0].trim();
      const bucket=createHash('sha256').update(ip+':'+req.path.toLowerCase().replace(/\/remove\/.*/, '/remove').replace(/\/$/,'')+':'+Math.floor(Date.now()/60000)).digest('hex');
      const result=await db.query('INSERT INTO site_limits (bucket) VALUES ($1) ON CONFLICT (bucket) DO UPDATE SET hits=site_limits.hits+1 RETURNING hits',[bucket]);
      if (result.rows[0].hits>10) return res.status(429).json({message:'Please wait a minute before trying again.'});
      if (result.rows[0].hits===1) await db.query("DELETE FROM site_limits WHERE created_at < now()-interval '10 minutes'");
    }
    next();
  }
  async function auth(path,token,body) {
    const res=await request(env.SUPABASE_URL+'/auth/v1/'+path,{
      method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(8000),
      headers:{apikey:env.SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json',
        ...(token?{Authorization:'Bearer '+token}:{})},body:body && JSON.stringify(body)
    });
    if (res.status>=500) throw Error('Auth unavailable');
    if (!res.ok || res.status===204) return null;
    return res.json();
  }
  async function staff(user,token) {
    if (!user?.email_confirmed_at || !uuid.test(user.id)) return;
    const {rows:[row]}=await db.query(`SELECT id,email,role,system_admin,
      CASE WHEN role<>'owner' THEN permissions END AS permissions,changed_at
      FROM site_administrators WHERE id=$1 AND email=lower($2) AND active`,[user.id,user.email]);
    if (!row || (row.system_admin && !ids.includes(row.id))) return;
    if (row.changed_at && !(claims(token).iat>Math.floor(row.changed_at.getTime()/1000))) return;
    return row;
  }
  // Read claims only for tokens issued or validated by Supabase Auth.
  function claims(token) {
    try { return JSON.parse(Buffer.from(token.split('.')[1],'base64url')) || {}; }
    catch { return {}; }
  }
  const pending='__Host-tch-mfa';
  const unavailable=res=>res.status(400).json({message:'Could not start production verification. Check Supabase authenticator settings.'});
  const admin=express.Router();
  const digest=value=>createHash('sha256').update(value).digest('hex');
  admin.use(async(req,res,next)=>{
    const path=req.path.toLowerCase().replace(/\/$/,'');
    if (['/login','/verify','/setup'].includes(path)) return next();
    const token=req.headers.cookie?.match(/(?:^|;\s*)__Host-tch=([\w.-]+)(?:;|$)/)?.[1];
    if (!token || claims(token).aal!=='aal2') return next();
    const key=digest(token);
    const live='digest=$1 AND least(idle_until,expires_at)>now()';
    const {rows:[session]}=await db.query('SELECT staff_id,least(idle_until,expires_at) AS expires FROM dashboard_sessions WHERE '+live,[key]);
    if (!session) return next();
    const user=await auth('user',token);
    if (user?.id!==session.staff_id) return next();
    req.admin=await staff(user,token);
    if (!req.admin) return next();
    req.accessToken=token;
    req.expires=session.expires.getTime();
    if (req.admin.role!=='owner') req.access=req.admin.permissions ?? presets[req.admin.role];
    if (path!=='/session' && path!=='/logout')
      await db.query("UPDATE dashboard_sessions SET idle_until=now()+interval '15 minutes' WHERE "+live,[key]);
    next();
  });
  auditRequests(admin,db,true);
  admin.post('/login',async(req,res)=>{
    const {email,password}=req.body||{};
    const result=typeof email==='string' && typeof password==='string' &&
      await auth('token?grant_type=password',null,{email:email.trim(),password});
    if (!result?.access_token || !await staff(result.user,result.access_token))
      return res.status(400).json({message:'Check your credentials and administrator access.'});
    res.locals.actor=result.user.email;
    const token=result.access_token;
    const factors=(result.user.factors||[]).filter(f=>f.status==='verified');
    let factor=factors.find(f=>f.factor_type==='totp');
    let key;
    if (!factor) {
      if (factors.length) return unavailable(res);
      factor=await auth('factors',token,{factor_type:'totp',issuer:'Tigray Community of Houston - Production'});
      key=factor?.totp?.secret;
      if (!key) return unavailable(res);
    }
    if (!uuid.test(factor.id)) return unavailable(res);
    res.cookie(pending,token+'~'+factor.id,{...flags,maxAge:300000});
    res.json({verify:true,key});
  });
  admin.post('/verify',async(req,res)=>{
    const match=req.headers.cookie?.match(/(?:^|;\s*)__Host-tch-mfa=([\w.-]+)~([a-f0-9-]+)(?:;|$)/);
    if (!match || !uuid.test(match[2])) return res.sendStatus(401);
    const [,token,id]=match;
    const code=req.body?.code;
    const invalid=()=>res.status(400).json({message:'Check your production authenticator code or start over.'});
    if (typeof code!=='string' || !/^\d{6}$/.test(code)) return invalid();
    const user=await auth('user',token);
    if (!await staff(user,token)) return res.sendStatus(401);
    const path='factors/'+id;
    const challenge=await auth(path+'/challenge',token,{});
    if (!challenge?.id) return invalid();
    const result=await auth(path+'/verify',token,{challenge_id:challenge.id,code});
    if (claims(result?.access_token).aal!=='aal2') return invalid();
    await db.query(`INSERT INTO dashboard_sessions(digest,staff_id,expires_at)
      VALUES ($1,$2,now()+$3*interval '1 second')`,[digest(result.access_token),user.id,Math.min(result.expires_in,3600)]);
    res.locals.actor=user.email;
    res.cookie(cookie,result.access_token,{...flags,maxAge:Math.min(result.expires_in,3600)*1000});
    res.clearCookie(pending,flags);
    res.json({ok:true});
  });
  admin.get('/session',async(req,res)=>{
    const concurrent=!!req.admin && !!(await db.query(`SELECT 1 FROM dashboard_sessions
      WHERE staff_id=$1 AND digest<>$2 AND least(idle_until,expires_at)>now() LIMIT 1`,
      [req.admin.id,digest(req.accessToken)])).rowCount;
    if(req.admin && env.VERCEL_ENV==='production' && !req.admin.system_admin)
      req.admin.syncEnabled=!!(await db.query('SELECT enabled FROM defter_sync.settings')).rows[0]?.enabled;
    res.json({hosted:true,setup:false,admin:req.admin,expires:req.expires,concurrent,
      alerts:await alertCount(req,db),access:req.access,presets:req.admin?.role==='owner'?presets:undefined});
  });
  activityRoutes(admin,db,true);
  admin.post('/logout',async(req,res)=>{
    res.clearCookie(cookie,flags);
    if (req.admin) {
      await db.query('DELETE FROM dashboard_sessions WHERE digest=$1',[digest(req.accessToken)]);
      await auth('logout?scope=local',req.accessToken,{});
    }
    res.json({ok:true});
  });
  admin.use('/setup',(_req,res)=>res.sendStatus(404));
  admin.use((req,res,next)=>{
    if (!req.admin) return res.status(401).json({message:'Sign in again.'});
    if (req.admin.role!=='owner' && !canAccess(req.access,req.path,req.method))
      return res.status(403).json({message:'Your permissions do not allow this action.'});
    if (req.method==='POST' && /^\/(accounts|remove)(\/|$)/i.test(req.path) &&
        !(claims(req.accessToken).iat*1000>Date.now()-300000))
      return res.status(403).json({message:'Sign out and sign in again before making this change.'});
    next();
  });
  admin.post('/remove/:section/:id',async(req,res,next)=>{
    if (!['members','accounts'].includes(req.params.section)) return next();
    const password=req.body?.confirmation;
    if (typeof password!=='string' || !password || password.length>256)
      return res.status(403).json({message:'Confirm your password to delete this record.'});
    const check=await auth('token?grant_type=password',null,{email:req.admin.email,password});
    if (!check?.access_token || check.user?.id!==req.admin.id)
      return res.status(403).json({message:'Password confirmation failed. Nothing was deleted.'});
    await auth('logout?scope=local',check.access_token,{});
    next();
  });
  staffRoutes(admin,env,db,request,ids);
  return {guard,admin,photos};
}
