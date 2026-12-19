import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import pg from 'pg';
import sharp from 'sharp';
import {createApp} from '../community-app.mjs';
import {cloudServices,databaseOptions} from './services.mjs';
import {hostedSchema} from './schema.mjs';
import {tables as activityTables} from './activity-schema.mjs';
import {staffSchema} from './staff-schema.mjs';
import {copySite} from './copy.mjs';
import {seedPages} from '../pages.mjs';
import './build.mjs';

assert(!(await readdir('dist')).some(f=>f.endsWith('.html') || f.startsWith('.')));
const env={SUPABASE_URL:'https://test.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_test',
  SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',ADMIN_USER_IDS:randomUUID(),SITE_ORIGINS:'https://site.example',
  SUPABASE_DATABASE_URL:'postgres://tch_app.test:example@test.pooler.supabase.com:6543/postgres'};
assert.equal(databaseOptions(env).ssl.rejectUnauthorized,true);
assert.throws(()=>databaseOptions({...env,SUPABASE_DATABASE_URL:env.SUPABASE_DATABASE_URL+'?sslmode=disable'}));
const objects=new Map();
const user={id:env.ADMIN_USER_IDS,email:'member@example.org',email_confirmed_at:'2026-01-01'};
const factorId=randomUUID();
const elevated='test.'+Buffer.from(JSON.stringify({aal:'aal2',iat:Math.floor(Date.now()/1000)})).toString('base64url')+'.value';
let staffUser;
const staffToken=elevated+'2';
async function fake(url,options) {
  const path=new URL(url).pathname;
  if (path.startsWith('/storage/v1/object/')) {
    assert.equal(options.headers.apikey,env.SUPABASE_SECRET_KEY);
    const key=path.split('/').pop();
    if (options.method==='POST') objects.set(key,options.body);
    return new Response(objects.get(key),{status:objects.has(key)?200:404});
  }
  if (path.startsWith('/auth/v1/admin/users')) {
    assert.equal(options.headers.apikey,env.SUPABASE_SECRET_KEY);
    if (options.method==='POST') {
      const body=JSON.parse(options.body);
      assert.equal(body.email_confirm,true);
      staffUser={id:randomUUID(),email:body.email,email_confirmed_at:'2026-01-01'};
      await target.query('INSERT INTO test_users VALUES ($1)',[staffUser.id]);
      return Response.json(staffUser);
    }
    assert.equal(options.method,'DELETE');
    assert.equal(path,'/auth/v1/admin/users/'+staffUser.id);
    await target.query('DELETE FROM test_users WHERE id=$1',[staffUser.id]);
    return Response.json(staffUser);
  }
  if (options.headers.Authorization==='Bearer '+staffToken) return Response.json(staffUser);
  assert.equal(options.headers.apikey,env.SUPABASE_PUBLISHABLE_KEY);
  if (path.endsWith('/token')) return Response.json({access_token:'test.token.value',expires_in:3600,
    user:JSON.parse(options.body).email===user.email?user:{...user,id:randomUUID()}});
  assert(['Bearer test.token.value','Bearer '+elevated].includes(options.headers.Authorization));
  if (path.endsWith('/factors')) {
    assert.equal(JSON.parse(options.body).issuer,'Tigray Community of Houston - Production');
    return Response.json({id:factorId,totp:{secret:'TESTKEY'}});
  }
  if (path.endsWith('/'+factorId+'/challenge')) return Response.json({id:'challenge'});
  if (path.endsWith('/'+factorId+'/verify')) {
    const body=JSON.parse(options.body);
    if (body.challenge_id!=='challenge'||body.code!=='123456') return new Response(null,{status:400});
    user.factors=[{id:factorId,status:'verified',factor_type:'totp'}];
    return Response.json({access_token:elevated,expires_in:3600});
  }
  if (path.endsWith('/logout')) return new Response(null,{status:204});
  assert(path.endsWith('/user'));
  return Response.json(user);
}

if (!['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname)) throw Error('Use local test database');
const client=()=>new pg.Client({connectionString:process.env.DATABASE_URL});
const source=client(),target=client();
let server;
try {
  for (const db of [source,target]) {
    await db.connect();
    await db.query('SET search_path TO pg_temp');
    const schema=db===source?await readFile('db/schema.sql','utf8'):hostedSchema;
    await db.query(schema.replaceAll('CREATE TABLE','CREATE TEMP TABLE'));
  }
  await target.query('CREATE TEMP TABLE test_users(id uuid PRIMARY KEY)');
  await target.query(staffSchema.split('ALTER TABLE')[0].replace('CREATE TABLE','CREATE TEMP TABLE').replace('auth.users','test_users'));
  await target.query(activityTables.replaceAll('CREATE TABLE','CREATE TEMP TABLE'));
  await target.query('INSERT INTO test_users VALUES ($1)',[user.id]);
  await target.query("INSERT INTO site_administrators(id,email,role,system_admin) VALUES ($1,$2,'owner',true)",[user.id,user.email]);
  await seedPages(source);
  const data=await sharp({create:{width:16,height:16,channels:3,background:'red'}}).webp().toBuffer();
  await source.query("INSERT INTO community_posts(kind,title,summary,body,photo,published_at) VALUES ('news','Test news','Summary','Details',$1,now())",[data]);
  await source.query("INSERT INTO contact_messages(name,email,topic,message) VALUES ('Test','a@b.test','Volunteering','Example')");
  // Serialize queries on the single connection that owns these temporary tables.
  let queue=Promise.resolve();
  const db={query(...args){const job=queue.then(()=>target.query(...args));queue=job.catch(()=>{});return job;}};
  db.connect=async()=>({query:db.query,release(){}});
  const hosted=cloudServices(env,db,fake);
  const counts=await copySite(source,target,hosted.photos);
  assert.equal(counts.site_pages,4);
  assert.equal((await target.query('SELECT * FROM contact_messages')).rowCount,0);
  const origin=env.SITE_ORIGINS;
  const request=async(path,body,cookie='',from=origin)=>{
    const headers={origin:from,cookie};
    if (Buffer.isBuffer(body)) headers['Content-Type']='application/octet-stream';
    return fetch('http://127.0.0.1:'+server.address().port+path,{headers,body,method:body?'POST':'GET'});
  };
  async function start(){
    // Supply the production hostname without connecting to an external service.
    const {createServer}=await import('node:http');
    const app=createApp(db,cloudServices(env,db,fake));
    server=createServer((req,res)=>{req.headers.host='site.example';app(req,res);}).listen(0,'127.0.0.1');
    await once(server,'listening');
  }
  await start();
  const publicOrigin='https://tigraycommunityhouston.org';
  const descriptions=new Set();
  for (const path of ['/','/about','/events','/news','/resources/','/become-a-member/','/contact','/admin']) {
    const res=await request(path);
    assert.equal(res.status,200,path);
    const html=await res.text();
    if (path==='/admin') assert.match(res.headers.get('x-robots-tag'),/noindex/);
    else {
      assert(html.includes(`<link rel="canonical" href="${publicOrigin+path}">`),path);
      const description=html.match(/<meta name="description" content="([^"]+)"/)?.[1];
      assert(description && !descriptions.has(description),path);
      descriptions.add(description);
    }
    if (path==='/') {
      const graph=JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1]);
      assert.equal(graph['@graph'][0].alternateName,'Houston Tigray Community');
    }
    if (path==='/become-a-member/') assert.doesNotMatch(html,/membership_fee|payment_method|payment preference/i);
    assert(!html.includes('<!--edit:'),path);
    if (path==='/resources/') assert(html.includes('AI Tools &amp; Chatbots'));
  }
  assert.deepEqual(Buffer.from(await (await request('/media/1')).arrayBuffer()),data);
  const login=new URLSearchParams({email:user.email,password:'test password only'});
  assert.equal((await request('/admin/setup',login)).status,404);
  assert.equal((await request('/admin/login',login,'','https://other.example')).status,403);
  assert.equal((await request('/admin/list/messages')).status,401);
  assert.equal((await request('/admin/login',new URLSearchParams({email:'other@example.org',password:'x'}))).status,400);
  const first=await request('/admin/login',login);
  assert.deepEqual(await first.json(),{verify:true,key:'TESTKEY'});
  const pending=first.headers.get('set-cookie').split(';')[0];
  assert.equal((await request('/admin/list/events',null,pending)).status,401);
  assert.equal((await request('/admin/list/events',null,'__Host-tch=test.token.value')).status,401);
  const verify=code=>request('/admin/verify',new URLSearchParams({code}),pending);
  assert.equal((await verify('000000')).status,400);
  const session=await verify('123456');
  assert.deepEqual(await (await request('/admin/login',login)).json(),{verify:true});
  const header=session.headers.get('set-cookie');
  assert.match(header,/HttpOnly; Secure; SameSite=Strict/);
  const cookie=header.split(';')[0];
  await new Promise(resolve=>server.close(resolve));
  await start();
  assert.equal((await (await request('/admin/session',null,cookie)).json()).admin.id,user.id);
  const accounts=async()=> (await request('/admin/list/accounts',null,cookie)).json();
  const [system]=await accounts();
  assert(system.system_admin);
  const change=(row,role,active,permissions='')=>request('/admin/accounts/'+row.id,
    new URLSearchParams({role,active,permissions,version:row.version}),cookie);
  const remove=row=>request('/admin/remove/accounts/'+row.id,new URLSearchParams({confirmation:'test password only'}),cookie);
  assert.equal((await remove(system)).status,403);
  assert.equal((await change(system,'editor',false)).status,409);
  const newLogin=new URLSearchParams({role:'editor',email:'staff@example.org',password:randomUUID(),permissions:'events,messages'});
  assert.equal((await request('/admin/accounts',newLogin,cookie)).status,200);
  const staffCookie='__Host-tch='+staffToken;
  await target.query("INSERT INTO dashboard_sessions(digest,staff_id) VALUES ($1,$2)",[(await import('node:crypto')).createHash('sha256').update(staffToken).digest('hex'),staffUser.id]);
  const staffRequest=path=>request('/admin/'+path,null,staffCookie);
  assert.equal((await staffRequest('activity')).status,403);
  assert.equal((await staffRequest('activity/1')).status,403);
  assert.equal((await staffRequest('list/accounts')).status,403);
  assert.equal((await staffRequest('list/messages')).status,200);
  assert.equal((await staffRequest('list/news')).status,403);
  assert.equal((await request('/admin/accounts',newLogin,staffCookie)).status,403);
  const member=async()=> (await accounts()).find(row=>row.id===staffUser.id);
  const original=await member();
  assert.equal((await change(original,'membership',false)).status,200);
  assert.equal((await staffRequest('list/messages')).status,401);
  assert.equal((await change(original,'owner',true)).status,409);
  assert.equal((await change(await member(),'owner',true)).status,200);
  assert.equal((await staffRequest('list/accounts')).status,401);
  await target.query("UPDATE site_administrators SET changed_at=now()-interval '1 hour' WHERE id=$1",[staffUser.id]);
  assert.equal((await staffRequest('list/accounts')).status,200);
  assert.equal((await request('/admin/remove/accounts/'+user.id,new URLSearchParams(),staffCookie)).status,403);
  assert.equal((await request('/admin/accounts/'+user.id,new URLSearchParams({role:'editor',active:false,version:system.version}),staffCookie)).status,409);
  assert.equal((await request('/admin/remove/accounts/'+staffUser.id,new URLSearchParams(),cookie)).status,403);
  assert.equal((await remove(await member())).status,200);
  const audit=await (await request('/admin/activity?tab=staff',null,cookie)).json();
  assert(audit.entries.some(entry=>entry.action==='POST /remove/accounts/'+staffUser.id && entry.status===200));
  assert.equal((await accounts()).length,1);
  assert.equal((await staffRequest('list/accounts')).status,401);
  const upload=await request('/admin/page-images',data,cookie);
  assert.equal(upload.status,200);
  const {id}=await upload.json();
  assert.equal((await request('/page-images/'+id)).status,404);
  assert.equal((await request('/admin/page-images/'+id,null,cookie)).status,200);
  const post=new FormData();
  for (const [k,v] of Object.entries({kind:'news',title:'New',summary:'Test',body:'Text',mode:'now'})) post.set(k,v);
  post.set('photo',new Blob([data],{type:'image/webp'}),'test.webp');
  assert.equal((await request('/admin/save',post,cookie)).status,200);
  assert.equal((await request('/media/2')).status,200);
  await target.query(`INSERT INTO community_posts(kind,title,summary,body,published_at,starts_at,location) VALUES
    ('news','Draft','Example','Text',null,null,null),
    ('news','Scheduled','Example','Text',now()+interval '1 day',null,null),
    ('events','Past','Example','Text',now(),now()-interval '1 day','Houston'),
    ('events','Houston & Tigray','Join "us"','Text',now(),now()+interval '1 day','Houston')`);
  const sitemap=await (await request('/sitemap.xml')).text();
  assert.match(sitemap,/news\/test-news</);
  assert.match(sitemap,/events\/houston-tigray</);
  assert.doesNotMatch(sitemap,/draft|scheduled|past|admin|thank-you|index\.html/);
  assert((await (await request('/robots.txt')).text()).includes('Sitemap: '+publicOrigin+'/sitemap.xml'));
  const legacy=await request('/events/old-link-6');
  assert(legacy.redirected);
  assert.equal(new URL(legacy.url).pathname,'/events/houston-tigray');
  const detail=await (await request('/events/houston-tigray')).text();
  assert(detail.includes('<h1>Houston &amp; Tigray</h1>'));
  const eventEdit=new FormData();
  for (const [key,value] of Object.entries({id:'6',kind:'events',title:'Houston & Tigray',
    summary:'Join "us"',body:'Text',mode:'keep',location:'Houston',starts_at:'2099-06-18T19:00',
    facebook_url:'https://www.facebook.com.example.org/watch',facebook_label:'Watch & share'})) eventEdit.set(key,value);
  assert.equal((await request('/admin/save',eventEdit,cookie)).status,400);
  for (const link of ['https://www.facebook.com/watch/?v=123','https://fb.watch/updated/','']) {
    eventEdit.set('facebook_url',link);
    assert.equal((await request('/admin/save',eventEdit,cookie)).status,200);
    const events=await (await request('/admin/list/events',null,cookie)).json();
    assert.equal(events.find(row=>String(row.id)==='6').facebook_url,link);
    for (const path of ['/events','/events/houston-tigray']) {
      const html=await (await request(path)).text();
      assert.equal(html.includes('Watch &amp; share'),!!link);
      if (link) assert(html.includes('href="'+link+'"'));
    }
  }
  assert(detail.includes('content="Join &quot;us&quot;"'));
  assert(detail.includes(`rel="canonical" href="${publicOrigin}/events/houston-tigray"`));
  assert.equal((await request('/news/draft-3')).status,404);
  const contact=new URLSearchParams({name:'Test',email:'a@b.test',topic:'Volunteering',message:'Example'});
  assert.equal((await request('/contact',contact)).status,201);
  const form=new URLSearchParams({first_name:'Test',last_name:'Member',street_address:'Test',city:'Houston',state:'TX',zip:'77000',cell:'5550100'});
  assert.equal((await request('/become-a-member/',form)).status,201);
  assert.equal((await (await request('/admin/list/applications',null,cookie)).json()).length,1);
  const addMember=await fetch('http://127.0.0.1:'+server.address().port+'/admin/members/new',{
    method:'POST',headers:{origin,cookie,'Content-Type':'application/json'},
    body:JSON.stringify({...Object.fromEntries(form),status:'Active'})
  });
  assert.equal(addMember.status,201);
  const changes=await (await request('/admin/activity?tab=changes',null,cookie)).json();
  assert.equal(changes.entries[0].kind,'Added member');
  const batch=await (await request('/admin/activity?batch=1',null,cookie)).json();
  assert.deepEqual(Object.keys(batch.pages),['all','changes','staff','sessions','alerts']);
  assert.deepEqual(batch.pages.changes,changes);
  assert.equal(batch.pages.sessions.entries.filter(row=>row.status===200).length,1);
  assert.equal(batch.pages.sessions.entries.filter(row=>row.status===400).length,2);
  assert(batch.pages.alerts.entries.some(row=>row.status===403));
  assert.equal((await db.query("SELECT 1 FROM local_activity WHERE status<400 AND (action LIKE 'GET /%' OR action LIKE 'POST /view/%' OR action='POST /login')")).rowCount,0);
  assert(batch.pages.all.entries.length<=20);
  assert(!JSON.stringify(batch).includes('member_changes'));
  assert.equal((await request('/admin/activity?page=2',null,cookie)).status,200);
  const details=await (await request('/admin/activity/'+changes.entries[0].id,null,cookie)).json();
  assert(details[0].changes.some(change=>change.field==='city' && change.after==='Houston'));
  await target.query("UPDATE dashboard_sessions SET idle_until=now()-interval '1 minute'");
  assert.equal((await request('/admin/activity',null,cookie)).status,403);
  assert.equal((await request('/admin/list/members',null,cookie)).status,401);
  await target.query("UPDATE dashboard_sessions SET idle_until=now()+interval '1 minute'");
  await target.query('UPDATE site_limits SET hits=10');
  assert.equal((await request('/contact',contact)).status,429);
  assert.equal((await request('/admin/logout',new URLSearchParams(),cookie)).status,200);
  console.log('Hosted checks passed using temporary tables and mocked Supabase Auth and Storage.');
} finally {
  server?.close();
  await Promise.all([source.end(),target.end()]);
}
