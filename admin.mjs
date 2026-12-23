import {auditRequests,activityRoutes,alertCount} from './activity.mjs';
import {mediaLink,checkVideo,localVideos} from './media.mjs';
import {registerMemberUpdates,listApplications,writeMember} from './membership.mjs';
import {registerSync} from './defter-admin.mjs';
import {directoryMember,duesYear} from './membership-dues.mjs';
import {presets,parsePermissions,canAccess} from './admin-access.mjs';
import express from 'express';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import sharp from 'sharp';
import {pageRoutes, publicImage} from './pages.mjs';
import { resolve } from 'node:path';

const derive = promisify(scrypt);
const random = () => randomBytes(32).toString('hex');
const reject = message => { throw Object.assign(new Error(message), { userError: true }); };
const hash = (password, salt) => derive(password, salt, 64, { N: 32768, maxmem: 64 * 1024 ** 2 });
const fields = `id,kind,title,summary,body,location,photo_alt,video_id,facebook_url,facebook_label,photo IS NOT NULL AS has_photo,
  to_char(starts_at AT TIME ZONE 'America/Chicago','YYYY-MM-DD"T"HH24:MI') AS starts_at,
  to_char(ends_at AT TIME ZONE 'America/Chicago','YYYY-MM-DD"T"HH24:MI') AS ends_at,
  to_char(published_at AT TIME ZONE 'America/Chicago','YYYY-MM-DD"T"HH24:MI') AS published_at,
  CASE WHEN published_at IS NULL THEN 'Draft' WHEN published_at > now() THEN 'Scheduled'
    WHEN coalesce(ends_at,starts_at) <= now() THEN 'Past' ELSE 'Published' END AS status`;

async function preparePhoto(buffer) {
  if (buffer.length>5*1024*1024) reject('Choose an image under 5 MB.');
  try {
    const image = sharp(buffer,{limitInputPixels:40000000});
    if (!['png','jpeg','webp'].includes((await image.metadata()).format)) throw Error();
    return await image.rotate().resize({width:1800,withoutEnlargement:true}).webp().toBuffer();
  } catch { reject('Choose a valid JPEG, PNG or WebP image up to 40 megapixels.'); }
}

export function registerAdmin(app, pool, hosted=null) {
  const api = express.Router();
  const photos=hosted?.photos;
  app.get('/media/:id', async (req,res) => {
    if (!pool || !/^\d{1,18}$/.test(req.params.id)) return res.sendStatus(404);
    const {rows} = await pool.query('SELECT photo FROM community_posts WHERE id=$1 AND published_at<=now()', [req.params.id]);
    if (!rows[0]?.photo) return res.sendStatus(404);
    res.set('Cache-Control','no-store').type('webp').send(photos ? await photos.read(rows[0].photo) : rows[0].photo);
  });
  app.get('/page-images/:id',publicImage(pool,false,photos));
  app.use('/admin', api);
  api.use((req,res,next) => {
    res.set('X-Robots-Tag','noindex, nofollow');
    res.set({'Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",'X-Content-Type-Options':'nosniff'});
    if (hosted) return next();
    const host = req.headers.host;
    if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host) || req.headers['x-forwarded-for'] ||
        (req.method !== 'GET' && req.headers.origin !== 'http://' + host)) {
      return res.status(403).json({message:'Open the dashboard on this computer.'});
    }
    if (!pool) return res.status(503).json({message:'Database unavailable.'});
    next();
  });
  const securityPaths={all:'/security',changes:'/security/member-changes',staff:'/security/staff-changes',
    sessions:'/security/sign-ins',alerts:'/security/unauthorized-access'};
  const redirects={
    '/pages':'/content/home','/pages/home':'/content/home','/pages/about':'/content/about',
    '/pages/celebrations':'/content/annual-celebrations','/pages/resources':'/content/resources',
    '/events':'/content/events','/news':'/content/news','/applications':'/membership-applications',
    '/accounts':'/staff-accounts'
  };
  api.get([...Object.keys(redirects),'/security'],(req,res,next)=>{
    const path=req.path.toLowerCase().replace(/\/$/,'');
    const params=new URL(req.url,'http://localhost').searchParams;
    const tab=params.get('tab');
    let target=redirects[path];
    if (path==='/security') {
      if (tab===null) return next();
      target=Object.hasOwn(securityPaths,tab)?securityPaths[tab]:securityPaths.all;
    }
    if (path==='/accounts' && tab==='add') target='/staff-accounts/new';
    params.delete('tab');
    res.redirect(302,'/admin'+target+(params.size?'?'+params:''));
  });
  api.get(['/',...new Set(Object.values(redirects)),...Object.values(securityPaths),
    '/staff-accounts/new','/members','/defter','/messages'],(_,res)=>res.sendFile(resolve(import.meta.dirname,'views/admin.html')));
  // Route editor data through the existing content permissions and audit handlers.
  api.use((req,res,next)=>{
    if (req.url.startsWith('/api/content/')) req.url=req.url.slice(4);
    next();
  });
  api.use(express.urlencoded({extended:false,limit:'4kb'}));
  if (hosted) api.use(hosted.admin);
  else localAccounts(api,pool);
  api.use((req,res,next) => req.admin ? next() : res.status(401).json({message:'Refresh to sign in.'}));
  if (!hosted) localVideos(app,api,pool,express,reject);
  const savePhoto=async input=>{
    if (hosted && input.length>4194304) reject('Choose an image up to 4 MB.');
    const bytes=await preparePhoto(input);
    return photos ? photos.write(bytes) : bytes;
  };
  pageRoutes(api,pool,express,reject,savePhoto,photos);
  registerMemberUpdates(api,pool);
  registerSync(app,api,pool,hosted);
  const queries = {
    events:`SELECT ${fields} FROM community_posts WHERE kind='events' ORDER BY starts_at DESC`,
    news:`SELECT ${fields} FROM community_posts WHERE kind='news' ORDER BY id DESC`,
    accounts:'SELECT id,email,role,active,system_admin,permissions,xmin::text AS version FROM administrators ORDER BY system_admin DESC,email',
    messages:'SELECT * FROM contact_messages ORDER BY id DESC',
    members:"SELECT id,dues_by_year,status,first_name,middle_name,last_name,gender,marital_status,street_address,city,state,zip,cell,home_phone,email,spouse_first_name,spouse_middle_name,spouse_last_name,spouse_cell,spouse_email, note, member_since::text AS joined, xmin::text AS version FROM membership_applications WHERE status IN ('Active','Inactive') ORDER BY last_name,first_name,id",

  };
  async function directoryRows() {
    const year=duesYear();
    return (await pool.query(queries.members)).rows.map(row=>directoryMember(row,year));
  }
  api.post('/members.xlsx',express.json({limit:'512kb'}),async (req,res)=>{
    if (req.admin.system_admin!==true || req.admin.role!=='owner')
      return res.status(403).json({message:'Only system administrators can export members.'});
    const {exportDirectory}=await import('./member-export.mjs');
    await exportDirectory(req,res,pool,directoryRows);
  });
  api.get('/list/:section',async (req,res) => {
    if (hosted && req.params.section==='accounts') return res.sendStatus(404);
    if (req.params.section==='applications') return res.json(await listApplications(pool,req));
    if (req.params.section==='members') return res.json(await directoryRows());
    if (!Object.hasOwn(queries,req.params.section)) return res.sendStatus(404);
    res.json((await pool.query(queries[req.params.section])).rows);
  });
  if (!hosted) api.post('/accounts/:id',async (req,res)=>{
    if (req.admin.role!=='owner') return res.sendStatus(403);
    const {role,active}=req.body;
    if (!['owner','membership','editor'].includes(role) || !['true','false'].includes(active))
      reject('Choose a role and account status.');
    const result=await pool.query(`UPDATE administrators
      SET role=$3,active=$4,permissions=$6,session_version=session_version+1
      WHERE id=$1 AND id<>$2 AND NOT system_admin AND xmin::text=$5`,
      [req.params.id,req.admin.id,role,active,req.body.version,parsePermissions(req.body.permissions,role)]);
    if (!result.rowCount) return res.status(409).json({message:'Account is protected or changed. Refresh the list.'});
    res.json({ok:true});
  });
  api.post('/remove/:section/:id',async (req,res) => {
    const {section,id} = req.params;
    if (section === 'accounts') {
      if (hosted) return res.sendStatus(404);
      if (id === req.admin.id) reject('You cannot remove your own account.');
      const result=await pool.query('DELETE FROM administrators WHERE id=$1 AND id<>$2 AND NOT system_admin',[id,req.admin.id]);
      if (!result.rowCount) reject('Protected or missing account. No account was deleted.');
    } else if (section === 'members') {
      const version=req.body?.version;
      if (!/^\d{1,18}$/.test(id) || typeof version!=='string' || !/^\d+$/.test(version))
        return res.status(400).json({message:'Refresh the directory and select a member.'});
      const result=await writeMember(pool,req,'Deleted member',
        "DELETE FROM membership_applications WHERE id=$1 AND xmin::text=$2 AND status IN ('Active','Inactive')",
        [id,version]);
      if (!result.rowCount) return res.status(409).json({message:'This record changed or was removed. Refresh the directory before continuing.'});
    } else if (['events','news'].includes(section)) {
      await pool.query('DELETE FROM community_posts WHERE id=$1 AND kind=$2',[id,section]);
    } else return res.sendStatus(404);
    res.json({ok:true});
  });
  api.post('/save',express.raw({type:'multipart/form-data',limit:'6mb'}), async (req,res) => {
    const data = await new Response(req.body,{headers:{'Content-Type':req.headers['content-type']}}).formData();
    const get = name => String(data.get(name) || '').trim();
    const kind = get('kind'), event = kind === 'events', mode = get('mode');
    if (req.access && !req.access.includes(kind+'.edit')) return res.sendStatus(403);
    if ((!event && kind !== 'news') || !get('title') || !get('summary') || !get('body')) reject('Complete the title, summary and story.');
    if (event && (!get('location') || !get('starts_at'))) reject('Enter the location and start time.');
    if (event && get('ends_at') && get('ends_at')<=get('starts_at')) reject('End time must follow the start.');
    const supplied=data.has('facebook_url');
    const {link,label}=mediaLink(get('facebook_url'),get('facebook_label'),reject);
    if (hosted && link && !['facebook.com','www.facebook.com','m.facebook.com','fb.watch'].includes(new URL(link).hostname))
      reject('Enter a valid Facebook link.');
    const video=hosted ? null : await checkVideo(pool,get('video_id'),kind,reject);
    const custom = !event && mode === 'custom';
    if (!custom && !['draft','now','schedule','keep'].includes(mode)) reject('Choose a publication option.');
    if ((custom || mode==='schedule') && !get('published_at')) reject('Choose a publication time.');
    const file = data.get('photo');
    const photo = file?.size ? await savePhoto(Buffer.from(await file.arrayBuffer())) : null;
    const id = get('id') || null;
    const values = [kind,get('title'),get('summary'),get('body'),event?get('location'):null,
      event?get('starts_at'):null,event?get('ends_at')||null:null,get('published_at')||null,custom?'schedule':mode,photo,get('photo_alt'),supplied?link:null,supplied?label:null,video];
    const local = n => '$'+n+"::timestamp AT TIME ZONE 'America/Chicago'";
    const publish = `CASE $9::text WHEN 'now' THEN now() WHEN 'schedule' THEN ${local(8)}
      WHEN 'keep' THEN ${id ? 'published_at' : 'NULL'} ELSE NULL END`;
    if (mode==='schedule' && !(await pool.query("SELECT $1::timestamp AT TIME ZONE 'America/Chicago' > now() AS future",[values[7]])).rows[0].future) reject('Schedule publication for a future time.');
    if (id) {
      const result = await pool.query(`UPDATE community_posts SET title=$2,summary=$3,body=$4,location=$5,
        starts_at=${local(6)},ends_at=${local(7)},published_at=${publish},photo_alt=$11,
        facebook_url=coalesce($12,facebook_url),facebook_label=coalesce($13,facebook_label),
        video_id=CASE WHEN $17 THEN $14 ELSE video_id END,
        photo=CASE WHEN $16 THEN NULL ELSE coalesce($10,photo) END WHERE id=$15 AND kind=$1`,
        [...values,id,!!get('remove') && !photo,!hosted && data.has('video_id')]);
      if (!result.rowCount) reject('Post no longer exists.');
    } else {
      await pool.query(`INSERT INTO community_posts(kind,title,summary,body,location,starts_at,ends_at,published_at,photo,photo_alt,facebook_url,facebook_label,video_id)
        VALUES ($1,$2,$3,$4,$5,${local(6)},${local(7)},${publish},$10,$11,$12,$13,$14)`,values);
    }
    res.json({ok:true});
  });
  api.use((err,req,res,next) => {
    if (!err.userError) console.error('Dashboard error',err.code || err.type);
    res.status(400).json({message:err.userError ? err.message : err.status===413 ? 'Upload too large.' : 'Could not complete the request. Check your entries and database connection.'});
  });
}

function localAccounts(api,pool) {
  const sessions = new Map();
  const cookie={httpOnly:true,sameSite:'strict',path:'/admin'};
  const deny=res=>res.status(403).json({message:'Your role does not allow this action.'});
  const failures = [];
  api.use(async (req,res,next) => {
    const now = Date.now();
    for (const [key,s] of sessions) if (s.until <= now || s.idle <= now) sessions.delete(key);
    req.token = req.headers.cookie?.match(/(?:^|; *)tch_admin=([a-f0-9]{64})/)?.[1];
    const session = sessions.get(req.token);
    if (session) {
      req.admin = (await pool.query('SELECT id,email,role,system_admin,permissions FROM administrators WHERE id=$1 AND session_version=$2 AND active',[session.id,session.version])).rows[0];
      if (req.admin && req.admin.role!=='owner')
        req.access=req.admin.permissions ?? presets[req.admin.role];
      if (req.admin && req.path.toLowerCase()!=='/session') session.idle=now+15*60000;
    }
    next();
  });
  auditRequests(api,pool);
  api.get('/session',async (req,res) => {
    const setup = !(await pool.query('SELECT 1 FROM administrators LIMIT 1')).rowCount;
    const session=sessions.get(req.token);
    const concurrent=!!req.admin && [...sessions.values()].some(s=>s!==session && s.id===session.id && s.version===session.version);
    const alerts=await alertCount(req,pool);
    res.json({alerts,setup,admin:req.admin,access:req.access,presets:req.admin?.role==='owner'?presets:undefined,concurrent,expires:req.admin && Math.min(session.idle,session.until)});
  });
  api.post(['/login','/setup','/accounts'],async (req,res) => {
    const adding = req.path === '/accounts';
    if (adding && !req.admin) return res.sendStatus(401);
    if (adding && req.admin.role!=='owner') return deny(res);
    if (adding && sessions.get(req.token).freshUntil<=Date.now())
      reject('Sign out and sign in again before adding an account.');
    const role=adding ? req.body?.role : 'owner';
    if (!['owner','membership','editor'].includes(role)) reject('Select a role.');
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = req.body?.password;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof password !== 'string' ||
        password.length < 15 || password.length > 256) reject('Enter an email and a password of 15 to 256 characters.');
    while (failures.length && failures[0] < Date.now()-60000) failures.shift();
    if (failures.length >= 10) return res.status(429).json({message:'Too many attempts. Try again in one minute.'});
    failures.push(Date.now());
    let id,version;
    if (req.path === '/login') {
      const user = (await pool.query('SELECT id,password_hash,session_version FROM administrators WHERE email=$1 AND active',[email])).rows[0];
      const [salt,key] = (user?.password_hash || random()).split('.');
      const check = await hash(password,salt);
      if (!user || !timingSafeEqual(check,Buffer.from(key,'hex'))) reject('Incorrect email or password.');
      id = user.id;
      version = user.session_version;
    } else {
      const salt = random();
      const secret = salt + '.' + (await hash(password,salt)).toString('hex');
      const db = await pool.connect();
      let result;
      try {
        await db.query('BEGIN');
        await db.query('LOCK TABLE administrators IN SHARE ROW EXCLUSIVE MODE');
        result = await db.query(`INSERT INTO administrators(email,password_hash,role,permissions)
          SELECT $1,$2,$4,$5 WHERE $3 OR NOT EXISTS (SELECT FROM administrators)
          ON CONFLICT DO NOTHING RETURNING id,session_version`,[email,secret,adding,role,adding?parsePermissions(req.body.permissions,role):null]);
        await db.query('COMMIT');
      } catch (err) {
        await db.query('ROLLBACK');
        throw err;
      } finally { db.release(); }
      if (!result.rowCount) reject('Account already exists. Refresh to sign in.');
      id = result.rows[0].id;
      version = result.rows[0].session_version;
    }
    if (!adding) {
      sessions.delete(req.token);
      const token=random();
      const now=Date.now();
      res.locals.actor=email;
      sessions.set(token,{id,version,freshUntil:now+5*60000,idle:now+15*60000,until:now+8*3600000});
      res.cookie('tch_admin',token,cookie);
    }
    res.json({ok:true});
  });
  api.post('/logout',(req,res) => {
    sessions.delete(req.token);
    res.clearCookie('tch_admin',{path:'/admin'}).json({ok:true});
  });
  api.post('/logout-all',async(req,res)=>{
    if (!req.admin) return res.sendStatus(401);
    await pool.query('UPDATE administrators SET session_version=session_version+1 WHERE id=$1',[req.admin.id]);
    res.clearCookie('tch_admin',{path:'/admin'}).json({ok:true});
  });
  activityRoutes(api,pool);
  api.use((req,res,next)=>{
    if (!req.admin) return next();
    const path=req.path;
    const owner=req.admin.role==='owner';
    const allowed=owner || canAccess(req.access,path,req.method);
    if (!allowed) return deny(res);
    if (req.method==='POST' && /^\/(remove|accounts)\//i.test(path) &&
        sessions.get(req.token).freshUntil<=Date.now())
      return res.status(403).json({message:'Sign out and sign in again before making this change.'});
    next();
  });
  api.post('/remove/:section/:id',async(req,res,next)=>{
    if (!['members','accounts'].includes(req.params.section)) return next();
    const password=req.body?.confirmation;
    if (typeof password!=='string' || password.length<15 || password.length>256)
      return res.status(403).json({message:'Confirm your password to delete this record.'});
    while (failures.length && failures[0]<Date.now()-60000) failures.shift();
    if (failures.length>=10) return res.status(429).json({message:'Try again in one minute.'});
    failures.push(Date.now());
    const {rows}=await pool.query('SELECT password_hash FROM administrators WHERE id=$1 AND active',[req.admin.id]);
    const [salt,key]=rows[0]?.password_hash.split('.') || [];
    if (!key || !timingSafeEqual(await hash(password,salt),Buffer.from(key,'hex')))
      return res.status(403).json({message:'Incorrect password. Nothing was deleted.'});
    next();
  });
}
