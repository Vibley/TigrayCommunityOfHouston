import express from 'express';
import {duesYear} from './membership-dues.mjs';

const fields = [
  { name: 'first_name', max: 80, required: true },
  { name: 'middle_name', max: 80 },
  { name: 'last_name', max: 80, required: true },
  { name: 'gender', max: 60 },
  { name: 'marital_status', max: 60 },
  { name: 'street_address', max: 180 },
  { name: 'city', max: 80, required: true },
  { name: 'state', max: 60, required: true },
  { name: 'zip', max: 10, required: true },
  { name: 'cell', max: 32, required: true },
  { name: 'home_phone', max: 32 },
  { name: 'email', max: 254 },
  { name: 'spouse_first_name', max: 80 },
  { name: 'spouse_middle_name', max: 80 },
  { name: 'spouse_last_name', max: 80 },
  { name: 'spouse_cell', max: 32 },
  { name: 'spouse_email', max: 254 },
];
const columns = fields.map(field => field.name).join(', ');
const placeholders = fields.map((_, index) => '$' + (index + 1)).join(', ');
const insert = `INSERT INTO membership_applications (${columns}) VALUES (${placeholders})`;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateMembership(req,res) {
    const values = Object.fromEntries(fields.map(({ name }) => [
      name, typeof req.body?.[name] === 'string' ? req.body[name].trim() : ''
    ]));
    const invalidField = fields.some(({ name, max, required }) =>
      (required && !values[name]) || values[name].length > max
    );
    if (invalidField || (values.email && !emailPattern.test(values.email))
        || (values.spouse_email && !emailPattern.test(values.spouse_email))) {
      res.status(400).json({ message: 'Check the required fields and email addresses, then try again.' });
      return null;
    }
    return values;
}

// Keep the snapshot and the write in the same transaction. Only local admin
// requests have an audit writer. Never copy review history or request bodies.
const trackedColumns='id::text AS id, '+columns+', status, member_since::text AS member_since, dues_by_year::text AS dues_by_year, note, resolved';
async function snapshot(db,id) {
  if (id==='new') return null;
  return (await db.query('SELECT '+trackedColumns+' FROM membership_applications WHERE id=$1 FOR UPDATE',[id])).rows[0];
}
function difference(kind,before,after) {
  const record=after || before;
  const changes=[];
  for (const field of Object.keys(record)) {
    if (field==='id') continue;
    const previous=before?.[field] ?? null;
    const next=after?.[field] ?? null;
    if (previous!==next) changes.push({field,before:previous,after:next});
  }
  return {kind,id:record.id,name:[record.first_name,record.middle_name,record.last_name].filter(Boolean).join(' '),changes};
}
export async function writeMember(pool,req,kind,sql,params) {
  if (!req.auditMember) return pool.query(sql,params);
  const db=await pool.connect();
  try {
    await db.query('BEGIN');
    const before=await snapshot(db,req.params.id);
    const result=await db.query(sql+' RETURNING '+trackedColumns,params);
    if (result.rowCount) {
      const after=kind==='Deleted member'?null:result.rows[0];
      await req.auditMember(db,[difference(kind,before,after)],before?200:201);
    }
    await db.query('COMMIT');
    return result;
  } catch(err) {
    await db.query('ROLLBACK');
    throw err;
  } finally { db.release(); }
}

export function registerMemberUpdates(api,pool) {
  api.post('/members/:id',express.json({limit:'16kb'}),async (req,res)=>{
    const values=validateMembership(req,res);
    if (!values) return;
    const {status,version,member_since}=req.body;
    const {note,dues_override:amount,dues_year:year}=req.body;
    if (amount!==undefined && (year!==duesYear() || typeof amount!=='string' ||
        (amount!=='' && !/^\d{1,7}(?:\.\d{1,2})?$/.test(amount))))
      return res.status(400).json({message:'Check the dues amount and refresh if the year changed.'});
    const dues=amount===undefined?{}:{[year]:amount===''?null:Number(amount)};
    if (note!==undefined && (typeof note!=='string' || note.length>1000))
      return res.status(400).json({message:'Enter a note of up to 1,000 characters.'});
    const date=member_since || null;
    if (date && (typeof date!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date))
      return res.status(400).json({message:'Enter a valid membership date.'});
    const today="(CURRENT_TIMESTAMP AT TIME ZONE 'America/Chicago')::date";
    const params=fields.map(({name})=>values[name] || null);
    if (req.params.id==='new' && ['Active','Inactive'].includes(status)) {
      await writeMember(pool,req,'Added member',
        'INSERT INTO membership_applications ('+columns+',status,member_since,note,dues_by_year) VALUES ('+placeholders+', $18, COALESCE($19::date,'+today+'), $20, jsonb_strip_nulls($21::jsonb))',
        [...params,status,date,note?.trim() || null,dues]);
      return res.status(201).json({ok:true});
    }
    if (!['Pending','Active','Inactive','Declined'].includes(status) ||
        !/^\d{1,18}$/.test(req.params.id) || typeof version!=='string')
      return res.status(400).json({message:'Invalid member or status.'});
    if (req.body.decision) return reviewApplication(pool,req,res,values);
    if (!allowed(req,'members.edit') || !['Active','Inactive'].includes(status)) return res.sendStatus(403);
    const result=await writeMember(pool,req,'Edited member',
      `UPDATE membership_applications SET (${columns}, status) = (${placeholders}, $18),
         dues_by_year=jsonb_strip_nulls(dues_by_year || $23::jsonb),
         member_since=COALESCE($21::date,member_since), note=NULLIF(COALESCE($22::text,note),'')
       WHERE id=$19 AND xmin::text=$20 AND status IN ('Active','Inactive')`,
      [...params,status,req.params.id,version,date,note?.trim(),dues]);
    if (!result.rowCount) return res.status(409).json({message:'This record changed. Refresh before editing again.'});
    res.json({ok:true});
  });
}

export function registerMembershipRoute(app, pool) {
  app.post('/become-a-member/', express.urlencoded({ extended: false, limit: '24kb', parameterLimit: 24 }), async (req, res) => {
    const values = validateMembership(req,res);
    if (!values) return;
    if (!pool) {
      return res.status(503).json({ message: 'Applications are unavailable until the local database is configured.' });
    }

    try {
      await pool.query(insert, fields.map(({ name }) => values[name] || null));
      return res.status(201).json({ message: 'Thank you for submitting your membership application. Your application has been received and is pending administrator review.' });
    } catch (error) {
      console.error('Could not save membership application', error.code);
      return res.status(503).json({ message: 'Your application could not be saved. Please try again.' });
    }
  });
}
const phone = value => (value || '').replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');
const email = value => (value || '').trim().toLowerCase();
const profile = row => Object.fromEntries(fields.map(({name})=>[name,row[name] || null]));
const directory = "SELECT id,status,xmin::text AS version,"+columns+" FROM membership_applications WHERE status IN ('Active','Inactive') ORDER BY id";

function classify(row,members) {
  const phones=[phone(row.cell),phone(row.home_phone)].filter(Boolean);
  const matches=members.filter(member=>
    phones.includes(phone(member.cell)) || phones.includes(phone(member.home_phone)) ||
    (email(row.email) && email(row.email)===email(member.email)));
  const same=matches.length===1 && fields.every(({name})=>{
    const normalize=name.endsWith('email')?email:/cell|phone/.test(name)?phone:v=>v || '';
    return normalize(row[name])===normalize(matches[0][name]);
  });
  const kind=matches.length>1?'Conflict':same?'Duplicate':matches.length?'Pending Update':'Pending New';
  return {kind,matches,signature:matches.map(m=>m.id+'-'+m.version).join(',')};
}
const allowed=(req,key)=>!req.access || req.access.includes(key);

export async function listApplications(pool,req) {
  const {rows}=await pool.query("SELECT id,created_at,status,xmin::text AS version,"+columns+" FROM membership_applications WHERE status IN ('Pending','Declined') AND NOT resolved ORDER BY id DESC");
  if (!rows.length) return rows;
  const members=(await pool.query(directory)).rows;
  return rows.map(row=>{
    const review=classify(row,members);
    if (!allowed(req,'members')) review.matches=[];
    return {...row,...review};
  });
}

async function reviewApplication(pool,req,res,values) {
  if (!allowed(req,'applications.edit')) return res.sendStatus(403);
  const {decision,version,signature,target,selected}=req.body;
  const db=await pool.connect();
  try {
    await db.query('BEGIN');
    const stop=async (message='Records changed. Refresh and review the application again.')=>{
      await db.query('ROLLBACK');
      return res.status(409).json({message});
    };
    // Serialize decisions with directory edits, including simultaneous first approvals.
    await db.query('LOCK TABLE membership_applications IN SHARE ROW EXCLUSIVE MODE');
    const row=(await db.query("SELECT * FROM membership_applications WHERE id=$1 AND xmin::text=$2 AND status IN ('Pending','Declined') AND NOT resolved",[req.params.id,version])).rows[0];
    if (!row) return await stop();
    const original=req.auditMember && await snapshot(db,row.id);
    const details=[];
    const members=(await db.query(directory)).rows;
    const {matches,kind,signature:current}=classify(row,members);
    if (current!==signature) return await stop();
    const event={by:req.admin.email || req.admin.id,at:new Date(),decision,kind,original:profile(row)};
    let status=row.status, resolved=false, saved=profile(row);
    if (decision==='save') {
      saved=profile(values);
      event.saved=saved;
    } else if (decision==='decline') {
      status='Declined';
    } else if (decision==='dismiss' && kind==='Duplicate') {
      resolved=true;
    } else if (decision==='approve' || decision==='separate') {
      if (decision==='approve' && (matches.length || classify(values,members).matches.length))
        return await stop('Save the changes and review matching members before approval.');
      if (decision==='separate' && (!matches.length || !allowed(req,'members.edit') || !allowed(req,'members')))
        return await stop('Member editing access is required.');
      status='Active';
      saved=profile(values);
      event.saved=saved;
    } else if (decision==='update' && kind!=='Duplicate') {
      const member=matches.find(m=>m.id===target);
      if (!member || !allowed(req,'members.edit') || !allowed(req,'members'))
        return await stop('Choose a matching member with member editing access.');
      const changes=fields.filter(({name})=>selected?.[name]===true && row[name] && row[name]!==member[name]);
      if (!changes.length) return await stop('Select at least one change.');
      event.memberId=member.id;
      event.before=profile(member);
      event.after={...event.before};
      for (const {name} of changes) event.after[name]=row[name];
      const prior=req.auditMember && await snapshot(db,member.id);
      await db.query('UPDATE membership_applications SET ('+columns+')=('+placeholders+') WHERE id=$18',[...Object.values(event.after),member.id]);
      if (prior) details.push(difference('Updated member from application',prior,await snapshot(db,member.id)));
      resolved=true;
    } else return await stop('Choose a valid review action.');
    await db.query(`UPDATE membership_applications SET (${columns})=(${placeholders}),status=$18,resolved=$19,
      member_since=CASE WHEN $18='Active' THEN (now() AT TIME ZONE 'America/Chicago')::date ELSE member_since END,
      review_history=review_history || $20::jsonb WHERE id=$21`,
      [...Object.values(saved),status,resolved,JSON.stringify([event]),row.id]);
    if (original) {
      const labels={save:'Edited application',decline:'Declined application',dismiss:'Dismissed duplicate',
        approve:'Approved application',separate:'Approved separate member',update:'Resolved application'};
      details.push(difference(labels[decision],original,await snapshot(db,row.id)));
      await req.auditMember(db,details,200);
    }
    await db.query('COMMIT');
    res.json({ok:true});
  } catch(error) {
    await db.query('ROLLBACK');
    throw error;
  } finally { db.release(); }
}
